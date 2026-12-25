import crypto from 'crypto';
import { env } from '../config/env';

/**
 * Lightweight, self-contained HMAC-signed abuse protection / CAPTCHA challenge.
 * Avoids external network dependencies in dev while exposing a clean hook for
 * Cloudflare Turnstile / reCAPTCHA Enterprise verification in production.
 */
export interface CaptchaChallenge {
  challengeId: string;
  question: string;
  expiresAt: number;
  signature: string;
}

export function createCaptchaChallenge(): CaptchaChallenge {
  const a = 2 + crypto.randomInt(1, 14);
  const b = 1 + crypto.randomInt(1, 12);
  const answer = String(a + b);
  const challengeId = crypto.randomBytes(8).toString('hex');
  const expiresAt = Date.now() + 5 * 60 * 1000;
  const payload = `${challengeId}:${answer}:${expiresAt}`;
  const signature = crypto
    .createHmac('sha256', env.captchaSecret)
    .update(payload)
    .digest('hex');

  return {
    challengeId,
    question: `Security check: ${a} + ${b} = ?`,
    expiresAt,
    signature,
  };
}

export function verifyCaptchaChallenge(input: {
  challengeId?: string;
  answer?: string;
  expiresAt?: number;
  signature?: string;
}): boolean {
  if (!input.challengeId || !input.answer || !input.expiresAt || !input.signature) {
    return false;
  }
  if (Date.now() > Number(input.expiresAt)) {
    return false;
  }
  const payload = `${input.challengeId}:${String(input.answer).trim()}:${input.expiresAt}`;
  const expected = crypto
    .createHmac('sha256', env.captchaSecret)
    .update(payload)
    .digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(input.signature, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
