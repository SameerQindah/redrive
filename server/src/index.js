import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { config, publicPolicies } from './config.js';
import Car from './models/Car.js';
import Payment from './models/Payment.js';
import Settlement from './models/Settlement.js';
import VerificationCode from './models/VerificationCode.js';
import { connectDb } from './services/db.js';
import { setIo } from './services/notify.js';
import { startScheduler } from './services/scheduler.js';
import Rental from './models/Rental.js';
import { uploadDir } from './middleware/upload.js';
import { verifiedFilePath } from './services/files.js';
import { errorHandler } from './middleware/error.js';
import authRoutes from './routes/auth.js';
import carRoutes from './routes/cars.js';
import rentalRoutes from './routes/rentals.js';
import companyRoutes from './routes/company.js';
import adminRoutes from './routes/admin.js';
import notificationRoutes from './routes/notifications.js';
import chatRoutes from './routes/chat.js';
import { reportAliases } from './routes/aliases.js';
import { backfillSeedPhotos } from './seed.js';
import reportRoutes from './routes/reports.js';

const app = express();
// Render puts a proxy in front of the server: take the visitor's address from its header (used by the chat limit).
if (process.env.RENDER) app.set('trust proxy', true);
app.use(cors({ origin: config.clientUrl }));
app.use(express.json({ limit: '1mb' }));
app.use('/uploads', express.static(uploadDir));
// Private documents: only through a signed, expiring link handed to the owner or the admin.
app.get('/api/files/:name', (req, res) => {
  const file = verifiedFilePath(req.params.name, req.query.exp, req.query.sig);
  if (!file) return res.status(403).json({ message: 'الرابط انتهى أو مش صحيح' });
  res.set('Cache-Control', 'private, no-store');
  return res.sendFile(file, (err) => { if (err && !res.headersSent) res.status(404).json({ message: 'الملف مش موجود' }); });
});

// Report endpoint names (PUT /api/rentals/:id/accept, /api/chatbot/message, ...) map onto the routes below.
app.use(reportAliases);
app.use('/api/auth', authRoutes);
app.use('/api/cars', carRoutes);
app.use('/api/rentals', rentalRoutes);
app.use('/api/company', companyRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/reports', reportRoutes);
app.get('/api/health', (req, res) => res.json({ ok: true }));

// Public rental policy numbers, so the terms shown to renters always match the rules the API enforces.
app.get('/api/policies', (req, res) => res.json(publicPolicies()));

// Production (e.g. the Render demo): serve the built React client from the same origin,
// so /api and socket.io keep working with relative URLs. Unknown non-API paths get index.html.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use('/assets', express.static(path.join(clientDist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(clientDist, { index: false }));
  app.get(/^\/(?!api\/|uploads\/|socket\.io\/).*/, (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

app.use(errorHandler);

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: config.clientUrl } });
io.use((socket, next) => {
  try {
    socket.userId = jwt.verify(socket.handshake.auth?.token, config.jwtSecret).id;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});
io.on('connection', (socket) => socket.join(String(socket.userId)));
setIo(io);

const inMemory = await connectDb();
// Payments used to be unique per rental; extensions and late fees add more per rental,
// so drop the old unique index on existing databases (Atlas) and create the new ones.
await Payment.syncIndexes().catch((err) => console.error('[db] payment indexes:', err.message));
// Codes moved from one TTL on expiresAt to a purge time that keeps the hourly send history.
await VerificationCode.syncIndexes().catch((err) => console.error('[db] code indexes:', err.message));
if (inMemory) {
  const { seed, TEST_PASSWORD } = await import('./seed.js');
  const { seedCompanies } = await import('./seedCompanies.js');
  await seed();
  await seedCompanies(TEST_PASSWORD);
}
// Cars got a GeoJSON point (near-me search) and a unique normalized plate; fill them on older cars first.
await Car.backfillDerived().catch((err) => console.error('[db] car backfill:', err.message));
// Demo cars seeded before the car photos existed get their photo (cars that have photos are not touched).
await backfillSeedPhotos().then((n) => n && console.log(`[db] added photos to ${n} demo car(s)`)).catch((err) => console.error('[db] seed photos:', err.message));
await Car.syncIndexes().catch((err) => console.error('[db] car indexes:', err.message));
await Settlement.syncIndexes().catch((err) => console.error('[db] settlement indexes:', err.message));

// The report calls it "Not Picked Up"; older databases used no_show.
await Rental.updateMany({ status: 'no_show' }, { $set: { status: 'not_picked_up' } }).catch((err) => console.error('[db] status rename:', err.message));
startScheduler();

server.listen(config.port, () => console.log(`[api] http://localhost:${config.port}`));
