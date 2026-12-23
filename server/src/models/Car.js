import mongoose from 'mongoose';

// "6-1234-95", "6 1234 95" and "6123495" are the same plate.
export const normalizePlate = (plate) => String(plate || '').toUpperCase().replace(/[^0-9A-Z؀-ۿ]/g, '');

export const FUEL_POLICIES = ['full_to_full', 'same_level'];
export const SMOKING_POLICIES = ['not_allowed', 'allowed'];

const carSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  brand: { type: String, required: true },
  model: { type: String, required: true },
  year: { type: Number, required: true },
  transmission: { type: String, enum: ['automatic', 'manual'], required: true },
  fuel: { type: String, enum: ['petrol', 'diesel', 'hybrid', 'electric'], required: true },
  seats: { type: Number, required: true },
  city: { type: String, required: true },
  pickupLocation: {
    address: String,
    lat: Number,
    lng: Number,
  },
  // GeoJSON copy of the pick-up point for the "near me" search; kept in step by the hook below.
  geo: {
    type: { type: String, enum: ['Point'] },
    coordinates: { type: [Number], default: undefined },
  },
  dailyPrice: { type: Number, required: true, min: 1 },
  aiSuggestedPrice: Number,
  availableFrom: { type: Date, required: true },
  availableTo: { type: Date, required: true },
  blockedDates: [Date], // days closed by the company (maintenance, private use)
  features: [String],
  // Optional company rules for this car (SR-10.3).
  additionalPolicies: {
    fuel: { type: String, enum: [...FUEL_POLICIES, null] },
    smoking: { type: String, enum: [...SMOKING_POLICIES, null] },
    notes: { type: String, maxlength: 300 },
  },
  photos: [String],
  plateNumber: { type: String, required: true },
  // Normalized plate of a car that is not deleted; unique, so one plate is one listed car.
  plateKey: String,
  documents: [{ type: { type: String }, url: String, _id: false }],
  status: { type: String, enum: ['pending', 'available', 'rejected', 'deleted'], default: 'pending' },
  // Checkout holds: the period a renter is paying for is held for them for 30 minutes (SR-11.7).
  // Other periods of the car stay open to other renters; each renter holds one lock at a time (SR-11.8).
  locks: [{
    renter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  }],
  rejectionReason: String,
  ratingAvg: { type: Number, default: 0 },
  ratingCount: { type: Number, default: 0 },
}, { timestamps: true });

carSchema.index({ geo: '2dsphere' }, { sparse: true });
carSchema.index({ plateKey: 1 }, { unique: true, partialFilterExpression: { plateKey: { $exists: true } } });

const geoOf = (p) => (Number.isFinite(p?.lat) && Number.isFinite(p?.lng) ? { type: 'Point', coordinates: [p.lng, p.lat] } : undefined);

carSchema.pre('validate', function syncDerived() {
  this.plateKey = this.status === 'deleted' ? undefined : normalizePlate(this.plateNumber) || undefined;
  this.geo = geoOf(this.pickupLocation);
});

// Fills plateKey and geo on cars saved before these fields existed. Run before syncIndexes.
carSchema.statics.backfillDerived = async function backfillDerived() {
  const cars = await this.find({ $or: [{ plateKey: { $exists: false }, status: { $ne: 'deleted' } }, { geo: { $exists: false }, 'pickupLocation.lat': { $type: 'number' } }] })
    .select('plateNumber status pickupLocation').lean();
  for (const c of cars) {
    const set = {};
    if (c.status !== 'deleted' && normalizePlate(c.plateNumber)) set.plateKey = normalizePlate(c.plateNumber);
    if (geoOf(c.pickupLocation)) set.geo = geoOf(c.pickupLocation);
    if (Object.keys(set).length) await this.updateOne({ _id: c._id }, { $set: set }); // eslint-disable-line no-await-in-loop
  }
  return cars.length;
};

export default mongoose.model('Car', carSchema);
