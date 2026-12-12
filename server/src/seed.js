import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import User from './models/User.js';
import Car, { normalizePlate } from './models/Car.js';
import Rental from './models/Rental.js';
import Payment from './models/Payment.js';
import Review from './models/Review.js';
import { seedCompanies } from './seedCompanies.js';

// Development test accounts (password for all: Test1234!)
export const TEST_PASSWORD = 'Test1234!';

const DAY = 86400000;
const at10 = (offsetDays) => { const d = new Date(Date.now() + offsetDays * DAY); d.setHours(10, 0, 0, 0); return d; };

// Photo of each demo car by plate number. Databases seeded before the photos existed have cars with no
// photos; backfillSeedPhotos() gives those cars their photo at startup and leaves every other car alone.
const SEED_PHOTOS = {
  '6-1234-95': '/uploads/seed/ford-explorer.webp',
  '6-2234-95': '/uploads/seed/hyundai-tucson.webp',
  '6-3234-95': '/uploads/seed/toyota-corolla.webp',
  '6-4234-95': '/uploads/seed/kia-picanto.webp',
  '7-1111-95': '/uploads/seed/kia-sportage.webp',
  '7-2222-95': '/uploads/seed/skoda-octavia.webp',
  '7-3333-95': '/uploads/seed/hyundai-i10.webp',
  '8-1111-95': '/uploads/seed/kia-carnival.webp',
  '8-2222-95': '/uploads/seed/nissan-xtrail.webp',
  '6-5234-95': '/uploads/seed/toyota-rav4.webp',
};

export async function backfillSeedPhotos() {
  let n = 0;
  for (const [plate, photo] of Object.entries(SEED_PHOTOS)) {
    const r = await Car.updateOne( // eslint-disable-line no-await-in-loop
      { plateKey: normalizePlate(plate), $or: [{ photos: { $size: 0 } }, { photos: { $exists: false } }] },
      { $set: { photos: [photo] } },
    );
    n += r.modifiedCount;
  }
  return n;
}

export async function seed() {
  if (await User.exists({})) return;
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);
  const verified = { status: 'verified', emailVerified: true, phoneVerified: true, passwordHash };
  const docs = (types) => types.map((t) => ({ type: t, url: '/uploads/sample-doc.pdf' }));

  await User.create({ ...verified, role: 'admin', name: 'مدير المنصة', email: 'admin@redrive.ps', phone: '+970590000000' });

  const [najma, riyada, sahel] = await User.create([
    { ...verified, role: 'company', name: 'النجمة لتأجير السيارات', email: 'najma@redrive.ps', phone: '+970590000001', city: 'ramallah',
      documents: docs(['commercialRegister', 'companyLicense']),
      company: { address: 'شارع الإرسال، رام الله', iban: 'PS22PALS000000000400123456701', phone: '022950000', description: 'شركة تأجير سيارات مرخّصة، عندها سيارات عائلية واقتصادية وSUV.', location: { lat: 31.9073, lng: 35.2045 }, hours: [0, 1, 2, 3, 4, 5, 6].map((day) => (day === 5 ? { day, open: '10:00', close: '16:00', closed: false } : { day, open: '08:00', close: '21:00', closed: false })) } },
    { ...verified, role: 'company', name: 'الريادة للسيارات', email: 'riyada@redrive.ps', phone: '+970590000002', city: 'nablus',
      documents: docs(['commercialRegister', 'companyLicense']),
      company: { address: 'شارع فيصل، نابلس', iban: 'PS92PALS000000000400123456702', phone: '092380000', description: 'سيارات اقتصادية وحديثة بأسعار مناسبة.', location: { lat: 32.2227, lng: 35.2621 }, hours: [0, 1, 2, 3, 4, 5, 6].map((day) => (day === 5 ? { day, open: '08:00', close: '20:00', closed: true } : { day, open: '08:00', close: '20:00', closed: false })) } },
    { ...verified, role: 'company', name: 'السهل لتأجير السيارات', email: 'sahel@redrive.ps', phone: '+970590000003', city: 'hebron',
      documents: docs(['commercialRegister', 'companyLicense']),
      company: { address: 'رأس الجورة، الخليل', iban: 'PS65PALS000000000400123456703', phone: '022220000', description: 'سيارات عائلية 7 ركاب للرحلات.', location: { lat: 31.5497, lng: 35.0960 }, hours: [0, 1, 2, 3, 4, 5, 6].map((day) => (day === 5 ? { day, open: '07:00', close: '22:00', closed: false } : { day, open: '07:00', close: '22:00', closed: false })) } },
  ]);

  const [omar, layan] = await User.create([
    { ...verified, role: 'renter', name: 'عمر شجاعية', email: 'omar@redrive.ps', phone: '+970590000010', city: 'ramallah', dateOfBirth: new Date('1998-04-12'), documents: docs(['nationalId', 'drivingLicense']) },
    { ...verified, role: 'renter', name: 'ليان حمدان', email: 'layan@redrive.ps', phone: '+970590000011', city: 'ramallah', dateOfBirth: new Date('2001-09-03'), documents: docs(['nationalId', 'drivingLicense']) },
    { ...verified, status: 'pending', role: 'renter', name: 'يوسف بركات', email: 'yousef@redrive.ps', phone: '+970590000012', city: 'bethlehem', dateOfBirth: new Date('1995-01-20'), documents: docs(['nationalId', 'drivingLicense']) },
  ]);

  const base = { availableFrom: at10(-30), availableTo: at10(120), status: 'available', photos: [], documents: docs(['registration']) };
  const loc = (c) => ({ address: c.company.address, ...c.company.location });
  const cars = await Car.create([
    { ...base, company: najma._id, brand: 'Ford', model: 'Explorer', photos: ['/uploads/seed/ford-explorer.webp'], year: 2022, transmission: 'automatic', fuel: 'petrol', seats: 7, city: 'ramallah', dailyPrice: 260, plateNumber: '6-1234-95', pickupLocation: loc(najma), features: ['كاميرا خلفية', 'حساسات ركن', 'Apple CarPlay', 'بلوتوث'] },
    { ...base, company: najma._id, brand: 'Hyundai', model: 'Tucson', photos: ['/uploads/seed/hyundai-tucson.webp'], year: 2023, transmission: 'automatic', fuel: 'hybrid', seats: 5, city: 'ramallah', dailyPrice: 230, plateNumber: '6-2234-95', pickupLocation: loc(najma), features: ['بلوتوث', 'مثبّت سرعة'] },
    { ...base, company: najma._id, brand: 'Toyota', model: 'Corolla', photos: ['/uploads/seed/toyota-corolla.webp'], year: 2024, transmission: 'automatic', fuel: 'hybrid', seats: 5, city: 'ramallah', dailyPrice: 190, plateNumber: '6-3234-95', pickupLocation: loc(najma), features: ['Apple CarPlay'] },
    { ...base, company: najma._id, brand: 'Kia', model: 'Picanto', photos: ['/uploads/seed/kia-picanto.webp'], year: 2021, transmission: 'manual', fuel: 'petrol', seats: 4, city: 'ramallah', dailyPrice: 120, plateNumber: '6-4234-95', pickupLocation: loc(najma), features: [] },
    { ...base, company: riyada._id, brand: 'Kia', model: 'Sportage', photos: ['/uploads/seed/kia-sportage.webp'], year: 2023, transmission: 'automatic', fuel: 'diesel', seats: 5, city: 'nablus', dailyPrice: 220, plateNumber: '7-1111-95', pickupLocation: loc(riyada), features: ['كاميرا خلفية'] },
    { ...base, company: riyada._id, brand: 'Skoda', model: 'Octavia', photos: ['/uploads/seed/skoda-octavia.webp'], year: 2022, transmission: 'automatic', fuel: 'petrol', seats: 5, city: 'nablus', dailyPrice: 170, plateNumber: '7-2222-95', pickupLocation: loc(riyada), features: ['بلوتوث'] },
    { ...base, company: riyada._id, brand: 'Hyundai', model: 'i10', photos: ['/uploads/seed/hyundai-i10.webp'], year: 2020, transmission: 'manual', fuel: 'petrol', seats: 4, city: 'nablus', dailyPrice: 110, plateNumber: '7-3333-95', pickupLocation: loc(riyada), features: [] },
    { ...base, company: sahel._id, brand: 'Kia', model: 'Carnival', photos: ['/uploads/seed/kia-carnival.webp'], year: 2022, transmission: 'automatic', fuel: 'diesel', seats: 7, city: 'hebron', dailyPrice: 260, plateNumber: '8-1111-95', pickupLocation: loc(sahel), features: ['مكيّف للصف الخلفي', 'كاميرا خلفية'] },
    { ...base, company: sahel._id, brand: 'Nissan', model: 'X-Trail', photos: ['/uploads/seed/nissan-xtrail.webp'], year: 2021, transmission: 'automatic', fuel: 'petrol', seats: 7, city: 'hebron', dailyPrice: 240, plateNumber: '8-2222-95', pickupLocation: loc(sahel), features: ['حساسات ركن'] },
    { ...base, status: 'pending', company: najma._id, brand: 'Toyota', model: 'RAV4', photos: ['/uploads/seed/toyota-rav4.webp'], year: 2024, transmission: 'automatic', fuel: 'hybrid', seats: 5, city: 'ramallah', dailyPrice: 280, aiSuggestedPrice: 270, plateNumber: '6-5234-95', pickupLocation: loc(najma), features: [] },
  ]);
  const [explorer, tucson, corolla, , sportage, octavia] = cars;

  let codeSeq = 4381;
  const mk = async (data, payStatus) => {
    const days = Math.max(1, Math.ceil((data.endDate - data.startDate) / DAY)); // every started 24h is a day
    const r = await Rental.create({
      code: `RD-26-${String(codeSeq++).padStart(6, '0')}`,
      days, dailyPrice: data.car.dailyPrice, total: days * data.car.dailyPrice,
      company: data.car.company, ...data, car: data.car._id,
    });
    const commission = Math.round(r.total * 0.1);
    await Payment.create({
      rental: r._id, renter: r.renter, company: r.company, amount: r.total, gatewayRef: 'sim_seed', status: payStatus,
      ...(payStatus === 'transferred' && { commission, transferAmount: r.total - commission, transferredAt: r.startDate, payoutStatus: 'due' }),
    });
    return r;
  };

  await mk({ renter: omar._id, car: explorer, startDate: at10(8), endDate: at10(11), status: 'pending', respondBy: new Date(Date.now() + 2 * 3600000) }, 'held');
  await mk({ renter: layan._id, car: tucson, startDate: at10(0), endDate: at10(2), status: 'confirmed', acceptedAt: new Date(Date.now() - 2 * DAY) }, 'held');
  const done = await mk({ renter: layan._id, car: corolla, startDate: at10(-12), endDate: at10(-9), status: 'completed', acceptedAt: at10(-14), pickupConfirmedAt: at10(-12), returnConfirmedAt: at10(-9), renterReviewed: true, companyReviewed: true }, 'transferred');
  await mk({ renter: omar._id, car: explorer, startDate: at10(-25), endDate: at10(-21), status: 'completed', acceptedAt: at10(-27), pickupConfirmedAt: at10(-25), returnConfirmedAt: at10(-21) }, 'transferred');
  // In progress now: Omar has the Sportage until the day after tomorrow,
  // and Layan's Octavia was due back 3 hours ago (the company confirms the return; after 24h it completes on its own).
  await mk({ renter: omar._id, car: sportage, startDate: at10(-1), endDate: at10(2), status: 'active', acceptedAt: at10(-2), pickupConfirmedAt: at10(-1), termsAcceptedAt: at10(-2), termsVersion: '2026-11' }, 'transferred');
  const overdueEnd = new Date(Date.now() - 3 * 3600000);
  await mk({ renter: layan._id, car: octavia, startDate: new Date(overdueEnd.getTime() - 2 * DAY), endDate: overdueEnd, status: 'active', acceptedAt: new Date(overdueEnd.getTime() - 3 * DAY), pickupConfirmedAt: new Date(overdueEnd.getTime() - 2 * DAY), termsAcceptedAt: new Date(overdueEnd.getTime() - 3 * DAY), termsVersion: '2026-11' }, 'transferred');

  await Review.create([
    { rental: done._id, author: layan._id, targetType: 'company', targetUser: najma._id, stars: 5 },
    { rental: done._id, author: layan._id, targetType: 'car', car: corolla._id, stars: 5, comment: 'سيارة نظيفة وموفّرة، وكانت جاهزة قبل الموعد.' },
    { rental: done._id, author: najma._id, targetType: 'renter', targetUser: layan._id, stars: 5, comment: 'زبونة ملتزمة، والسيارة رجعت نظيفة.' },
  ]);
  await User.updateOne({ _id: najma._id }, { ratingAvg: 5, ratingCount: 1 });
  await User.updateOne({ _id: layan._id }, { ratingAvg: 5, ratingCount: 1 });
  await Car.updateOne({ _id: corolla._id }, { ratingAvg: 5, ratingCount: 1 });
  console.log(`[seed] Test data created (password for all accounts: ${TEST_PASSWORD})`);
}

// `npm run seed` against MONGO_URI: the test data on an empty database, then the demo companies that are missing.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { config } = await import('./config.js');
  await mongoose.connect(config.mongoUri);
  await seed();
  await seedCompanies(TEST_PASSWORD);
  await mongoose.disconnect();
}
