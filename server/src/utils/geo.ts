/**
 * Geospatial Engine:
 * - Base32 Geohash encoding (precision 6 ~ 1.2km x 0.6km)
 * - Exact Haversine great-circle distance calculation
 * - In-memory Spatial Grid Index for O(k) radius lookups (eliminates full-table scans)
 * - Composite relevance scoring (distance + speed + promo boost + rating)
 */

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
const EARTH_RADIUS_KM = 6371.0088;

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function encodeGeohash(lat: number, lon: number, precision = 6): string {
  let idx = 0;
  let bit = 0;
  let evenBit = true;
  let hash = '';
  let latMin = -90;
  let latMax = 90;
  let lonMin = -180;
  let lonMax = 180;

  while (hash.length < precision) {
    if (evenBit) {
      const lonMid = (lonMin + lonMax) / 2;
      if (lon >= lonMid) {
        idx = (idx << 1) + 1;
        lonMin = lonMid;
      } else {
        idx <<= 1;
        lonMax = lonMid;
      }
    } else {
      const latMid = (latMin + latMax) / 2;
      if (lat >= latMid) {
        idx = (idx << 1) + 1;
        latMin = latMid;
      } else {
        idx <<= 1;
        latMax = latMid;
      }
    }
    evenBit = !evenBit;
    if (++bit === 5) {
      hash += BASE32[idx];
      bit = 0;
      idx = 0;
    }
  }
  return hash;
}

export function buildGoogleMapsDirectionsUrl(
  destLat: number,
  destLng: number,
  originLat?: number,
  originLng?: number
): string {
  const params = new URLSearchParams({
    api: '1',
    destination: `${destLat.toFixed(6)},${destLng.toFixed(6)}`,
    travelmode: 'driving',
  });
  if (typeof originLat === 'number' && typeof originLng === 'number') {
    params.set('origin', `${originLat.toFixed(6)},${originLng.toFixed(6)}`);
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export function computeCompositeScore(params: {
  distanceKm: number;
  radiusKm: number;
  responseTimeMs: number;
  isFeatured: boolean;
  promoBoostWeight?: number;
  rating: number;
}): number {
  const maxR = Math.max(params.radiusKm, 0.5);
  // Proximity score: 0..45 pts
  const proximity = Math.max(0, 1 - params.distanceKm / maxR) * 45;
  // Speed score: 0..25 pts (full pts under 15s, decays up to 180s)
  const speed = Math.max(0, 1 - params.responseTimeMs / 180000) * 25;
  // Store quality rating: 0..15 pts
  const quality = Math.min(5, Math.max(0, params.rating)) * 3;
  // Promotional visibility boost: 0..15 pts
  const promo = params.isFeatured ? Math.min(15, 8 * (params.promoBoostWeight ?? 1.5)) : 0;
  return Number((proximity + speed + quality + promo).toFixed(4));
}

export interface IndexedPharmacy {
  id: string;
  ownerUserId: string;
  name: string;
  latitude: number;
  longitude: number;
  geohash6: string;
  isOnline: boolean;
  isFeatured: boolean;
  promoBadge: string | null;
  rating: number;
  avgResponseMs: number;
  verificationStatus: string;
}

/**
 * Spatial Grid Index with ~1.1km x 1.1km cells (0.01 deg lat/lng buckets).
 * Lookup scans only the bounding grid cells covering radiusKm, then applies
 * exact Haversine distance filtering.
 */
export class PharmacySpatialIndex {
  private cells = new Map<string, Set<string>>();
  private records = new Map<string, IndexedPharmacy>();
  private static readonly CELL_SIZE_DEG = 0.01;

  private cellKey(lat: number, lon: number): string {
    const r = Math.floor(lat / PharmacySpatialIndex.CELL_SIZE_DEG);
    const c = Math.floor(lon / PharmacySpatialIndex.CELL_SIZE_DEG);
    return `${r}:${c}`;
  }

  clear(): void {
    this.cells.clear();
    this.records.clear();
  }

  upsert(pharmacy: IndexedPharmacy): void {
    this.remove(pharmacy.id);
    if (pharmacy.verificationStatus !== 'VERIFIED') return;
    this.records.set(pharmacy.id, pharmacy);
    const key = this.cellKey(pharmacy.latitude, pharmacy.longitude);
    if (!this.cells.has(key)) this.cells.set(key, new Set());
    this.cells.get(key)!.add(pharmacy.id);
  }

  remove(pharmacyId: string): void {
    const existing = this.records.get(pharmacyId);
    if (!existing) return;
    const key = this.cellKey(existing.latitude, existing.longitude);
    const bucket = this.cells.get(key);
    if (bucket) {
      bucket.delete(pharmacyId);
      if (bucket.size === 0) this.cells.delete(key);
    }
    this.records.delete(pharmacyId);
  }

  get size(): number {
    return this.records.size;
  }

  findWithinRadius(
    lat: number,
    lon: number,
    radiusKm: number,
    onlineOnly = false
  ): Array<IndexedPharmacy & { distanceKm: number }> {
    const latDelta = radiusKm / 110.574;
    const cosLat = Math.max(0.1, Math.cos(toRadians(lat)));
    const lonDelta = radiusKm / (111.32 * cosLat);

    const minRow = Math.floor((lat - latDelta) / PharmacySpatialIndex.CELL_SIZE_DEG);
    const maxRow = Math.floor((lat + latDelta) / PharmacySpatialIndex.CELL_SIZE_DEG);
    const minCol = Math.floor((lon - lonDelta) / PharmacySpatialIndex.CELL_SIZE_DEG);
    const maxCol = Math.floor((lon + lonDelta) / PharmacySpatialIndex.CELL_SIZE_DEG);

    const results: Array<IndexedPharmacy & { distanceKm: number }> = [];

    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const bucket = this.cells.get(`${r}:${c}`);
        if (!bucket) continue;
        for (const id of bucket) {
          const p = this.records.get(id);
          if (!p) continue;
          if (onlineOnly && !p.isOnline) continue;
          const d = haversineDistanceKm(lat, lon, p.latitude, p.longitude);
          if (d <= radiusKm) {
            results.push({ ...p, distanceKm: Number(d.toFixed(3)) });
          }
        }
      }
    }

    // Featured pharmacies slightly prioritized within similar distance
    results.sort((a, b) => {
      const scoreA = a.distanceKm - (a.isFeatured ? 0.35 : 0);
      const scoreB = b.distanceKm - (b.isFeatured ? 0.35 : 0);
      return scoreA - scoreB;
    });

    return results;
  }
}

export const pharmacySpatialIndex = new PharmacySpatialIndex();
