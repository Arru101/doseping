import { prisma } from '../db/prisma';
import { Prisma } from '@prisma/client';

export interface AuditEntry {
  actorId?: string | null;
  actorRole?: string;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Non-blocking structured audit logger.
 * Scrubs any accidental raw sensitive fields before persisting.
 */
function sanitizeMetadata(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const redactedKeys = new Set([
    'password',
    'passwordHash',
    'aadhaar',
    'rawId',
    'mfaSecret',
    'token',
    'authorization',
  ]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (redactedKeys.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function logAudit(entry: AuditEntry): void {
  const safeMeta = sanitizeMetadata(entry.metadata);
  void prisma.auditLog
    .create({
      data: {
        actorId: entry.actorId ?? null,
        actorRole: entry.actorRole ?? 'SYSTEM',
        actorEmail: entry.actorEmail ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        ipAddress: entry.ipAddress ?? null,
        metadataJson: safeMeta as Prisma.InputJsonValue | undefined,
      },
    })
    .catch((err) => {
      console.error('[audit] failed to write log:', err?.message || err);
    });
}
