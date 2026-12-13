import nodemailer from 'nodemailer';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { config } from '../config.js';

let io = null;
export function setIo(server) { io = server; }

const transporter = config.smtp.host
  ? nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
  })
  : null;

export async function sendEmail(to, subject, text) {
  if (!transporter) {
    console.log(`[email -> ${to}] ${subject}: ${text}`);
    return;
  }
  await transporter.sendMail({ from: config.smtp.from, to, subject, text });
}

// TweetSMS JSON API (Jawwal and Ooredoo): numbers without "+". It always answers HTTP 200; code 999 means accepted.
async function sendTweetSms(phone, text) {
  const { apiKey, sender, url } = config.tweetSms;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: apiKey, sender, message: text, to: String(phone).replace(/^\+/, '') }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (Number(data.code) !== 999) console.error('[sms] TweetSMS error', data.code ?? `HTTP ${res.status}`, data.msg || '');
}

export async function sendSms(phone, text) {
  if (config.tweetSms.apiKey) {
    try { await sendTweetSms(phone, text); } catch (e) { console.error('[sms] TweetSMS failed:', e.message); }
    return;
  }
  const { sid, token, from } = config.twilio;
  if (!sid || !token || !from) {
    console.log(`[sms -> ${phone}] ${text}`);
    return;
  }
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: phone, From: from, Body: text }),
  });
  if (!res.ok) console.error('[sms] Twilio error', res.status, await res.text());
}

// Every notification is saved, pushed in real time, and copied by email (SR-05.7). The email goes out in the
// background so the in-app push is never held up by the mail server; a mail failure is logged, not thrown.
export async function notify(userId, { title, body, link, type = 'general' }) {
  const n = await Notification.create({ user: userId, title, body, link, type });
  if (io) io.to(String(userId)).emit('notification', n);
  User.findById(userId).select('email status').lean()
    .then((user) => user && user.status !== 'deleted' && sendEmail(user.email, title, [body, link && `${config.clientUrl}${link}`].filter(Boolean).join('\n\n')))
    .catch((e) => console.error('[email] notification copy failed:', e.message));
  return n;
}

export async function notifyAdmins(payload) {
  const admins = await User.find({ role: 'admin' }).select('_id');
  await Promise.all(admins.map((a) => notify(a._id, payload)));
}
