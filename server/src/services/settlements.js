import Payment from '../models/Payment.js';
import Settlement from '../models/Settlement.js';
import { zoned, TIMEZONE } from './hours.js';
import { notify } from './notify.js';

const round = (n) => Math.round(n * 100) / 100;

// "YYYY-MM" of a moment in Palestine time, and the start of that month.
export function periodOf(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit' })
    .formatToParts(new Date(date)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}`;
}
export const monthStart = (date) => { const [y, m] = periodOf(date).split('-').map(Number); return zoned(y, m - 1, 1); };

// Groups every due payout released before this month into one settlement per company and month.
// Safe to run often: payments already in a settlement are skipped.
export async function createMonthlySettlements(now = new Date()) {
  const before = monthStart(now);
  const due = await Payment.find({ payoutStatus: 'due', settlement: null, transferredAt: { $lt: before }, transferAmount: { $gt: 0 } })
    .select('company transferAmount commission transferredAt').lean();
  const groups = new Map();
  for (const p of due) {
    const key = `${p.company}|${periodOf(p.transferredAt)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  let created = 0;
  for (const [key, list] of groups) {
    const [company, period] = key.split('|');
    const amount = round(list.reduce((s, p) => s + p.transferAmount, 0));
    const commission = round(list.reduce((s, p) => s + (p.commission || 0), 0));
    // A month's open settlement collects its payments; a month already paid gets a new settlement.
    const s = await Settlement.findOneAndUpdate( // eslint-disable-line no-await-in-loop
      { company, period, status: 'pending' },
      { $inc: { amount, commission, count: list.length } },
      { upsert: true, returnDocument: 'after' },
    );
    s.amount = round(s.amount); s.commission = round(s.commission);
    await s.save(); // eslint-disable-line no-await-in-loop
    await Payment.updateMany({ _id: { $in: list.map((p) => p._id) } }, { settlement: s._id }); // eslint-disable-line no-await-in-loop
    created += 1;
  }
  return created;
}

// Admin confirms the bank transfer of a settlement; its payments become paid and the company is told.
export async function markSettlementPaid(settlement, { reference, admin, iban }) {
  Object.assign(settlement, { status: 'paid', reference, paidAt: new Date(), paidBy: admin, iban });
  await settlement.save();
  await Payment.updateMany({ settlement: settlement._id }, { payoutStatus: 'paid' });
  await notify(settlement.company, {
    type: 'payment', link: '/company/finance',
    title: `تحوّلت مستحقات ${settlement.period}`,
    body: `₪${Number.isInteger(settlement.amount) ? settlement.amount : settlement.amount.toFixed(2)} انحوّلوا لحسابك${iban ? ` (${iban})` : ''}. رقم المرجع: ${reference}.`,
  });
  return settlement;
}
