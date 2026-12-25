import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { env } from '../config/env';
import { requireAuth } from '../middleware/auth';
import { broadcastRateLimit } from '../middleware/rateLimiter';
import { maintenanceGate } from '../middleware/maintenance';
import { settingsCache } from '../services/settingsCache';
import { policyMatcher } from '../utils/policyMatcher';
import { pharmacySpatialIndex } from '../utils/geo';
import { createCaptchaChallenge, verifyCaptchaChallenge } from '../utils/captcha';
import { saveSanitizedFile, validateAndSanitizeUpload } from '../utils/uploadGuard';
import { expiryScheduler } from '../services/expiryScheduler';
import { emitToAdmins, emitToPharmacy } from '../socket/socketServer';
import { logAudit } from '../services/auditService';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // Dynamic cap enforced by validateAndSanitizeUpload
});

// Public live config subset (radius, TTL, maintenance, captcha)
router.get('/config', (_req, res) => {
  const s = settingsCache.get();
  res.json({
    searchRadiusKm: s.searchRadiusKm,
    requestTtlSeconds: s.requestTtlSeconds,
    maxUploadMb: s.maxUploadMb,
    captchaEnabled: s.captchaEnabled,
    maintenanceMode: s.maintenanceMode,
    rxStrictMode: s.rxStrictMode,
  });
});

// Abuse protection challenge
router.get('/captcha', (_req, res) => {
  res.json(createCaptchaChallenge());
});

// Instant O(L) Trie + Levenshtein prescription-required classification
router.post('/classify', (req, res) => {
  const query = String(req.body?.query || '');
  const result = policyMatcher.classify(query);
  res.json({
    ...result,
    rxStrictMode: settingsCache.get().rxStrictMode,
  });
});

// Upload a photo of medicine/packaging (magic bytes + EXIF stripped)
router.post(
  '/upload-medicine-photo',
  requireAuth,
  maintenanceGate,
  upload.single('file'),
  async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No image file provided.' });
        return;
      }
      const maxBytes = settingsCache.get().maxUploadMb * 1024 * 1024;
      const validated = validateAndSanitizeUpload(req.file.buffer, {
        maxBytes,
        allowPdf: false,
      });
      const relPath = saveSanitizedFile(env.uploadDir, 'medicine-photos', validated);
      res.status(201).json({
        imagePath: relPath,
        imageUrl: `/uploads/${relPath}`,
        mimeType: validated.safeMime,
        sizeBytes: validated.sizeBytes,
        exifStripped: validated.exifStripped,
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  }
);

const createBroadcastSchema = z.object({
  medicineQuery: z.string().min(2).max(200),
  imagePath: z.string().max(400).optional().nullable(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusKm: z.number().min(0.5).max(15).optional(),
  hasPrescriptionPendingUpload: z.boolean().optional(),
  captcha: z
    .object({
      challengeId: z.string(),
      answer: z.string(),
      expiresAt: z.number(),
      signature: z.string(),
    })
    .optional(),
});

// Create & fan out a real-time 3 km broadcast
router.post(
  '/broadcasts',
  requireAuth,
  maintenanceGate,
  broadcastRateLimit,
  upload.single('prescription'),
  async (req, res) => {
    try {
      // Support both JSON and multipart/form-data (for inline prescription upload)
      const rawBody =
        typeof req.body?.payload === 'string' ? JSON.parse(req.body.payload) : req.body;

      const parsed = createBroadcastSchema.safeParse({
        ...rawBody,
        latitude: Number(rawBody?.latitude),
        longitude: Number(rawBody?.longitude),
        radiusKm: rawBody?.radiusKm ? Number(rawBody.radiusKm) : undefined,
      });
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0].message });
        return;
      }

      const settings = settingsCache.get();

      // Abuse protection / CAPTCHA gate
      if (settings.captchaEnabled) {
        if (!parsed.data.captcha || !verifyCaptchaChallenge(parsed.data.captcha)) {
          res.status(400).json({
            error: 'Invalid or expired security CAPTCHA challenge. Please try again.',
          });
          return;
        }
      }

      // Policy classification check
      const classification = policyMatcher.classify(parsed.data.medicineQuery);

      if (classification.blockBroadcast) {
        const blocked = await prisma.broadcastRequest.create({
          data: {
            userId: req.user!.userId,
            medicineQuery: parsed.data.medicineQuery,
            imagePath: parsed.data.imagePath || null,
            latitude: parsed.data.latitude,
            longitude: parsed.data.longitude,
            radiusKm: parsed.data.radiusKm ?? settings.searchRadiusKm,
            ttlSeconds: settings.requestTtlSeconds,
            classification: classification.category,
            matchedRuleKeyword: classification.matchedKeyword,
            requiresRx: true,
            status: 'BLOCKED',
            flagReason: classification.reason,
            expiresAt: new Date(),
            closedAt: new Date(),
          },
        });
        logAudit({
          actorId: req.user!.userId,
          actorRole: req.user!.role,
          actorEmail: req.user!.email,
          action: 'BROADCAST_BLOCKED_POLICY',
          entityType: 'BROADCAST',
          entityId: blocked.id,
          ipAddress: req.ip,
          metadata: {
            query: parsed.data.medicineQuery,
            category: classification.category,
            keyword: classification.matchedKeyword,
          },
        });
        res.status(403).json({
          error: classification.reason,
          classification,
          broadcastId: blocked.id,
        });
        return;
      }

      let rxValidated: ReturnType<typeof validateAndSanitizeUpload> | null = null;
      if (req.file) {
        rxValidated = validateAndSanitizeUpload(req.file.buffer, {
          maxBytes: settings.maxUploadMb * 1024 * 1024,
          allowPdf: true,
        });
      }

      // Block Schedule H/H1/X/Controlled unverified requests without prescription when strict mode is ON
      if (classification.requiresRx && settings.rxStrictMode && !rxValidated) {
        res.status(422).json({
          error: `${classification.category} medicine requires a valid prescription upload before broadcasting.`,
          requiresPrescription: true,
          classification,
        });
        return;
      }

      const radiusKm = Math.min(
        parsed.data.radiusKm ?? settings.searchRadiusKm,
        Math.max(settings.searchRadiusKm, 10)
      );
      const ttlSeconds = settings.requestTtlSeconds;
      const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

      // O(k) Spatial Grid + exact Haversine fan-out
      const nearby = pharmacySpatialIndex.findWithinRadius(
        parsed.data.latitude,
        parsed.data.longitude,
        radiusKm,
        true
      );

      const broadcast = await prisma.broadcastRequest.create({
        data: {
          userId: req.user!.userId,
          medicineQuery: parsed.data.medicineQuery.trim(),
          imagePath: parsed.data.imagePath || null,
          latitude: parsed.data.latitude,
          longitude: parsed.data.longitude,
          radiusKm,
          ttlSeconds,
          classification: classification.category,
          matchedRuleKeyword: classification.matchedKeyword,
          requiresRx: classification.requiresRx,
          rxUploaded: Boolean(rxValidated),
          status: 'OPEN',
          notifiedCount: nearby.length,
          expiresAt,
        },
      });

      let rxRecord = null;
      if (rxValidated && req.file) {
        const relPath = saveSanitizedFile(env.uploadDir, 'prescriptions', rxValidated);
        rxRecord = await prisma.prescriptionUpload.create({
          data: {
            broadcastId: broadcast.id,
            userId: req.user!.userId,
            storagePath: relPath,
            originalName: req.file.originalname.slice(0, 190),
            mimeType: rxValidated.safeMime,
            sizeBytes: rxValidated.sizeBytes,
            sha256Hash: rxValidated.sha256Hash,
            exifStripped: rxValidated.exifStripped,
            status: 'PENDING',
          },
        });
      }

      // Register in O(log N) Min-Heap expiry scheduler
      expiryScheduler.schedule(broadcast.id, expiresAt);

      const fanOutPayload = {
        id: broadcast.id,
        medicineQuery: broadcast.medicineQuery,
        imageUrl: broadcast.imagePath ? `/uploads/${broadcast.imagePath}` : null,
        classification: broadcast.classification,
        requiresRx: broadcast.requiresRx,
        rxUploaded: broadcast.rxUploaded,
        rxUrl: rxRecord ? `/uploads/${rxRecord.storagePath}` : null,
        radiusKm: Number(broadcast.radiusKm),
        ttlSeconds: broadcast.ttlSeconds,
        expiresAt: broadcast.expiresAt.toISOString(),
        createdAt: broadcast.createdAt.toISOString(),
        notifiedCount: nearby.length,
        userAreaLat: Number(broadcast.latitude),
        userAreaLng: Number(broadcast.longitude),
      };

      // Fan out simultaneously over WebSockets to every verified online pharmacy in radius
      for (const p of nearby) {
        emitToPharmacy(p.id, 'broadcast:new', {
          ...fanOutPayload,
          distanceKm: p.distanceKm,
        });
      }

      // Stream to Admin Live Operations Monitor
      emitToAdmins('admin:broadcast_created', {
        ...fanOutPayload,
        userEmail: req.user!.email,
        userName: req.user!.fullName,
        status: broadcast.status,
      });

      logAudit({
        actorId: req.user!.userId,
        actorRole: req.user!.role,
        actorEmail: req.user!.email,
        action: 'BROADCAST_CREATED',
        entityType: 'BROADCAST',
        entityId: broadcast.id,
        ipAddress: req.ip,
        metadata: {
          query: broadcast.medicineQuery,
          radiusKm,
          notifiedCount: nearby.length,
          classification: broadcast.classification,
          rxUploaded: broadcast.rxUploaded,
        },
      });

      res.status(201).json({
        broadcast: {
          ...broadcast,
          latitude: Number(broadcast.latitude),
          longitude: Number(broadcast.longitude),
          radiusKm: Number(broadcast.radiusKm),
          imageUrl: broadcast.imagePath ? `/uploads/${broadcast.imagePath}` : null,
          rxUrl: rxRecord ? `/uploads/${rxRecord.storagePath}` : null,
          responses: [],
        },
        classification,
        nearbyPreview: nearby.map((n) => ({
          id: n.id,
          name: n.name,
          distanceKm: n.distanceKm,
          isFeatured: n.isFeatured,
          promoBadge: n.promoBadge,
        })),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  }
);

// List user's own broadcasts with live responses
router.get('/broadcasts', requireAuth, async (req, res) => {
  const list = await prisma.broadcastRequest.findMany({
    where: { userId: req.user!.userId },
    orderBy: { createdAt: 'desc' },
    take: 25,
    include: {
      responses: {
        orderBy: { compositeScore: 'desc' },
        include: {
          pharmacy: {
            select: {
              id: true,
              name: true,
              address: true,
              city: true,
              phone: true,
              latitude: true,
              longitude: true,
              isFeatured: true,
              promoBadge: true,
              rating: true,
            },
          },
        },
      },
      prescriptions: {
        select: { id: true, storagePath: true, status: true, verificationNote: true },
      },
    },
  });

  res.json({
    broadcasts: list.map((b) => ({
      ...b,
      latitude: Number(b.latitude),
      longitude: Number(b.longitude),
      radiusKm: Number(b.radiusKm),
      imageUrl: b.imagePath ? `/uploads/${b.imagePath}` : null,
      rxUrl: b.prescriptions[0] ? `/uploads/${b.prescriptions[0].storagePath}` : null,
      responses: b.responses.map((r) => ({
        ...r,
        price: r.price ? Number(r.price) : null,
        distanceKm: Number(r.distanceKm),
        compositeScore: Number(r.compositeScore),
        pharmacy: {
          ...r.pharmacy,
          latitude: Number(r.pharmacy.latitude),
          longitude: Number(r.pharmacy.longitude),
          rating: Number(r.pharmacy.rating),
        },
      })),
    })),
  });
});

// Close a broadcast manually
router.post('/broadcasts/:id/close', requireAuth, async (req, res) => {
  const existing = await prisma.broadcastRequest.findFirst({
    where: { id: String(req.params.id), userId: req.user!.userId },
  });
  if (!existing) {
    res.status(404).json({ error: 'Broadcast not found.' });
    return;
  }
  expiryScheduler.cancel(existing.id);
  const updated = await prisma.broadcastRequest.update({
    where: { id: existing.id },
    data: { status: 'CLOSED', closedAt: new Date() },
  });
  emitToAdmins('admin:broadcast_updated', { id: updated.id, status: updated.status });
  res.json({ broadcast: updated });
});

export default router;
