import { prisma } from '../db/prisma';
import { pharmacySpatialIndex } from '../utils/geo';
import { policyMatcher, PolicyRule } from '../utils/policyMatcher';

export async function refreshSpatialIndex(): Promise<number> {
  const verified = await prisma.pharmacy.findMany({
    where: { verificationStatus: 'VERIFIED' },
    select: {
      id: true,
      ownerUserId: true,
      name: true,
      latitude: true,
      longitude: true,
      geohash6: true,
      isOnline: true,
      isFeatured: true,
      promoBadge: true,
      rating: true,
      avgResponseMs: true,
      verificationStatus: true,
    },
  });

  pharmacySpatialIndex.clear();
  for (const p of verified) {
    pharmacySpatialIndex.upsert({
      id: p.id,
      ownerUserId: p.ownerUserId,
      name: p.name,
      latitude: Number(p.latitude),
      longitude: Number(p.longitude),
      geohash6: p.geohash6,
      isOnline: p.isOnline,
      isFeatured: p.isFeatured,
      promoBadge: p.promoBadge,
      rating: Number(p.rating),
      avgResponseMs: p.avgResponseMs,
      verificationStatus: p.verificationStatus,
    });
  }
  return pharmacySpatialIndex.size;
}

export async function refreshPolicyMatcher(): Promise<number> {
  const rules = await prisma.restrictedMedicineRule.findMany();
  policyMatcher.rebuild(
    rules.map(
      (r): PolicyRule => ({
        id: r.id,
        keyword: r.keyword,
        category: r.category,
        requiresRx: r.requiresRx,
        blockBroadcast: r.blockBroadcast,
        strictness: r.strictness,
        description: r.description,
        isActive: r.isActive,
      })
    )
  );
  return policyMatcher.ruleCount;
}

export async function syncPharmacyInSpatialIndex(pharmacyId: string): Promise<void> {
  const p = await prisma.pharmacy.findUnique({
    where: { id: pharmacyId },
    select: {
      id: true,
      ownerUserId: true,
      name: true,
      latitude: true,
      longitude: true,
      geohash6: true,
      isOnline: true,
      isFeatured: true,
      promoBadge: true,
      rating: true,
      avgResponseMs: true,
      verificationStatus: true,
    },
  });

  if (!p || p.verificationStatus !== 'VERIFIED') {
    pharmacySpatialIndex.remove(pharmacyId);
    return;
  }

  pharmacySpatialIndex.upsert({
    id: p.id,
    ownerUserId: p.ownerUserId,
    name: p.name,
    latitude: Number(p.latitude),
    longitude: Number(p.longitude),
    geohash6: p.geohash6,
    isOnline: p.isOnline,
    isFeatured: p.isFeatured,
    promoBadge: p.promoBadge,
    rating: Number(p.rating),
    avgResponseMs: p.avgResponseMs,
    verificationStatus: p.verificationStatus,
  });
}
