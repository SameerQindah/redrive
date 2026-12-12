import { config } from '../config.js';
import { httpError } from '../middleware/error.js';

// Twilio Verify makes, texts and checks the phone codes itself, so we never see the code.
async function call(path, params) {
  const { sid, token, verifySid, verifyUrl } = config.twilio;
  return fetch(`${verifyUrl}/v2/Services/${verifySid}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10000),
  });
}

// True when Twilio accepted the text. False (trial numbers only, free units used up, Twilio down): use our own code.
export async function startPhoneCheck(phone) {
  const { sid, token, verifySid } = config.twilio;
  if (!sid || !token || !verifySid) return false;
  try {
    const res = await call('Verifications', { To: phone, Channel: 'sms' });
    if (res.ok) return true;
    const data = await res.json().catch(() => ({}));
    console.error('[sms] Twilio Verify error', res.status, data.code || '', data.message || '');
  } catch (e) {
    console.error('[sms] Twilio Verify failed:', e.message);
  }
  return false;
}

export async function phoneCodeIsRight(phone, code) {
  if (!/^\d{4,10}$/.test(code)) return false;
  let res;
  try { res = await call('VerificationCheck', { To: phone, Code: code }); } catch (e) {
    console.error('[sms] Twilio Verify failed:', e.message);
    throw httpError(503, 'ما قدرنا نتأكد من الكود هلأ. جرّب كمان مرة');
  }
  // 404: expired, already used, or too many wrong tries
  if (res.ok) return (await res.json()).status === 'approved';
  if (res.status === 404) return false;
  console.error('[sms] Twilio Verify check error', res.status);
  throw httpError(503, 'ما قدرنا نتأكد من الكود هلأ. جرّب كمان مرة');
}
