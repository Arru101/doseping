import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import {
  decryptSecret,
  encryptSecret,
  generateTotpCode,
  generateTotpSecret,
  hashPassword,
  verifyPassword,
  verifyTotpCode,
} from '../utils/crypto';
import { requireAuth, signAccessToken } from '../middleware/auth';
import { logAudit } from '../services/auditService';

const router = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  fullName: z.string().min(2).max(120),
  phone: z.string().min(7).max(24).optional(),
  role: z.enum(['USER', 'PHARMACIST']).default('USER'),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().optional(),
});

router.post('/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0].message });
    return;
  }

  const email = parsed.data.email.toLowerCase().trim();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: hashPassword(parsed.data.password),
      fullName: parsed.data.fullName.trim(),
      phone: parsed.data.phone?.trim() || null,
      role: parsed.data.role,
    },
  });

  const token = signAccessToken({
    userId: user.id,
    email: user.email,
    role: user.role,
    fullName: user.fullName,
    mfaVerified: false,
  });

  logAudit({
    actorId: user.id,
    actorRole: user.role,
    actorEmail: user.email,
    action: 'USER_REGISTERED',
    entityType: 'USER',
    entityId: user.id,
    ipAddress: req.ip,
    metadata: { role: user.role },
  });

  res.status(201).json({
    token,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      role: user.role,
      status: user.status,
      mfaEnabled: user.mfaEnabled,
    },
  });
});

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid login payload.' });
    return;
  }

  const email = parsed.data.email.toLowerCase().trim();
  const user = await prisma.user.findUnique({
    where: { email },
    include: { pharmacy: { select: { id: true, name: true, verificationStatus: true } } },
  });

  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    logAudit({
      actorEmail: email,
      actorRole: 'ANONYMOUS',
      action: 'LOGIN_FAILED',
      entityType: 'USER',
      ipAddress: req.ip,
    });
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  if (user.status !== 'ACTIVE') {
    res.status(403).json({
      error: `Your account is ${user.status.toLowerCase()}. Contact support.`,
    });
    return;
  }

  // Admin / user TOTP MFA check
  let mfaVerified = false;
  if (user.mfaEnabled && user.mfaSecretEnc) {
    if (!parsed.data.totpCode) {
      res.status(200).json({
        mfaRequired: true,
        email: user.email,
        message: 'Enter the 6-digit authenticator code to complete sign-in.',
      });
      return;
    }
    const secret = decryptSecret(user.mfaSecretEnc);
    if (!verifyTotpCode(secret, parsed.data.totpCode)) {
      logAudit({
        actorId: user.id,
        actorRole: user.role,
        actorEmail: user.email,
        action: 'MFA_FAILED',
        entityType: 'USER',
        entityId: user.id,
        ipAddress: req.ip,
      });
      res.status(401).json({ error: 'Invalid 6-digit MFA code.' });
      return;
    }
    mfaVerified = true;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const token = signAccessToken({
    userId: user.id,
    email: user.email,
    role: user.role,
    fullName: user.fullName,
    mfaVerified,
  });

  logAudit({
    actorId: user.id,
    actorRole: user.role,
    actorEmail: user.email,
    action: 'LOGIN_SUCCESS',
    entityType: 'USER',
    entityId: user.id,
    ipAddress: req.ip,
    metadata: { mfaVerified },
  });

  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      role: user.role,
      status: user.status,
      mfaEnabled: user.mfaEnabled,
      pharmacy: user.pharmacy,
    },
  });
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
      role: true,
      status: true,
      mfaEnabled: true,
      lastLoginAt: true,
      pharmacy: {
        select: {
          id: true,
          name: true,
          verificationStatus: true,
          isOnline: true,
          isFeatured: true,
          promoBadge: true,
        },
      },
    },
  });
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({ user });
});

router.post('/mfa/setup', requireAuth, async (req, res) => {
  const secret = generateTotpSecret();
  const encrypted = encryptSecret(secret);
  await prisma.user.update({
    where: { id: req.user!.userId },
    data: { mfaSecretEnc: encrypted },
  });
  const otpauthUri = `otpauth://totp/DosePing:${encodeURIComponent(
    req.user!.email
  )}?secret=${secret}&issuer=DosePing`;

  logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    actorEmail: req.user!.email,
    action: 'MFA_SETUP_INITIATED',
    entityType: 'USER',
    entityId: req.user!.userId,
    ipAddress: req.ip,
  });

  res.json({
    secret,
    otpauthUri,
    // Helpful for local dev testing without a physical authenticator app
    currentDevCode: process.env.NODE_ENV === 'production' ? undefined : generateTotpCode(secret),
  });
});

router.post('/mfa/enable', requireAuth, async (req, res) => {
  const code = String(req.body?.code || '');
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    select: { mfaSecretEnc: true },
  });
  if (!user?.mfaSecretEnc) {
    res.status(400).json({ error: 'Call /auth/mfa/setup first.' });
    return;
  }
  const secret = decryptSecret(user.mfaSecretEnc);
  if (!verifyTotpCode(secret, code)) {
    res.status(400).json({ error: 'Invalid verification code.' });
    return;
  }
  await prisma.user.update({
    where: { id: req.user!.userId },
    data: { mfaEnabled: true },
  });
  logAudit({
    actorId: req.user!.userId,
    actorRole: req.user!.role,
    actorEmail: req.user!.email,
    action: 'MFA_ENABLED',
    entityType: 'USER',
    entityId: req.user!.userId,
    ipAddress: req.ip,
  });
  res.json({ success: true, mfaEnabled: true });
});

export default router;
