import './config/env';
import { prisma } from './db/prisma';
import { computeBlindIndex, encryptSecret, hashPassword, maskIdNumber } from './utils/crypto';
import { encodeGeohash } from './utils/geo';

async function seed() {
  console.log('[seed] Seeding DosePing MySQL database...');

  // 1. Default System Settings
  const defaultSettings = [
    { key: 'search_radius_km', value: '3', type: 'NUMBER' as const, desc: 'Default broadcast radius in kilometers' },
    { key: 'request_ttl_seconds', value: '180', type: 'NUMBER' as const, desc: 'Live broadcast expiration TTL in seconds' },
    { key: 'rate_limit_broadcast', value: '10', type: 'NUMBER' as const, desc: 'Max broadcast requests per user per minute' },
    { key: 'rate_limit_api', value: '120', type: 'NUMBER' as const, desc: 'Max API requests per IP per minute' },
    { key: 'max_upload_mb', value: '5', type: 'NUMBER' as const, desc: 'Maximum upload size in MB for images/prescriptions/docs' },
    { key: 'captcha_enabled', value: 'true', type: 'BOOLEAN' as const, desc: 'Require abuse-protection challenge on broadcasts' },
    { key: 'maintenance_mode', value: 'false', type: 'BOOLEAN' as const, desc: 'Pause non-admin writes and broadcasts' },
    { key: 'rx_strict_mode', value: 'true', type: 'BOOLEAN' as const, desc: 'Block Schedule H/H1/X broadcasts without prescription upload' },
  ];
  for (const s of defaultSettings) {
    await prisma.systemSetting.upsert({
      where: { settingKey: s.key },
      update: {},
      create: {
        settingKey: s.key,
        settingValue: s.value,
        valueType: s.type,
        description: s.desc,
      },
    });
  }

  // 2. Restricted Medicine Rules (Schedule H, H1, X, Controlled, Banned)
  const rules = [
    { keyword: 'amoxicillin', category: 'SCHEDULE_H' as const, requiresRx: true, blockBroadcast: false, strictness: 'HIGH' as const, description: 'Schedule H antibiotic — prescription required before dispensing.' },
    { keyword: 'azithromycin', category: 'SCHEDULE_H' as const, requiresRx: true, blockBroadcast: false, strictness: 'HIGH' as const, description: 'Schedule H antibiotic — prescription upload required.' },
    { keyword: 'metformin', category: 'SCHEDULE_H' as const, requiresRx: true, blockBroadcast: false, strictness: 'MEDIUM' as const, description: 'Schedule H diabetes medication — verify prescription.' },
    { keyword: 'cefixime', category: 'SCHEDULE_H1' as const, requiresRx: true, blockBroadcast: false, strictness: 'HIGH' as const, description: 'Schedule H1 antibiotic — strict pharmacist register & Rx verification.' },
    { keyword: 'alprazolam', category: 'SCHEDULE_H1' as const, requiresRx: true, blockBroadcast: false, strictness: 'HIGH' as const, description: 'Schedule H1 benzodiazepine — valid doctor prescription mandatory.' },
    { keyword: 'tramadol', category: 'SCHEDULE_H1' as const, requiresRx: true, blockBroadcast: false, strictness: 'HIGH' as const, description: 'Schedule H1 opioid analgesic — strict Rx verification required.' },
    { keyword: 'clonazepam', category: 'SCHEDULE_H1' as const, requiresRx: true, blockBroadcast: false, strictness: 'HIGH' as const, description: 'Schedule H1 psychotropic — prescription mandatory.' },
    { keyword: 'ketamine', category: 'SCHEDULE_X' as const, requiresRx: true, blockBroadcast: true, strictness: 'HIGH' as const, description: 'Schedule X controlled substance — blocked from open broadcast.' },
    { keyword: 'morphine', category: 'SCHEDULE_X' as const, requiresRx: true, blockBroadcast: true, strictness: 'HIGH' as const, description: 'Schedule X narcotic — hospital/direct controlled fulfillment only.' },
    { keyword: 'codeine', category: 'CONTROLLED' as const, requiresRx: true, blockBroadcast: false, strictness: 'HIGH' as const, description: 'Controlled opioid derivative — mandatory Rx check.' },
    { keyword: 'nimesulide pediatric', category: 'BANNED' as const, requiresRx: true, blockBroadcast: true, strictness: 'HIGH' as const, description: 'Banned pediatric formulation — cannot be broadcast.' },
    { keyword: 'sibutramine', category: 'BANNED' as const, requiresRx: true, blockBroadcast: true, strictness: 'HIGH' as const, description: 'Banned weight-loss drug — blocked globally.' },
  ];
  for (const r of rules) {
    await prisma.restrictedMedicineRule.upsert({
      where: { keyword: r.keyword },
      update: {},
      create: r,
    });
  }

  // 3. Seed Demo Users
  const admin = await prisma.user.upsert({
    where: { email: 'admin@doseping.in' },
    update: {},
    create: {
      email: 'admin@doseping.in',
      passwordHash: hashPassword('Admin@123'),
      fullName: 'DosePing Admin',
      phone: '+91-98000-00001',
      role: 'ADMIN',
    },
  });

  const demoUser = await prisma.user.upsert({
    where: { email: 'user@doseping.in' },
    update: {},
    create: {
      email: 'user@doseping.in',
      passwordHash: hashPassword('User@123'),
      fullName: 'Aarav Sharma',
      phone: '+91-98000-00002',
      role: 'USER',
    },
  });

  const pharmaSeeds = [
    {
      email: 'apollo@doseping.in',
      fullName: 'Priya Nair',
      name: 'Apollo Care Pharmacy',
      address: '14 MG Road, Indiranagar',
      city: 'Bengaluru',
      pincode: '560038',
      lat: 12.9716,
      lng: 77.5946,
      phone: '+91-80-4123-1001',
      shopLic: 'KA-BLR-SH-99210',
      phLic: 'KSPC-44102',
      rawId: '9821 4451 1123',
      status: 'VERIFIED' as const,
      featured: true,
      promoBadge: '24/7 Express Pickup',
      avgMs: 9200,
      rating: 4.85,
    },
    {
      email: 'medplus@doseping.in',
      fullName: 'Rohan Verma',
      name: 'MedPlus Wellness Hub',
      address: '88 100 Feet Road, HAL 2nd Stage',
      city: 'Bengaluru',
      pincode: '560038',
      lat: 12.9784,
      lng: 77.6041,
      phone: '+91-80-4123-1002',
      shopLic: 'KA-BLR-SH-88412',
      phLic: 'KSPC-51829',
      rawId: '7741 8812 4821',
      status: 'VERIFIED' as const,
      featured: false,
      promoBadge: null,
      avgMs: 14500,
      rating: 4.6,
    },
    {
      email: 'sunrise@doseping.in',
      fullName: 'Meera Iyer',
      name: 'Sunrise Health Chemists',
      address: '22 Brigade Road Cross',
      city: 'Bengaluru',
      pincode: '560001',
      lat: 12.9655,
      lng: 77.5892,
      phone: '+91-80-4123-1003',
      shopLic: 'KA-BLR-SH-77315',
      phLic: 'KSPC-62019',
      rawId: '5512 9087 3390',
      status: 'UNDER_REVIEW' as const,
      featured: false,
      promoBadge: null,
      avgMs: 18000,
      rating: 4.4,
    },
  ];

  for (const p of pharmaSeeds) {
    const owner = await prisma.user.upsert({
      where: { email: p.email },
      update: {},
      create: {
        email: p.email,
        passwordHash: hashPassword('Pharma@123'),
        fullName: p.fullName,
        phone: p.phone,
        role: 'PHARMACIST',
      },
    });

    const existingPharma = await prisma.pharmacy.findUnique({ where: { ownerUserId: owner.id } });
    if (!existingPharma) {
      await prisma.pharmacy.create({
        data: {
          ownerUserId: owner.id,
          name: p.name,
          address: p.address,
          city: p.city,
          pincode: p.pincode,
          latitude: p.lat,
          longitude: p.lng,
          geohash6: encodeGeohash(p.lat, p.lng, 6),
          phone: p.phone,
          shopLicenseNo: p.shopLic,
          pharmacistLicenseNo: p.phLic,
          maskedIdRef: maskIdNumber(p.rawId),
          idTokenEnc: encryptSecret(p.rawId),
          idBlindIndex: computeBlindIndex(p.rawId),
          verificationStatus: p.status,
          isOnline: true,
          isFeatured: p.featured,
          promoBadge: p.promoBadge,
          avgResponseMs: p.avgMs,
          rating: p.rating,
          verifiedAt: p.status === 'VERIFIED' ? new Date() : null,
          verifiedBy: p.status === 'VERIFIED' ? admin.id : null,
        },
      });
    }
  }

  console.log(`[seed] Done! Admin: ${admin.email} | User: ${demoUser.email} | Pharmacies seeded.`);
}

seed()
  .catch((err) => {
    console.error('[seed] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
