import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

const dbHost = process.env.DB_HOST || 'localhost';
const dbPort = process.env.DB_PORT || '3306';
const dbName = process.env.DB_NAME || 'doseping';
const dbUser = process.env.DB_USER || 'root';
const dbPassword = process.env.DB_PASSWORD || 'arru#123';

// Construct URL-encoded DATABASE_URL when not explicitly provided
const computedDatabaseUrl =
  process.env.DATABASE_URL ||
  `mysql://${encodeURIComponent(dbUser)}:${encodeURIComponent(dbPassword)}@${dbHost}:${dbPort}/${encodeURIComponent(dbName)}`;

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = computedDatabaseUrl;
}

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  clientOrigin: (process.env.CLIENT_ORIGIN || 'http://localhost:3000').replace(/\/+$/, ''),
  db: {
    host: dbHost,
    port: Number(dbPort),
    name: dbName,
    user: dbUser,
    password: dbPassword,
    url: computedDatabaseUrl,
  },
  jwtSecret:
    process.env.JWT_SECRET || 'doseping-dev-jwt-secret-change-in-prod-9f8a7b6c5d4e3f2a',
  encryptionKeyHex:
    process.env.ENCRYPTION_KEY ||
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  blindIndexKey:
    process.env.BLIND_INDEX_KEY || 'doseping-dev-blind-index-hmac-key-change-in-prod',
  captchaSecret:
    process.env.CAPTCHA_SECRET || 'doseping-dev-captcha-hmac-secret-change-in-prod',
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads'),
  isProd: process.env.NODE_ENV === 'production',
};
