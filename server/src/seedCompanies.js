import bcrypt from 'bcryptjs';
import User from './models/User.js';
import Car from './models/Car.js';

// More demo rental companies, spread over the neighbourhoods of each city so their pins are apart on the map,
// each with three of the cars common in Palestine. The companies are made up; password and photos as in seed.js.
// seedCompanies() adds only the companies that are not there yet, so it can run again on a database in use.

const DAY = 86400000;

// Each model: brand, model, gearbox, fuel, seats, features. The photo is /uploads/seed/<key>.webp.
const CARS = {
  'hyundai-accent': ['Hyundai', 'Accent', 'automatic', 'petrol', 5, ['بلوتوث']],
  'hyundai-i10': ['Hyundai', 'i10', 'manual', 'petrol', 4, []],
  'hyundai-i20': ['Hyundai', 'i20', 'automatic', 'petrol', 5, ['بلوتوث', 'كاميرا خلفية']],
  'hyundai-elantra': ['Hyundai', 'Elantra', 'automatic', 'petrol', 5, ['كاميرا خلفية', 'Apple CarPlay']],
  'hyundai-ioniq': ['Hyundai', 'Ioniq', 'automatic', 'hybrid', 5, ['Apple CarPlay', 'مثبّت سرعة']],
  'hyundai-tucson': ['Hyundai', 'Tucson', 'automatic', 'hybrid', 5, ['كاميرا خلفية', 'حساسات ركن', 'Apple CarPlay']],
  'kia-picanto': ['Kia', 'Picanto', 'automatic', 'petrol', 4, ['بلوتوث']],
  'kia-cerato': ['Kia', 'Cerato', 'automatic', 'petrol', 5, ['كاميرا خلفية', 'بلوتوث']],
  'kia-niro': ['Kia', 'Niro', 'automatic', 'electric', 5, ['Apple CarPlay', 'كاميرا خلفية']],
  'kia-sportage': ['Kia', 'Sportage', 'automatic', 'diesel', 5, ['كاميرا خلفية', 'حساسات ركن']],
  'kia-sorento': ['Kia', 'Sorento', 'automatic', 'diesel', 7, ['مكيّف للصف الخلفي', 'كاميرا خلفية']],
  'kia-carnival': ['Kia', 'Carnival', 'automatic', 'diesel', 7, ['مكيّف للصف الخلفي', 'كاميرا خلفية']],
  'skoda-octavia': ['Skoda', 'Octavia', 'automatic', 'petrol', 5, ['بلوتوث', 'مثبّت سرعة']],
  'skoda-fabia': ['Skoda', 'Fabia', 'manual', 'petrol', 5, ['بلوتوث']],
  'seat-leon': ['Seat', 'Leon', 'automatic', 'petrol', 5, ['Apple CarPlay', 'حساسات ركن']],
  'volkswagen-golf': ['Volkswagen', 'Golf', 'automatic', 'petrol', 5, ['Apple CarPlay', 'حساسات ركن']],
  'volkswagen-caddy': ['Volkswagen', 'Caddy', 'manual', 'diesel', 5, ['حساسات ركن']],
  'volkswagen-tiguan': ['Volkswagen', 'Tiguan', 'automatic', 'diesel', 5, ['كاميرا خلفية', 'فتحة سقف']],
  'ford-focus': ['Ford', 'Focus', 'automatic', 'petrol', 5, ['بلوتوث', 'حساسات ركن']],
  'renault-clio': ['Renault', 'Clio', 'manual', 'petrol', 5, ['بلوتوث']],
  'peugeot-208': ['Peugeot', '208', 'automatic', 'petrol', 5, ['Apple CarPlay']],
  'opel-corsa': ['Opel', 'Corsa', 'manual', 'petrol', 5, ['بلوتوث']],
  'citroen-berlingo': ['Citroen', 'Berlingo', 'manual', 'diesel', 5, ['حساسات ركن']],
  'toyota-corolla': ['Toyota', 'Corolla', 'automatic', 'hybrid', 5, ['Apple CarPlay', 'كاميرا خلفية']],
  'toyota-yaris': ['Toyota', 'Yaris', 'automatic', 'hybrid', 5, ['بلوتوث']],
  'toyota-rav4': ['Toyota', 'RAV4', 'automatic', 'hybrid', 5, ['كاميرا خلفية', 'مثبّت سرعة']],
  'mitsubishi-outlander': ['Mitsubishi', 'Outlander', 'automatic', 'petrol', 7, ['كاميرا خلفية', 'مكيّف للصف الخلفي']],
  'nissan-xtrail': ['Nissan', 'X-Trail', 'automatic', 'petrol', 7, ['حساسات ركن']],
  'mercedes-c-class': ['Mercedes', 'C-Class', 'automatic', 'petrol', 5, ['مقاعد جلد', 'فتحة سقف', 'Apple CarPlay']],
};

// [email name, company, city, address, lat, lng, description, [[car, year, price a day], ...]]
const COMPANIES = [
  ['zaytoun', 'الزيتونة لتأجير السيارات', 'ramallah', 'حي الطيرة، رام الله', 31.9200, 35.1786, 'سيارات حديثة ومريحة للشغل والسفر.', [['volkswagen-golf', 2021, 190], ['hyundai-ioniq', 2020, 170], ['mercedes-c-class', 2022, 450]]],
  ['masyoun', 'المصيون درايف', 'ramallah', 'حي المصيون، رام الله', 31.8936, 35.2046, 'سيارات عائلية واقتصادية قريبة من وسط البلد.', [['skoda-octavia', 2023, 185], ['kia-niro', 2023, 230], ['hyundai-accent', 2019, 130]]],
  ['barq', 'البرق لتأجير السيارات', 'ramallah', 'الشارع الرئيسي، بيتونيا', 31.8860, 35.1704, 'أسعار مناسبة وتسليم سريع.', [['seat-leon', 2022, 180], ['kia-cerato', 2023, 165], ['volkswagen-caddy', 2021, 170]]],

  ['jabal', 'جبل النار لتأجير السيارات', 'nablus', 'شارع رفيديا، نابلس', 32.2234, 35.2338, 'سيارات للطلاب والعائلات قريب من الجامعة.', [['hyundai-elantra', 2021, 175], ['volkswagen-tiguan', 2021, 260], ['renault-clio', 2021, 130]]],
  ['yasmin', 'الياسمين للسيارات', 'nablus', 'شارع عصيرة، نابلس', 32.2377, 35.2435, 'سيارات نظيفة ومفحوصة قبل كل تأجير.', [['toyota-yaris', 2022, 150], ['seat-leon', 2021, 175], ['kia-sorento', 2024, 310]]],
  ['quds-rd', 'طريق الشرق لتأجير السيارات', 'nablus', 'شارع القدس، نابلس', 32.2061, 35.2838, 'سيارات اقتصادية وعملية للشغل.', [['hyundai-accent', 2020, 125], ['citroen-berlingo', 2022, 165], ['ford-focus', 2019, 145]]],

  ['ainsara', 'خليل الرحمن لتأجير السيارات', 'hebron', 'شارع عين سارة، الخليل', 31.5385, 35.0991, 'سيارات SUV وعائلية بمواصفات كاملة.', [['hyundai-tucson', 2022, 225], ['skoda-octavia', 2021, 165], ['mitsubishi-outlander', 2022, 270]]],
  ['karma', 'الكرمة للسيارات', 'hebron', 'الحاووز الثاني، الخليل', 31.5136, 35.0781, 'سيارات صغيرة وموفّرة بالبنزين.', [['kia-picanto', 2022, 120], ['hyundai-i20', 2025, 160], ['volkswagen-caddy', 2022, 175]]],

  ['karmoul', 'الكرمول لتأجير السيارات', 'tulkarm', 'وسط البلد، طولكرم', 32.3111, 35.0276, 'خيارات متنوعة لكل المشاوير.', [['kia-sportage', 2023, 215], ['skoda-fabia', 2022, 130], ['toyota-corolla', 2023, 185]]],
  ['shuwaika', 'ربيع الشمال للسيارات', 'tulkarm', 'ضاحية شويكة، طولكرم', 32.3358, 35.0358, 'سيارات اقتصادية بأسعار مناسبة.', [['hyundai-accent', 2021, 135], ['opel-corsa', 2021, 125], ['hyundai-tucson', 2021, 215]]],
  ['irtah', 'البوابة لتأجير السيارات', 'tulkarm', 'ضاحية ارتاح، طولكرم', 32.3001, 35.0214, 'سيارات عائلية وعملية.', [['citroen-berlingo', 2021, 155], ['seat-leon', 2023, 185], ['kia-picanto', 2021, 110]]],

  ['marj', 'مرج ابن عامر لتأجير السيارات', 'jenin', 'شارع حيفا، جنين', 32.4621, 35.2976, 'أكبر تشكيلة سيارات لمشاوير الشمال.', [['kia-sportage', 2022, 205], ['hyundai-elantra', 2022, 180], ['kia-carnival', 2021, 250]]],
  ['jabriyat', 'السنابل للسيارات', 'jenin', 'حي الجابريات، جنين', 32.4529, 35.2864, 'سيارات موفّرة وحديثة.', [['toyota-corolla', 2022, 175], ['peugeot-208', 2021, 140], ['skoda-octavia', 2020, 155]]],
  ['burqin', 'وادي برقين لتأجير السيارات', 'jenin', 'وادي برقين، جنين', 32.4685, 35.2801, 'أسعار مناسبة للتأجير الطويل.', [['hyundai-i10', 2021, 105], ['volkswagen-golf', 2020, 175], ['nissan-xtrail', 2020, 215]]],

  ['mahd', 'المهد لتأجير السيارات', 'bethlehem', 'وسط البلد، بيت لحم', 31.7071, 35.2066, 'سيارات للزوار والعائلات.', [['toyota-rav4', 2024, 280], ['hyundai-accent', 2020, 130], ['kia-carnival', 2022, 265]]],
  ['beitjala', 'الكروم للسيارات', 'bethlehem', 'بيت جالا، بيت لحم', 31.7155, 35.1874, 'سيارات أوتوماتيك ومريحة.', [['kia-cerato', 2022, 160], ['volkswagen-tiguan', 2022, 265], ['peugeot-208', 2022, 145]]],
  ['sahour', 'حقل الرعاة لتأجير السيارات', 'bethlehem', 'بيت ساحور، بيت لحم', 31.7021, 35.2297, 'سيارات صغيرة وعائلية.', [['skoda-fabia', 2023, 135], ['hyundai-ioniq', 2019, 160], ['ford-focus', 2020, 150]]],
];

const PLATE_CITY = { ramallah: 6, nablus: 7, hebron: 8, tulkarm: 5, jenin: 4, bethlehem: 9 };

// A demo Palestinian IBAN with correct check digits.
function demoIban(n) {
  const bban = `PALS${String(400123456710 + n).padStart(21, '0')}`;
  const digits = `${bban}PS00`.replace(/[A-Z]/g, (c) => c.charCodeAt(0) - 55);
  return `PS${String(98n - (BigInt(digits) % 97n)).padStart(2, '0')}${bban}`;
}

export async function seedCompanies(password) {
  const passwordHash = await bcrypt.hash(password, 10);
  const start = new Date(Date.now() - 30 * DAY); start.setHours(10, 0, 0, 0);
  let added = 0;
  for (const [i, [slug, name, city, address, lat, lng, description, list]] of COMPANIES.entries()) {
    const email = `${slug}@redrive.ps`;
    if (await User.exists({ email })) continue; // eslint-disable-line no-await-in-loop
    const doc = (type) => ({ type, url: '/uploads/sample-doc.pdf' });
    const company = await User.create({ // eslint-disable-line no-await-in-loop
      role: 'company', status: 'verified', emailVerified: true, phoneVerified: true, passwordHash,
      name, email, city, phone: `+9705900001${String(i + 1).padStart(2, '0')}`,
      documents: [doc('commercialRegister'), doc('companyLicense')],
      company: {
        address, description, iban: demoIban(i), phone: '022950000', location: { lat, lng },
        hours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '08:00', close: '20:00', closed: day === 5 && i % 2 === 1 })),
      },
    });
    await Car.create(list.map(([key, year, dailyPrice], c) => { // eslint-disable-line no-await-in-loop
      const [brand, model, transmission, fuel, seats, features] = CARS[key];
      return {
        company: company._id, brand, model, year, transmission, fuel, seats, city, dailyPrice, features,
        photos: [`/uploads/seed/${key}.webp`], plateNumber: `${PLATE_CITY[city]}-${2101 + i * 10 + c}-96`,
        pickupLocation: { address, lat, lng }, documents: [doc('registration')],
        availableFrom: start, availableTo: new Date(start.getTime() + 180 * DAY), status: 'available',
      };
    }));
    added += 1;
  }
  if (added) console.log(`[seed] Added ${added} demo companies with their cars`);
  return added;
}
