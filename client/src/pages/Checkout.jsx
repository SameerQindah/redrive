import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { CarImage, ErrorBox, Field, Icon, Loading, PageHead, Stepper, useLoad } from '../components/ui.jsx';
import StripePay from '../components/StripePay.jsx';
import { TermsModal, feeTierLines, freeWindowText, usePolicies } from '../components/Policies.jsx';
import { FUEL, TRANSMISSION, carName, countDays, daysWord, fmtDateTime, money, parseStamp } from '../labels.js';

export default function Checkout() {
  const { carId } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const policies = usePolicies();
  const [showTerms, setShowTerms] = useState(false);
  const start = parseStamp(params.get('start')); const end = parseStamp(params.get('end'));
  const { data, loading, error } = useLoad(() => Promise.all([api(`/cars/${carId}`), api('/rentals/payment-mode')]).then(([c, m]) => ({ ...c, mode: m.mode })), [carId]);
  const [step, setStep] = useState(1);
  const [agree, setAgree] = useState(false);
  const [card, setCard] = useState({ number: '', name: '', exp: '', cvv: '' });
  const [errs, setErrs] = useState({});
  const [payError, setPayError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rental, setRental] = useState(null);
  // The car is held for this renter while they pay (30 minutes); released when they leave without booking.
  const [lock, setLock] = useState(null);
  const [lockError, setLockError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const verifiedUser = user.status === 'verified';
  const startKey = params.get('start'); const endKey = params.get('end');
  useEffect(() => {
    if (!verifiedUser || !startKey || !endKey) return undefined;
    let alive = true;
    api('/rentals/lock', { method: 'POST', body: { carId, startDate: parseStamp(startKey), endDate: parseStamp(endKey) } })
      .then((l) => alive && setLock(l)).catch((e) => alive && setLockError(e.message));
    return () => { alive = false; api(`/rentals/lock/${carId}`, { method: 'DELETE' }).catch(() => {}); };
  }, [carId, startKey, endKey, verifiedUser]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const lockLeft = lock ? Math.max(0, new Date(lock.lockExpiresAt).getTime() - now) : 0;
  const lockExpired = lock && lockLeft === 0;

  if (loading) return <Loading lines={4} />;
  if (error) return <main className="container page-body"><ErrorBox error={error} /></main>;
  const { car } = data;
  const days = countDays(start, end);
  const total = days * car.dailyPrice;
  const verified = user.status === 'verified';

  const pay = async (e) => {
    e.preventDefault();
    const n = card.number.replace(/\s/g, '');
    const v = {
      number: /^\d{13,19}$/.test(n) ? '' : 'رقم البطاقة غير صحيح',
      name: card.name.trim() ? '' : 'اكتب الاسم على البطاقة',
      exp: /^(0[1-9]|1[0-2])\/\d{2}$/.test(card.exp) ? '' : 'بصيغة MM/YY',
      cvv: /^\d{3,4}$/.test(card.cvv) ? '' : '3 أو 4 أرقام',
    };
    setErrs(v);
    if (Object.values(v).some(Boolean)) return;
    setBusy(true); setPayError('');
    try {
      const r = await api('/rentals', { method: 'POST', body: { carId, startDate: start, endDate: end, acceptTerms: agree, card: { number: n } } });
      setRental(r.rental); setStep(3);
    } catch (err) {
      setPayError(err.status === 402 ? 'البنك رفض العملية، فما انخصم منك إشي وما انبعت طلب الحجز. تأكد من بيانات البطاقة وجرّب مرة ثانية.' : err.message);
    } finally { setBusy(false); }
  };

  const head = step === 3
    ? ['انبعت طلب الحجز', `طلبك وصل لـ${car.company.name}. رح يوصلك إشعار وإيميل أول ما الشركة ترد.`]
    : ['راجع حجزك وادفع', 'تأكد من التفاصيل، وافق على الشروط، وادفع أونلاين بأمان.'];

  return (
    <main>
      <div className="page-band">
        <div className="container">
          <PageHead crumbs={[['/', 'الرئيسية'], [`/cars/${car._id}`, `${car.brand} ${car.model}`], [null, 'إتمام الحجز']]} kicker="إتمام الحجز" title={head[0]} sub={head[1]} />
          <div className="band-stepper"><Stepper steps={['مراجعة الطلب', 'الدفع', 'تم الإرسال']} current={step - 1} label="خطوات الحجز" /></div>
        </div>
      </div>

      <div className="container page-body">
        <div className="split">
          <div className="col" style={{ gap: 20 }}>
            {step === 1 && (
              <section className="panel" aria-labelledby="trip-title">
                <h2 id="trip-title">تفاصيل الرحلة</h2>
                {!verified && <div className="alert amber">حسابك لسا مش موثّق. بتقدر تطلب الحجز بس لما الإدارة توثّق هويتك ورخصة السواقة.</div>}
                {lockError && <div className="alert red">{lockError} <Link to={`/cars/${car._id}`}>ارجع لصفحة السيارة</Link></div>}
                <div className="info-grid">
                  <div className="info-tile"><Icon name="calendar" /><div><span>الاستلام</span><b>{fmtDateTime(start)}</b></div></div>
                  <div className="info-tile"><Icon name="calendar" /><div><span>التسليم</span><b>{fmtDateTime(end)}</b></div></div>
                  <div className="info-tile"><Icon name="pin" /><div><span>المكان</span><b>{car.pickupLocation?.address}</b></div></div>
                  <div className="info-tile"><Icon name="clock" /><div><span>المدة</span><b>{daysWord(days)}</b></div></div>
                </div>
                <div className="alert small">
                  الاستلام والتسليم بالساعة اللي اخترتها، على نفس الفرع. ما في تمديد، والإرجاع بكّير ما بيرجّع مصاري.
                </div>
                <button type="button" className="btn lg block" disabled={!verified || !lock || lockExpired} onClick={() => (agree ? setStep(2) : setShowTerms(true))}>كمّل للدفع</button>
                <span className="muted small">قبل الدفع بتقرأ <Link to="/terms" target="_blank" rel="noreferrer">الشروط والسياسات</Link> وبتوافق عليها.</span>
              </section>
            )}
            {showTerms && <TermsModal onClose={() => setShowTerms(false)} onAccept={() => { setAgree(true); setShowTerms(false); setStep(2); }} />}

            {step === 2 && (
              <section className="panel" aria-labelledby="pay-title">
                <div className="panel-head">
                  <h2 id="pay-title">الدفع</h2>
                  <span className="secure"><Icon name="lock" size={16} />دفع آمن ومشفّر</span>
                </div>
                <p className="muted">بتدفع {money(total)} هلأ، وبيضلوا عند المنصة لحد ما الشركة توافق. إذا رفضت أو ما ردّت، بيرجعولك كاملين.</p>
                {lockExpired && <div className="alert red">خلصت مهلة الحجز. <Link to={`/cars/${car._id}`}>ارجع لصفحة السيارة</Link> وابدأ من جديد.</div>}
                {data.mode === 'stripe' ? (
                  <StripePay
                    intentPath="/rentals/payment-intent"
                    intentBody={{ carId, startDate: start, endDate: end }}
                    total={total}
                    disabled={lockExpired}
                    onConfirmed={async (paymentIntentId) => {
                      const r = await api('/rentals', { method: 'POST', body: { carId, startDate: start, endDate: end, acceptTerms: agree, paymentIntentId } });
                      setRental(r.rental); setStep(3);
                    }}
                  />
                ) : (
                  <form className="col" style={{ gap: 14 }} onSubmit={pay} noValidate>
                    <ErrorBox error={payError} />
                    <Field label="رقم البطاقة" error={errs.number}><input className="input ltr" inputMode="numeric" autoComplete="cc-number" value={card.number} onChange={(e) => setCard({ ...card, number: e.target.value })} placeholder="4242 4242 4242 4242" /></Field>
                    <Field label="الاسم على البطاقة" error={errs.name}><input className="input" autoComplete="cc-name" value={card.name} onChange={(e) => setCard({ ...card, name: e.target.value })} /></Field>
                    <div className="form-grid">
                      <Field label="تاريخ الانتهاء" error={errs.exp}><input className="input ltr" autoComplete="cc-exp" placeholder="MM/YY" value={card.exp} onChange={(e) => setCard({ ...card, exp: e.target.value })} /></Field>
                      <Field label="رمز الأمان (CVV)" error={errs.cvv}><input className="input ltr" inputMode="numeric" autoComplete="cc-csc" value={card.cvv} onChange={(e) => setCard({ ...card, cvv: e.target.value })} /></Field>
                    </div>
                    <span className="muted small">وضع التجربة: استعمل أي رقم تجريبي مثل 4242 4242 4242 4242. الرقم اللي بيخلص بـ 0002 بيترفض.</span>
                    <button type="submit" className="btn lg block" disabled={busy || lockExpired}>{busy ? 'عم نتأكد من الدفع…' : `ادفع ${money(total)}`}</button>
                  </form>
                )}
                <button type="button" className="btn ghost" onClick={() => setStep(1)}>رجوع لمراجعة الطلب</button>
              </section>
            )}

            {step === 3 && rental && (
              <section className="panel" aria-labelledby="sent-title">
                <div className="success-head">
                  <span className="done-mark"><Icon name="check" size={30} /></span>
                  <h2 id="sent-title">الدفع تم، وطلبك عند الشركة</h2>
                  <span className="code-pill"><span className="muted small">رقم الحجز</span><span className="ltr">{rental.code}</span><span className="badge status amber">قيد الانتظار</span></span>
                </div>
                <ol className="timeline">
                  <li className="done"><span className="b on"><Icon name="check" size={16} /></span><div><b>الدفع تم</b><div className="muted small">{money(total)} محجوزين عند المنصة لحد ما الشركة توافق.</div></div></li>
                  <li><span className="b">2</span><div><b>بانتظار موافقة الشركة</b><div className="muted small">الشركة بترد قبل {fmtDateTime(rental.respondBy)}، وإذا ما ردّت الطلب بينرفض تلقائياً وبيرجعلك المبلغ كامل.</div></div></li>
                  <li><span className="b">3</span><div><b>استلام السيارة</b><div className="muted small">{fmtDateTime(start)} · خد هويتك ورخصتك معك، وبتوقّع عقد الإيجار عند الشركة.</div></div></li>
                </ol>
                <div className="row"><Link className="btn" to={`/rentals/${rental._id}`}>تابع الحجز</Link><Link className="btn secondary" to="/search">تصفّح سيارات ثانية</Link></div>
              </section>
            )}
          </div>

          <aside className="panel stick" aria-labelledby="summary-title">
            <h2 id="summary-title" style={{ fontSize: 'var(--fs-4)' }}>ملخص الحجز</h2>
            <div className="summary-car">
              <div className="thumb"><CarImage car={car} alt="" /></div>
              <div className="col" style={{ gap: 2, minWidth: 0 }}>
                <b>{carName(car)}</b>
                <span className="muted small">{TRANSMISSION[car.transmission]} · {FUEL[car.fuel]} · {car.seats} مقاعد</span>
                <span className="small"><span className="verified"><Icon name="shield" size={14} />{car.company.name}</span></span>
              </div>
            </div>
            <div className="sum-line"><span>{money(car.dailyPrice)} × {daysWord(days)}</span><span>{money(total)}</span></div>
            <div className="sum-total"><span>المجموع</span><span>{money(total)}</span></div>
            <ul className="note-list">
              {lock && step < 3 && (
                <li><Icon name="lock" size={16} /><span>{lockExpired ? 'خلصت مهلة الحجز.' : <>السيارة محجوزتلك لمدة <b className="ltr">{String(Math.floor(lockLeft / 60000)).padStart(2, '0')}:{String(Math.floor(lockLeft / 1000) % 60).padStart(2, '0')}</b> عشان تكمّل الدفع.</>}</span></li>
              )}
              <li><Icon name="info" size={16} /><span>{freeWindowText(policies)}</span></li>
              <li><Icon name="alert" size={16} /><span>بعد الفترة المجانية بينخصم: {feeTierLines(policies).join('، ')}.</span></li>
            </ul>
          </aside>
        </div>
      </div>
    </main>
  );
}
