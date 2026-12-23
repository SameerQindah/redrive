import { Router } from 'express';
import Car, { FUEL_POLICIES, SMOKING_POLICIES, normalizePlate } from '../models/Car.js';
import User from '../models/User.js';
import Rental from '../models/Rental.js';
import Review from '../models/Review.js';
import { auth, optionalAuth, requireRole, requireVerified } from '../middleware/auth.js';
import { carUpload, fileUrl } from '../middleware/upload.js';
import { privateRef, signedFileUrl } from '../services/files.js';
import { wrap, httpError } from '../middleware/error.js';
import { BLOCKING_STATUSES, clashQuery } from '../services/availability.js';
import { closedReason, addWorkingHours } from '../services/hours.js';
import { rules } from '../config.js';
import { estimatePrice } from '../services/price.js';
import { notifyAdmins } from '../services/notify.js';
import { otherLockClash, heldByOthers } from '../services/rentalActions.js';

const router = Router();
const companyFields = 'name ratingAvg ratingCount company.address company.location company.hours city status';

const BRAND_RE = /^[\p{L}\p{N}][\p{L}\p{N} .'&-]{1,29}$/u;
const escapeRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasTime = (x) => /T\d{2}:\d{2}/.test(String(x || ''));
const toRad = (x) => (x * Math.PI) / 180;
function distanceKm(from, p) {
  if (p?.lat == null || p?.lng == null) return null;
  const dLat = toRad(p.lat - from.lat); const dLng = toRad(p.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(from.lat)) * Math.cos(toRad(p.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

// Shared by the search and the near-me search. Only approved cars of verified companies, free for the
// whole period (with the gap between rentals), and, when times are given, inside the branch hours.
export async function searchCars(query, extra = {}, userId = null) {
  const { city, start, end, minPrice, maxPrice, transmission, fuel, brand, model, seats, minYear, q, sort, lat, lng } = query;
  const filter = { status: 'available', ...extra };
  if (city) filter.city = city;
  if (transmission) filter.transmission = { $in: String(transmission).split(',') };
  if (fuel) filter.fuel = { $in: String(fuel).split(',') };
  if (brand) filter.brand = new RegExp(`^${escapeRe(String(brand).trim())}$`, 'i');
  if (model) filter.model = new RegExp(`^${escapeRe(model)}$`, 'i');
  if (seats) filter.seats = { $gte: Number(seats) };
  if (minYear) filter.year = { $gte: Number(minYear) };
  if (minPrice || maxPrice) filter.dailyPrice = { ...(minPrice && { $gte: Number(minPrice) }), ...(maxPrice && { $lte: Number(maxPrice) }) };
  if (q) filter.$or = [{ brand: new RegExp(escapeRe(q), 'i') }, { model: new RegExp(escapeRe(q), 'i') }];

  let s; let e;
  if (start && end) {
    s = new Date(start); e = new Date(end);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || !(s < e)) throw httpError(400, 'تاريخ التسليم لازم يكون بعد الاستلام');
    filter.availableFrom = { $lte: s };
    filter.availableTo = { $gte: new Date(e.getTime() - 86400000) };
    const busy = await Rental.distinct('car', clashQuery(s, e));
    filter._id = { $nin: busy };
    // A car whose period is held by another renter at checkout is not shown for that period (SR-08.2, SR-11.7).
    filter.locks = { $not: { $elemMatch: otherLockClash(userId, s, e) } };
  }
  let cars = await Car.find(filter).populate('company', companyFields).lean();
  cars = cars.filter((c) => c.company?.status === 'verified');
  if (s && e) {
    const keys = new Set();
    for (let t = s.getTime(); t < e.getTime(); t += 86400000) keys.add(new Date(t).toISOString().slice(0, 10));
    cars = cars.filter((c) => !c.blockedDates.some((d) => keys.has(new Date(d).toISOString().slice(0, 10))));
    // Times given: drop cars whose branch is closed at pick-up or return.
    if (hasTime(start) && hasTime(end)) cars = cars.filter((c) => !closedReason(c.company, s, 'الاستلام') && !closedReason(c.company, e, 'التسليم'));
  }
  if (lat && lng) {
    const from = { lat: Number(lat), lng: Number(lng) };
    cars.forEach((c) => { c.distanceKm = distanceKm(from, c.pickupLocation); });
  }
  const sorters = {
    price: (a, b) => a.dailyPrice - b.dailyPrice,
    rating: (a, b) => b.ratingAvg - a.ratingAvg,
    distance: (a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9),
    newest: (a, b) => b.createdAt - a.createdAt,
  };
  cars.sort(sorters[sort] || ((a, b) => (b.ratingAvg * 10 - b.dailyPrice / 50) - (a.ratingAvg * 10 - a.dailyPrice / 50)));
  cars.forEach((c) => { delete c.documents; delete c.plateNumber; delete c.plateKey; delete c.geo; delete c.locks; });
  return cars;
}

// Public search: city, dates (with optional times), price, transmission, fuel, brand, model, seats, minYear, q, sort, lat/lng
router.get('/', optionalAuth, wrap(async (req, res) => {
  res.json({ cars: await searchCars(req.query, {}, req.user?._id) });
}));

// Cars within the near-me radius (20 km) of the renter's position, nearest first unless another sort is asked.
router.get('/nearby', optionalAuth, wrap(async (req, res) => {
  const lat = Number(req.query.lat); const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw httpError(400, 'الموقع مش صحيح');
  const geo = { $geoWithin: { $centerSphere: [[lng, lat], rules.nearbyKm / 6378.1] } };
  const cars = await searchCars({ ...req.query, city: '', sort: req.query.sort || 'distance' }, { geo }, req.user?._id);
  res.json({ cars, radiusKm: rules.nearbyKm });
}));

// AI price suggestion while listing a car (SR-18), with the price range of similar cars already listed.
router.post('/estimate-price', auth, requireRole('company'), wrap(async (req, res) => {
  const { brand, model, city } = req.body;
  const year = Number(req.body.year); const seats = Number(req.body.seats);
  if (!String(brand || '').trim() || !String(model || '').trim()) throw httpError(400, 'اكتب الماركة والموديل عشان نقترح سعر');
  if (!Number.isInteger(year) || year < 1980 || year > new Date().getFullYear() + 1) throw httpError(400, 'سنة الصنع مش صحيحة');
  const est = estimatePrice({ ...req.body, year, seats: Number.isFinite(seats) ? seats : 5 });
  if (!est) throw httpError(503, 'اقتراح السعر مش متاح هلأ. اكتب سعرك يدوي.');
  // Similar cars: same brand and model, built within 3 years; when there are none, the same brand in the same city.
  const listed = { status: 'available', company: { $ne: req.user._id } };
  const exact = (s) => new RegExp(`^${String(s).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  let similar = await Car.find({ ...listed, brand: exact(brand), model: exact(model), year: { $gte: year - 3, $lte: year + 3 } }).select('dailyPrice').lean();
  let basis = 'model';
  if (!similar.length && city) { similar = await Car.find({ ...listed, brand: exact(brand), city }).select('dailyPrice').lean(); basis = 'brand_city'; }
  const prices = similar.map((c) => c.dailyPrice);
  res.json({
    price: est.price,
    similar: prices.length ? { count: prices.length, low: Math.min(...prices), high: Math.max(...prices), basis } : null,
  });
}));

// Company's own cars
router.get('/mine', auth, requireRole('company'), wrap(async (req, res) => {
  const cars = await Car.find({ company: req.user._id, status: { $ne: 'deleted' } }).sort('-createdAt').lean();
  res.json({ cars });
}));

router.get('/favorites', auth, wrap(async (req, res) => {
  const user = await User.findById(req.user._id).populate({ path: 'favorites', match: { status: 'available' }, select: '-documents -plateNumber -plateKey -geo -locks', populate: { path: 'company', select: 'name' } });
  res.json({ cars: user.favorites });
}));

router.post('/:id/favorite', auth, requireRole('renter'), wrap(async (req, res) => {
  const id = req.params.id;
  const has = req.user.favorites.some((f) => String(f) === id);
  // Toggles, or sets it when the body says { favorite: true|false } (POST/DELETE /api/favorites/:carId).
  const want = typeof req.body?.favorite === 'boolean' ? req.body.favorite : !has;
  if (want !== has) {
    req.user.favorites = want ? [...req.user.favorites, id] : req.user.favorites.filter((f) => String(f) !== id);
    await req.user.save();
  }
  res.json({ favorite: want });
}));

router.get('/company/:companyId', wrap(async (req, res) => {
  const company = await User.findOne({ _id: req.params.companyId, role: 'company', status: 'verified' })
    .select('name city company.address company.phone company.description company.location company.hours ratingAvg ratingCount createdAt').lean();
  if (!company) throw httpError(404, 'الشركة مش موجودة');
  const [cars, reviews, trips] = await Promise.all([
    Car.find({ company: company._id, status: 'available' }).select('-documents -plateNumber -plateKey -geo -locks').lean(),
    Review.find({ targetUser: company._id, targetType: 'company' }).populate('author', 'name').sort('-createdAt').limit(20).lean(),
    Rental.countDocuments({ company: company._id, status: 'completed' }),
  ]);
  res.json({ company, cars, reviews, trips });
}));

router.get('/:id', optionalAuth, wrap(async (req, res) => {
  const car = await Car.findById(req.params.id).populate('company', companyFields).lean();
  const isOwner = req.user && String(car?.company?._id) === String(req.user._id);
  const isAdmin = req.user?.role === 'admin';
  if (!car || ((car.status !== 'available' || car.company?.status !== 'verified') && !isOwner && !isAdmin)) throw httpError(404, 'السيارة مش موجودة');
  const [bookings, reviews, companyTrips] = await Promise.all([
    Rental.find({ car: car._id, status: { $in: [...BLOCKING_STATUSES, ...(isOwner ? ['pending'] : [])] } })
      .select('startDate endDate status code renter').populate(isOwner ? [{ path: 'renter', select: 'name' }] : []).lean(),
    Review.find({ car: car._id, targetType: 'car' }).populate('author', 'name').sort('-createdAt').lean(),
    Rental.countDocuments({ company: car.company._id, status: 'completed' }),
  ]);
  const held = heldByOthers(car, req.user?._id);
  delete car.plateKey; delete car.geo; delete car.locks;
  if (!isOwner && !isAdmin) { delete car.documents; delete car.plateNumber; } else car.documents = car.documents.map((d) => ({ ...d, url: signedFileUrl(d.url) }));
  const favorite = req.user?.favorites?.some((f) => String(f) === String(car._id)) || false;
  // Pick-up can't be before the company's 3-working-hour answer deadline.
  res.json({ car, bookings, reviews, companyTrips, favorite, held, earliestPickup: addWorkingHours(car.company, new Date(), rules.responseHours) });
}));


function parseCarBody(body) {
  const out = {};
  for (const k of ['model', 'city', 'transmission', 'fuel', 'plateNumber']) if (body[k] !== undefined) out[k] = body[k];
  // Any brand is accepted (the list on the form has an "Other" choice with a text field, SR-17.1).
  if (body.brand !== undefined) {
    const brand = String(body.brand).trim().replace(/\s+/g, ' ');
    if (!BRAND_RE.test(brand)) throw httpError(400, 'اكتب اسم الماركة (2 لـ 30 حرف)');
    out.brand = brand;
  }
  for (const k of ['year', 'seats', 'dailyPrice', 'aiSuggestedPrice']) if (body[k] !== undefined && body[k] !== '') out[k] = Number(body[k]);
  if (body.availableFrom) out.availableFrom = new Date(body.availableFrom);
  if (body.availableTo) out.availableTo = new Date(body.availableTo);
  if (body.features !== undefined) out.features = [].concat(JSON.parse(body.features || '[]'));
  if (body.blockedDates !== undefined) out.blockedDates = JSON.parse(body.blockedDates || '[]').map((d) => new Date(d));
  if (body.additionalPolicies !== undefined) {
    let p;
    try { p = JSON.parse(body.additionalPolicies || '{}') || {}; } catch { throw httpError(400, 'السياسات الإضافية مش صحيحة'); }
    if (p.fuel && !FUEL_POLICIES.includes(p.fuel)) throw httpError(400, 'سياسة الوقود مش صحيحة');
    if (p.smoking && !SMOKING_POLICIES.includes(p.smoking)) throw httpError(400, 'سياسة التدخين مش صحيحة');
    const notes = String(p.notes || '').trim();
    if (notes.length > 300) throw httpError(400, 'الملاحظات لازم تكون أقل من 300 حرف');
    out.additionalPolicies = { fuel: p.fuel || null, smoking: p.smoking || null, notes: notes || undefined };
  }
  if (body.pickupAddress !== undefined) {
    out.pickupLocation = { address: body.pickupAddress, lat: Number(body.lat) || undefined, lng: Number(body.lng) || undefined };
  }
  return out;
}

async function assertPlateFree(plateNumber, carId) {
  const key = normalizePlate(plateNumber);
  if (!key) throw httpError(400, 'اكتب رقم اللوحة');
  if (await Car.exists({ plateKey: key, ...(carId ? { _id: { $ne: carId } } : {}) })) throw httpError(409, 'رقم اللوحة مسجّل لسيارة ثانية');
}

router.post('/', auth, requireRole('company'), requireVerified, carUpload, wrap(async (req, res) => {
  const data = parseCarBody(req.body);
  const files = req.files || {};
  if (!files.photos?.length) throw httpError(400, 'أضف صورة وحدة على الأقل');
  if (!files.registration?.[0]) throw httpError(400, 'ارفع رخصة المركبة');
  if (!(data.availableFrom < data.availableTo)) throw httpError(400, 'فترة التوفر غير صحيحة');
  await assertPlateFree(data.plateNumber);
  const car = await Car.create({
    ...data,
    company: req.user._id,
    pickupLocation: data.pickupLocation?.address ? data.pickupLocation : { address: req.user.company?.address, ...req.user.company?.location },
    photos: files.photos.map(fileUrl),
    documents: [{ type: 'registration', url: privateRef(files.registration[0]) }],
    status: 'pending',
  });
  await notifyAdmins({ type: 'car', title: 'سيارة جديدة بانتظار الاعتماد', body: `${car.brand} ${car.model} ${car.year} · ${req.user.name}`, link: '/admin/cars' });
  res.status(201).json({ car });
}));

router.patch('/:id', auth, requireRole('company'), carUpload, wrap(async (req, res) => {
  const car = await Car.findOne({ _id: req.params.id, company: req.user._id, status: { $ne: 'deleted' } });
  if (!car) throw httpError(404, 'السيارة مش موجودة');
  const data = parseCarBody(req.body);
  const files = req.files || {};
  // Changing the car's identity or documents sends it back for admin review
  const needsReview = ['brand', 'model', 'year', 'plateNumber'].some((k) => data[k] !== undefined && String(data[k]) !== String(car[k]))
    || files.registration;
  if (data.plateNumber !== undefined) await assertPlateFree(data.plateNumber, car._id);
  if (data.availableFrom || data.availableTo) {
    const from = data.availableFrom || car.availableFrom; const to = data.availableTo || car.availableTo;
    if (!(from < to)) throw httpError(400, 'فترة التوفر غير صحيحة');
  }
  Object.assign(car, data);
  if (files.photos?.length) car.photos = [...car.photos, ...files.photos.map(fileUrl)];
  if (req.body.removePhotos) car.photos = car.photos.filter((p) => !JSON.parse(req.body.removePhotos).includes(p));
  // A new vehicle license replaces the old one; insurance is no longer asked for, so older insurance files are dropped.
  if (files.registration) car.documents = [{ type: 'registration', url: privateRef(files.registration[0]) }];
  if (needsReview) {
    car.status = 'pending';
    await notifyAdmins({ type: 'car', title: 'سيارة بوثائق معدّلة بانتظار الاعتماد', body: `${car.brand} ${car.model}`, link: '/admin/cars' });
  }
  await car.save();
  res.json({ car });
}));

router.delete('/:id', auth, requireRole('company'), wrap(async (req, res) => {
  const car = await Car.findOne({ _id: req.params.id, company: req.user._id });
  if (!car) throw httpError(404, 'السيارة مش موجودة');
  if (await Rental.exists({ car: car._id, status: { $in: ['pending', 'confirmed', 'active'] } })) {
    throw httpError(409, 'ما بتقدر تحذف سيارة عليها حجز قيد الانتظار أو مؤكد أو جاري');
  }
  car.status = 'deleted';
  await car.save();
  res.json({ ok: true });
}));

export default router;
