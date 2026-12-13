# Redrive — Web-Based Car Rental System

MERN platform that connects renters with licensed rental companies in Palestine.

## Structure
- `server/` Node.js + Express + MongoDB (Mongoose), JWT, Socket.io, uploads (multer)
- `client/` React (Vite) — Arabic RTL UI built from the Figma design
- `ml/` price estimation model: `train_price_model.py` (scikit-learn) exports `price_model.json`, which the backend evaluates.
  The shipped `price_model.json` holds placeholder coefficients. To train on real data, prepare a CSV with columns
  `brand, model, fuel, transmission, city, year, seats, daily_price` and run
  `python ml/train_price_model.py cars.csv ml/price_model.json` (prints MSE and R²; the server picks up the new file without a restart).
  `PRICE_MODEL_PATH` points the server at another file. If the file is missing, companies type the price by hand

## Run (development)
```bash
cd server && npm install && npm run dev     # API on http://localhost:5050
cd client && npm install && npm run dev     # Web on http://localhost:5173
```
Without `MONGO_URI` the API starts an in-memory MongoDB and fills it with test data (reset on every restart).

## Configuration
Copy `server/.env.example` to `server/.env`:
- `MONGO_URI` — MongoDB Atlas connection string
- `SMTP_*` — email, e.g. Gmail (`smtp.gmail.com`) with an app password; otherwise emails are printed in the server console. Mail to the demo accounts (`@redrive.ps`) is always printed
- `SHOW_DEV_CODES=true` — OTP codes are shown on screen for testing; set `false` in production

- `STRIPE_SECRET_KEY` — Stripe test key (`sk_test_...`); empty = built-in payment simulation
- `TWEETSMS_API_KEY` (and optional `TWEETSMS_SENDER`, default `TweetTEST`) — phone codes by SMS through TweetSMS, a Palestinian company that reaches Jawwal and Ooredoo. A new account can ask for 5 free SMS
- `TWILIO_VERIFY_SID` (with `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`) — phone codes through Twilio Verify: free 30-day trial, 40 checks, up to 5 verified numbers. Any other number falls back to the options here
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` — SMS through Twilio instead. With neither, SMS are printed in the console

`client/.env`:
- The map uses OpenStreetMap through Leaflet and needs no key
- `VITE_STRIPE_PUBLISHABLE_KEY` — Stripe test publishable key (`pk_test_...`)

Payments: with Stripe the renter is charged when sending the request; refunds go through the Stripe Refund API. Payouts to companies are recorded in the platform (Stripe Connect is not available to merchants in Palestine).

## Test accounts (seed data, password `Test1234!`)
| Role | Email |
|---|---|
| Admin | admin@redrive.ps |
| Rental company | najma@redrive.ps, riyada@redrive.ps, sahel@redrive.ps |
| Renter (verified) | omar@redrive.ps, layan@redrive.ps |
| Renter (pending review) | yousef@redrive.ps |

Sandbox card: any number like `4242 4242 4242 4242`; numbers ending in `0002` are declined.

## Business rules (from the project report; numbers live in `server/src/config.js`, served at `GET /api/policies`)
- Renter pays the full amount online; the platform holds it until the company answers. The car is held for the renter for 30 minutes at checkout.
- The company has 3 working hours (branch opening hours) to accept or reject; otherwise the request is rejected and refunded automatically. Accepting rejects overlapping pending requests.
- 2-hour gap between rentals of the same car. Each started 24 hours counts as one day.
- Renter cancellation: free while pending and for 24 hours after acceptance (never later than 24 hours before pick-up; 1 hour when pick-up was under 48 hours away). After that: more than 14 days before pick-up 10%, 7 to 14 days 25% (exactly 7 and exactly 14 included), 2 to 7 days 50% (exactly 2 days included), under 48 hours 75%.
- No extensions. A confirmed rental not picked up by its end becomes "Not Picked Up": the company keeps the amount minus commission.
- An active rental the company does not close completes automatically 24 hours after the return time.
- Commission 10%. Company earnings are grouped monthly; the admin transfers them to the company IBAN and records the reference. IBAN changes need admin approval.
- Renter and company rate each other within 14 days of the trip end.
- Every notification is in-app (real time) and by email. Reminders 24 hours before pick-up and return, at pick-up, 2 hours after a missed pick-up, and at return.
- Accounts created by the admin get a one-time 48-hour link to set the password. Admin accounts are verified at once; renter and company accounts have email and phone marked confirmed but stay unverified until they upload their documents (companies also branch details and IBAN) and the admin approves them. Blocking cancels the account's pending and confirmed rentals with a full refund.
- Reports (general, car, account) go to the admin, who reviews them and replies.
- Rental contract is signed at the company office.

## AI assistant
An LLM with one tool, the site's own car search, so it only suggests cars that are really available. It answers from the live policies, is open to guests, and cannot book, cancel or read accounts.
- Google Gemini (free tier): set `GEMINI_API_KEY` in `server/.env` (key from https://aistudio.google.com/apikey). Model: `GEMINI_MODEL`, default `gemini-3.5-flash-lite`. When the free daily limit is reached, the assistant falls back to built-in replies until it resets.
- Or Claude (`claude-opus-5-5`, paid): set `ANTHROPIC_API_KEY`. Gemini is used when both are set.
- Without a key the assistant answers with built-in replies.

## API
The endpoint names in the report (chapter 4) are served too, mapped onto the routes the client uses: e.g. `PUT /api/rentals/{id}/accept` → `POST /api/rentals/:id/accept`, `POST /api/chatbot/message` → `POST /api/chat`, `POST /api/cars/price-estimate` → `POST /api/cars/estimate-price`. The full list is in `server/src/routes/aliases.js`.
