-- =============================================================================
-- DosePing — MySQL 8.0+ Production Schema (DDL)
-- Charset: utf8mb4 / InnoDB
-- Features: Geospatial indexes, composite broadcast indexes, audit trail,
--           encrypted/masked ID storage, dynamic system settings.
-- =============================================================================

CREATE DATABASE IF NOT EXISTS doseping
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE doseping;

-- 1. USERS
CREATE TABLE IF NOT EXISTS users (
  id                CHAR(36)      NOT NULL,
  email             VARCHAR(191)  NOT NULL,
  password_hash     VARCHAR(255)  NOT NULL,
  full_name         VARCHAR(120)  NOT NULL,
  phone             VARCHAR(24)   NULL,
  role              ENUM('USER', 'PHARMACIST', 'ADMIN') NOT NULL DEFAULT 'USER',
  status            ENUM('ACTIVE', 'SUSPENDED', 'BANNED') NOT NULL DEFAULT 'ACTIVE',
  mfa_enabled       BOOLEAN       NOT NULL DEFAULT FALSE,
  mfa_secret_enc    TEXT          NULL COMMENT 'AES-256-GCM encrypted TOTP secret',
  last_login_at     DATETIME(3)   NULL,
  created_at        DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role_status (role, status),
  KEY idx_users_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. PHARMACIES
CREATE TABLE IF NOT EXISTS pharmacies (
  id                    CHAR(36)      NOT NULL,
  owner_user_id         CHAR(36)      NOT NULL,
  name                  VARCHAR(160)  NOT NULL,
  address               VARCHAR(300)  NOT NULL,
  city                  VARCHAR(100)  NOT NULL,
  pincode               VARCHAR(16)   NOT NULL,
  latitude              DECIMAL(10,7) NOT NULL,
  longitude             DECIMAL(10,7) NOT NULL,
  geohash6              VARCHAR(12)   NOT NULL,
  phone                 VARCHAR(24)   NOT NULL,
  shop_license_no       VARCHAR(80)   NOT NULL,
  pharmacist_license_no VARCHAR(80)   NOT NULL,
  masked_id_ref         VARCHAR(32)   NOT NULL COMMENT 'Masked Aadhaar/ID e.g. XXXX-XXXX-4821',
  id_token_enc          TEXT          NOT NULL COMMENT 'AES-256-GCM encrypted reference token',
  id_blind_index        CHAR(64)      NOT NULL COMMENT 'HMAC-SHA256 blind index for dedup',
  verification_status   ENUM('PENDING', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'SUSPENDED') NOT NULL DEFAULT 'PENDING',
  rejection_reason      VARCHAR(500)  NULL,
  reupload_requested    BOOLEAN       NOT NULL DEFAULT FALSE,
  is_online             BOOLEAN       NOT NULL DEFAULT TRUE,
  is_featured           BOOLEAN       NOT NULL DEFAULT FALSE,
  promo_badge           VARCHAR(60)   NULL,
  avg_response_ms       INT UNSIGNED  NOT NULL DEFAULT 15000,
  total_matches         INT UNSIGNED  NOT NULL DEFAULT 0,
  rating                DECIMAL(3,2)  NOT NULL DEFAULT 4.50,
  verified_at           DATETIME(3)   NULL,
  verified_by           CHAR(36)      NULL,
  created_at            DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at            DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_pharmacies_owner (owner_user_id),
  UNIQUE KEY uq_pharmacies_id_blind (id_blind_index),
  KEY idx_pharmacies_status_online (verification_status, is_online),
  KEY idx_pharmacies_geohash (geohash6, verification_status),
  KEY idx_pharmacies_lat_lng (latitude, longitude),
  KEY idx_pharmacies_featured (is_featured, verification_status),
  CONSTRAINT fk_pharmacies_owner FOREIGN KEY (owner_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_pharmacies_verifier FOREIGN KEY (verified_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. VERIFICATION DOCUMENTS
CREATE TABLE IF NOT EXISTS verification_documents (
  id              CHAR(36)      NOT NULL,
  pharmacy_id     CHAR(36)      NOT NULL,
  doc_type        ENUM('LIVE_STORE_PHOTO', 'SHOP_LICENSE', 'PHARMACIST_LICENSE', 'MASKED_ID_PROOF') NOT NULL,
  storage_path    VARCHAR(400)  NOT NULL,
  original_name   VARCHAR(200)  NOT NULL,
  mime_type       VARCHAR(80)   NOT NULL,
  size_bytes      INT UNSIGNED  NOT NULL,
  sha256_hash     CHAR(64)      NOT NULL,
  exif_stripped   BOOLEAN       NOT NULL DEFAULT TRUE,
  status          ENUM('PENDING', 'APPROVED', 'REJECTED', 'REUPLOAD_REQUIRED') NOT NULL DEFAULT 'PENDING',
  review_note     VARCHAR(400)  NULL,
  reviewed_by     CHAR(36)      NULL,
  uploaded_at     DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reviewed_at     DATETIME(3)   NULL,
  PRIMARY KEY (id),
  KEY idx_vdocs_pharmacy_type (pharmacy_id, doc_type),
  KEY idx_vdocs_status (status),
  CONSTRAINT fk_vdocs_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id) ON DELETE CASCADE,
  CONSTRAINT fk_vdocs_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. RESTRICTED MEDICINE RULES
CREATE TABLE IF NOT EXISTS restricted_medicine_rules (
  id               CHAR(36)      NOT NULL,
  keyword          VARCHAR(140)  NOT NULL,
  category         ENUM('OTC', 'SCHEDULE_H', 'SCHEDULE_H1', 'SCHEDULE_X', 'CONTROLLED', 'BANNED') NOT NULL,
  requires_rx      BOOLEAN       NOT NULL DEFAULT TRUE,
  block_broadcast  BOOLEAN       NOT NULL DEFAULT FALSE,
  strictness       ENUM('LOW', 'MEDIUM', 'HIGH') NOT NULL DEFAULT 'HIGH',
  description      VARCHAR(400)  NULL,
  is_active        BOOLEAN       NOT NULL DEFAULT TRUE,
  updated_by       CHAR(36)      NULL,
  created_at       DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at       DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_rule_keyword (keyword),
  KEY idx_rules_active_category (is_active, category),
  CONSTRAINT fk_rules_updater FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. BROADCAST REQUESTS
CREATE TABLE IF NOT EXISTS broadcast_requests (
  id                    CHAR(36)      NOT NULL,
  user_id               CHAR(36)      NOT NULL,
  medicine_query        VARCHAR(200)  NOT NULL,
  image_path            VARCHAR(400)  NULL,
  latitude              DECIMAL(10,7) NOT NULL,
  longitude             DECIMAL(10,7) NOT NULL,
  radius_km             DECIMAL(5,2)  NOT NULL DEFAULT 3.00,
  ttl_seconds           INT UNSIGNED  NOT NULL DEFAULT 180,
  classification        ENUM('OTC', 'SCHEDULE_H', 'SCHEDULE_H1', 'SCHEDULE_X', 'CONTROLLED', 'BANNED') NOT NULL DEFAULT 'OTC',
  matched_rule_keyword  VARCHAR(140)  NULL,
  requires_rx           BOOLEAN       NOT NULL DEFAULT FALSE,
  rx_uploaded           BOOLEAN       NOT NULL DEFAULT FALSE,
  status                ENUM('OPEN', 'MATCHED', 'EXPIRED', 'CLOSED', 'FLAGGED', 'BLOCKED') NOT NULL DEFAULT 'OPEN',
  notified_count        INT UNSIGNED  NOT NULL DEFAULT 0,
  response_count        INT UNSIGNED  NOT NULL DEFAULT 0,
  first_response_ms     INT UNSIGNED  NULL,
  flag_reason           VARCHAR(400)  NULL,
  expires_at            DATETIME(3)   NOT NULL,
  created_at            DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  closed_at             DATETIME(3)   NULL,
  PRIMARY KEY (id),
  KEY idx_broadcast_status_expires (status, expires_at),
  KEY idx_broadcast_user_created (user_id, created_at),
  KEY idx_broadcast_created_at (created_at),
  KEY idx_broadcast_classification (classification, status),
  CONSTRAINT fk_broadcast_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. BROADCAST RESPONSES
CREATE TABLE IF NOT EXISTS broadcast_responses (
  id                 CHAR(36)      NOT NULL,
  broadcast_id       CHAR(36)      NOT NULL,
  pharmacy_id        CHAR(36)      NOT NULL,
  available          BOOLEAN       NOT NULL,
  price              DECIMAL(10,2) NULL,
  quantity_note      VARCHAR(80)   NULL,
  pickup_window      VARCHAR(80)   NULL,
  rx_verify_note     VARCHAR(300)  NULL,
  distance_km        DECIMAL(6,3)  NOT NULL,
  response_time_ms   INT UNSIGNED  NOT NULL,
  composite_score    DECIMAL(8,4)  NOT NULL DEFAULT 0.0000,
  maps_url           VARCHAR(400)  NOT NULL,
  created_at         DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_response_broadcast_pharmacy (broadcast_id, pharmacy_id),
  KEY idx_responses_broadcast_score (broadcast_id, composite_score DESC),
  KEY idx_responses_pharmacy_created (pharmacy_id, created_at),
  CONSTRAINT fk_responses_broadcast FOREIGN KEY (broadcast_id) REFERENCES broadcast_requests (id) ON DELETE CASCADE,
  CONSTRAINT fk_responses_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. PRESCRIPTION UPLOADS
CREATE TABLE IF NOT EXISTS prescription_uploads (
  id                   CHAR(36)      NOT NULL,
  broadcast_id         CHAR(36)      NOT NULL,
  user_id              CHAR(36)      NOT NULL,
  storage_path         VARCHAR(400)  NOT NULL,
  original_name        VARCHAR(200)  NOT NULL,
  mime_type            VARCHAR(80)   NOT NULL,
  size_bytes           INT UNSIGNED  NOT NULL,
  sha256_hash          CHAR(64)      NOT NULL,
  exif_stripped        BOOLEAN       NOT NULL DEFAULT TRUE,
  status               ENUM('PENDING', 'VERIFIED', 'FLAGGED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  verification_note    VARCHAR(400)  NULL,
  verified_by_pharmacy CHAR(36)      NULL,
  reviewed_by_admin    CHAR(36)      NULL,
  created_at           DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at           DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_rx_broadcast (broadcast_id),
  KEY idx_rx_status (status, created_at),
  CONSTRAINT fk_rx_broadcast FOREIGN KEY (broadcast_id) REFERENCES broadcast_requests (id) ON DELETE CASCADE,
  CONSTRAINT fk_rx_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_rx_pharmacy FOREIGN KEY (verified_by_pharmacy) REFERENCES pharmacies (id) ON DELETE SET NULL,
  CONSTRAINT fk_rx_admin FOREIGN KEY (reviewed_by_admin) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. SYSTEM SETTINGS (live admin-controlled key/value config)
CREATE TABLE IF NOT EXISTS system_settings (
  setting_key    VARCHAR(80)   NOT NULL,
  setting_value  VARCHAR(500)  NOT NULL,
  value_type     ENUM('NUMBER', 'BOOLEAN', 'STRING', 'JSON') NOT NULL DEFAULT 'STRING',
  description    VARCHAR(300)  NULL,
  updated_by     CHAR(36)      NULL,
  updated_at     DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (setting_key),
  CONSTRAINT fk_settings_updater FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. PROMOTIONS
CREATE TABLE IF NOT EXISTS promotions (
  id             CHAR(36)      NOT NULL,
  pharmacy_id    CHAR(36)      NOT NULL,
  badge_label    VARCHAR(60)   NOT NULL,
  boost_weight   DECIMAL(5,2)  NOT NULL DEFAULT 1.50,
  starts_at      DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ends_at        DATETIME(3)   NULL,
  is_active      BOOLEAN       NOT NULL DEFAULT TRUE,
  created_by     CHAR(36)      NULL,
  created_at     DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_promotions_active (is_active, ends_at),
  KEY idx_promotions_pharmacy (pharmacy_id),
  CONSTRAINT fk_promo_pharmacy FOREIGN KEY (pharmacy_id) REFERENCES pharmacies (id) ON DELETE CASCADE,
  CONSTRAINT fk_promo_creator FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. AUDIT LOGS (immutable append-only operational trail)
CREATE TABLE IF NOT EXISTS audit_logs (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_id       CHAR(36)        NULL,
  actor_role     VARCHAR(24)     NOT NULL DEFAULT 'SYSTEM',
  actor_email    VARCHAR(191)    NULL,
  action         VARCHAR(100)    NOT NULL,
  entity_type    VARCHAR(60)     NOT NULL,
  entity_id      VARCHAR(80)     NULL,
  ip_address     VARCHAR(64)     NULL,
  metadata_json  JSON            NULL,
  created_at     DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_audit_action_created (action, created_at),
  KEY idx_audit_actor_created (actor_id, created_at),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Default system settings (safe to re-run)
INSERT IGNORE INTO system_settings (setting_key, setting_value, value_type, description) VALUES
  ('search_radius_km',      '3',     'NUMBER',  'Default broadcast radius in kilometers'),
  ('request_ttl_seconds',   '180',   'NUMBER',  'Live broadcast expiration TTL in seconds'),
  ('rate_limit_broadcast',  '10',    'NUMBER',  'Max broadcast requests per user per minute'),
  ('rate_limit_api',        '120',   'NUMBER',  'Max API requests per IP per minute'),
  ('max_upload_mb',         '5',     'NUMBER',  'Maximum upload size in MB for images/prescriptions/docs'),
  ('captcha_enabled',       'true',  'BOOLEAN', 'Require abuse-protection challenge on broadcasts'),
  ('maintenance_mode',      'false', 'BOOLEAN', 'Pause non-admin writes and broadcasts'),
  ('rx_strict_mode',        'true',  'BOOLEAN', 'Block Schedule H/H1/X broadcasts without prescription upload');
