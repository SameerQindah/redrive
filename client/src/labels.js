export const CITIES = {
  ramallah: 'رام الله والبيرة', nablus: 'نابلس', hebron: 'الخليل', bethlehem: 'بيت لحم', jenin: 'جنين',
  tulkarm: 'طولكرم', qalqilya: 'قلقيلية', jericho: 'أريحا', salfit: 'سلفيت', tubas: 'طوباس',
};
// City centres, where the map searches when a city is picked (SR-09).
export const CITY_CENTERS = {
  ramallah: { lat: 31.9038, lng: 35.2034 }, nablus: { lat: 32.2211, lng: 35.2544 }, hebron: { lat: 31.5326, lng: 35.0998 },
  bethlehem: { lat: 31.7054, lng: 35.2024 }, jenin: { lat: 32.4597, lng: 35.3009 }, tulkarm: { lat: 32.3104, lng: 35.0286 },
  qalqilya: { lat: 32.1896, lng: 34.9706 }, jericho: { lat: 31.8667, lng: 35.4500 }, salfit: { lat: 32.0833, lng: 35.1806 },
  tubas: { lat: 32.3209, lng: 35.3699 },
};
export const FUEL = { petrol: 'بنزين', diesel: 'ديزل', hybrid: 'هايبرد', electric: 'كهربائية' };
export const TRANSMISSION = { automatic: 'أوتوماتيك', manual: 'عادي' };
// Brands common on the Palestinian market (SR-17.1). A company picks "أخرى" to type any other brand.
export const BRANDS = [
  'Toyota', 'Hyundai', 'Kia', 'Volkswagen', 'Skoda', 'Seat', 'Ford', 'Nissan', 'Mitsubishi', 'Mazda', 'Honda', 'Suzuki',
  'Chevrolet', 'Peugeot', 'Renault', 'Citroen', 'Opel', 'Fiat', 'Subaru', 'Isuzu', 'Jeep', 'Dacia',
  'Chery', 'Geely', 'MG', 'BYD', 'Mercedes', 'BMW', 'Audi', 'Lexus', 'Volvo', 'Land Rover', 'Tesla',
];
export const OTHER_BRAND = '__other';
// A typed brand that matches a listed one (any case) is stored as the listed spelling.
export const canonicalBrand = (b) => {
  const t = String(b || '').trim().replace(/\s+/g, ' ');
  return BRANDS.find((x) => x.toLowerCase() === t.toLowerCase()) || t;
};
export const FEATURES = ['كاميرا خلفية', 'حساسات ركن', 'Apple CarPlay', 'بلوتوث', 'مثبّت سرعة', 'مكيّف للصف الخلفي', 'فتحة سقف', 'مقاعد جلد'];

export const RENTAL_STATUS = {
  pending: { label: 'قيد الانتظار', tone: 'amber' },
  confirmed: { label: 'مؤكد', tone: 'blue' },
  active: { label: 'جاري', tone: 'green' },
  completed: { label: 'مكتمل', tone: '' },
  rejected: { label: 'مرفوض', tone: 'red' },
  cancelled: { label: 'ملغي', tone: 'red' },
  not_picked_up: { label: 'ما انستلم', tone: 'red' },
};
export const CAR_STATUS = {
  pending: { label: 'بانتظار اعتماد الإدارة', tone: 'amber' },
  available: { label: 'معروضة', tone: 'green' },
  rejected: { label: 'مرفوضة', tone: 'red' },
};
export const USER_STATUS = {
  unverified: { label: 'غير مكتمل', tone: '' },
  pending: { label: 'قيد المراجعة', tone: 'amber' },
  verified: { label: 'موثّق', tone: 'green' },
  rejected: { label: 'مرفوض', tone: 'red' },
  blocked: { label: 'محظور', tone: 'red' },
  deleted: { label: 'محذوف', tone: 'red' },
};
export const ROLE = { renter: 'مستأجر', company: 'شركة تأجير', admin: 'أدمن' };
// Optional per-car company rules (SR-10.3).
export const FUEL_POLICY = { full_to_full: 'استلمها فل ورجّعها فل', same_level: 'رجّعها بنفس مستوى الوقود' };
export const SMOKING_POLICY = { not_allowed: 'ممنوع التدخين', allowed: 'التدخين مسموح' };

export const DOC_LABEL = {
  nationalId: 'الهوية', drivingLicense: 'رخصة السواقة', commercialRegister: 'السجل التجاري',
  companyLicense: 'رخصة مزاولة المهنة', registration: 'رخصة المركبة', insurance: 'التأمين الشامل',
};

// Whole amounts without decimals; fees and payouts with agorot show them (₪2,780.10), so what is shown is what is paid.
export const money = (n) => {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return `₪${v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2 })}`;
};
export const carName = (c) => (c ? `${c.brand} ${c.model} ${c.year || ''}`.trim() : '');
export const fmtDate = (d) => new Date(d).toLocaleDateString('ar-JO-u-nu-latn', { weekday: 'short', day: 'numeric', month: 'long' });
export const fmtDateTime = (d) => `${fmtDate(d)} · ${new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
export const daysWord = (n) => (n === 1 ? 'يوم' : n === 2 ? 'يومين' : `${n} أيام`);
export const timeLeft = (d) => {
  const ms = new Date(d) - Date.now();
  if (ms <= 0) return 'انتهى الوقت';
  const h = Math.floor(ms / 3600000); const m = Math.floor((ms % 3600000) / 60000);
  return h ? `باقي ${h} ساعة و${m} دقيقة` : `باقي ${m} دقيقة`;
};
export const isoDay = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

// Short class label for a car card, from seats and daily price.
export const carCategory = (c) => {
  if (c.seats >= 7) return 'عائلية 7 ركاب';
  if (c.dailyPrice <= 140) return 'اقتصادية';
  if (c.dailyPrice >= 240) return 'فاخرة';
  return 'مريحة';
};

// Booking times: every started 24h counts as a day (same rule as the API).
export const countDays = (start, end) => Math.max(1, Math.ceil((new Date(end) - new Date(start)) / 86400000));
export const fmtTime = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
// Pick-up and return hours offered in the booking forms.
export const HOURS = Array.from({ length: 16 }, (_, i) => `${String(i + 7).padStart(2, '0')}:00`);
// "YYYY-MM-DDTHH:mm" in local time, for datetime-local inputs and booking links.
export const localStamp = (d) => {
  const x = new Date(d);
  return `${isoDay(x)}T${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
};
// Booking links carry "YYYY-MM-DDTHH:mm"; older links carry only the day (10:00 then).
// Age in whole years from a date of birth (null when unknown).
export const ageOf = (dob) => {
  if (!dob) return null;
  const b = new Date(dob); const n = new Date();
  return n.getFullYear() - b.getFullYear() - (n < new Date(n.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0);
};
export const parseStamp = (v) => (v ? new Date(v.includes('T') ? v : `${v}T10:00:00`) : null);

// Branch opening hours (day 0 = Sunday). Companies without saved hours are open 08:00–20:00 daily, like the API.
export const DAY_NAMES = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5]; // Saturday first, as the calendar
export const DEFAULT_HOURS = Array.from({ length: 7 }, (_, day) => ({ day, open: '08:00', close: '20:00', closed: false }));
export const companyHours = (company) => {
  const list = company?.company?.hours;
  return Array.isArray(list) && list.length === 7 ? list : DEFAULT_HOURS;
};
// Hourly pick-up/return slots on a day ("YYYY-MM-DD"): every full hour from opening time up to (not including) closing,
// the same rule the API checks.
export const slotsForDay = (company, day) => {
  if (!day) return HOURS;
  const h = companyHours(company).find((x) => x.day === new Date(`${day}T12:00:00`).getDay());
  if (!h || h.closed) return [];
  return Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`).filter((t) => t >= h.open && t < h.close);
};
export const dayName = (day) => DAY_NAMES[new Date(`${day}T12:00:00`).getDay()];

// First letter for avatars, skipping the Arabic article ("الريادة" -> "ر").
export const initial = (name = '') => (name.replace(/^ال(?=\S{2})/, '')[0] || name[0] || '');
// "15 دقيقة", "10 دقائق", "دقيقتين"
export const minutesWord = (n) => (n === 1 ? 'دقيقة' : n === 2 ? 'دقيقتين' : n >= 3 && n <= 10 ? `${n} دقائق` : `${n} دقيقة`);

// Reports (SR-30)
export const REPORT_STATUS = {
  pending: { label: 'بانتظار المراجعة', tone: 'amber' },
  under_review: { label: 'قيد المراجعة', tone: 'blue' },
  resolved: { label: 'انحلّ', tone: 'green' },
};
export const REPORT_TYPE = { general: 'مشكلة عامة', car: 'مشكلة بإعلان سيارة', account: 'بلاغ عن حساب' };
export const reportTarget = (r) => (r.car ? `${r.car.brand} ${r.car.model} ${r.car.year}` : r.targetUser ? r.targetUser.name : '');

// Renter date of birth, same rule and messages as the API (server/src/services/age.js).
export const todayStamp = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Hebron' }); // YYYY-MM-DD
export const latestBirthDate = (minAge = 18) => { const t = todayStamp(); return `${Number(t.slice(0, 4)) - minAge}${t.slice(4)}`; };
export const birthDateError = (v, minAge = 18) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) return 'اكتب تاريخ ميلادك';
  if (v > todayStamp()) return 'تاريخ الميلاد ما بيصير يكون بالمستقبل';
  if (v > latestBirthDate(minAge)) return `لازم يكون عمرك ${minAge} سنة أو أكثر عشان تسجّل كمستأجر`;
  return null;
};
