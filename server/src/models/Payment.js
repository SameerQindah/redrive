import mongoose from 'mongoose';

// The payment of a rental: the full amount, held by the platform until it is due to the company or refunded
// (SR-12.1, SR-12.2). There are no extensions or late fees (business rules), so one payment per rental.
const paymentSchema = new mongoose.Schema({
  rental: { type: mongoose.Schema.Types.ObjectId, ref: 'Rental', required: true, index: true },
  renter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  amount: { type: Number, required: true },
  status: { type: String, enum: ['held', 'transferred', 'refunded', 'partially_refunded'], default: 'held' },
  gatewayRef: String,
  refundAmount: { type: Number, default: 0 },
  commission: { type: Number, default: 0 },
  transferAmount: { type: Number, default: 0 },
  transferredAt: Date,
  refundedAt: Date,
  payoutStatus: { type: String, enum: ['due', 'paid'] },
  settlement: { type: mongoose.Schema.Types.ObjectId, ref: 'Settlement' },
}, { timestamps: true });

export default mongoose.model('Payment', paymentSchema);
