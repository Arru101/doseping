import { NextFunction, Request, Response } from 'express';
import { settingsCache } from '../services/settingsCache';

/**
 * In-memory Sliding-Window Rate Limiter.
 * Reads live limits from settingsCache so Admins can throttle traffic
 * immediately without redeploying.
 */
class SlidingWindowLimiter {
  private buckets = new Map<string, number[]>();

  consume(key: string, maxRequests: number, windowMs = 60_000): { allowed: boolean; retryAfterSec: number; remaining: number } {
    const now = Date.now();
    const cutoff = now - windowMs;
    let stamps = this.buckets.get(key) || [];
    // Evict expired timestamps
    stamps = stamps.filter((t) => t > cutoff);

    if (stamps.length >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((stamps[0] + windowMs - now) / 1000));
      this.buckets.set(key, stamps);
      return { allowed: false, retryAfterSec, remaining: 0 };
    }

    stamps.push(now);
    this.buckets.set(key, stamps);
    return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, maxRequests - stamps.length) };
  }

  cleanup(): void {
    const cutoff = Date.now() - 120_000;
    for (const [k, stamps] of this.buckets.entries()) {
      const kept = stamps.filter((t) => t > cutoff);
      if (kept.length === 0) this.buckets.delete(k);
      else this.buckets.set(k, kept);
    }
  }
}

const limiter = new SlidingWindowLimiter();
setInterval(() => limiter.cleanup(), 60_000).unref?.();

export function apiRateLimit(req: Request, res: Response, next: NextFunction): void {
  const limit = settingsCache.get().rateLimitApi;
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const result = limiter.consume(`api:${ip}`, limit, 60_000);
  res.setHeader('X-RateLimit-Limit', String(limit));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSec));
    res.status(429).json({
      error: `Rate limit exceeded. Try again in ${result.retryAfterSec}s.`,
    });
    return;
  }
  next();
}

export function broadcastRateLimit(req: Request, res: Response, next: NextFunction): void {
  const limit = settingsCache.get().rateLimitBroadcast;
  const key = req.user ? `bcast:user:${req.user.userId}` : `bcast:ip:${req.ip}`;
  const result = limiter.consume(key, limit, 60_000);
  res.setHeader('X-Broadcast-RateLimit-Remaining', String(result.remaining));
  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSec));
    res.status(429).json({
      error: `Too many live broadcasts. Limit is ${limit}/min. Retry in ${result.retryAfterSec}s.`,
    });
    return;
  }
  next();
}
