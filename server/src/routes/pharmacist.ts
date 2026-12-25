import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { env } from '../config/env';
import { requireAuth, requireRole } from '../middleware/auth';
import { maintenanceGate } from '../middleware/maintenance';
import { computeBlindIndex, encryptSecret, maskIdNumber } from '../utils/crypto';
import {
  buildGoogleMapsDirectionsUrl,
  computeCompositeScore,
  encodeGeohash,
  haversineDistanceKm,
} from '../utils/geo';
import { saveSanitizedFile, validateAndSanitizeUpload } from '../utils/uploadGuard';
import { settingsCache } from '../services/settingsCache';
import { syncPharmacyInSpatialIndex } from '../services/broadcastEngine';
import { emitToAdmins, emitToBroadcast, emitToUser } from '../socket/socketServer';
import { logAudit } from '../services/auditService';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

router.use(requireAuth, requireRole('PHARMACIST', 'ADMIN'));

// Get current pharmacist's profile & uploaded verification documents
router.get('/profile', async (req, res) => {
  const pharmacy = await prisma.pharmacy.findUnique({
    where: { ownerUserId: req.user!.userId },
    include: {
      documents: { orderBy: { uploadedAt: 'desc' } },
      promotions: { where: { isActive: true }, orderBy: { createdAt: 'desc' } },
    },
  });

  if (!pharmacy) {
    res.json({ pharmacy: null });
    return;
  }

  res.json({
    pharmacy: {
      id: pharmacy.id,
      name: pharmacy.name,
      address: pharmacy.address,
      city: pharmacy.city,
      pincode: pharmacy.pincode,
      latitude: Number(pharmacy.latitude),
      longitude: Number(pharmacy.longitude),
      phone: pharmacy.phone,
      shopLicenseNo: pharmacy.shopLicenseNo,
      pharmacistLicenseNo: pharmacy.pharmacistLicenseNo,
      maskedIdRef: pharmacy.maskedIdRef, // Never expose encrypted token or raw ID
      verificationStatus: pharmacy.verificationStatus,
      rejectionReason: pharmacy.rejectionReason,
      reuploadRequested: pharmacy.reuploadRequested,
      isOnline: pharmacy.isOnline,
      isFeatured: pharmacy.isFeatured,
      promoBadge: pharmacy.promoBadge,
      avgResponseMs: pharmacy.avgResponseMs,
      totalMatches: pharmacy.totalMatches,
      rating: Number(pharmacy.rating),
      documents: pharmacy.documents.map((d) => ({
        ...d,
        url: `/uploads/${d.storagePath}`,
      })),
      promotions: pharmacy.promotions.map((p) => ({
        ...p,
        boostWeight: Number(p.boostWeight),
      })),
    },
  });
});

const onboardSchema = z.object({
  name: z.string().min(2).max(160),
  address: z.string().min(5).max(300),
  city: z.string().min(2).max(100),
  pincode: z.string().min(4).max(16),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  phone: z.string().min(7).max(24),
  shopLicenseNo: z.string().min(3).max(80),
  pharmacistLicenseNo: z.string().min(3).max(80),
  rawGovernmentId: z.string().min(4).max(32), // Encrypted + masked immediately, never persisted raw
});

// Register or update pharmacy onboarding application
router.post('/onboard', maintenanceGate, async (req, res) => {
  const parsed = onboardSchema.safeParse({
    ...req.body,
    latitude: Number(req.body?.latitude),
    longitude: Number(req.body?.longitude),
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const d = parsed.data;
  const geohash6 = encodeGeohash(d.latitude, d.longitude, 6);
  const maskedIdRef = maskIdNumber(d.rawGovernmentId);
  const idTokenEnc = encryptSecret(d.rawGovernmentId.replace(/\s+/g, ''));
  const idBlindIndex = computeBlindIndex(d.rawGovernmentId);

  const existing = await prisma.pharmacy.findUnique({
    where: { ownerUserId: req.user!.userId },
  });

  if (existing) {
    const updated = await prisma.pharmacy.update({
      where: { id: existing.id },
      data: {
        name: d.name,
        address: d.address,
        city: d.city,
        pincode: d.pincode,
        latitude: d.latitude,
        longitude: d.longitude,
        geohash6,
        phone: d.phone,
        shopLicenseNo: d.shopLicenseNo,
        pharmacistLicenseNo: d.pharmacistLicenseNo,
        maskedIdRef,
        idTokenEnc,
        idBlindIndex,
        verificationStatus:
          existing.verificationStatus === 'VERIFIED' ? 'VERIFIED' : 'UNDER_REVIEW',
        reuploadRequested: false,
      },
    });
    await syncPharmacyInSpatialIndex(updated.id);
    logAudit({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      actorEmail: req.user!.email,
      action: 'PHARMACY_PROFILE_UPDATED',
      entityType: 'PHARMACY',
      entityId: updated.id,
      ipAddress: req.ip,
      metadata: { maskedIdRef, city: d.city },
    });
    res.json({
      pharmacy: { ...updated, idTokenEnc: undefined, idBlindIndex: undefined },
    });
    return;
  }

  // Ensure no duplicate government ID blind index
  const duplicateId = await prisma.pharmacy.findUnique({ where: { idBlindIndex } });
  if (duplicateId) {
    res.status(409).json({
      error: 'A pharmacy is already registered with this government ID reference.',
    });
    return;
  }

  const pharmacy = await prisma.pharmacy.create({
    data: {
      ownerUserId: req.user!.userId,
      name: d.name,
      address: d.address,
      city: d.city,
      pincode: d.pincode,
      latitude: d.latitude,
      longitude: d.longitude,
      geohash6,
      phone: d.phone,
      shopLicenseNo: d.shopLicenseNo,
      pharmacistLicenseNo: d.pharmacistLicenseNo,
      maskedIdRef,
      idTokenEnc,
      idBlindIndex,
      verificationStatus: 'PENDING',
    },
  });

  emitToAdmins('admin:verification_updated', {
    pharmacyId: pharmacy.id,
    name: pharmacy.name,
    status: pharmacy.verificationStatus,
  });

  logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    actorEmail: req.user!.email,
    action: 'PHARMACY_ONBOARDED',
    entityType: 'PHARMACIES',
    entityId: pharmacy.id,
    ipAddress: req.ip,
    metadata: { maskedIdRef, city: d.city },
  });

  res.status(201).json({
    pharmacy: { ...pharmacy, idTokenEnc: undefined, idBlindIndex: undefined },
  });
});

// Upload verification document (LIVE_STORE_PHOTO, SHOP_LICENSE, PHARMACIST_LICENSE, MASKED_ID_PROOF)
router.post('/documents', maintenanceGate, upload.single('file'), async (req, res) => {
  try {
    const docType = z
      .enum(['LIVE_STORE_PHOTO', 'SHOP_LICENSE', 'PHARMACIST_LICENSE', 'MASKED_ID_PROOF'])
      .parse(req.body?.docType);

    if (!req.file) {
      res.status(400).json({ error: 'File is required.' });
      return;
    }

    const pharmacy = await prisma.pharmacy.findUnique({
      where: { ownerUserId: req.user!.userId },
    });
    if (!pharmacy) {
      res.status(400).json({ error: 'Complete pharmacy details before uploading documents.' });
      return;
    }

    const maxBytes = settingsCache.get().maxUploadMb * 1024 * 1024;
    const validated = validateAndSanitizeUpload(req.file.buffer, {
      maxBytes,
      allowPdf: docType !== 'LIVE_STORE_PHOTO',
    });
    const relPath = saveSanitizedFile(env.uploadDir, 'verification-docs', validated);

    const doc = await prisma.verificationDocument.create({
      data: {
        pharmacyId: pharmacy.id,
        docType,
        storagePath: relPath,
        originalName: req.file.originalname.slice(0, 190),
        mimeType: validated.safeMime,
        sizeBytes: validated.sizeBytes,
        sha256Hash: validated.sha256Hash,
        exifStripped: validated.exifStripped,
        status: 'PENDING',
      },
    });

    if (pharmacy.verificationStatus === 'PENDING') {
      await prisma.pharmacy.update({
        where: { id: pharmacy.id },
        data: { verificationStatus: 'UNDER_REVIEW', reuploadRequested: false },
      });
    }

    emitToAdmins('admin:verification_updated', {
      pharmacyId: pharmacy.id,
      docType,
    });

    logAudit({
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      actorEmail: req.user!.email,
      action: 'VERIFICATION_DOC_UPLOADED',
      entityType: 'VERIFICATION_DOCUMENT',
      entityId: doc.id,
      ipAddress: req.ip,
      metadata: { pharmacyId: pharmacy.id, docType, exifStripped: validated.exifStripped },
    });

    res.status(201).json({
      document: { ...doc, url: `/uploads/${doc.storagePath}` },
    });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// Toggle online/offline receiving status
router.patch('/status', async (req, res) => {
  const isOnline = Boolean(req.body?.isOnline);
  const pharmacy = await prisma.pharmacy.findUnique({
    where: { ownerUserId: req.user!.userId },
  });
  if (!pharmacy) {
    res.status(404).json({ error: 'Pharmacy profile not found.' });
    return;
  }
  const updated = await prisma.pharmacy.update({
    where: { id: pharmacy.id },
    data: { isOnline },
  });
  await syncPharmacyInSpatialIndex(updated.id);
  res.json({ isOnline: updated.isOnline });
});

// Live incoming broadcasts within this verified pharmacy's radius
router.get('/incoming', async (req, res) => {
  const pharmacy = await prisma.pharmacy.findUnique({
    where: { ownerUserId: req.user!.userId },
  });
  if (!pharmacy || pharmacy.verificationStatus !== 'VERIFIED') {
    res.json({ incoming: [], verified: false });
    return;
  }

  const openRequests = await prisma.broadcastRequest.findMany({
    where: {
      status: { in: ['OPEN', 'MATCHED'] },
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
    take: 40,
    include: {
      responses: { where: { pharmacyId: pharmacy.id } },
      prescriptions: { select: { id: true, storagePath: true, status: true } },
    },
  });

  const pLat = Number(pharmacy.latitude);
  const pLng = Number(pharmacy.longitude);

  const incoming = openRequests
    .map((b) => {
      const dist = haversineDistanceKm(pLat, pLng, Number(b.latitude), Number(b.longitude));
      if (dist > Number(b.radiusKm)) return null;
      return {
        id: b.id,
        medicineQuery: b.medicineQuery,
        imageUrl: b.imagePath ? `/uploads/${b.imagePath}` : null,
        classification: b.classification,
        requiresRx: b.requiresRx,
        rxUploaded: b.rxUploaded,
        rxUrl: b.prescriptions[0] ? `/uploads/${b.prescriptions[0].storagePath}` : null,
        distanceKm: Number(dist.toFixed(3)),
        radiusKm: Number(b.radiusKm),
        ttlSeconds: b.ttlSeconds,
        expiresAt: b.expiresAt.toISOString(),
        createdAt: b.createdAt.toISOString(),
        myResponse: b.responses[0]
          ? {
              ...b.responses[0],
              price: b.responses[0].price ? Number(b.responses[0].price) : null,
            }
          : null,
      };
    })
    .filter(Boolean);

  res.json({ incoming, verified: true });
});

const respondSchema = z.object({
  available: z.boolean(),
  price: z.number().min(0).max(500000).optional().nullable(),
  quantityNote: z.string().max(80).optional().nullable(),
  pickupWindow: z.string().max(80).optional().nullable(),
  rxVerifyNote: z.string().max(300).optional().nullable(),
});

// Pharmacist responds "Yes, Available" / "No" in real time
router.post('/broadcasts/:id/respond', maintenanceGate, async (req, res) => {
  const rawPrice = req.body?.price;
  const parsed = respondSchema.safeParse({
    ...req.body,
    price:
      rawPrice !== undefined && rawPrice !== null && rawPrice !== ''
        ? Number(rawPrice)
        : null,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const pharmacy = await prisma.pharmacy.findUnique({
    where: { ownerUserId: req.user!.userId },
    include: { promotions: { where: { isActive: true }, take: 1 } },
  });
  if (!pharmacy || pharmacy.verificationStatus !== 'VERIFIED') {
    res.status(403).json({ error: 'Only verified pharmacies can respond to broadcasts.' });
    return;
  }

  const broadcast = await prisma.broadcastRequest.findUnique({
    where: { id: String(req.params.id) },
  });
  if (!broadcast) {
    res.status(404).json({ error: 'Broadcast not found.' });
    return;
  }
  if (broadcast.expiresAt < new Date() || !['OPEN', 'MATCHED'].includes(broadcast.status)) {
    res.status(409).json({ error: 'This broadcast has expired or closed.' });
    return;
  }

  if (broadcast.requiresRx && parsed.data.available && !parsed.data.rxVerifyNote?.trim()) {
    res.status(400).json({
      error: 'Prescription verification note is required before confirming restricted medicine pickup.',
    });
    return;
  }

  const distanceKm = Number(
    haversineDistanceKm(
      Number(pharmacy.latitude),
      Number(pharmacy.longitude),
      Number(broadcast.latitude),
      Number(broadcast.longitude)
    ).toFixed(3)
  );
  const responseTimeMs = Math.max(200, Date.now() - broadcast.createdAt.getTime());
  const promoBoost = pharmacy.promotions[0] ? Number(pharmacy.promotions[0].boostWeight) : 1.0;

  const compositeScore = computeCompositeScore({
    distanceKm,
    radiusKm: Number(broadcast.radiusKm),
    responseTimeMs,
    isFeatured: pharmacy.isFeatured,
    promoBoostWeight: promoBoost,
    rating: Number(pharmacy.rating),
  });

  const mapsUrl = buildGoogleMapsDirectionsUrl(
    Number(pharmacy.latitude),
    Number(pharmacy.longitude),
    Number(broadcast.latitude),
    Number(broadcast.longitude)
  );

  const response = await prisma.broadcastResponse.upsert({
    where: {
      broadcastId_pharmacyId: {
        broadcastId: broadcast.id,
        pharmacyId: pharmacy.id,
      },
    },
    update: {
      available: parsed.data.available,
      price: parsed.data.price,
      quantityNote: parsed.data.quantityNote || null,
      pickupWindow: parsed.data.pickupWindow || null,
      rxVerifyNote: parsed.data.rxVerifyNote || null,
      responseTimeMs,
      compositeScore,
      mapsUrl,
    },
    create: {
      broadcastId: broadcast.id,
      pharmacyId: pharmacy.id,
      available: parsed.data.available,
      price: parsed.data.price,
      quantityNote: parsed.data.quantityNote || null,
      pickupWindow: parsed.data.pickupWindow || null,
      rxVerifyNote: parsed.data.rxVerifyNote || null,
      distanceKm,
      responseTimeMs,
      compositeScore,
      mapsUrl,
    },
  });

  // Update broadcast aggregate metrics & pharmacy avg response speed
  const totalRes = await prisma.broadcastResponse.count({
    where: { broadcastId: broadcast.id },
  });
  await prisma.broadcastRequest.update({
    where: { id: broadcast.id },
    data: {
      status: parsed.data.available ? 'MATCHED' : broadcast.status,
      responseCount: totalRes,
      firstResponseMs: broadcast.firstResponseMs ?? responseTimeMs,
    },
  });

  if (parsed.data.available) {
    const newAvg = Math.round(pharmacy.avgResponseMs * 0.7 + responseTimeMs * 0.3);
    await prisma.pharmacy.update({
      where: { id: pharmacy.id },
      data: {
        totalMatches: { increment: 1 },
        avgResponseMs: newAvg,
      },
    });
    if (broadcast.requiresRx && parsed.data.rxVerifyNote) {
      await prisma.prescriptionUpload.updateMany({
        where: { broadcastId: broadcast.id },
        data: {
          status: 'VERIFIED',
          verificationNote: parsed.data.rxVerifyNote,
          verifiedByPharmacy: pharmacy.id,
        },
      });
    }
  }

  const pushPayload = {
    id: response.id,
    broadcastId: broadcast.id,
    available: response.available,
    price: response.price ? Number(response.price) : null,
    quantityNote: response.quantityNote,
    pickupWindow: response.pickupWindow,
    rxVerifyNote: response.rxVerifyNote,
    distanceKm,
    responseTimeMs,
    compositeScore,
    mapsUrl,
    createdAt: response.createdAt.toISOString(),
    pharmacy: {
      id: pharmacy.id,
      name: pharmacy.name,
      address: pharmacy.address,
      city: pharmacy.city,
      phone: pharmacy.phone,
      latitude: Number(pharmacy.latitude),
      longitude: Number(pharmacy.longitude),
      isFeatured: pharmacy.isFeatured,
      promoBadge: pharmacy.promoBadge,
      rating: Number(pharmacy.rating),
    },
  };

  // Push instantly to the user & broadcast room & Admin Monitor
  emitToUser(broadcast.userId, 'broadcast:response', pushPayload);
  emitToBroadcast(broadcast.id, 'broadcast:response', pushPayload);
  emitToAdmins('admin:broadcast_matched', {
    broadcastId: broadcast.id,
    pharmacyName: pharmacy.name,
    available: response.available,
    distanceKm,
    responseTimeMs,
  });

  logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    actorEmail: req.user!.email,
    action: parsed.data.available ? 'BROADCAST_MATCHED' : 'BROADCAST_DECLINED',
    entityType: 'BROADCAST_RESPONSE',
    entityId: response.id,
    ipAddress: req.ip,
    metadata: { broadcastId: broadcast.id, pharmacyId: pharmacy.id, distanceKm, responseTimeMs },
  });

  res.status(201).json({ response: pushPayload });
});

export default router;
