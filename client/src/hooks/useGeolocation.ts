import { useCallback, useEffect, useState } from 'react';

export type GeoPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported';

export interface GeoLocationState {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  permission: GeoPermissionState;
  loading: boolean;
  error: string | null;
  isLiveLocked: boolean;
  requestLocation: () => void;
  setManualCoords: (lat: number, lng: number) => void;
}

const DEFAULT_LAT = 12.9716;
const DEFAULT_LNG = 77.5946;

export function useGeolocation(autoRequest = true): GeoLocationState {
  const [latitude, setLatitude] = useState(DEFAULT_LAT);
  const [longitude, setLongitude] = useState(DEFAULT_LNG);
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(null);
  const [permission, setPermission] = useState<GeoPermissionState>(
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'prompt' : 'unsupported'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLiveLocked, setIsLiveLocked] = useState(false);

  const requestLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setPermission('unsupported');
      setError('Geolocation is not supported by this browser.');
      return;
    }

    setLoading(true);
    setError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(Number(pos.coords.latitude.toFixed(6)));
        setLongitude(Number(pos.coords.longitude.toFixed(6)));
        setAccuracyMeters(Math.round(pos.coords.accuracy));
        setPermission('granted');
        setIsLiveLocked(true);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        setIsLiveLocked(false);
        if (err.code === err.PERMISSION_DENIED) {
          setPermission('denied');
          setError('Location access denied. Allow location in browser settings or enter coordinates manually.');
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setError('GPS signal unavailable right now. Please try again or set coordinates manually.');
        } else {
          setError('Location request timed out. Tap Retry GPS or adjust manually.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      return;
    }

    if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          setPermission(status.state as GeoPermissionState);
          status.onchange = () => setPermission(status.state as GeoPermissionState);
        })
        .catch(() => {});
    }

    if (autoRequest) {
      requestLocation();
    }
  }, [autoRequest, requestLocation]);

  const setManualCoords = useCallback((lat: number, lng: number) => {
    setLatitude(lat);
    setLongitude(lng);
    setAccuracyMeters(null);
    setIsLiveLocked(false);
  }, []);

  return {
    latitude,
    longitude,
    accuracyMeters,
    permission,
    loading,
    error,
    isLiveLocked,
    requestLocation,
    setManualCoords,
  };
}

export function formatDistance(distanceKm: number): string {
  if (distanceKm < 1) {
    return `${Math.max(50, Math.round(distanceKm * 1000))} m`;
  }
  return `${distanceKm.toFixed(2)} km`;
}

export function estimateEtaMinutes(distanceKm: number, mode: 'driving' | 'walking'): number {
  const speedKmh = mode === 'walking' ? 4.8 : 22;
  return Math.max(1, Math.round((distanceKm / speedKmh) * 60));
}

export function buildAccurateMapsUrl(
  destLat: number,
  destLng: number,
  originLat: number,
  originLng: number,
  travelMode: 'driving' | 'walking' = 'driving'
): string {
  const params = new URLSearchParams({
    api: '1',
    origin: `${originLat.toFixed(6)},${originLng.toFixed(6)}`,
    destination: `${destLat.toFixed(6)},${destLng.toFixed(6)}`,
    travelmode: travelMode,
  });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
