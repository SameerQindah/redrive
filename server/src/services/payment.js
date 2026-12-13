import crypto from 'node:crypto';
import Stripe from 'stripe';
import Payment from '../models/Payment.js';
import Rental from '../models/Rental.js';
import { notify } from './notify.js';
import { config, rules } from '../config.js';

const stripe = config.stripeSecretKey ? new Stripe(config.stripeSecretKey) : null;
export const paymentMode = stripe ? 'stripe' : 'sim';

// Which database a Stripe payment belongs to. Servers with other databases (tests, a teammate's) can share
// the Stripe account, and refundOrphans must not touch their payments. In-memory databases get a new id per run.
const site = crypto.createHash('sha256')
  .update(config.mongoUri ? config.mongoUri.replace(/\/\/[^/]*@/, '//').split('?')[0] : crypto.randomUUID())
  .digest('hex').slice(0, 12);

const round = (n) => Math.round(n * 100) / 100;
const agorot = (ils) => Math.round(ils * 100);

// The booking payment of a rental (older payments have no `kind`, so they count as bookings;
// extension and late-fee payments only exist in databases from before those features were removed).
const BOOKING = { kind: { $nin: ['extension', 'late_fee'] } };

// Step 1 (Stripe only): create a PaymentIntent that the browser confirms with the card form.
// The metadata ties it to the renter, the car and the booking; charge() checks them again before accepting it.
export async function createPaymentIntent({ amount, renterId, carId, description, metadata = {} }) {
  if (!stripe) return { mode: 'sim', amount };
  const extra = Object.fromEntries(Object.entries(metadata).map(([k, v]) => [k, String(v)]));
  const intent = await stripe.paymentIntents.create({
    amount: agorot(amount),
    currency: 'ils',
    description, // what the payment list in the Stripe dashboard shows
    // Methods come from the Stripe dashboard; none that leaves our page, since the form only takes a card.
    automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
    metadata: { renterId: String(renterId), carId: String(carId), site, ...extra },
  });
  return { mode: 'stripe', clientSecret: intent.client_secret, paymentIntentId: intent.id, amount };
}

// A card was charged in the browser but the action behind it was refused (the car got booked meanwhile,
// the request expired...). Give the money back, unless a payment record already uses that intent.
export async function releaseIntent(paymentIntentId, renterId) {
  if (!stripe || !paymentIntentId || await Payment.exists({ gatewayRef: paymentIntentId })) return;
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
  if (intent.status === 'succeeded' && intent.metadata.renterId === String(renterId)) {
    await stripe.refunds.create({ payment_intent: paymentIntentId });
  }
}

// Step 2: make sure the money was taken. With Stripe the browser already confirmed the intent;
// in the sandbox any test card number works except one ending in 0002.
async function charge({ amount, renterId, carId, card, paymentIntentId, expect = {} }) {
  if (stripe) {
    const intent = paymentIntentId && await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] });
    const valid = intent
      && intent.status === 'succeeded'
      && !intent.latest_charge?.amount_refunded // money already given back can't pay for a booking
      && intent.amount === agorot(amount)
      && intent.metadata.renterId === String(renterId)
      && intent.metadata.carId === String(carId)
      && Object.entries(expect).every(([k, v]) => intent.metadata[k] === String(v));
    if (!valid) {
      const err = new Error('ما تمّت عملية الدفع');
      err.status = 402;
      throw err;
    }
    if (await Payment.exists({ gatewayRef: intent.id })) {
      const err = new Error('هالدفعة مستخدمة لحجز ثاني');
      err.status = 409;
      throw err;
    }
    return intent.id;
  }
  const digits = String(card?.number || '').replace(/\s/g, '');
  if (digits.length < 12 || digits.endsWith('0002')) {
    const err = new Error('رفض البنك العملية');
    err.status = 402;
    throw err;
  }
  return `sim_${crypto.randomBytes(6).toString('hex')}`;
}

// Each payment is refunded at most once, in full or in part, so a refund Stripe already has is not repeated
// (the server may have stopped before saving it). The key covers two servers retrying at the same moment.
async function gatewayRefund(ref, amount) {
  if (!ref?.startsWith('pi_') || amount <= 0) return;
  if (!stripe) throw new Error('STRIPE_SECRET_KEY is missing, this payment was made through Stripe');
  const intent = await stripe.paymentIntents.retrieve(ref, { expand: ['latest_charge'] });
  if (intent.latest_charge?.amount_refunded >= agorot(amount)) return;
  await stripe.refunds.create(
    { payment_intent: ref, amount: agorot(amount) },
    { idempotencyKey: `refund_${ref}_${Math.floor(Date.now() / 300000)}` },
  );
}

// Payouts are not sent per rental: the company's share becomes a 'due' payout that the monthly
// settlement pays to its IBAN once the admin confirms the bank transfer.

export async function holdPayment({ rental, card, paymentIntentId }) {
  const ref = await charge({ amount: rental.total, renterId: rental.renter, carId: rental.car, card, paymentIntentId, expect: { kind: 'booking' } });
  return Payment.create({
    rental: rental._id, renter: rental.renter, company: rental.company,
    kind: 'booking', amount: rental.total, gatewayRef: ref, status: 'held',
  });
}

// Used when the payment succeeded but the rental could not be saved.
export async function refundPaymentRef(ref, amount) {
  await gatewayRefund(ref, amount);
}

export async function refundPayment(p) {
  if (!p || p.status !== 'held') return p;
  await gatewayRefund(p.gatewayRef, p.amount);
  Object.assign(p, { status: 'refunded', refundAmount: p.amount, refundedAt: new Date() });
  return p.save();
}

// Company receives its share minus the platform commission; the rest is refunded to the renter.
export async function settle(p, share = 1) {
  if (!p || p.status !== 'held') return p;
  const companyGross = round(p.amount * share);
  const commission = round(companyGross * rules.commissionRate);
  const refund = round(p.amount - companyGross);
  await gatewayRefund(p.gatewayRef, refund);
  const transferAmount = round(companyGross - commission);
  Object.assign(p, {
    status: refund > 0 ? 'partially_refunded' : 'transferred',
    refundAmount: refund,
    commission,
    transferAmount,
    transferredAt: new Date(), // when the share was released to the company (not yet paid out)
    refundedAt: refund > 0 ? new Date() : undefined,
    payoutStatus: transferAmount > 0 ? 'due' : undefined,
  });
  return p.save();
}

// When Stripe does not answer, the rental still changes and its payment stays 'held': finishPayments tries again.
const orLater = async (p, action) => {
  try { return await action(p); } catch (err) {
    console.error(`[payment] ${p.gatewayRef}: ${err.message} (will retry)`);
    return p;
  }
};

export async function refundFull(rentalId) {
  const p = await Payment.findOne({ rental: rentalId, status: 'held', ...BOOKING });
  return p && orLater(p, refundPayment);
}

export async function transferToCompany(rentalId, share = 1) {
  const p = await Payment.findOne({ rental: rentalId, status: 'held', ...BOOKING });
  return p && orLater(p, (x) => settle(x, share));
}

// ---- Jobs run every minute by the scheduler ----

// Payments still held although their rental is over (Stripe was down, or the server stopped in between):
// do the refund or the release again. Waits 2 minutes so it never runs beside the request itself.
export async function finishPayments(now = new Date()) {
  const held = await Payment.find({ status: 'held', updatedAt: { $lt: new Date(now - 2 * 60000) }, ...BOOKING });
  const rentals = await Rental.find({
    _id: { $in: held.map((p) => p.rental) },
    status: { $nin: ['pending', 'confirmed'] },
    updatedAt: { $lt: new Date(now - 2 * 60000) },
  }).select('status cancelFeeRate').lean();
  const byId = new Map(rentals.map((r) => [String(r._id), r]));
  let done = 0;
  for (const p of held) {
    const r = byId.get(String(p.rental));
    if (!r) continue; // eslint-disable-line no-continue
    const share = { rejected: 0, cancelled: r.cancelFeeRate || 0 }[r.status] ?? 1;
    const after = await orLater(p, (x) => (share ? settle(x, share) : refundPayment(x))); // eslint-disable-line no-await-in-loop
    if (after.status !== 'held') done += 1;
  }
  return done;
}

// Cards charged in the last 3 days with no booking behind them 10 minutes later (the renter closed the browser
// between paying and sending the request): give the money back and tell the renter.
export async function refundOrphans(now = new Date()) {
  if (!stripe) return 0;
  const since = Math.floor(now.getTime() / 1000) - 3 * 86400;
  let done = 0;
  for await (const intent of stripe.paymentIntents.list({ created: { gte: since }, limit: 100, expand: ['data.latest_charge'] })) {
    const charge = intent.latest_charge;
    if (intent.status !== 'succeeded' || intent.metadata.site !== site || intent.metadata.kind !== 'booking') continue; // eslint-disable-line no-continue
    if (charge.amount_refunded || charge.created > now.getTime() / 1000 - 600) continue; // eslint-disable-line no-continue
    if (await Payment.exists({ gatewayRef: intent.id })) continue; // eslint-disable-line no-continue
    const amount = intent.amount / 100;
    await gatewayRefund(intent.id, amount);
    await notify(intent.metadata.renterId, {
      type: 'payment', link: '/rentals', title: 'رجعنالك مبلغ الدفع',
      body: `دفعت ₪${amount} بس الطلب ما انبعت، فرجعنا المبلغ كامل لنفس البطاقة.`,
    });
    done += 1;
  }
  return done;
}

export function bookingPayment(rentalId) {
  return Payment.findOne({ rental: rentalId, ...BOOKING });
}
