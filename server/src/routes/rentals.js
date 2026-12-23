import { Router } from 'express';
import crypto from 'node:crypto';
import Rental from '../models/Rental.js';
import Car from '../models/Car.js';
import Payment from '../models/Payment.js';
import Review from '../models/Review.js';
import User from '../models/User.js';
import { auth, requireRole, requireVerified } from '../middleware/auth.js';
import { wrap, httpError } from '../middleware/error.js';
import { unavailableReason, countDays, clashQuery } from '../services/availability.js';
import { closedReason, addWorkingHours } from '../services/hours.js';
import {
  createPaymentIntent, holdPayment, paymentMode, refundPaymentRef, releaseIntent,
} from '../services/payment.js';
import { notify } from '../services/notify.js';
import {
  rejectRental, cancelByRenter, cancellationTerms, freeCancelUntil, transferToCompany, refundFull,
  lockCar, holdsLock, releaseLock,
} from '../services/rentalActions.js';
import { rules } from '../config.js';

const router = Router();
router.use(auth);

const populateAll = (q) => q
  .populate('car', 'brand model year photos city pickupLocation transmission fuel seats dailyPrice')
  .populate('company', 'name phone ratingAvg ratingCount profileImage company.address company.phone company.description company.location company.hours')
  .populate('renter', 'name phone ratingAvg ratingCount status createdAt city dateOfBirth');

async function loadRental(req, roles = ['renter', 'company']) {
  const rental = await Rental.findById(req.params.id);
  if (!rental) throw httpError(404, 'الحجز مش موجود');
  const isRenter = String(rental.renter) === String(req.user._id);
  const isCompany = String(rental.company) === String(req.user._id);
  if (!((roles.includes('renter') && isRenter) || (roles.includes('company') && isCompany) || req.user.role === 'admin')) {
    throw httpError(403, 'ما عندك صلاحية');
  }
  return rental;
}

const carLabel = async (rental) => {
  const c = await Car.findById(rental.car).select('brand model year');
  return `${c.brand} ${c.model} ${c.year}`;
};

const fmtTime = (d) => new Date(d).toLocaleString('ar', { timeZone: 'Asia/Hebron', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

// The company answers within 3 working hours, so pick-up can't be earlier than that deadline.
export const responseDeadline = (company, from = new Date()) => addWorkingHours(company, from, rules.responseHours);

async function loadBookableCar({ carId, startDate, endDate }) {
  const car = await Car.findById(carId).populate('company', 'status company.hours');
  if (!car || car.company.status !== 'verified') throw httpError(404, 'السيارة مش موجودة');
  const start = new Date(startDate); const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw httpError(400, 'اختار وقت الاستلام والتسليم');
  const respondBy = responseDeadline(car.company);
  const reason = await unavailableReason(car, start, end)
    || closedReason(car.company, start, 'الاستلام') || closedReason(car.company, end, 'التسليم')
    || (start < respondBy ? `أبكر وقت استلام ${fmtTime(respondBy)}، لأن الشركة عندها ${rules.responseHours} ساعات دوام لترد على الطلب` : null);
  if (reason) throw httpError(409, reason);
  return { car, start, end, days: countDays(start, end), respondBy };
}

const LOCKED = 'في حدا ثاني عم يحجز هالسيارة بهاي الفترة. اختار فترة ثانية أو جرّب كمان شوي.';

// Renter opens the checkout: the selected period is held for them for 30 minutes (SR-11.7, one lock per renter SR-11.8).
router.post('/lock', requireRole('renter'), requireVerified, wrap(async (req, res) => {
  const { car, start, end } = await loadBookableCar(req.body);
  const lockExpiresAt = await lockCar(car._id, req.user._id, start, end);
  if (!lockExpiresAt) throw httpError(409, LOCKED);
  res.json({ lockExpiresAt, minutes: rules.checkoutLockMinutes });
}));

router.delete('/lock/:carId', requireRole('renter'), wrap(async (req, res) => {
  await releaseLock(req.params.carId, req.user._id);
  res.json({ ok: true });
}));

const assertLock = (car, user, start, end) => {
  if (!holdsLock(car, user._id, start, end)) throw httpError(409, `انتهت مهلة الحجز (${rules.checkoutLockMinutes} دقيقة) أو السيارة محجوزة لحدا ثاني. ارجع لصفحة السيارة وابدأ من جديد.`);
};

// Unique booking number: RD-<year>-<6 random digits>.
const newCode = () => `RD-${String(new Date().getFullYear()).slice(2)}-${String(crypto.randomInt(0, 1e6)).padStart(6, '0')}`;

// Renter: start the payment (Stripe returns a client secret; sandbox mode needs nothing)
router.post('/payment-intent', requireRole('renter'), requireVerified, wrap(async (req, res) => {
  const { car, start, end, days } = await loadBookableCar(req.body);
  assertLock(car, req.user, start, end);
  res.json(await createPaymentIntent({
    amount: days * car.dailyPrice, renterId: req.user._id, carId: car._id,
    description: `Redrive: ${car.brand} ${car.model} ${car.year}, ${days} day(s)`,
    metadata: { kind: 'booking', startDate: start.toISOString(), endDate: end.toISOString() },
  }));
}));

// With Stripe the card is charged in the browser before the request reaches us. If the request is then
// refused (dates taken meanwhile, request no longer allowed...), refund that card payment.
const refundIfRefused = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    await releaseIntent(req.body?.paymentIntentId, req.user._id).catch((e) => console.error('[payment] release:', e.message));
    throw err;
  }
};

router.get('/payment-mode', (req, res) => res.json({ mode: paymentMode }));

// Renter: request a rental after paying (amount is held until the company responds)
router.post('/', requireRole('renter'), requireVerified, wrap(refundIfRefused(async (req, res) => {
  const { card, paymentIntentId, acceptTerms } = req.body;
  if (!acceptTerms) throw httpError(400, 'لازم توافق على شروط الإيجار');
  const { car, start, end, days, respondBy } = await loadBookableCar(req.body);
  assertLock(car, req.user, start, end);
  const rental = new Rental({
    code: newCode(),
    renter: req.user._id, company: car.company._id, car: car._id,
    startDate: start, endDate: end, days, dailyPrice: car.dailyPrice, total: days * car.dailyPrice,
    respondBy,
    termsAcceptedAt: new Date(), termsVersion: rules.termsVersion,
  });
  const payment = await holdPayment({ rental, card, paymentIntentId }); // throws 402 if declined → no rental is sent
  try {
    for (let i = 0; ; i += 1) {
      try { await rental.save(); break; } catch (err) { // eslint-disable-line no-await-in-loop
        if (err.code !== 11000 || !err.keyValue?.code || i >= 4) throw err;
        rental.code = newCode(); // booking number taken: draw another
      }
    }
  } catch (err) {
    await refundPaymentRef(payment.gatewayRef, payment.amount);
    await payment.deleteOne();
    throw err;
  }
  await releaseLock(car._id, req.user._id);
  await notify(car.company._id, {
    type: 'rental', link: '/company/requests',
    title: 'طلب إيجار جديد', body: `${req.user.name} · ${car.brand} ${car.model} · ${days} أيام · رد قبل ${fmtTime(respondBy)}`,
  });
  res.status(201).json({ rental });
})));

router.get('/mine', wrap(async (req, res) => {
  const key = req.user.role === 'company' ? 'company' : 'renter';
  const filter = { [key]: req.user._id };
  if (req.query.status) filter.status = { $in: String(req.query.status).split(',') };
  const rentals = await populateAll(Rental.find(filter).sort('-createdAt')).lean();
  res.json({ rentals });
}));

router.get('/:id', wrap(async (req, res) => {
  const rental = await loadRental(req);
  const [full, payments] = await Promise.all([
    populateAll(Rental.findById(rental._id)).lean(),
    Payment.find({ rental: rental._id }).sort('createdAt').lean(),
  ]);
  const payment = payments[0] || null;
  const terms = ['pending', 'confirmed'].includes(full.status) ? cancellationTerms(rental) : null;
  res.json({ rental: full, payment, cancellation: terms, commissionRate: rules.commissionRate });
}));

// Company: accept → confirmed; overlapping pending requests are rejected automatically
router.post('/:id/accept', requireRole('company'), wrap(async (req, res) => {
  const rental = await loadRental(req, ['company']);
  if (rental.status !== 'pending') throw httpError(409, 'الطلب مش قيد الانتظار');
  const car = await Car.findById(rental.car);
  const reason = await unavailableReason(car, rental.startDate, rental.endDate, rental._id);
  if (reason) throw httpError(409, reason);
  rental.status = 'confirmed';
  rental.acceptedAt = new Date();
  await rental.save();
  // Pending requests that clash with this one (the 2-hour gap included) can no longer be accepted.
  const overlapping = await Rental.find({ _id: { $ne: rental._id }, car: rental.car, ...clashQuery(rental.startDate, rental.endDate), status: 'pending' });
  for (const o of overlapping) await rejectRental(o, { reason: 'السيارة انحجزت بنفس الوقت' }); // eslint-disable-line no-await-in-loop
  await notify(rental.renter, {
    type: 'rental', link: `/rentals/${rental._id}`,
    title: 'الشركة وافقت على حجزك', body: `${car.brand} ${car.model} · بتقدر تلغي مجاناً لحد ${fmtTime(freeCancelUntil(rental))}.`,
  });
  res.json({ rental, autoRejected: overlapping.length });
}));

router.post('/:id/reject', requireRole('company'), wrap(async (req, res) => {
  const rental = await loadRental(req, ['company']);
  if (rental.status !== 'pending') throw httpError(409, 'الطلب مش قيد الانتظار');
  await rejectRental(rental, { reason: req.body.reason });
  res.json({ rental });
}));

router.post('/:id/cancel', wrap(async (req, res) => {
  const rental = await loadRental(req);
  if (req.user.role === 'renter') {
    if (!['pending', 'confirmed'].includes(rental.status)) throw httpError(409, 'ما بتقدر تلغي هالحجز');
    if (rental.status === 'confirmed' && rental.startDate <= new Date()) throw httpError(409, 'الحجز بلّش');
    const terms = await cancelByRenter(rental);
    return res.json({ rental, terms });
  }
  // Company cancels a confirmed rental → full refund to the renter
  if (rental.status !== 'confirmed') throw httpError(409, 'بتقدر تلغي حجز مؤكد بس');
  rental.status = 'cancelled';
  rental.cancelledBy = 'company';
  rental.cancelledAt = new Date();
  await rental.save();
  await refundFull(rental._id);
  await notify(rental.renter, {
    type: 'rental', link: `/rentals/${rental._id}`,
    title: 'الشركة لغت حجزك', body: `${await carLabel(rental)} · رجعلك المبلغ كامل (₪${rental.total}).`,
  });
  res.json({ rental });
}));

// Company confirms the renter picked up the car → payment transferred minus commission
router.post('/:id/pickup', requireRole('company'), wrap(async (req, res) => {
  const rental = await loadRental(req, ['company']);
  if (rental.status !== 'confirmed') throw httpError(409, 'الحجز مش مؤكد');
  // Hand-over only from the pick-up time on (SR-22.1), no earlier.
  if (Date.now() < rental.startDate.getTime()) throw httpError(409, `لسا ما إجا موعد الاستلام (${fmtTime(rental.startDate)})`);
  if (Date.now() > rental.endDate.getTime()) throw httpError(409, 'انتهت فترة الإيجار بدون استلام');
  rental.status = 'active';
  rental.pickupConfirmedAt = new Date();
  await rental.save();
  const payment = await transferToCompany(rental._id, 1);
  await notify(rental.renter, { type: 'rental', link: `/rentals/${rental._id}`, title: 'استلمت السيارة', body: `رحلة سعيدة! موعد التسليم ${fmtTime(rental.endDate)}` });
  res.json({ rental, payment });
}));

// Company confirms the car came back (early returns are not refunded; never closed -> done after 24h by the scheduler).
router.post('/:id/return', requireRole('company'), wrap(async (req, res) => {
  const rental = await loadRental(req, ['company']);
  if (rental.status !== 'active') throw httpError(409, 'الحجز مش جاري');
  const returnedAt = req.body?.returnedAt ? new Date(req.body.returnedAt) : new Date();
  if (Number.isNaN(returnedAt.getTime())) throw httpError(400, 'وقت الإرجاع مش صحيح');
  if (returnedAt > new Date(Date.now() + 5 * 60000)) throw httpError(400, 'وقت الإرجاع ما بصير يكون بالمستقبل');
  if (returnedAt < (rental.pickupConfirmedAt || rental.startDate)) throw httpError(400, 'وقت الإرجاع قبل وقت الاستلام');
  Object.assign(rental, { status: 'completed', completedBy: 'company', returnConfirmedAt: new Date(), returnedAt });
  await rental.save();
  await notify(rental.renter, { type: 'rental', link: `/rentals/${rental._id}`, title: 'خلصت رحلتك', body: 'قيّم الشركة والسيارة عشان تساعد باقي المستأجرين.' });
  res.json({ rental });
}));

async function updateRating(model, id, filter) {
  const [agg] = await Review.aggregate([{ $match: filter }, { $group: { _id: null, avg: { $avg: '$stars' }, n: { $sum: 1 } } }]);
  await model.updateOne({ _id: id }, { ratingAvg: Math.round((agg?.avg || 0) * 10) / 10, ratingCount: agg?.n || 0 });
}

// Two-way ratings after the rental is completed (once per side)
router.post('/:id/review', wrap(async (req, res) => {
  const rental = await loadRental(req);
  if (rental.status !== 'completed') throw httpError(409, 'بتقدر تقيّم بعد ما تخلص الرحلة');
  const doneAt = rental.returnConfirmedAt || rental.updatedAt;
  if (Date.now() > new Date(doneAt).getTime() + rules.reviewDays * 86400000) throw httpError(409, `فات وقت التقييم: بتقدر تقيّم خلال ${rules.reviewDays} يوم من نهاية الرحلة`);
  const valid = (n) => Number.isInteger(Number(n)) && n >= 1 && n <= 5;
  if (req.user.role === 'renter') {
    if (rental.renterReviewed) throw httpError(409, 'قيّمت هالرحلة قبل');
    // Stars for the company (SR-16.1); stars and the comment for the car, shown on its page (SR-16.2).
    const { companyStars, carStars } = req.body;
    const comment = String(req.body.carComment ?? req.body.comment ?? '').trim().slice(0, 1000) || undefined;
    if (!valid(companyStars) || !valid(carStars)) throw httpError(400, 'اختار النجوم أول');
    await Review.create([
      { rental: rental._id, author: req.user._id, targetType: 'company', targetUser: rental.company, stars: companyStars },
      { rental: rental._id, author: req.user._id, targetType: 'car', car: rental.car, stars: carStars, comment },
    ]);
    rental.renterReviewed = true;
    await updateRating(User, rental.company, { targetType: 'company', targetUser: rental.company });
    await updateRating(Car, rental.car, { targetType: 'car', car: rental.car });
  } else {
    if (rental.companyReviewed) throw httpError(409, 'قيّمت هالزبون قبل');
    const { stars, comment } = req.body;
    if (!valid(stars)) throw httpError(400, 'اختار النجوم أول');
    await Review.create({ rental: rental._id, author: req.user._id, targetType: 'renter', targetUser: rental.renter, stars, comment });
    rental.companyReviewed = true;
    await updateRating(User, rental.renter, { targetType: 'renter', targetUser: rental.renter });
  }
  await rental.save();
  res.json({ rental });
}));

export default router;
