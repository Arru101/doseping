import http from 'http';
import fs from 'fs';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env';
import { apiRateLimit } from './middleware/rateLimiter';
import { initSocketServer, emitToAdmins, emitToBroadcast } from './socket/socketServer';
import { settingsCache } from './services/settingsCache';
import { refreshPolicyMatcher, refreshSpatialIndex } from './services/broadcastEngine';
import { expiryScheduler } from './services/expiryScheduler';
import authRoutes from './routes/auth';
import userRoutes from './routes/user';
import pharmacistRoutes from './routes/pharmacist';
import adminRoutes from './routes/admin';

// Ensure upload directories exist
fs.mkdirSync(env.uploadDir, { recursive: true });

const app = express();
const server = http.createServer(app);

// Security headers & CORS
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(
  cors({
    origin: [
      env.clientOrigin,
      'https://doseping-one.vercel.app',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
    ],
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));
app.use(apiRateLimit);

// Serve sanitized uploaded files (EXIF-stripped)
app.use('/uploads', express.static(env.uploadDir, { maxAge: '1d' }));

// Health check (liveness + in-memory engine stats)
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'doseping-server',
    timestamp: new Date().toISOString(),
    settings: settingsCache.get(),
  });
});

// Mount routes
app.use('/api/auth', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/pharmacist', pharmacistRoutes);
app.use('/api/admin', adminRoutes);

// Global error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[server error]', err);
  res.status(500).json({ error: 'Internal server error.' });
});

// Wire Socket.IO & Min-Heap expiry callback
initSocketServer(server);
expiryScheduler.setHandler((broadcastId) => {
  emitToBroadcast(broadcastId, 'broadcast:expired', { broadcastId });
  emitToAdmins('admin:broadcast_updated', { id: broadcastId, status: 'EXPIRED' });
});

async function bootstrap() {
  try {
    await settingsCache.reloadFromDb();
    const pharmacyCount = await refreshSpatialIndex();
    const ruleCount = await refreshPolicyMatcher();
    await expiryScheduler.bootstrapOpenBroadcasts();
    console.log(
      `[DosePing] Engines ready: ${pharmacyCount} verified pharmacies indexed, ${ruleCount} policy rules compiled.`
    );
  } catch (err) {
    console.warn(
      '[DosePing] Database warmup skipped (verify MySQL is running and migrations/seed applied):',
      (err as Error).message
    );
  }

  server.listen(env.port, () => {
    console.log(`[DosePing] API + Socket.IO listening on http://localhost:${env.port}`);
  });
}

void bootstrap();
