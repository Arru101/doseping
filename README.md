# DosePing — Real-Time 3 km Medicine Broadcast Platform

DosePing is a full-stack, low-lag real-time web application that connects patients searching for medicines with **verified pharmacies within a 3 km radius** using WebSockets—no static inventory catalog required.

## Core Algorithms & Performance Architecture
- **O(k) Spatial Grid + Exact Haversine (`server/src/utils/geo.ts`)**: Verified pharmacies are indexed in memory in `0.01°` (~1.1 km) grid buckets with Base32 geohash (`geohash6`). Radius lookups scan only intersecting cells before exact Haversine distance filtering and composite relevance ranking (`proximity + reply speed + rating + promotional boost`).
- **O(L) Keyword Trie + Bounded Levenshtein Policy Engine (`server/src/utils/policyMatcher.ts`)**: Classifies medicines against Schedule H, H1, X, Controlled, and Banned rules independent of rule count, catching typos (`amoxcilin`, `alprazolm`, etc.) and rebuilding atomically when an Admin updates rules.
- **O(log N) Binary Min-Heap TTL Scheduler (`server/src/services/expiryScheduler.ts`)**: Uses one timer targeting the earliest expiring broadcast instead of polling MySQL.
- **Sliding-Window Rate Limiter (`server/src/middleware/rateLimiter.ts`)**: Live-synced with `system_settings` in memory so admins can adjust limits with zero redeploys.
- **Security & Privacy**:
  - AES-256-GCM encryption-at-rest for Aadhaar/ID reference tokens + HMAC-SHA256 blind index for deduplication; only masked refs (`XXXX-XXXX-1234`) are exposed.
  - Pure-binary magic-byte MIME verification & EXIF/metadata stripping for JPEG/PNG uploads (`server/src/utils/uploadGuard.ts`).
  - Built-in RFC 6238 TOTP MFA for Admin accounts + HMAC-signed abuse protection CAPTCHA gate on broadcasts.

## Quick Start (Docker Compose — Recommended)
```bash
docker compose up --build
```
- Frontend: http://localhost:5173
- Backend API + Socket.IO: http://localhost:4000/api/health
- MySQL: `localhost:3306` (`doseping`)

To seed demo accounts inside Docker:
```bash
docker compose exec server npx tsx src/seed.ts
```

## Quick Start (Local Development)
1. Ensure MySQL 8 is running with `DB_NAME=doseping`, `DB_USER=root`, `DB_PASSWORD=arru#123` (or update `server/.env`).
2. Import schema (or use `prisma db push`):
   ```bash
   mysql -u root -p doseping < database/schema.sql
   ```
3. Backend:
   ```bash
   cd server
   copy .env.example .env
   npm install
   npx prisma generate
   npx prisma db push
   npm run seed
   npm run dev
   ```
4. Frontend:
   ```bash
   cd client
   npm install
   npm run dev
   ```

## Seeded Demo Accounts
| Role | Email | Password |
| :--- | :--- | :--- |
| Patient (`USER`) | `user@doseping.in` | `User@123` |
| Pharmacist (`VERIFIED`, Featured) | `apollo@doseping.in` | `Pharma@123` |
| Pharmacist (`VERIFIED`) | `medplus@doseping.in` | `Pharma@123` |
| Pharmacist (`UNDER_REVIEW`) | `sunrise@doseping.in` | `Pharma@123` |
| Admin (`ADMIN`) | `admin@doseping.in` | `Admin@123` |

## Production Secrets & Credential Rotation Checklist
- [ ] Replace `DB_PASSWORD=arru#123` with a strong vault-managed secret; use a least-privilege MySQL user instead of `root`.
- [ ] Rotate `JWT_SECRET`, `ENCRYPTION_KEY` (32 random hex bytes), `BLIND_INDEX_KEY`, and `CAPTCHA_SECRET` using a secret manager (AWS Secrets Manager / GCP Secret Manager / Vault).
- [ ] Disable `currentDevCode` exposure by setting `NODE_ENV=production` and enforce MFA for all `ADMIN` accounts.
- [ ] Replace the built-in math CAPTCHA verifier with Cloudflare Turnstile or reCAPTCHA Enterprise server-side verification.
- [ ] Serve uploads from private object storage (S3/GCS) with short-lived pre-signed URLs instead of local disk `/uploads`.
- [ ] Restrict `CLIENT_ORIGIN` and Socket.IO CORS strictly to your HTTPS production domain.
- [ ] Enable TLS everywhere (HTTPS + WSS) and MySQL SSL/TLS connections.
