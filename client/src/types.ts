export type UserRole = 'USER' | 'PHARMACIST' | 'ADMIN';
export type VerificationStatus = 'PENDING' | 'UNDER_REVIEW' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
export type PolicyCategory = 'OTC' | 'SCHEDULE_H' | 'SCHEDULE_H1' | 'SCHEDULE_X' | 'CONTROLLED' | 'BANNED';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  role: UserRole;
  status: string;
  mfaEnabled: boolean;
  pharmacy?: {
    id: string;
    name: string;
    verificationStatus: VerificationStatus;
    isOnline?: boolean;
    isFeatured?: boolean;
    promoBadge?: string | null;
  } | null;
}

export interface LiveConfig {
  searchRadiusKm: number;
  requestTtlSeconds: number;
  maxUploadMb: number;
  captchaEnabled: boolean;
  maintenanceMode: boolean;
  rxStrictMode: boolean;
}

export interface CaptchaChallenge {
  challengeId: string;
  question: string;
  expiresAt: number;
  signature: string;
}

export interface ClassificationResult {
  category: PolicyCategory;
  requiresRx: boolean;
  blockBroadcast: boolean;
  matchedKeyword: string | null;
  matchType: 'EXACT' | 'FUZZY' | 'NONE';
  strictness: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  reason: string;
  rxStrictMode?: boolean;
}

export interface BroadcastResponseItem {
  id: string;
  broadcastId: string;
  available: boolean;
  price: number | null;
  quantityNote: string | null;
  pickupWindow: string | null;
  rxVerifyNote: string | null;
  distanceKm: number;
  responseTimeMs: number;
  compositeScore: number;
  mapsUrl: string;
  createdAt: string;
  pharmacy: {
    id: string;
    name: string;
    address: string;
    city: string;
    phone: string;
    latitude: number;
    longitude: number;
    isFeatured: boolean;
    promoBadge: string | null;
    rating: number;
  };
}

export interface BroadcastRequestItem {
  id: string;
  medicineQuery: string;
  imageUrl?: string | null;
  rxUrl?: string | null;
  latitude: number;
  longitude: number;
  radiusKm: number;
  ttlSeconds: number;
  classification: PolicyCategory;
  requiresRx: boolean;
  rxUploaded: boolean;
  status: 'OPEN' | 'MATCHED' | 'EXPIRED' | 'CLOSED' | 'FLAGGED' | 'BLOCKED';
  notifiedCount: number;
  responseCount: number;
  firstResponseMs?: number | null;
  flagReason?: string | null;
  expiresAt: string;
  createdAt: string;
  responses: BroadcastResponseItem[];
  user?: { id: string; email: string; fullName: string };
}

export interface VerificationDoc {
  id: string;
  pharmacyId: string;
  docType: 'LIVE_STORE_PHOTO' | 'SHOP_LICENSE' | 'PHARMACIST_LICENSE' | 'MASKED_ID_PROOF';
  url: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  exifStripped: boolean;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REUPLOAD_REQUIRED';
  reviewNote?: string | null;
  uploadedAt: string;
}

export interface PharmacyProfile {
  id: string;
  name: string;
  address: string;
  city: string;
  pincode: string;
  latitude: number;
  longitude: number;
  phone: string;
  shopLicenseNo: string;
  pharmacistLicenseNo: string;
  maskedIdRef: string;
  verificationStatus: VerificationStatus;
  rejectionReason?: string | null;
  reuploadRequested: boolean;
  isOnline: boolean;
  isFeatured: boolean;
  promoBadge?: string | null;
  avgResponseMs: number;
  totalMatches: number;
  rating: number;
  documents: VerificationDoc[];
  owner?: { id: string; email: string; fullName: string; phone?: string | null; status: string };
}

export interface ToastMessage {
  id: string;
  title: string;
  body: string;
  tone: 'success' | 'info' | 'warn' | 'error';
}
