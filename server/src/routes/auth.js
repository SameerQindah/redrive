import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import User from '../models/User.js';
import VerificationCode from '../models/VerificationCode.js';
import { auth, signToken } from '../middleware/auth.js';
import { upload, uploadPrivate, fileUrl } from '../middleware/upload.js';
import { privateRef } from '../services/files.js';
import { ibanError, normalizeIban } from '../services/iban.js';
import { wrap, httpError } from '../middleware/error.js';
import { sendEmail, sendSms, notifyAdmins } from '../services/notify.js';
import { startPhoneCheck, phoneCodeIsRight } from '../services/phoneVerify.js';
import { config, rules } from '../config.js';
import { parseHours } from '../services/hours.js';
import { birthDateError } from '../services/age.js';

const router = Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+97[02]5\d{8}$/;

const HOUR = 3600000;
const codeMinutes = (channel) => (channel === 'reset' ? rules.resetMinutes : rules.otpMinutes);

// Sends a new code on a channel. Resends wait resendCooldownSeconds and stop after maxCodesPerHour
// (SMS credit and brute force); `limit: false` is for the first code of a step, sent by the system.
async function issueCode(user, channel, { limit = true, to } = {}) {
  const now = Date.now();
  const vc = await VerificationCode.findOne({ user: user._id, channel });
  const recent = (vc?.sends || []).filter((t) => now - t < HOUR);
  if (limit && recent.length) {
    const wait = Math.ceil((recent[recent.length - 1].getTime() + rules.resendCooldownSeconds * 1000 - now) / 1000);
    if (wait > 0) throw httpError(429, `استنى ${wait} ثانية قبل ما تطلب كود جديد`);
    if (recent.length >= rules.maxCodesPerHour) throw httpError(429, 'طلبت أكواد كثير. جرّب كمان ساعة');
  }
  const phone = { phone: user.phone, new_phone: to }[channel];
  const byTwilio = Boolean(phone) && await startPhoneCheck(phone);
  const code = String(crypto.randomInt(100000, 1000000));
  const minutes = codeMinutes(channel);
  await VerificationCode.findOneAndUpdate(
    { user: user._id, channel },
    {
      codeHash: byTwilio ? null : await bcrypt.hash(code, 8),
      byTwilio,
      expiresAt: new Date(now + minutes * 60000),
      sends: [...recent, new Date(now)],
      purgeAt: new Date(now + HOUR),
      target: to,
      attempts: 0,
    },
    { upsert: true },
  );
  if (byTwilio) return undefined;
  if (channel === 'new_phone') await sendSms(to, `كود تأكيد رقم جوالك الجديد على Redrive: ${code} (صالح ${minutes} دقايق)`);
  else if (channel === 'new_email') await sendEmail(to, 'تأكيد إيميلك الجديد على Redrive', `الكود: ${code} (صالح ${minutes} دقيقة)`);
  else if (channel === 'phone') await sendSms(user.phone, `كود التحقق من Redrive: ${code} (صالح ${minutes} دقايق)`);
  else await sendEmail(user.email, 'كود التحقق من Redrive', `الكود: ${code} (صالح ${minutes} دقيقة)`);
  return config.showDevCodes ? code : undefined;
}

const clearCode = (id) => VerificationCode.updateOne({ _id: id }, { $unset: { codeHash: 1, byTwilio: 1, expiresAt: 1, target: 1 }, $set: { attempts: 0 } });

// A code works once: it is cleared on success, and the send history stays for the hourly limit.
// It also allows only maxCodeAttempts wrong tries, then it is cancelled and a new one must be requested,
// so nobody can try all the 6-digit codes (a password reset needs no login).
async function checkCode(user, channel, code) {
  const vc = await VerificationCode.findOne({ user: user._id, channel });
  const live = (vc?.codeHash || vc?.byTwilio) && vc.expiresAt > new Date();
  if (!live) throw httpError(400, 'الكود غلط أو انتهت صلاحيته');
  // The try is counted before the code is checked, so many tries sent at once cannot pass the limit.
  const counted = await VerificationCode.findOneAndUpdate(
    { _id: vc._id, codeHash: vc.codeHash, attempts: { $lt: rules.maxCodeAttempts } },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );
  const cancelled = `دخلت كود غلط ${rules.maxCodeAttempts} مرات، فانلغى الكود. اطلب كود جديد`;
  if (!counted) throw httpError(400, cancelled);
  const typed = String(code || '').trim();
  const right = vc.byTwilio ? await phoneCodeIsRight(vc.target || user.phone, typed) : await bcrypt.compare(typed, vc.codeHash);
  if (!right) {
    const left = rules.maxCodeAttempts - counted.attempts;
    if (left <= 0) {
      await clearCode(vc._id);
      throw httpError(400, cancelled);
    }
    throw httpError(400, `الكود غلط. ضايلّك ${left} ${left === 1 ? 'محاولة' : 'محاولات'}`);
  }
  await clearCode(vc._id);
  return vc.target;
}

router.post('/register', wrap(async (req, res) => {
  const { role, name, email, phone, password, city, dateOfBirth, gender } = req.body;
  if (!['renter', 'company'].includes(role)) throw httpError(400, 'نوع الحساب غير صحيح');
  if (!name?.trim() || !EMAIL_RE.test(email || '')) throw httpError(400, 'عبّي الاسم وإيميل صحيح');
  if (!PHONE_RE.test(phone || '')) throw httpError(400, 'رقم الجوال لازم يكون بصيغة +970 أو +972');
  if (!password || password.length < 8) throw httpError(400, 'كلمة المرور 8 أحرف على الأقل');
  // Renters give their date of birth and gender, and must be at least 18 (SR-01.1, SR-01.9).
  if (role === 'renter') {
    const ageError = birthDateError(dateOfBirth);
    if (ageError) throw httpError(400, ageError);
    if (!['male', 'female'].includes(gender)) throw httpError(400, 'اختار الجنس');
  }
  const user = await User.create({
    role, name, email, phone, city,
    ...(role === 'renter' && { dateOfBirth: new Date(`${String(dateOfBirth).slice(0, 10)}T00:00:00Z`), gender }),
    passwordHash: await bcrypt.hash(password, 10),
  });
  const devCode = await issueCode(user, 'phone', { limit: false });
  res.status(201).json({ token: signToken(user), user: user.toPublic(), devCode });
}));

router.post('/verify-phone', auth, wrap(async (req, res) => {
  await checkCode(req.user, 'phone', req.body.code);
  req.user.phoneVerified = true;
  await req.user.save();
  const devCode = await issueCode(req.user, 'email', { limit: false });
  res.json({ user: req.user.toPublic(), devCode });
}));

router.post('/verify-email', auth, wrap(async (req, res) => {
  await checkCode(req.user, 'email', req.body.code);
  req.user.emailVerified = true;
  await req.user.save();
  res.json({ user: req.user.toPublic() });
}));

router.post('/resend-code', auth, wrap(async (req, res) => {
  const channel = req.body.channel === 'email' ? 'email' : 'phone';
  res.json({ devCode: await issueCode(req.user, channel) });
}));

// Documents: renter → nationalId + drivingLicense; company → commercialRegister + companyLicense,
// plus the company's address, working hours and days off, and IBAN (SR-01.4 to SR-01.6).
router.post('/documents', auth, uploadPrivate.fields([
  { name: 'nationalId' }, { name: 'drivingLicense' }, { name: 'commercialRegister' }, { name: 'companyLicense' },
]), wrap(async (req, res) => {
  const u = req.user;
  if (!u.phoneVerified || !u.emailVerified) throw httpError(400, 'أكّد جوالك وإيميلك أول');
  const required = u.role === 'company' ? ['commercialRegister', 'companyLicense'] : ['nationalId', 'drivingLicense'];
  const files = req.files || {};
  if (required.some((k) => !files[k]?.[0])) throw httpError(400, 'ارفع كل الوثائق المطلوبة');
  if (u.role === 'company') {
    const { address, companyPhone, description, lat, lng, iban, hours } = req.body;
    if (!address?.trim()) throw httpError(400, 'عنوان الشركة مطلوب');
    const bad = ibanError(iban);
    if (bad) throw httpError(400, bad);
    let parsedHours;
    try { parsedHours = parseHours(JSON.parse(hours || 'null')); } catch (err) { throw httpError(400, err instanceof SyntaxError ? 'حدد ساعات الدوام' : err.message); }
    u.company = {
      address: address.trim(), phone: companyPhone, description, hours: parsedHours, iban: normalizeIban(iban),
      location: { lat: Number(lat) || undefined, lng: Number(lng) || undefined },
    };
  }
  u.documents = required.map((k) => ({ type: k, url: privateRef(files[k][0]) }));
  u.status = 'pending';
  u.rejectionReason = undefined;
  await u.save();
  await notifyAdmins({ type: 'account', title: 'حساب جديد بانتظار التوثيق', body: u.name, link: '/admin/verify' });
  res.json({ user: u.toPublic() });
}));

router.post('/login', wrap(async (req, res) => {
  const { identifier, password } = req.body;
  const user = await User.findOne(identifier?.includes('@') ? { email: identifier.toLowerCase() } : { phone: identifier });
  if (user?.lockUntil && user.lockUntil > new Date()) {
    throw httpError(423, `الدخول موقوف مؤقتاً. جرّب بعد ${Math.ceil((user.lockUntil - Date.now()) / 60000)} دقيقة`);
  }
  if (!user || !(await bcrypt.compare(password || '', user.passwordHash))) {
    if (user) {
      user.failedLogins += 1;
      if (user.failedLogins >= rules.maxFailedLogins) {
        user.failedLogins = 0;
        user.lockUntil = new Date(Date.now() + rules.lockMinutes * 60000);
        await user.save();
        throw httpError(423, `دخلت كلمة مرور غلط ${rules.maxFailedLogins} مرات. جرّب بعد ${rules.lockMinutes} دقيقة`);
      }
      await user.save();
      throw httpError(401, `البريد أو كلمة المرور غلط. ضايلّك ${rules.maxFailedLogins - user.failedLogins} محاولات`);
    }
    throw httpError(401, 'البريد أو كلمة المرور غلط');
  }
  if (user.status === 'blocked') throw httpError(403, 'حسابك محظور');
  if (user.status === 'deleted') throw httpError(401, 'البريد أو كلمة المرور غلط');
  user.failedLogins = 0;
  user.lockUntil = undefined;
  await user.save();
  res.json({ token: signToken(user), user: user.toPublic() });
}));

router.post('/forgot-password', wrap(async (req, res) => {
  const user = await User.findOne({ email: String(req.body.email || '').toLowerCase(), status: { $ne: 'deleted' } });
  // Same answer whether the email exists or not, and when the hourly limit is reached
  let devCode;
  if (user) {
    try { devCode = await issueCode(user, 'reset'); } catch (err) { if (err.status !== 429) throw err; }
  }
  res.json({ ok: true, devCode });
}));

// Accounts created by the admin set their password through the emailed one-time link.
router.post('/set-password', wrap(async (req, res) => {
  const { token, password } = req.body;
  if (!password || password.length < 8) throw httpError(400, 'كلمة المرور 8 أحرف على الأقل');
  const tokenHash = crypto.createHash('sha256').update(String(token || '')).digest('hex');
  const user = await User.findOne({ 'passwordSetup.tokenHash': tokenHash, 'passwordSetup.expiresAt': { $gt: new Date() }, status: { $nin: ['blocked', 'deleted'] } });
  if (!user) throw httpError(400, 'الرابط انتهى أو انستعمل قبل. اطلب من الإدارة رابط جديد أو استعمل "نسيت كلمة المرور؟".');
  user.passwordHash = await bcrypt.hash(password, 10);
  user.passwordSetup = undefined; // works once
  user.lockUntil = undefined;
  user.failedLogins = 0;
  await user.save();
  res.json({ ok: true, email: user.email });
}));

router.post('/reset-password', wrap(async (req, res) => {
  const { email, code, password } = req.body;
  const user = await User.findOne({ email: String(email || '').toLowerCase() });
  if (!user) throw httpError(400, 'الكود غلط أو انتهت صلاحيته');
  if (!password || password.length < 8) throw httpError(400, 'كلمة المرور 8 أحرف على الأقل');
  await checkCode(user, 'reset', code);
  user.passwordHash = await bcrypt.hash(password, 10);
  user.lockUntil = undefined;
  user.failedLogins = 0;
  await user.save();
  res.json({ ok: true });
}));

router.get('/me', auth, (req, res) => res.json({ user: req.user.toPublic() }));

router.patch('/me', auth, wrap(async (req, res) => {
  let ibanRequested = false;
  const { name, city, description, companyPhone, hours, address, lat, lng, iban } = req.body;
  if (name) req.user.name = name;
  if (city !== undefined) req.user.city = city;
  if (req.user.role === 'company') {
    if (description !== undefined) req.user.company.description = description;
    if (companyPhone !== undefined) req.user.company.phone = companyPhone;
    if (address !== undefined) {
      const clean = String(address).trim();
      if (!clean) throw httpError(400, 'اكتب عنوان الشركة');
      req.user.company.address = clean.slice(0, 200);
    }
    // Branch location on the map: both empty clears it, otherwise both must be valid coordinates.
    if (lat !== undefined && lng !== undefined) {
      const empty = (v) => v === '' || v === null;
      if (empty(lat) && empty(lng)) {
        req.user.company.location = { lat: undefined, lng: undefined };
      } else {
        const la = Number(lat); const lo = Number(lng);
        if (empty(lat) || empty(lng) || !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) {
          throw httpError(400, 'إحداثيات موقع الفرع مش صحيحة');
        }
        req.user.company.location = { lat: la, lng: lo };
      }
    }
    if (hours !== undefined) {
      try { req.user.company.hours = parseHours(hours); } catch (err) { throw httpError(400, err.message); }
    }
    // A new IBAN only takes effect after an admin approves it; the current one stays until then.
    if (iban !== undefined && normalizeIban(iban) !== (req.user.company.iban || '')
      && normalizeIban(iban) !== req.user.company.ibanRequest?.value) {
      const bad = ibanError(iban);
      if (bad) throw httpError(400, bad);
      req.user.company.ibanRequest = { value: normalizeIban(iban), requestedAt: new Date() };
      ibanRequested = true;
    }
  }
  await req.user.save();
  if (ibanRequested) {
    await notifyAdmins({ type: 'account', title: 'طلب تغيير IBAN', body: req.user.name, link: '/admin/verify' });
  }
  res.json({ user: req.user.toPublic(), ibanRequested });
}));

// Profile picture (SR-04.2): an image, public like car photos.
router.post('/me/photo', auth, upload.single('photo'), wrap(async (req, res) => {
  if (!req.file || !req.file.mimetype.startsWith('image/')) throw httpError(400, 'اختار صورة JPG أو PNG أو WEBP لحد 5MB');
  req.user.profileImage = fileUrl(req.file);
  await req.user.save();
  res.json({ user: req.user.toPublic() });
}));

// Change of email or phone from the profile (SR-04.2, SR-04.5): a code goes to the NEW address, with the
// same rules as the other codes (valid 5 minutes, 60 seconds between codes, 5 per hour, used once).
// The address changes only when the code is confirmed, and only if no other account uses it.
const CONTACT = {
  email: { channel: 'new_email', clean: (v) => String(v || '').trim().toLowerCase(), valid: (v) => EMAIL_RE.test(v), bad: 'اكتب إيميل صحيح', taken: 'الإيميل مستخدم بحساب ثاني', same: 'هذا إيميلك الحالي', flag: 'emailVerified' },
  phone: { channel: 'new_phone', clean: (v) => String(v || '').replace(/[\s-]/g, ''), valid: (v) => PHONE_RE.test(v), bad: 'رقم الجوال لازم يكون بصيغة +970 أو +972', taken: 'رقم الجوال مستخدم بحساب ثاني', same: 'هذا رقمك الحالي', flag: 'phoneVerified' },
};
const contactKind = (field) => {
  const kind = CONTACT[field];
  if (!kind) throw httpError(400, 'اختار الإيميل أو الجوال');
  return kind;
};

router.post('/change-contact', auth, wrap(async (req, res) => {
  const kind = contactKind(req.body.field);
  const value = kind.clean(req.body.value);
  if (!kind.valid(value)) throw httpError(400, kind.bad);
  if (value === req.user[req.body.field]) throw httpError(400, kind.same);
  if (await User.exists({ [req.body.field]: value, _id: { $ne: req.user._id } })) throw httpError(409, kind.taken);
  const devCode = await issueCode(req.user, kind.channel, { to: value });
  res.json({ sentTo: value, devCode });
}));

router.post('/change-contact/confirm', auth, wrap(async (req, res) => {
  const { field } = req.body;
  const kind = contactKind(field);
  const value = await checkCode(req.user, kind.channel, req.body.code);
  if (!value) throw httpError(400, 'الكود غلط أو انتهت صلاحيته');
  if (await User.exists({ [field]: value, _id: { $ne: req.user._id } })) throw httpError(409, kind.taken);
  const old = req.user[field];
  req.user[field] = value;
  req.user[kind.flag] = true;
  await req.user.save(); // the unique index still refuses a race with another account (409)
  const what = field === 'email' ? 'الإيميل' : 'رقم الجوال';
  if (field === 'email') await sendEmail(old, 'تغيّر إيميل حسابك على Redrive', `تغيّر إيميل حسابك لـ ${value}. إذا مش إنت اللي غيّرته، تواصل معنا فوراً.`);
  else await sendEmail(req.user.email, 'تغيّر رقم جوالك على Redrive', `تغيّر رقم الجوال بحسابك من ${old} لـ ${value}. إذا مش إنت اللي غيّرته، تواصل معنا فوراً.`);
  res.json({ user: req.user.toPublic(), message: `تغيّر ${what}` });
}));

router.post('/change-password', auth, wrap(async (req, res) => {
  const { current, next } = req.body;
  if (!(await bcrypt.compare(current || '', req.user.passwordHash))) throw httpError(400, 'كلمة المرور الحالية غلط');
  if (!next || next.length < 8) throw httpError(400, 'كلمة المرور 8 أحرف على الأقل');
  req.user.passwordHash = await bcrypt.hash(next, 10);
  await req.user.save();
  res.json({ ok: true });
}));

export default router;
