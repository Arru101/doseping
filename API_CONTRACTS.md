# DosePing — REST & WebSocket API Contracts

## Authentication & MFA (`/api/auth`)
- `POST /api/auth/register` — `{ email, password, fullName, phone?, role: 'USER' | 'PHARMACIST' }` -> `{ token, user }`
- `POST /api/auth/login` — `{ email, password, totpCode? }` -> `{ token, user }` or `{ mfaRequired: true, message }`
- `GET /api/auth/me` *(Bearer)* -> `{ user }`
- `POST /api/auth/mfa/setup` *(Bearer)* -> `{ secret, otpauthUri, currentDevCode? }`
- `POST /api/auth/mfa/enable` *(Bearer)* — `{ code }` -> `{ success, mfaEnabled }`

## User Search & Real-Time Broadcast (`/api/user`)
- `GET /api/user/config` -> `{ searchRadiusKm, requestTtlSeconds, maxUploadMb, captchaEnabled, maintenanceMode, rxStrictMode }`
- `GET /api/user/captcha` -> `{ challengeId, question, expiresAt, signature }`
- `POST /api/user/classify` — `{ query }` -> `{ category, requiresRx, blockBroadcast, matchedKeyword, matchType, reason }`
- `POST /api/user/upload-medicine-photo` *(Bearer, multipart `file`)* -> `{ imagePath, imageUrl, mimeType, sizeBytes, exifStripped }`
- `POST /api/user/broadcasts` *(Bearer, JSON or multipart `payload` + `prescription`)* -> `{ broadcast, classification, nearbyPreview }`
- `GET /api/user/broadcasts` *(Bearer)* -> `{ broadcasts[] }`
- `POST /api/user/broadcasts/:id/close` *(Bearer)* -> `{ broadcast }`

## Pharmacist Onboarding & Response (`/api/pharmacist`, role: `PHARMACIST` | `ADMIN`)
- `GET /api/pharmacist/profile` -> `{ pharmacy }` *(never exposes raw ID or encrypted token)*
- `POST /api/pharmacist/onboard` — `{ name, address, city, pincode, latitude, longitude, phone, shopLicenseNo, pharmacistLicenseNo, rawGovernmentId }` -> `{ pharmacy }`
- `POST /api/pharmacist/documents` *(multipart `docType`, `file`)* -> `{ document }`
- `PATCH /api/pharmacist/status` — `{ isOnline }` -> `{ isOnline }`
- `GET /api/pharmacist/incoming` -> `{ incoming[], verified }`
- `POST /api/pharmacist/broadcasts/:id/respond` — `{ available, price?, quantityNote?, pickupWindow?, rxVerifyNote? }` -> `{ response }`

## Full-Control Admin Panel (`/api/admin`, role: `ADMIN`)
- `GET /api/admin/verifications?status=...` -> `{ pharmacies[] }`
- `POST /api/admin/documents/:id/view-audit` -> `{ logged: true }`
- `POST /api/admin/verifications/:pharmacyId/decision` — `{ decision: 'APPROVE'|'REJECT'|'REQUEST_REUPLOAD'|'SUSPEND', reason? }`
- `GET /api/admin/operations/live` -> `{ broadcasts[], indexedVerifiedPharmacies }`
- `POST /api/admin/operations/broadcasts/:id/action` — `{ action: 'FORCE_CLOSE'|'FLAG', reason? }`
- `GET /api/admin/rules` | `POST /api/admin/rules` | `PUT /api/admin/rules/:id` | `DELETE /api/admin/rules/:id`
- `GET /api/admin/prescriptions` | `PATCH /api/admin/prescriptions/:id`
- `GET /api/admin/users?q=...` | `PATCH /api/admin/users/:id/status`
- `POST /api/admin/pharmacies/:id/promotion` — `{ isFeatured, promoBadge?, boostWeight? }`
- `GET /api/admin/settings` | `PUT /api/admin/settings`
- `GET /api/admin/analytics` -> `{ kpis, dailySeries, areaHeatmap }`
- `GET /api/admin/audit-logs?action=&q=` | `GET /api/admin/audit-logs/export.csv`

## WebSocket Events (Socket.IO, authenticated via `auth.token`)
- Client -> Server:
  - `broadcast:subscribe` `(broadcastId: string)`
  - `pharmacy:join` `(pharmacyId: string)`
- Server -> Client:
  - `connected` `{ userId, role, pharmacyId, serverTime }`
  - `broadcast:new` -> sent to every verified online pharmacy in radius
  - `broadcast:response` -> pushed immediately to user + broadcast room
  - `broadcast:expired` -> emitted by O(log N) Min-Heap TTL scheduler
  - `pharmacy:verification_changed` -> sent live when admin approves/rejects/suspends
  - `system:settings_updated` -> broadcast globally when admin updates live config
  - `admin:broadcast_created` | `admin:broadcast_matched` | `admin:broadcast_updated` | `admin:verification_updated`
