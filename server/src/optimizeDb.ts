import './config/env';
import { prisma } from './db/prisma';

const TABLES = [
  'users',
  'pharmacies',
  'verification_documents',
  'restricted_medicine_rules',
  'broadcast_requests',
  'broadcast_responses',
  'prescription_uploads',
  'system_settings',
  'promotions',
  'audit_logs',
];

async function optimizeDatabase() {
  console.log('[db:optimize] Cleaning stale records...');

  const expiredBroadcasts = await prisma.$executeRawUnsafe(`
    UPDATE broadcast_requests
    SET status = 'EXPIRED', closed_at = COALESCE(closed_at, NOW(3))
    WHERE status = 'OPEN' AND expires_at < NOW(3)
  `);

  const expiredPromotions = await prisma.$executeRawUnsafe(`
    UPDATE promotions
    SET is_active = FALSE
    WHERE is_active = TRUE AND ends_at IS NOT NULL AND ends_at < NOW(3)
  `);

  console.log(
    `[db:optimize] Cleaned ${expiredBroadcasts} expired broadcasts, ${expiredPromotions} expired promotions.`
  );

  for (const table of TABLES) {
    await prisma.$queryRawUnsafe(`ANALYZE TABLE \`${table}\``);
    await prisma.$queryRawUnsafe(`OPTIMIZE TABLE \`${table}\``);
  }
  console.log(`[db:optimize] ANALYZE + OPTIMIZE completed on all ${TABLES.length} InnoDB tables.`);

  const summary = await prisma.$queryRawUnsafe<
    Array<{
      name: string;
      engine: string;
      collation: string;
      indexCols: bigint;
      foreignKeys: bigint;
    }>
  >(`
    SELECT
      t.TABLE_NAME AS name,
      t.ENGINE AS engine,
      t.TABLE_COLLATION AS collation,
      (SELECT COUNT(*) FROM information_schema.STATISTICS s
        WHERE s.TABLE_SCHEMA = DATABASE() AND s.TABLE_NAME = t.TABLE_NAME) AS indexCols,
      (SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE k
        WHERE k.TABLE_SCHEMA = DATABASE() AND k.TABLE_NAME = t.TABLE_NAME
          AND k.REFERENCED_TABLE_NAME IS NOT NULL) AS foreignKeys
    FROM information_schema.TABLES t
    WHERE t.TABLE_SCHEMA = DATABASE()
    ORDER BY t.TABLE_NAME
  `);

  const rows: Array<{ table: string; engine: string; rows: number; indexCols: number; foreignKeys: number }> = [];
  for (const t of summary) {
    const cnt = await prisma.$queryRawUnsafe<Array<{ c: bigint }>>(
      `SELECT COUNT(*) AS c FROM \`${t.name}\``
    );
    rows.push({
      table: t.name,
      engine: t.engine,
      rows: Number(cnt[0].c),
      indexCols: Number(t.indexCols),
      foreignKeys: Number(t.foreignKeys),
    });
  }

  console.table(rows);
  await prisma.$disconnect();
}

optimizeDatabase().catch(async (err) => {
  console.error('[db:optimize] Failed:', err);
  await prisma.$disconnect();
  process.exit(1);
});
