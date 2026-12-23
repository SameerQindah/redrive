import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal } from './ui.jsx';

// The numbers come from the API (/api/policies) so the terms always match the rules it enforces;
// these defaults only cover the first render and offline previews.
const DEFAULTS = {
  responseHours: 3, freeCancelHoursAfterAccept: 24, freeCancelMinHoursBeforePickup: 24, shortNoticeHours: 48, shortNoticeFreeHours: 1,
  cancelFeeTiers: [{ days: 14, rate: 0.1 }, { days: 7, rate: 0.25 }, { days: 2, rate: 0.5 }, { days: 0, rate: 0.75 }],
  checkoutLockMinutes: 30, autoCompleteHours: 24, commissionRate: 0.1, termsVersion: '2026-12',
  otpMinutes: 5, resetMinutes: 15, resendCooldownSeconds: 60, rentalGapHours: 2, nearbyKm: 20, reviewDays: 14, minRenterAge: 18,
};

export function usePolicies() {
  const [policies, setPolicies] = useState(DEFAULTS);
  useEffect(() => {
    let alive = true;
    api('/policies').then((p) => alive && setPolicies({ ...DEFAULTS, ...p })).catch(() => {});
    return () => { alive = false; };
  }, []);
  return policies;
}

export const pct = (r) => `${Math.round(r * 100)}%`;

// "أكثر من 14 يوم: 10%" ... for the charge after the free window (SR-15.5).
export function feeTierLines(p) {
  const t = p.cancelFeeTiers;
  return t.map((x, i) => {
    if (i === 0) return `أكثر من ${x.days} يوم قبل الاستلام: ${pct(x.rate)}`;
    if (x.days === 0) return `أقل من ${t[i - 1].days * 24} ساعة قبل الاستلام: ${pct(x.rate)}`;
    // 7–14 includes both ends; 2–7 includes 2 (exactly 7 is in the tier above).
    const ends = i === 1 ? `شامل ${x.days} و${t[i - 1].days}` : `شامل ${x.days}، وأقل من ${t[i - 1].days}`;
    return `من ${x.days} لـ${t[i - 1].days} أيام قبل الاستلام (${ends}): ${pct(x.rate)}`;
  });
}

export const freeWindowText = (p) => `الإلغاء مجاني قبل موافقة الشركة، ولأول ${p.freeCancelHoursAfterAccept} ساعة بعد موافقتها، بس الفترة المجانية بتخلص قبل الاستلام بـ${p.freeCancelMinHoursBeforePickup} ساعة على الأكثر. إذا الاستلام كان بعد أقل من ${p.shortNoticeHours} ساعة من الموافقة، الإلغاء المجاني ساعة وحدة بس.`;

// Rental terms and policies, numbered sections with anchors (#booking, #cancel, ...).
export function TermsContent({ p }) {
  const sections = [
    ['booking', 'الحجز والدفع', [
      `لما تفتح صفحة الدفع، الفترة اللي اخترتها من السيارة بتنحجزلك ${p.checkoutLockMinutes} دقيقة عشان تكمّل، وما حدا غيرك بيقدر يحجز نفس الفترة بهالوقت (باقي الأيام بتضل متاحة لغيرك). بتقدر تحجز فترة وحدة بهالطريقة بنفس الوقت.`,
      'بتدفع المبلغ كامل أونلاين وقت ما تبعت طلب الحجز، وبيضل عند المنصة لحد ما الشركة توافق.',
      `الشركة بترد خلال ${p.responseHours} ساعات دوام. إذا بعتت الطلب برّا الدوام، الوقت بيبلّش يحسب من أول الدوام. إذا رفضت أو ما ردّت، الطلب بينرفض وبيرجعلك المبلغ كامل لنفس البطاقة.`,
      'أبكر وقت استلام بعد ما تخلص مهلة رد الشركة، والاستلام والتسليم لازم يكونوا ضمن ساعات دوام الفرع.',
      `بين كل حجزين لنفس السيارة في ${p.rentalGapHours} ساعات على الأقل.`,
      'المدة بتنحسب من ساعة الاستلام لساعة التسليم: كل 24 ساعة يوم، وأي جزء من يوم بينحسب يوم كامل، وأقل إيجار يوم واحد.',
    ]],
    ['cancel', 'الإلغاء', [
      freeWindowText(p),
      `بعد الفترة المجانية بينخصم جزء من المبلغ حسب قديش ضايل للاستلام: ${feeTierLines(p).join('، ')}. الباقي بيرجعلك لنفس البطاقة.`,
      'إذا الشركة لغت حجز مؤكد، بيرجعلك المبلغ كامل.',
      'ما في إلغاء بعد استلام السيارة.',
    ]],
    ['pickup', 'الاستلام', [
      'بتستلم السيارة من فرع الشركة بالساعة اللي اخترتها، ومعك الهوية ورخصة السواقة اللي وثّقت فيهم حسابك.',
      'بتوقّع عقد الإيجار عند الشركة وقت الاستلام، والشركة بتشرحلك شروطها الخاصة بالسيارة.',
      'إذا ما استلمت السيارة لحد نهاية فترة الإيجار، الحجز بيصير "ما انستلم" والمبلغ ما برجع.',
    ]],
    ['return', 'التسليم', [
      'بترجّع السيارة على نفس الفرع بموعد التسليم، والشركة بتأكد الإرجاع.',
      'إذا رجّعت السيارة بكّير، ما في استرجاع عن الأيام اللي ما استعملتها.',
      'ما في تمديد للحجز. إذا بدك وقت أكثر، احجز حجز جديد.',
    ]],
    ['reviews', 'التقييمات', [
      `بعد ما تخلص الرحلة بتقيّم الشركة بالنجوم، والسيارة بالنجوم مع تعليق بيظهر بصفحتها، والشركة بتقيّمك، مرة وحدة لكل طرف وخلال ${p.reviewDays || 14} يوم. التقييمات بتظهر بملفك وبتساعد الشركات تقرر.`,
    ]],
    ['privacy', 'الخصوصية', [
      'الشركة بتشوف اسمك وتقييمك قبل ما توافق، وبتشوف رقم جوالك بس للحجوزات المؤكدة والجارية.',
      'وثائقك (الهوية ورخصة السواقة) بتراجعها إدارة المنصة بس، وما بتنعرض للعامة.',
    ]],
  ];
  return (
    <div className="terms">
      {sections.map(([id, title, items], i) => (
        <section key={id} id={id} aria-labelledby={`t-${id}`}>
          <h3 id={`t-${id}`}><span className="n">{i + 1}</span>{title}</h3>
          <ul>{items.map((t) => <li key={t}>{t}</li>)}</ul>
        </section>
      ))}
    </div>
  );
}

// Shown before payment: the renter reads the terms and agrees before the booking goes on.
export function TermsModal({ onAccept, onClose }) {
  const p = usePolicies();
  const [agree, setAgree] = useState(false);
  return (
    <Modal title="الشروط والسياسات" onClose={onClose} wide>
      <span className="muted small">اقرأ الشروط قبل ما تكمّل. موافقتك بتنحفظ مع الحجز (نسخة <span className="ltr">{p.termsVersion}</span>).</span>
      <div className="terms-scroll" tabIndex={0} aria-label="نص الشروط والسياسات"><TermsContent p={p} /></div>
      <label className="check">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>قرأت الشروط والسياسات وبوافق عليها</span>
      </label>
      <div className="row">
        <button type="button" className="btn" disabled={!agree} onClick={onAccept}>بوافق، كمّل للدفع</button>
        <button type="button" className="btn secondary" onClick={onClose}>تراجع</button>
      </div>
    </Modal>
  );
}
