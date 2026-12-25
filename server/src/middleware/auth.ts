import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../db/prisma';

export interface AuthPayload {
  userId: string;
  email: string;
  role: 'USER' | 'PHARMACIST' | 'ADMIN';
  fullName: string;
  mfaVerified?: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export function signAccessToken(payload: AuthPayload): string {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: '12h' });
}

export function verifyAccessToken(token: string): AuthPayload {
  return jwt.verify(token, env.jwtSecret) as AuthPayload;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice(7);
  try {
    const payload = verifyAccessToken(token);
    req.user = payload;
    // Live status check so suspended/banned accounts are revoked immediately
    void prisma.user
      .findUnique({
        where: { id: payload.userId },
        select: { status: true, role: true, mfaEnabled: true },
      })
      .then((dbUser) => {
        if (!dbUser || dbUser.status !== 'ACTIVE') {
          res.status(403).json({
            error: `Account is ${dbUser?.status?.toLowerCase() ?? 'inactive'}.`,
          });
          return;
        }
        req.user!.role = dbUser.role;
        next();
      })
      .catch(() => next());
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

export function requireRole(...roles: Array<'USER' | 'PHARMACIST' | 'ADMIN'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient role permissions.' });
      return;
    }
    next();
  };
}
