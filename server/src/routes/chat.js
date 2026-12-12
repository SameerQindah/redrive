import { Router } from 'express';
import ChatMessage from '../models/ChatMessage.js';
import { optionalAuth } from '../middleware/auth.js';
import { wrap, httpError } from '../middleware/error.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { rules } from '../config.js';
import { searchCars } from './cars.js';
import { askAssistant } from '../services/assistant.js';

const router = Router();

const CITIES = {
  ramallah: ['رام الله', 'البيرة'], nablus: ['نابلس'], hebron: ['الخليل'], bethlehem: ['بيت لحم'], jenin: ['جنين'],
  tulkarm: ['طولكرم'], qalqilya: ['قلقيلية'], jericho: ['أريحا', 'اريحا'], salfit: ['سلفيت'], tubas: ['طوباس'],
};

const FAQ = [
  { k: ['الغي', 'ألغي', 'إلغاء', 'الغاء'], a: `الإلغاء مجاني قبل ما توافق الشركة، ولأول ${rules.freeCancelHoursAfterAccept} ساعة بعد الموافقة (بس لحد ${rules.freeCancelMinHoursBeforePickup} ساعة قبل الاستلام، وإذا الاستلام كان بعد أقل من ${rules.shortNoticeHours} ساعة الإلغاء المجاني ساعة وحدة). بعدها بينخصم ${rules.cancelFeeTiers.map((t) => `${Math.round(t.rate * 100)}%`).join(' أو ')} حسب قديش ضايل للاستلام.` },
  { k: ['دفع', 'ادفع', 'مصاري', 'استرجاع', 'ترجع'], a: `بتدفع المبلغ كامل أونلاين، وبيضل محجوز عند المنصة لحد ما الشركة توافق. إذا رفضت أو ما ردّت خلال ${rules.responseHours} ساعات دوام، بيرجعلك كامل.` },
  { k: ['توثيق', 'وثائق', 'هوية', 'رخصة'], a: 'لازم تأكد جوالك وإيميلك، وترفع الهوية ورخصة السواقة. الإدارة بتراجعهم عادة خلال يوم عمل.' },
  { k: ['عقد'], a: 'بتوقّع عقد الإيجار عند الشركة لما تستلم السيارة. خد هويتك ورخصتك معك.' },
  { k: ['استلم', 'استلام', 'تسليم'], a: 'بتستلم السيارة وبترجّعها على فرع الشركة بالموعد. إذا ما استلمت السيارة لحد نهاية فترة الإيجار، المبلغ ما برجع.' },
];

// Built-in replies, used when the AI service is off or fails: FAQs by keyword, and cars from the site's search.
async function builtInReply(text, userId) {
  const t = text.replace(/[أإآ]/g, 'ا');
  const faq = FAQ.find((f) => f.k.some((k) => t.includes(k.replace(/[أإآ]/g, 'ا'))));
  const city = Object.entries(CITIES).find(([, names]) => names.some((n) => t.includes(n.replace(/[أإآ]/g, 'ا'))))?.[0];
  const seatsMatch = t.match(/(\d+)\s*(ركاب|راكب|مقاعد|مقعد)/);
  const wantsCar = city || seatsMatch || /سيار|عائلي|اقتصادي|رخيص|اوتوماتيك|SUV/i.test(t);
  if (faq && !wantsCar) return { text: faq.a, cars: [] };
  if (!wantsCar) return { text: 'بقدر أساعدك تلاقي سيارة (احكيلي المدينة وعدد الركاب)، أو أجاوبك عن الدفع والإلغاء والتوثيق والاستلام.', cars: [] };
  const query = { sort: /رخيص|اقتصادي/.test(t) ? 'price' : 'rating' };
  if (city) query.city = city;
  if (seatsMatch) query.seats = Number(seatsMatch[1]);
  if (/عائلي/.test(t)) query.seats = 7;
  if (/اوتوماتيك/.test(t)) query.transmission = 'automatic';
  const cars = (await searchCars(query, {}, userId)).slice(0, 4)
    .map((c) => ({ _id: c._id, brand: c.brand, model: c.model, year: c.year, seats: c.seats, dailyPrice: c.dailyPrice, ratingAvg: c.ratingAvg, city: c.city }));
  if (!cars.length) return { text: 'ما لقيت سيارات بتطابق طلبك هلأ. جرّب مدينة ثانية أو عدد ركاب أقل.', cars: [] };
  const cheapest = [...cars].sort((a, b) => a.dailyPrice - b.dailyPrice)[0];
  return {
    text: `لقيت ${cars.length} سيارات بتناسبك. أرخصها ${cheapest.brand} ${cheapest.model} بـ ₪${cheapest.dailyPrice} باليوم.${faq ? `\n${faq.a}` : ''}`,
    cars,
  };
}

const chatLimit = rateLimit({ max: rules.chatPerMinute, windowMs: 60000, message: (s) => `بعتت رسائل كثير بسرعة. استنى ${s} ثانية وجرّب كمان مرة.` });

router.post('/', optionalAuth, chatLimit, wrap(async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 500);
  if (!text) throw httpError(400, 'اكتب رسالتك');
  const sessionId = String(req.body.sessionId || '').slice(0, 64);
  // Earlier turns of this chat (same session and same signed-in user), so follow-up questions have context.
  const history = sessionId
    ? (await ChatMessage.find({ sessionId, user: req.user?._id ?? null }).sort({ createdAt: -1, _id: -1 }).limit(10).lean()).reverse()
    : [];
  const answer = (await askAssistant(history, text, req.user?._id)) || (await builtInReply(text, req.user?._id));
  await ChatMessage.create([
    { user: req.user?._id, sessionId, role: 'user', text },
    { user: req.user?._id, sessionId, role: 'assistant', text: answer.text },
  ]);
  res.json(answer);
}));

export default router;
