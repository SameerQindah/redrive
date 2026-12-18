import mongoose from 'mongoose';

// One live code per user and channel. `sends` keeps the times codes were sent in the last hour,
// so resends can be limited; the record is purged an hour after the last send. For a change of email or
// phone (new_email, new_phone) `target` is the new address the code was sent to.
const verificationCodeSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  channel: { type: String, enum: ['phone', 'email', 'reset', 'new_email', 'new_phone'], required: true },
  codeHash: String,
  byTwilio: Boolean, // Twilio Verify holds the code, so there is no codeHash
  target: String,
  expiresAt: Date,
  attempts: { type: Number, default: 0 }, // wrong tries on the live code; it is cancelled at rules.maxCodeAttempts
  sends: [Date],
  purgeAt: { type: Date, required: true },
});

verificationCodeSchema.index({ user: 1, channel: 1 }, { unique: true });
verificationCodeSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('VerificationCode', verificationCodeSchema);
