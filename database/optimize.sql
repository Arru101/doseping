-- =============================================================================
-- DosePing — MySQL Optimization, Integrity & Maintenance Script
-- Safe to run periodically or after bulk imports/seeds.
-- =============================================================================

USE doseping;

-- 1. Clean up stale OPEN broadcasts whose TTL has already elapsed
UPDATE broadcast_requests
SET status = 'EXPIRED', closed_at = COALESCE(closed_at, NOW(3))
WHERE status = 'OPEN' AND expires_at < NOW(3);

-- 2. Deactivate expired promotions cleanly
UPDATE promotions
SET is_active = FALSE
WHERE is_active = TRUE AND ends_at IS NOT NULL AND ends_at < NOW(3);

-- 3. Refresh InnoDB optimizer statistics & defragment all tables
ANALYZE TABLE
  users,
  pharmacies,
  verification_documents,
  restricted_medicine_rules,
  broadcast_requests,
  broadcast_responses,
  prescription_uploads,
  system_settings,
  promotions,
  audit_logs;

OPTIMIZE TABLE
  users,
  pharmacies,
  verification_documents,
  restricted_medicine_rules,
  broadcast_requests,
  broadcast_responses,
  prescription_uploads,
  system_settings,
  promotions,
  audit_logs;

-- 4. Optional retention policy (uncomment for production cron: keep 180 days of audit logs)
-- DELETE FROM audit_logs WHERE created_at < DATE_SUB(NOW(), INTERVAL 180 DAY);
