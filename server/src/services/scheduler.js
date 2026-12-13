import {
  expirePendingRentals, clearExpiredLocks, markNotPickedUp, autoCompleteRentals, sendReminders,
} from './rentalActions.js';
import { finishPayments, refundOrphans } from './payment.js';
import { createMonthlySettlements } from './settlements.js';

// Time-based rules, checked every minute: unanswered requests, checkout locks, reminders,
// rentals never picked up, active rentals never closed by the company, refunds that did not go through, and last month's settlements.
export async function runJobs(now = new Date()) {
  const jobs = { expirePendingRentals, clearExpiredLocks, sendReminders, markNotPickedUp, autoCompleteRentals, finishPayments, refundOrphans, createMonthlySettlements };
  for (const [name, job] of Object.entries(jobs)) {
    await job(now).catch((err) => console.error(`[jobs] ${name}:`, err.message)); // eslint-disable-line no-await-in-loop
  }
}

let running = false;
export function startScheduler(everyMs = 60000) {
  const tick = async () => {
    if (running) return;
    running = true;
    try { await runJobs(); } finally { running = false; }
  };
  tick();
  return setInterval(tick, everyMs);
}
