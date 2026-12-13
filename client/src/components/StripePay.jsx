import { useId, useState } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import { CardCvcElement, CardExpiryElement, CardNumberElement, Elements, useElements, useStripe } from '@stripe/react-stripe-js';
import { api } from '../api.js';
import { ErrorBox, Field, Icon } from './ui.jsx';
import { money } from '../labels.js';

const KEY = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
const stripePromise = KEY ? loadStripe(KEY, { locale: 'ar' }) : null;

const STYLE = { base: { fontSize: '16px', color: '#0F1A2E', '::placeholder': { color: '#8A93A6' } }, invalid: { color: '#B00D1F' } };

// Stripe's own Arabic is stiff, so the common messages are worded like the rest of the site.
const MESSAGES = {
  incomplete_number: 'رقم البطاقة ناقص', invalid_number: 'رقم البطاقة غير صحيح',
  incomplete_expiry: 'تاريخ الانتهاء ناقص', invalid_expiry_month: 'الشهر غير صحيح', invalid_expiry_year: 'السنة غير صحيحة',
  invalid_expiry_month_past: 'البطاقة منتهية', invalid_expiry_year_past: 'البطاقة منتهية',
  incomplete_cvc: 'رمز الأمان ناقص',
  card_declined: 'البنك رفض البطاقة.', insufficient_funds: 'الرصيد ما بيكفي.', expired_card: 'البطاقة منتهية.', incorrect_cvc: 'رمز الأمان غير صحيح.',
};
const messageOf = (e) => (e ? MESSAGES[e.decline_code] || MESSAGES[e.code] || e.message : '');

// One card field. The input itself is Stripe's; the box, label and message around it are ours.
// Clicking the label focuses the field (Stripe links them by id).
function StripeField({ as: Element, label, options, onState }) {
  const id = useId();
  const [focus, setFocus] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={`input stripe-card${focus ? ' focus' : ''}${error ? ' invalid' : ''}`}>
        <Element
          id={id}
          options={{ style: STYLE, ...options }}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onChange={(e) => { setError(messageOf(e.error)); onState(e.complete); }}
        />
      </div>
      {error && <span className="error" role="alert">{error}</span>}
    </div>
  );
}

// Stripe card form for the booking payment. Card details stay inside Stripe's own fields and never reach our server.
// intentPath + intentBody ask the server for a PaymentIntent of the right amount; once the card is
// confirmed, onConfirmed(paymentIntentId) finishes the action (send the booking).
function Form({ intentPath, intentBody, total, label, disabled = false, onConfirmed, onCancel, cancelLabel = 'تراجع' }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [done, setDone] = useState({ number: false, expiry: false, cvc: false }); // filled in and valid
  const complete = done.number && done.expiry && done.cvc && name.trim();
  const mark = (key) => (ok) => setDone((d) => ({ ...d, [key]: ok }));
  const [error, setError] = useState('');

  const pay = async (e) => {
    e.preventDefault();
    if (!stripe || !elements || disabled) return;
    setBusy(true); setError('');
    try {
      const { clientSecret, paymentIntentId } = await api(intentPath, { method: 'POST', body: intentBody });
      const result = await stripe.confirmCardPayment(clientSecret, {
        payment_method: { card: elements.getElement(CardNumberElement), billing_details: { name: name.trim() } },
      });
      if (result.error) throw new Error(`ما تمّت عملية الدفع، وطلبك ما انبعت. ${messageOf(result.error)}`);
      await onConfirmed(paymentIntentId);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <form className="col" style={{ gap: 14 }} onSubmit={pay}>
      <StripeField as={CardNumberElement} label="رقم البطاقة" options={{ showIcon: true, disableLink: true }} onState={mark('number')} />
      <Field label="الاسم على البطاقة"><input className="input" autoComplete="cc-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="form-grid">
        <StripeField as={CardExpiryElement} label="تاريخ الانتهاء" options={{ placeholder: 'MM / YY' }} onState={mark('expiry')} />
        <StripeField as={CardCvcElement} label="رمز الأمان (CVC)" options={{ placeholder: '123' }} onState={mark('cvc')} />
      </div>
      <ErrorBox error={error} />
      <div className="row">
        <button type="submit" className={`btn lg${onCancel ? '' : ' block'}`} disabled={busy || disabled || !stripe || !complete}>{busy ? 'عم نتأكد من الدفع…' : label || `ادفع ${money(total)}`}</button>
        {onCancel && <button type="button" className="btn secondary" onClick={onCancel}>{cancelLabel}</button>}
      </div>
      <span className="muted small pay-note"><Icon name="lock" size={14} />بيانات بطاقتك بتروح لـ Stripe مباشرة، وما بتوصلنا ولا بنحفظها.</span>
      <div className="alert small">
        وضع الاختبار، ما في مصاري حقيقية. بطاقة بتنجح: <b className="ltr">4242 4242 4242 4242</b>، وبطاقة بتنرفض: <b className="ltr">4000 0000 0000 0002</b>. أي تاريخ مستقبلي وأي CVC.
      </div>
    </form>
  );
}

export default function StripePay(props) {
  if (!stripePromise) return <div className="alert red">الدفع عبر Stripe مفعّل بالسيرفر، بس ناقص VITE_STRIPE_PUBLISHABLE_KEY بملف client/.env.</div>;
  return <Elements stripe={stripePromise}><Form {...props} /></Elements>;
}
