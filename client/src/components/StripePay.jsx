import { useState } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import { CardElement, Elements, useElements, useStripe } from '@stripe/react-stripe-js';
import { api } from '../api.js';
import { ErrorBox } from './ui.jsx';
import { money } from '../labels.js';

const KEY = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY;
const stripePromise = KEY ? loadStripe(KEY, { locale: 'ar' }) : null;

// Stripe card form for the booking payment. Card details stay inside Stripe's own field and never reach our server.
// intentPath + intentBody ask the server for a PaymentIntent of the right amount; once the card is
// confirmed, onConfirmed(paymentIntentId) finishes the action (send the booking).
function Form({ intentPath, intentBody, total, label, disabled = false, onConfirmed, onCancel, cancelLabel = 'تراجع' }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false); // number, expiry and CVC all filled in and valid
  const [error, setError] = useState('');

  const pay = async (e) => {
    e.preventDefault();
    if (!stripe || !elements || disabled) return;
    setBusy(true); setError('');
    try {
      const { clientSecret, paymentIntentId } = await api(intentPath, { method: 'POST', body: intentBody });
      const result = await stripe.confirmCardPayment(clientSecret, { payment_method: { card: elements.getElement(CardElement) } });
      if (result.error) throw new Error(`ما تمّت عملية الدفع، وطلبك ما انبعت. ${result.error.message}`);
      await onConfirmed(paymentIntentId);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <form className="col" style={{ gap: 14 }} onSubmit={pay}>
      <ErrorBox error={error} />
      <div className="input stripe-card">
        <CardElement onChange={(e) => { setComplete(e.complete); setError(e.error?.message || ''); }} options={{ hidePostalCode: true, style: { base: { fontSize: '16px', color: '#0F1A2E' } } }} />
      </div>
      <span className="muted small">وضع الاختبار (Stripe Test): استعمل البطاقة <span className="ltr">4242 4242 4242 4242</span> بأي تاريخ مستقبلي وأي CVC. والبطاقة <span className="ltr">4000 0000 0000 0002</span> بتنرفض.</span>
      <div className="row">
        <button type="submit" className="btn" disabled={busy || disabled || !stripe || !complete}>{busy ? 'عم نتأكد من الدفع…' : label || `ادفع ${money(total)}`}</button>
        {onCancel && <button type="button" className="btn secondary" onClick={onCancel}>{cancelLabel}</button>}
      </div>
    </form>
  );
}

export default function StripePay(props) {
  if (!stripePromise) return <div className="alert red">الدفع عبر Stripe مفعّل بالسيرفر، بس ناقص VITE_STRIPE_PUBLISHABLE_KEY بملف client/.env.</div>;
  return <Elements stripe={stripePromise}><Form {...props} /></Elements>;
}
