import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { requireAuth, requireRole } from '../middleware/auth';
import { logAudit } from '../services/auditService';
import {
  refreshPolicyMatcher,
  syncPharmacyInSpatialIndex,
} from '../services/broadcastEngine';
import { settingsCache } from '../services/settingsCache';
import { expiryScheduler } from '../services/expiryScheduler';
import { emitGlobal, emitToAdmins, emitToPharmacy } from '../socket/socketServer';
import { pharmacySpatialIndex } from '../utils/geo';

const router = Router();
router.use(requireAuth, requireRole('ADMIN'));

// -----------------------------------------------------------------------------
// 1. VERIFICATION QUEUE (Review side-by-side & one-click decision)
// -----------------------------------------------------------------------------
router.get('/verifications', async (req, res) => {
  const statusFilter = req.query.status ? String(req.query.status) : undefined;
  const pharmacies = await prisma.pharmacy.findMany({
    where: statusFilter
      ? { verificationStatus: statusFilter as never }
      : undefined,
    orderBy: [{ verificationStatus: 'asc' }, { updatedAt: 'desc' }],
    include: {
      owner: { select: { id: true, email: true, fullName: true, phone: true, status: true } },
      documents: { orderBy: { uploadedAt: 'desc' } },
    },
  });

  res.json({
    pharmacies: pharmacies.map((p) => ({
      id: p.id,
      name: p.name,
      address: p.address,
      city: p.city,
      pincode: p.pincode,
      latitude: Number(p.latitude),
      longitude: Number(p.longitude),
      phone: p.phone,
      shopLicenseNo: p.shopLicenseNo,
      pharmacistLicenseNo: p.pharmacistLicenseNo,
      maskedIdRef: p.maskedIdRef, // Masked only!
      verificationStatus: p.verificationStatus,
      rejectionReason: p.rejectionReason,
      reuploadRequested: p.reuploadRequested,
      isOnline: p.isOnline,
      isFeatured: p.isFeatured,
      promoBadge: p.promoBadge,
      avgResponseMs: p.avgResponseMs,
      totalMatches: p.totalMatches,
      rating: Number(p.rating),
      owner: p.owner,
      documents: p.documents.map((d) => ({
        ...d,
        url: `/uploads/${d.storagePath}`,
      })),
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })),
  });
});

// Log admin viewing a sensitive verification document
router.post('/documents/:id/view-audit', async (req, res) => {
  logAudit({
    actorId: req.user!.userId,
    actorRole: 'ADMIN',
    actorEmail: req.user!.email,
    action: 'DOCUMENT_VIEWED',
    entityType: 'VERIFICATION_DOCUMENT',
    entityId: req.params.id,
    ipAddress: req.ip,
  });
  res.json({ logged: true });
});

const verifyDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT', 'REQUEST_REUPLOAD', 'SUSPEND']),
  reason: z.string().max(400).optional(),
});

router.post('/verifications/:pharmacyId/decision', async (req, res) => {
  const parsed = verifyDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const pharmacy = await prisma.pharmacy.findUnique({
    where: { id: req.params.pharmacyId },
  });
  if (!pharmacy) {
    res.status(404).json({ error: 'Pharmacy not found.' });
    return;
  }

  const { decision, reason } = parsed.data;
  let newStatus: 'VERIFIED' | 'REJECTED' | 'UNDER_REVIEW' | 'SUSPENDED' = 'UNDER_REVIEW';
  let reuploadRequested = false;

  if (decision === 'APPROVE') {
    newStatus = 'VERIFIED';
  } else if (decision === 'REJECT') {
    newStatus = 'REJECTED';
  } else if (decision === 'REQUEST_REUPLOAD') {
    newStatus = 'UNDER_REVIEW';
    reuploadRequested = true;
  } else if (decision === 'SUSPEND') {
    newStatus = 'SUSPENDED';
  }

  const updated = await prisma.pharmacy.update({
    where: { id: pharmacy.id },
    data: {
      verificationStatus: newStatus,
      rejectionReason: reason || null,
      reuploadRequested,
      verifiedAt: decision === 'APPROVE' ? new Date() : pharmacy.verifiedAt,
      verifiedBy: req.user!.userId,
    },
  });

  if (decision === 'APPROVE') {
    await prisma.verificationDocument.updateMany({
      where: { pharmacyId: pharmacy.id },
      data: { status: 'APPROVED', reviewedBy: req.user!.userId, reviewedAt: new Date() },
    });
  } else if (decision === 'REQUEST_REUPLOAD') {
    await prisma.verificationDocument.updateMany({
      where: { pharmacyId: pharmacy.id },
      data: {
        status: 'REUPLOAD_REQUIRED',
        reviewNote: reason || 'Please re-upload clearer document images.',
        reviewedBy: req.user!.userId,
        reviewedAt: new Date(),
      },
    });
  }

  // Sync in-memory spatial grid index immediately!
  await syncPharmacyInSpatialIndex(updated.id);

  emitToPharmacy(updated.id, 'pharmacy:verification_changed', {
    verificationStatus: updated.verificationStatus,
    rejectionReason: updated.rejectionReason,
    reuploadRequested: updated.reuploadRequested,
  });

  logAudit({
    actorId: req.user!.userId,
    actorRole: 'ADMIN',
    actorEmail: req.user!.email,
    action: `PHARMACY_${decision}`,
    entityType: 'PHARMACY',
    entityId: updated.id,
    ipAddress: req.ip,
    metadata: { pharmacyName: updated.name, newStatus, reason },
  });

  res.json({
    pharmacy: { ...updated, idTokenEnc: undefined, idBlindIndex: undefined },
    indexedVerifiedCount: pharmacySpatialIndex.size,
  });
});

// -----------------------------------------------------------------------------
// 2. LIVE OPERATIONS MONITOR
// -----------------------------------------------------------------------------
router.get('/operations/live', async (_req, res) => {
  const broadcasts = await prisma.broadcastRequest.findMany({
    orderBy: { createdAt: 'desc' },
    take: 60,
    include: {
      user: { select: { id: true, email: true, fullName: true } },
      responses: {
        include: { pharmacy: { select: { id: true, name: true } } },
        orderBy: { compositeScore: 'desc' },
      },
    },
  });

  res.json({
    broadcasts: broadcasts.map((b) => ({
      ...b,
      latitude: Number(b.latitude),
      longitude: Number(b.longitude),
      radiusKm: Number(b.radiusKm),
      responses: b.responses.map((r) => ({
        ...r,
        price: r.price ? Number(r.price) : null,
        distanceKm: Number(r.distanceKm),
        compositeScore: Number(r.compositeScore),
      })),
    })),
    indexedVerifiedPharmacies: pharmacySpatialIndex.size,
  });
});

router.post('/operations/broadcasts/:id/action', async (req, res) => {
  const action = z.enum(['FORCE_CLOSE', 'FLAG']).parse(req.body?.action);
  const reason = String(req.body?.reason || '').slice(0, 350);

  expiryScheduler.cancel(req.params.id);
  const updated = await prisma.broadcastRequest.update({
    where: { id: req.params.id },
    data: {
      status: action === 'FORCE_CLOSE' ? 'CLOSED' : 'FLAGGED',
      flagReason: reason || (action === 'FLAG' ? 'Flagged by admin review' : null),
      closedAt: new Date(),
    },
  });

  emitToAdmins('admin:broadcast_updated', {
    id: updated.id,
    status: updated.status,
    flagReason: updated.flagReason,
  });

  logAudit({
    actorId: req.user!.userId,
    actorRole: 'ADMIN',
    actorEmail: req.user!.email,
    action: `BROADCAST_${action}`,
    entityType: 'BROADCAST',
    entityId: updated.id,
    ipAddress: req.ip,
    metadata: { reason },
  });

  res.json({ broadcast: updated });
});

// -----------------------------------------------------------------------------
// 3. RESTRICTED MEDICINE & POLICY MANAGER
// -----------------------------------------------------------------------------
router.get('/rules', async (_req, res) => {
  const rules = await prisma.restrictedMedicineRule.findMany({
    orderBy: [{ category: 'asc' }, { keyword: 'asc' }],
  });
  res.json({ rules });
});

const ruleSchema = z.object({
  keyword: z.string().min(2).max(140),
  category: z.enum(['OTC', 'SCHEDULE_H', 'SCHEDULE_H1', 'SCHEDULE_X', 'CONTROLLED', 'BANNED']),
  requiresRx: z.boolean(),
  blockBroadcast: z.boolean(),
  strictness: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  description: z.string().max(400).optional().nullable(),
  isActive: z.boolean().default(true),
});

router.post('/rules', async (req, res) => {
  const parsed = ruleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const rule = await prisma.restrictedMedicineRule.create({
    data: {
      ...parsed.data,
      keyword: parsed.data.keyword.toLowerCase().trim(),
      updatedBy: req.user!.userId,
    },
  });
  const count = await refreshPolicyMatcher();
  logAudit({
    actorId: req.user!.userId,
    actorRole: 'ADMIN',
    actorEmail: req.user!.email,
    action: 'POLICY_RULE_CREATED',
    entityType: 'RESTRICTED_RULE',
    entityId: rule.id,
    ipAddress: req.ip,
    metadata: { keyword: rule.keyword, category: rule.category },
  });
  res.status(201).json({ rule, activeRuleCount: count });
});

router.put('/rules/:id', async (req, res) => {
  const parsed = ruleSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }
  const rule = await prisma.restrictedMedicineRule.update({
    where: { id: req.params.id },
    data: {
      ...parsed.data,
      keyword: parsed.data.keyword ? parsed.data.keyword.toLowerCase().trim() : undefined,
      updatedBy: req.user!.userId,
    },
  });
  const count = await refreshPolicyMatcher();
  logAudit({
    actorId: req.user!.userId,
    actorRole: 'ADMIN',
    actorEmail: req.user!.email,
    action: 'POLICY_RULE_UPDATED',
    entityType: 'RESTRICTED_RULE',
    entityId: rule.id,
    ipAddress: req.ip,
    metadata: { keyword: rule.keyword, isActive: rule.isActive },
  });
  res.json({ rule, activeRuleCount: count });
});

router.delete('/rules/:id', async (req, res) => {
  const rule = await prisma.restrictedMedicineRule.delete({
    where: { id: req.params.id },
  });
  const count = await refreshPolicyMatcher();
  logAudit({
    actorId: req.user!.userId,
    actorRole: 'ADMIN',
    actorEmail: req.user!.email,
    action: 'POLICY_RULE_DELETED',
    entityType: 'RESTRICTED_RULE',
    entityId: rule.id,
    ipAddress: req.ip,
    metadata: { keyword: rule.keyword },
  });
  res.json({ deleted: true, activeRuleCount: count });
});

// Flagged / pending prescription uploads review
router.get('/prescriptions', async (_req, res) => {
  const prescriptions = await prisma.prescriptionUpload.findMany({
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: {
      user: { select: { id: true, fullName: true, email: true } },
      broadcast: { select: { id: true, medicineQuery: true, classification: true, status: true } },
      pharmacy: { select: { id: true, name: true } },
    },
  });
  res.json({
    prescriptions: prescriptions.map((rx) => ({
      ...rx,
      url: `/uploads/${rx.storagePath}`,
    })),
  });
});

router.patch('/prescriptions/:id', async (req, res) => {
  const status = z.enum(['PENDING', 'VERIFIED', 'FLAGGED', 'REJECTED']).parse(req.body?.status);
  const note = String(req.body?.verificationNote || '').slice(0, 350);
  const updated = await prisma.prescriptionUpload.update({
    where: { id: req.params.id },
    data: { status, verificationNote: note || null, reviewedByAdmin: req.user!.userId },
  });
  logAudit({
    actorId: req.user!.userId,
    actorRole: 'ADMIN',
    actorEmail: req.user!.email,
    action: 'PRESCRIPTION_REVIEWED',
    entityType: 'PRESCRIPTION',
    entityId: updated.id,
    ipAddress: req.ip,
    metadata: { status, note },
  });
  res.json({ prescription: updated });
});

// -----------------------------------------------------------------------------
// 4. USER & PHARMACY MANAGEMENT + PROMOTIONS
// -----------------------------------------------------------------------------
router.get('/users', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const users = await prisma.user.findMany({
    where: q
      ? {
          OR: [
            { email: { contains: q } },
            { fullName: { contains: q } },
          ],
        }
      : undefined,
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
      role: true,
      status: true,
      mfaEnabled: true,
      lastLoginAt: true,
      createdAt: true,
      pharmacy: {
        select: {
          id: true,
          name: true,
          verificationStatus: true,
          isFeatured: true,
          promoBadge: true,
        },
      },
    },
  });
  res.json({ users });
});

router.patch('/users/:id/status', async (req, res) => {
  const status = z.enum(['ACTIVE', 'SUSPENDED', 'BANNED']).parse(req.body?.status);
  const updated = await prisma.user.update({
    where: { id: req.params.id },
    data: { status },
    select: { id: true, email: true, fullName: true, role: true, status: true },
  });
  logAudit({
    actorId: req.user!.userId,
    actorRole: 'ADMIN',
    actorEmail: req.user!.email,
    action: `USER_STATUS_${status}`,
    entityType: 'USER',
    entityId: updated.id,
    ipAddress: req.ip,
    metadata: { targetEmail: updated.email },
  });
  res.json({ user: updated });
});

router.post('/pharmacies/:id/promotion', async (req, res) => {
  const schema = z.object({
    isFeatured: z.boolean(),
    promoBadge: z.string().max(60).optional().nullable(),
    boostWeight: z.number().min(1).max(3).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const pharmacy = await prisma.pharmacy.update({
    where: { id: req.params.id },
    data: {
      isFeatured: parsed.data.isFeatured,
      promoBadge: parsed.data.isFeatured ? parsed.data.promoBadge || 'Featured Store' : null,
    },
  });

  if (parsed.data.isFeatured) {
    await prisma.promotion.create({
      data: {
        pharmacyId: pharmacy.id,
        badgeLabel: parsed.data.promoBadge || 'Featured Store',
        boostWeight: parsed.data.boostWeight ?? 1.5,
        isActive: true,
        createdBy: req.user!.userId,
      },
    });
  } else {
    await prisma.promotion.updateMany({
      where: { pharmacyId: pharmacy.id, isActive: true },
      data: { isActive: false },
    });
  }

  await syncPharmacyInSpatialIndex(pharmacy.id);
  logAudit({
    actorId: req.user!.userId,
    actorRole: 'ADMIN',
    actorEmail: req.user!.email,
    action: parsed.data.isFeatured ? 'PROMOTION_ENABLED' : 'PROMOTION_DISABLED',
    entityType: 'PHARMACY',
    entityId: pharmacy.id,
    ipAddress: req.ip,
    metadata: { promoBadge: parsed.data.promoBadge },
  });

  res.json({ pharmacy: { ...pharmacy, idTokenEnc: undefined, idBlindIndex: undefined } });
});

// -----------------------------------------------------------------------------
// 5. LIVE SYSTEM SETTINGS (no code redeploy required)
// -----------------------------------------------------------------------------
router.get('/settings', async (_req, res) => {
  const rows = await prisma.systemSetting.findMany({ orderBy: { settingKey: 'asc' } });
  res.json({ settings: rows, live: settingsCache.get() });
});

router.put('/settings', async (req, res) => {
  const updates = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).parse(req.body);
  for (const [key, val] of Object.entries(updates)) {
    await prisma.systemSetting.upsert({
      where: { settingKey: key },
      update: { settingValue: String(val), updatedBy: req.user!.userId },
      create: {
        settingKey: key,
        settingValue: String(val),
        valueType: typeof val === 'boolean' ? 'BOOLEAN' : typeof val === 'number' ? 'NUMBER' : 'STRING',
        updatedBy: req.user!.userId,
      },
    });
  }
  const live = await settingsCache.reloadFromDb();
  emitGlobal('system:settings_updated', live);

  logAudit({
    actorId: req.user!.userId,
    actorRole: 'ADMIN',
    actorEmail: req.user!.email,
    action: 'SYSTEM_SETTINGS_UPDATED',
    entityType: 'SYSTEM_SETTINGS',
    ipAddress: req.ip,
    metadata: updates,
  });

  res.json({ live });
});

// -----------------------------------------------------------------------------
// 6. ANALYTICS & AUDIT LOGS
// -----------------------------------------------------------------------------
router.get('/analytics', async (_req, res) => {
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [
    totalUsers,
    totalPharmacies,
    verifiedPharmacies,
    pendingVerifications,
    broadcasts7d,
    responses7d,
    activeBroadcasts,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.pharmacy.count(),
    prisma.pharmacy.count({ where: { verificationStatus: 'VERIFIED' } }),
    prisma.pharmacy.count({ where: { verificationStatus: { in: ['PENDING', 'UNDER_REVIEW'] } } }),
    prisma.broadcastRequest.findMany({
      where: { createdAt: { gte: sevenDaysAgo } },
      select: {
        id: true,
        status: true,
        firstResponseMs: true,
        createdAt: true,
        latitude: true,
        longitude: true,
        classification: true,
      },
    }),
    prisma.broadcastResponse.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
    prisma.broadcastRequest.count({ where: { status: 'OPEN', expiresAt: { gt: now } } }),
  ]);

  const matchedCount = broadcasts7d.filter((b) => b.status === 'MATCHED').length;
  const responseTimes = broadcasts7d
    .map((b) => b.firstResponseMs)
    .filter((t): t is number => typeof t === 'number');
  const avgResponseMs = responseTimes.length
    ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
    : 0;

  // Daily trend buckets (7 days)
  const dayMap = new Map<string, { date: string; requests: number; matches: number }>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    dayMap.set(key, { date: key, requests: 0, matches: 0 });
  }
  for (const b of broadcasts7d) {
    const key = b.createdAt.toISOString().slice(0, 10);
    const slot = dayMap.get(key);
    if (slot) {
      slot.requests += 1;
      if (b.status === 'MATCHED') slot.matches += 1;
    }
  }

  // Geo heat buckets (grid ~2.2km)
  const heatMap = new Map<string, { lat: number; lng: number; count: number }>();
  for (const b of broadcasts7d) {
    const lat = Number((Math.round(Number(b.latitude) * 50) / 50).toFixed(2));
    const lng = Number((Math.round(Number(b.longitude) * 50) / 50).toFixed(2));
    const key = `${lat},${lng}`;
    const existing = heatMap.get(key) || { lat, lng, count: 0 };
    existing.count += 1;
    heatMap.set(key, existing);
  }

  res.json({
    kpis: {
      totalUsers,
      totalPharmacies,
      verifiedPharmacies,
      pendingVerifications,
      activeBroadcasts,
      requests7d: broadcasts7d.length,
      matched7d: matchedCount,
      matchRatePct: broadcasts7d.length
        ? Math.round((matchedCount / broadcasts7d.length) * 100)
        : 0,
      responses7d,
      avgResponseSec: Number((avgResponseMs / 1000).toFixed(1)),
      indexedSpatialPharmacies: pharmacySpatialIndex.size,
    },
    dailySeries: Array.from(dayMap.values()),
    areaHeatmap: Array.from(heatMap.values()).sort((a, b) => b.count - a.count),
  });
});

router.get('/audit-logs', async (req, res) => {
  const action = String(req.query.action || '').trim();
  const q = String(req.query.q || '').trim();
  const logs = await prisma.auditLog.findMany({
    where: {
      ...(action ? { action: { contains: action } } : {}),
      ...(q
        ? {
            OR: [
              { actorEmail: { contains: q } },
              { entityType: { contains: q } },
              { action: { contains: q } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  res.json({
    logs: logs.map((l) => ({
      ...l,
      id: l.id.toString(),
    })),
  });
});

router.get('/audit-logs/export.csv', async (_req, res) => {
  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
  const header = 'id,created_at,actor_role,actor_email,action,entity_type,entity_id,ip_address,metadata\n';
  const rows = logs
    .map((l) =>
      [
        l.id.toString(),
        l.createdAt.toISOString(),
        l.actorRole,
        l.actorEmail || '',
        l.action,
        l.entityType,
        l.entityId || '',
        l.ipAddress || '',
        JSON.stringify(l.metadataJson || {}).replace(/"/g, '""'),
      ]
        .map((v) => `"${v}"`)
        .join(',')
    )
    .join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="doseping-audit-logs.csv"');
  res.send(header + rows);
});

export default router;
