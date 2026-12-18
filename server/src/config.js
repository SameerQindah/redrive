import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT || 5050),
  mongoUri: process.env.MONGO_URI || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  // AI assistant: Google Gemini when GEMINI_API_KEY is set (free tier, model in GEMINI_MODEL); otherwise Claude
  // when ANTHROPIC_API_KEY is set (or AI_ASSISTANT=on with an `ant auth login` profile).
  // Off (AI_ASSISTANT=off or no credentials): the assistant answers with built-in replies.
  ai: {
    provider: process.env.AI_ASSISTANT === 'off' ? null
      : process.env.GEMINI_API_KEY ? 'gemini'
        : process.env.ANTHROPIC_API_KEY || process.env.AI_ASSISTANT === 'on' ? 'claude' : null,
    geminiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    geminiBaseUrl: process.env.GEMINI_BASE_URL || undefined, // tests only: a mock server
  },
  // In development, OTP codes are returned in API responses so the flow can be tested without SMS/email providers.
  showDevCodes: process.env.SHOW_DEV_CODES !== 'false',
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || '',
  // Phone codes: Twilio Verify when TWILIO_VERIFY_SID is set (40 free checks in a 30-day trial, verified numbers only).
  // Other SMS, and codes Verify could not send: TweetSMS when TWEETSMS_API_KEY is set (Palestinian company, reaches Jawwal and Ooredoo), else Twilio,
  // else the message is printed in the console.
  tweetSms: {
    apiKey: process.env.TWEETSMS_API_KEY,
    sender: process.env.TWEETSMS_SENDER || 'TweetTEST', // a sender name that is active in the account
    url: process.env.TWEETSMS_URL || 'https://tweetsms.ps/api.php/office/sendsms', // changed by tests only
  },
  twilio: {
    sid: process.env.TWILIO_ACCOUNT_SID,
    token: process.env.TWILIO_AUTH_TOKEN,
    from: process.env.TWILIO_FROM,
    verifySid: process.env.TWILIO_VERIFY_SID,
    verifyUrl: process.env.TWILIO_VERIFY_URL || 'https://verify.twilio.com', // changed by tests only
  },
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER,
    pass: (process.env.SMTP_PASS || '').replace(/\s/g, ''), // Google shows app passwords in groups with spaces
    from: process.env.SMTP_FROM || `Redrive <${process.env.SMTP_USER || 'no-reply@redrive.ps'}>`,
  },
};

// Business rules (taken from the design)
export const rules = {
  commissionRate: 0.10,
  responseHours: 3, // working hours the company has to answer; counted from opening time outside hours
  freeCancelHoursAfterAccept: 24, // free cancellation after acceptance...
  freeCancelMinHoursBeforePickup: 24, // ...but the free window never runs past this many hours before pick-up
  shortNoticeHours: 48, // pick-up closer than this to acceptance gets only the short grace below
  shortNoticeFreeHours: 1,
  // Charge after the free window, by time left to pick-up when cancelling (SR-15.5): more than 14 days 10%;
  // 7 to 14 days (both included) 25%; 2 to 7 days (2 included) 50%; less than 48 hours 75%.
  // The first tier needs more than `days` days, the others at least `days` days.
  cancelFeeTiers: [{ days: 14, rate: 0.10 }, { days: 7, rate: 0.25 }, { days: 2, rate: 0.50 }, { days: 0, rate: 0.75 }],
  chatPerMinute: 10, // assistant messages per visitor, so one person can't use up the free AI quota
  checkoutLockMinutes: 30, // a car is held for one renter while they pay
  autoCompleteHours: 24, // an active rental completes on its own this long after the return time
  pickupReminderHours: 2,
  reminderAheadHours: 24, // advance reminders before pick-up and return (SR-05.2, SR-05.4)
  passwordSetupHours: 48, // lifetime of the set-password link sent to accounts made by the admin
  minRenterAge: 18, // renters younger than this cannot register (SR-01.9)
  reviewDays: 14, // both sides can review a completed rental for this many days // second reminder when the car was not picked up yet
  termsVersion: '2026-12', // bump when the rental terms text changes

  maxFailedLogins: 5,
  lockMinutes: 15,
  otpMinutes: 5, // phone and email verification codes
  resetMinutes: 15, // password reset codes
  resendCooldownSeconds: 60, // wait between two codes on the same channel
  maxCodesPerHour: 5, // codes sent per channel per hour
  maxCodeAttempts: 5, // wrong tries before a code is cancelled, so a 6-digit code cannot be guessed
  sessionHours: 24, // JWT lifetime

  rentalGapHours: 2, // free time kept between two rentals of the same car
  nearbyKm: 20, // radius of the "near me" search
};

// Rule numbers shown to users (terms page, assistant); the same values the API enforces.
export function publicPolicies() {
  const keys = ['responseHours', 'freeCancelHoursAfterAccept', 'freeCancelMinHoursBeforePickup', 'shortNoticeHours', 'shortNoticeFreeHours',
    'cancelFeeTiers', 'checkoutLockMinutes', 'autoCompleteHours', 'commissionRate', 'termsVersion',
    'otpMinutes', 'resetMinutes', 'resendCooldownSeconds', 'rentalGapHours', 'nearbyKm', 'reviewDays', 'minRenterAge'];
  return Object.fromEntries(keys.map((k) => [k, rules[k]]));
}
