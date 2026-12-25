import React, { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  Clock,
  Copy,
  ExternalLink,
  FileUp,
  Footprints,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../api';
import { useAuth } from '../context/AuthContext';
import { getSocket } from '../socket';
import {
  buildAccurateMapsUrl,
  estimateEtaMinutes,
  formatDistance,
  useGeolocation,
} from '../hooks/useGeolocation';
import { useSmartClock } from '../hooks/useSmartClock';
import {
  BroadcastRequestItem,
  BroadcastResponseItem,
  CaptchaChallenge,
  ClassificationResult,
  ToastMessage,
} from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { RadarPulse } from '../components/RadarPulse';
import { ToastStack } from '../components/ToastStack';
import { ImageLightbox } from '../components/ImageLightbox';

export const UserPortal: React.FC = () => {
  const { config } = useAuth();
  const geo = useGeolocation(true);
  const [query, setQuery] = useState('');
  const [classification, setClassification] = useState<ClassificationResult | null>(null);
  const [radiusKm, setRadiusKm] = useState(config.searchRadiusKm || 3);
  const [medicineImagePath, setMedicineImagePath] = useState<string | null>(null);
  const [medicineImagePreview, setMedicineImagePreview] = useState<string | null>(null);
  const [rxFile, setRxFile] = useState<File | null>(null);
  const [captcha, setCaptcha] = useState<CaptchaChallenge | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [broadcasts, setBroadcasts] = useState<BroadcastRequestItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [error, setError] = useState('');
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);
  const [showManualCoords, setShowManualCoords] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const hasLiveBroadcast = broadcasts.some((b) => b.status === 'OPEN' || b.status === 'MATCHED');
  const nowMs = useSmartClock(hasLiveBroadcast, 1000);

  const { latitude, longitude } = geo;

  const pushToast = useCallback((t: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [{ ...t, id }, ...prev.slice(0, 3)]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 5000);
  }, []);

  const loadCaptcha = useCallback(async () => {
    try {
      const c = await apiRequest<CaptchaChallenge>('/user/captcha');
      setCaptcha(c);
      setCaptchaAnswer('');
    } catch {
      // ignore
    }
  }, []);

  const loadBroadcasts = useCallback(async () => {
    try {
      const data = await apiRequest<{ broadcasts: BroadcastRequestItem[] }>('/user/broadcasts');
      setBroadcasts(data.broadcasts);
      if (!activeId && data.broadcasts[0]) {
        setActiveId(data.broadcasts[0].id);
      }
    } catch {
      // ignore
    }
  }, [activeId]);

  useEffect(() => {
    setRadiusKm(config.searchRadiusKm);
  }, [config.searchRadiusKm]);

  useEffect(() => {
    void loadBroadcasts();
    if (config.captchaEnabled) void loadCaptcha();
  }, [config.captchaEnabled, loadBroadcasts, loadCaptcha]);

  // Debounced O(L) Trie + Levenshtein prescription-rule classification
  useEffect(() => {
    if (query.trim().length < 2) {
      setClassification(null);
      return;
    }
    const t = setTimeout(() => {
      apiRequest<ClassificationResult>('/user/classify', {
        method: 'POST',
        body: JSON.stringify({ query }),
      })
        .then(setClassification)
        .catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [query]);

  // Live WebSocket listeners for matches & expiry
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const onResponse = (payload: BroadcastResponseItem) => {
      setBroadcasts((prev) =>
        prev.map((b) => {
          if (b.id !== payload.broadcastId) return b;
          const exists = b.responses.some((r) => r.pharmacy.id === payload.pharmacy.id);
          const nextResponses = exists
            ? b.responses.map((r) => (r.pharmacy.id === payload.pharmacy.id ? payload : r))
            : [...b.responses, payload].sort((a, c) => c.compositeScore - a.compositeScore);
          return {
            ...b,
            status: payload.available ? 'MATCHED' : b.status,
            responseCount: nextResponses.length,
            responses: nextResponses,
          };
        })
      );
      if (payload.available) {
        pushToast({
          title: `Match from ${payload.pharmacy.name}`,
          body: `${payload.distanceKm.toFixed(2)} km away${payload.price ? ` • ₹${payload.price}` : ''} • Ready to navigate!`,
          tone: 'success',
        });
      }
    };

    const onExpired = ({ broadcastId }: { broadcastId: string }) => {
      setBroadcasts((prev) =>
        prev.map((b) => (b.id === broadcastId && b.status === 'OPEN' ? { ...b, status: 'EXPIRED' } : b))
      );
      pushToast({
        title: 'Broadcast expired',
        body: 'TTL elapsed for your open medicine search.',
        tone: 'warn',
      });
    };

    socket.on('broadcast:response', onResponse);
    socket.on('broadcast:expired', onExpired);
    const onWake = () => {
      if (!document.hidden) void loadBroadcasts();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('online', onWake);
    return () => {
      socket.off('broadcast:response', onResponse);
      socket.off('broadcast:expired', onExpired);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('online', onWake);
    };
  }, [pushToast, loadBroadcasts]);

  const locateMe = () => {
    geo.requestLocation();
    pushToast({
      title: 'Requesting high-accuracy GPS',
      body: 'Allow location permission in your browser for exact turn-by-turn directions.',
      tone: 'info',
    });
  };

  const copyPhone = (phone: string) => {
    navigator.clipboard?.writeText(phone).catch(() => {});
    pushToast({ title: 'Phone copied', body: phone, tone: 'success' });
  };

  const handleMedicinePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{ imagePath: string; imageUrl: string; exifStripped: boolean }>(
        '/user/upload-medicine-photo',
        { method: 'POST', body: fd }
      );
      setMedicineImagePath(res.imagePath);
      setMedicineImagePreview(res.imageUrl);
      pushToast({
        title: 'Medicine photo attached',
        body: res.exifStripped ? 'EXIF metadata stripped automatically.' : 'Image validated safely.',
        tone: 'success',
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!query.trim()) {
      setError('Enter a medicine name (you can also attach a packaging photo).');
      return;
    }
    if (classification?.blockBroadcast) {
      setError(classification.reason);
      return;
    }
    if (classification?.requiresRx && config.rxStrictMode && !rxFile) {
      setError('This medicine requires a valid prescription upload before broadcasting.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        medicineQuery: query.trim(),
        imagePath: medicineImagePath,
        latitude,
        longitude,
        radiusKm,
        captcha:
          config.captchaEnabled && captcha
            ? {
                challengeId: captcha.challengeId,
                answer: captchaAnswer,
                expiresAt: captcha.expiresAt,
                signature: captcha.signature,
              }
            : undefined,
      };

      let res: { broadcast: BroadcastRequestItem };
      if (rxFile) {
        const fd = new FormData();
        fd.append('payload', JSON.stringify(payload));
        fd.append('prescription', rxFile);
        res = await apiRequest('/user/broadcasts', { method: 'POST', body: fd });
      } else {
        res = await apiRequest('/user/broadcasts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      const socket = getSocket();
      socket?.emit('broadcast:subscribe', res.broadcast.id);

      setBroadcasts((prev) => [res.broadcast, ...prev]);
      setActiveId(res.broadcast.id);
      setQuery('');
      setMedicineImagePath(null);
      setMedicineImagePreview(null);
      setRxFile(null);
      if (config.captchaEnabled) void loadCaptcha();

      pushToast({
        title: `Broadcast sent to ${res.broadcast.notifiedCount} pharmacies`,
        body: `Listening for live replies within ${res.broadcast.radiusKm} km.`,
        tone: 'info',
      });
    } catch (err) {
      setError((err as Error).message);
      if (config.captchaEnabled) void loadCaptcha();
    } finally {
      setSubmitting(false);
    }
  };

  const closeBroadcast = async (id: string) => {
    try {
      await apiRequest(`/user/broadcasts/${id}/close`, { method: 'POST' });
      setBroadcasts((prev) => prev.map((b) => (b.id === id ? { ...b, status: 'CLOSED' } : b)));
    } catch {
      // ignore
    }
  };

  const activeBroadcast = broadcasts.find((b) => b.id === activeId) || broadcasts[0] || null;
  const remainingSec = activeBroadcast
    ? Math.max(0, Math.round((new Date(activeBroadcast.expiresAt).getTime() - nowMs) / 1000))
    : 0;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-5">
      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
      <ImageLightbox url={lightbox?.url || null} title={lightbox?.title} onClose={() => setLightbox(null)} />

      {/* Explicit Location Permission & Accuracy Banner */}
      <div
        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
          geo.isLiveLocked
            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
            : geo.permission === 'denied'
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              : 'border-sky-500/35 bg-sky-500/10 text-sky-200'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
              geo.isLiveLocked ? 'bg-emerald-500/20' : geo.permission === 'denied' ? 'bg-rose-500/20' : 'bg-sky-500/20'
            }`}
          >
            <LocateFixed className={`h-4 w-4 ${geo.loading ? 'animate-spin' : ''}`} />
          </span>
          <div>
            <div className="font-bold">
              {geo.loading
                ? 'Requesting high-accuracy GPS location...'
                : geo.isLiveLocked
                  ? `Live GPS Locked${geo.accuracyMeters ? ` (±${geo.accuracyMeters} m accuracy)` : ''}`
                  : geo.permission === 'denied'
                    ? 'Location Permission Denied'
                    : 'Enable Location for Accurate 3 km Matching & Directions'}
            </div>
            <div className="text-[11px] opacity-85">
              {geo.error
                ? geo.error
                : `${latitude.toFixed(5)}, ${longitude.toFixed(5)} • Turn-by-turn Google Maps routes start from this exact point.`}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={locateMe}
          disabled={geo.loading}
          className="btn-secondary !py-1.5 !px-3 !text-xs shrink-0"
        >
          <LocateFixed className="h-3.5 w-3.5 text-emerald-400" />
          {geo.isLiveLocked ? 'Refresh GPS' : 'Allow Location'}
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Live Broadcast Form */}
        <section className="card p-5 lg:col-span-5 space-y-4 h-fit">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-white">Broadcast Medicine Search</h2>
              <p className="text-xs text-slate-400">
                Pings verified pharmacies live within {radiusKm} km — zero stale catalogs.
              </p>
            </div>
            <button type="button" onClick={locateMe} className="btn-secondary !px-2.5 !py-1.5 !text-xs">
              <LocateFixed className="h-3.5 w-3.5 text-emerald-400" />
              Use GPS
            </button>
          </div>

          <form onSubmit={handleBroadcast} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Medicine Name or Strength
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  className="w-full pl-9"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. Dolo 650, Augmentin, Amoxicillin..."
                />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {['Dolo 650', 'Paracetamol 500', 'Amoxicillin 500', 'Alprazolam', 'Ketamine'].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setQuery(sample)}
                    className="rounded-full border border-slate-700 bg-slate-800/70 px-2 py-0.5 text-[10px] text-slate-300 hover:border-emerald-400 hover:text-white transition"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Policy Classification Alert */}
            {classification && (
              <div
                className={`rounded-xl border p-3 text-xs space-y-1 ${
                  classification.blockBroadcast
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                    : classification.requiresRx
                      ? 'border-amber-500/50 bg-amber-500/10 text-amber-200'
                      : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-bold">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Policy Check: {classification.category.replace(/_/g, ' ')}
                  </span>
                  {classification.matchType === 'FUZZY' && (
                    <span className="text-[10px] uppercase tracking-wider opacity-80">Fuzzy match</span>
                  )}
                </div>
                <p className="text-[11px] opacity-90">{classification.reason}</p>
              </div>
            )}

            {/* Medicine Packaging Photo Upload */}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-3 text-center hover:border-emerald-400/60 transition">
                <Camera className="h-4 w-4 text-emerald-400 mb-1" />
                <span className="text-[11px] font-medium text-slate-200">
                  {uploadingPhoto ? 'Validating...' : medicineImagePath ? 'Photo Attached ✓' : 'Packaging Photo'}
                </span>
                <span className="text-[10px] text-slate-500">JPEG/PNG/WEBP (EXIF stripped)</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleMedicinePhoto} />
              </label>

              <label
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed p-3 text-center transition ${
                  classification?.requiresRx
                    ? 'border-amber-400 bg-amber-500/10'
                    : 'border-slate-700 bg-slate-950/60 hover:border-emerald-400/60'
                }`}
              >
                <FileUp className={`h-4 w-4 mb-1 ${classification?.requiresRx ? 'text-amber-300' : 'text-sky-400'}`} />
                <span className="text-[11px] font-medium text-slate-200 truncate max-w-full">
                  {rxFile ? rxFile.name : classification?.requiresRx ? 'Upload Rx (Required)' : 'Prescription (Optional)'}
                </span>
                <span className="text-[10px] text-slate-500">Image or PDF (max {config.maxUploadMb} MB)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => setRxFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            {medicineImagePreview && (
              <img
                src={medicineImagePreview}
                alt="Medicine preview"
                onClick={() => setLightbox({ url: medicineImagePreview, title: 'Medicine Photo Preview' })}
                className="h-20 w-20 rounded-lg border border-slate-700 object-cover cursor-pointer hover:opacity-90"
              />
            )}

            {/* Clean Radius Selector + Collapsible Manual Coordinates */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-300">
                  Search Radius: <strong className="font-mono text-emerald-300">{radiusKm} km</strong>
                </label>
                <button
                  type="button"
                  onClick={() => setShowManualCoords((s) => !s)}
                  className="text-[11px] font-medium text-slate-400 hover:text-emerald-300 transition"
                >
                  {showManualCoords || geo.permission === 'denied' ? 'Hide coordinates' : 'Adjust pin manually'}
                </button>
              </div>
              <input
                type="range"
                min={0.5}
                max={10}
                step={0.5}
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                className="w-full accent-emerald-400 cursor-pointer !p-0 !border-0 !bg-transparent"
              />
              {(showManualCoords || geo.permission === 'denied') && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Latitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      className="w-full !text-xs font-mono"
                      value={latitude}
                      onChange={(e) => geo.setManualCoords(Number(e.target.value), longitude)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Longitude</label>
                    <input
                      type="number"
                      step="0.0001"
                      className="w-full !text-xs font-mono"
                      value={longitude}
                      onChange={(e) => geo.setManualCoords(latitude, Number(e.target.value))}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Abuse Protection CAPTCHA */}
            {config.captchaEnabled && captcha && (
              <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950/70 p-2.5">
                <div className="flex-1">
                  <div className="text-[11px] font-semibold text-slate-200">{captcha.question}</div>
                  <div className="text-[10px] text-slate-500">Abuse protection gate</div>
                </div>
                <input
                  className="w-20 text-center font-mono !text-sm"
                  value={captchaAnswer}
                  onChange={(e) => setCaptchaAnswer(e.target.value)}
                  placeholder="?"
                  required
                />
                <button
                  type="button"
                  onClick={() => void loadCaptcha()}
                  className="btn-secondary !p-2"
                  title="New challenge"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || Boolean(classification?.blockBroadcast)}
              className="btn-primary w-full"
            >
              <Send className="h-4 w-4" />
              {submitting ? 'Broadcasting...' : `Ping Pharmacies (${radiusKm} km)`}
            </button>
          </form>
        </section>

        {/* Right Column: Live Radar & Real-Time Matches */}
        <section className="lg:col-span-7 space-y-5">
          {activeBroadcast ? (
            <div className="card p-5 space-y-5">
              <div className="flex flex-col sm:flex-row items-center gap-6">
                <RadarPulse
                  radiusKm={activeBroadcast.radiusKm}
                  active={activeBroadcast.status === 'OPEN' || activeBroadcast.status === 'MATCHED'}
                  notifiedCount={activeBroadcast.notifiedCount}
                />
                <div className="flex-1 space-y-2 text-center sm:text-left">
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                    <h3 className="text-xl font-extrabold text-white">{activeBroadcast.medicineQuery}</h3>
                    <StatusBadge value={activeBroadcast.status} />
                    <StatusBadge value={activeBroadcast.classification} />
                  </div>
                  <p className="text-xs text-slate-400">
                    {activeBroadcast.notifiedCount} verified pharmacies notified within {activeBroadcast.radiusKm} km •{' '}
                    {activeBroadcast.responses.filter((r) => r.available).length} confirmed available
                  </p>
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 pt-1">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-mono text-emerald-300">
                      <Clock className="h-3.5 w-3.5" />
                      {activeBroadcast.status === 'OPEN' || activeBroadcast.status === 'MATCHED'
                        ? `${remainingSec}s remaining`
                        : 'Closed'}
                    </span>
                    {(activeBroadcast.status === 'OPEN' || activeBroadcast.status === 'MATCHED') ? (
                      <button
                        onClick={() => void closeBroadcast(activeBroadcast.id)}
                        className="btn-danger !py-1 !px-2.5 !text-xs"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Close Request
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setQuery(activeBroadcast.medicineQuery);
                          if (config.captchaEnabled) void loadCaptcha();
                          pushToast({
                            title: 'Ready to re-broadcast',
                            body: `Loaded "${activeBroadcast.medicineQuery}" into the search box.`,
                            tone: 'info',
                          });
                        }}
                        className="btn-secondary !py-1 !px-2.5 !text-xs"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-emerald-400" /> Search Again
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Live Match Cards */}
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Live Pharmacy Responses ({activeBroadcast.responses.length})
                </h4>
                {activeBroadcast.responses.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/50 p-6 text-center text-xs text-slate-400">
                    Waiting for nearby pharmacists to tap &ldquo;Yes, Available&rdquo;... Updates arrive instantly via WebSocket.
                  </div>
                ) : (
                  activeBroadcast.responses.map((r) => (
                    <div
                      key={r.id}
                      className={`rounded-xl border p-4 transition ${
                        r.available
                          ? r.pharmacy.isFeatured
                            ? 'border-emerald-400/60 bg-gradient-to-r from-emerald-950/50 to-slate-900'
                            : 'border-slate-700 bg-slate-900'
                          : 'border-slate-800 bg-slate-950/60 opacity-60'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-white">{r.pharmacy.name}</span>
                            {r.pharmacy.isFeatured && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                                <Sparkles className="h-3 w-3" /> {r.pharmacy.promoBadge || 'Featured'}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-300">
                              <Star className="h-3 w-3 fill-amber-300" /> {r.pharmacy.rating.toFixed(1)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs text-slate-400">
                            <MapPin className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                            <span>
                              {r.pharmacy.address}, {r.pharmacy.city} •{' '}
                              <strong className="text-slate-200">{formatDistance(r.distanceKm)} away</strong> • ~
                              {estimateEtaMinutes(r.distanceKm, 'driving')} min drive / ~
                              {estimateEtaMinutes(r.distanceKm, 'walking')} min walk
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-slate-200">
                            {r.available ? (
                              <>
                                {r.price !== null && (
                                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-300">
                                    ₹{r.price}
                                  </span>
                                )}
                                {r.quantityNote && (
                                  <span className="rounded-md bg-slate-800 px-2 py-0.5">{r.quantityNote}</span>
                                )}
                                {r.pickupWindow && (
                                  <span className="rounded-md bg-slate-800 px-2 py-0.5">
                                    Pickup: {r.pickupWindow}
                                  </span>
                                )}
                                <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-400">
                                  Replied in {(r.responseTimeMs / 1000).toFixed(1)}s
                                </span>
                                {r.pharmacy.phone && (
                                  <button
                                    type="button"
                                    onClick={() => copyPhone(r.pharmacy.phone)}
                                    className="inline-flex items-center gap-1 rounded-md bg-slate-800 hover:bg-slate-700 px-2 py-0.5 text-slate-200 transition"
                                  >
                                    <Copy className="h-3 w-3 text-emerald-400" /> {r.pharmacy.phone}
                                  </button>
                                )}
                              </>
                            ) : (
                              <span className="text-rose-300">Currently out of stock</span>
                            )}
                          </div>
                          {r.rxVerifyNote && (
                            <div className="text-[11px] text-amber-200 pt-1">
                              Rx Note: {r.rxVerifyNote}
                            </div>
                          )}
                        </div>

                        {r.available && (
                          <div className="flex sm:flex-col gap-2 shrink-0">
                            <a
                              href={buildAccurateMapsUrl(
                                r.pharmacy.latitude,
                                r.pharmacy.longitude,
                                latitude,
                                longitude,
                                'driving'
                              )}
                              target="_blank"
                              rel="noreferrer"
                              className="btn-primary !py-2 !px-3 !text-xs"
                            >
                              <Navigation className="h-3.5 w-3.5" />
                              Drive ({estimateEtaMinutes(r.distanceKm, 'driving')}m)
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            <a
                              href={buildAccurateMapsUrl(
                                r.pharmacy.latitude,
                                r.pharmacy.longitude,
                                latitude,
                                longitude,
                                'walking'
                              )}
                              target="_blank"
                              rel="noreferrer"
                              className="btn-secondary !py-1.5 !px-3 !text-[11px]"
                            >
                              <Footprints className="h-3.5 w-3.5 text-emerald-400" />
                              Walk ({estimateEtaMinutes(r.distanceKm, 'walking')}m)
                            </a>
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="card p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-200">No active broadcasts yet</p>
              <p className="text-xs text-slate-400">
                Search for a medicine on the left to ping verified pharmacies within {radiusKm} km.
              </p>
            </div>
          )}

          {/* Recent Broadcast History */}
          {broadcasts.length > 0 && (
            <div className="card p-4 space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Recent Broadcasts
              </h4>
              <div className="divide-y divide-slate-800">
                {broadcasts.slice(0, 6).map((b) => (
                  <button
                    key={b.id}
                    onClick={() => setActiveId(b.id)}
                    className={`flex w-full items-center justify-between gap-3 py-2.5 text-left transition hover:bg-slate-800/40 rounded-lg px-2 ${
                      activeBroadcast?.id === b.id ? 'bg-slate-800/50' : ''
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-white">{b.medicineQuery}</div>
                      <div className="text-[11px] text-slate-400">
                        {b.notifiedCount} pinged • {b.responseCount} replies • {b.radiusKm} km
                      </div>
                    </div>
                    <StatusBadge value={b.status} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
