import React, { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  FileCheck2,
  LocateFixed,
  MapPin,
  Radio,
  ShieldCheck,
  Sparkles,
  Store,
  Upload,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../api';
import { getSocket } from '../socket';
import { formatDistance } from '../hooks/useGeolocation';
import { useSmartClock } from '../hooks/useSmartClock';
import { playNewRequestChime, unlockAudio } from '../utils/sound';
import { PharmacyProfile, ToastMessage } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { ToastStack } from '../components/ToastStack';
import { ImageLightbox } from '../components/ImageLightbox';

interface IncomingPing {
  id: string;
  medicineQuery: string;
  imageUrl?: string | null;
  classification: string;
  requiresRx: boolean;
  rxUploaded: boolean;
  rxUrl?: string | null;
  distanceKm: number;
  expiresAt: string;
  createdAt: string;
  myResponse?: { available: boolean; price: number | null; quantityNote?: string | null } | null;
}

export const PharmacistPortal: React.FC = () => {
  const [profile, setProfile] = useState<PharmacyProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [incoming, setIncoming] = useState<IncomingPing[]>([]);
  const [selectedPing, setSelectedPing] = useState<IncomingPing | null>(null);
  const [price, setPrice] = useState('');
  const [quantityNote, setQuantityNote] = useState('1 strip ready');
  const [pickupWindow, setPickupWindow] = useState('Ready in 15 mins');
  const [rxVerifyNote, setRxVerifyNote] = useState('');
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);
  const [popupPing, setPopupPing] = useState<IncomingPing | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const nowMs = useSmartClock(incoming.length > 0 || popupPing !== null, 1000);

  // Onboarding form
  const [form, setForm] = useState({
    name: '',
    address: '',
    city: 'Bengaluru',
    pincode: '560038',
    latitude: '12.9716',
    longitude: '77.5946',
    phone: '',
    shopLicenseNo: '',
    pharmacistLicenseNo: '',
    rawGovernmentId: '',
  });
  const [saving, setSaving] = useState(false);

  const pushToast = useCallback((t: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [{ ...t, id }, ...prev.slice(0, 3)]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 5000);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const pRes = await apiRequest<{ pharmacy: PharmacyProfile | null }>('/pharmacist/profile');
      setProfile(pRes.pharmacy);
      if (pRes.pharmacy) {
        setForm((f) => ({
          ...f,
          name: pRes.pharmacy!.name,
          address: pRes.pharmacy!.address,
          city: pRes.pharmacy!.city,
          pincode: pRes.pharmacy!.pincode,
          latitude: String(pRes.pharmacy!.latitude),
          longitude: String(pRes.pharmacy!.longitude),
          phone: pRes.pharmacy!.phone,
          shopLicenseNo: pRes.pharmacy!.shopLicenseNo,
          pharmacistLicenseNo: pRes.pharmacy!.pharmacistLicenseNo,
        }));
        if (pRes.pharmacy.verificationStatus === 'VERIFIED') {
          const iRes = await apiRequest<{ incoming: IncomingPing[] }>('/pharmacist/incoming');
          setIncoming(iRes.incoming);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Real-time incoming broadcast WebSocket subscription
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    if (profile?.id) socket.emit('pharmacy:join', profile.id);

    const onNew = (ping: IncomingPing) => {
      socket.emit('broadcast:subscribe', ping.id);
      setIncoming((prev) => [ping, ...prev.filter((x) => x.id !== ping.id)]);
      setPopupPing(ping);
      if (soundEnabled) {
        playNewRequestChime();
      }
      pushToast({
        title: `Live Ping: ${ping.medicineQuery}`,
        body: `${formatDistance(ping.distanceKm)} away • Respond before TTL expires!`,
        tone: 'info',
      });
    };

    const onExpired = ({ broadcastId }: { broadcastId: string }) => {
      setIncoming((prev) => prev.filter((x) => x.id !== broadcastId));
      setSelectedPing((cur) => (cur?.id === broadcastId ? null : cur));
      setPopupPing((cur) => (cur?.id === broadcastId ? null : cur));
    };

    const onVerifyChanged = () => {
      void loadData();
      pushToast({
        title: 'Verification status updated',
        body: 'An admin reviewed your pharmacy application.',
        tone: 'success',
      });
    };

    socket.on('broadcast:new', onNew);
    socket.on('broadcast:expired', onExpired);
    socket.on('pharmacy:verification_changed', onVerifyChanged);
    const onWake = () => {
      if (!document.hidden) void loadData();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('online', onWake);
    return () => {
      socket.off('broadcast:new', onNew);
      socket.off('broadcast:expired', onExpired);
      socket.off('pharmacy:verification_changed', onVerifyChanged);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('online', onWake);
    };
  }, [profile?.id, loadData, pushToast, soundEnabled]);

  const handleOnboard = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/pharmacist/onboard', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          latitude: Number(form.latitude),
          longitude: Number(form.longitude),
        }),
      });
      pushToast({ title: 'Application saved', body: 'Your ID was encrypted & masked securely.', tone: 'success' });
      await loadData();
    } catch (err) {
      pushToast({ title: 'Error', body: (err as Error).message, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleDocUpload = async (
    docType: 'LIVE_STORE_PHOTO' | 'SHOP_LICENSE' | 'PHARMACIST_LICENSE' | 'MASKED_ID_PROOF',
    file: File
  ) => {
    try {
      const fd = new FormData();
      fd.append('docType', docType);
      fd.append('file', file);
      await apiRequest('/pharmacist/documents', { method: 'POST', body: fd });
      pushToast({ title: `${docType.replace(/_/g, ' ')} uploaded`, body: 'Sanitized & submitted for admin review.', tone: 'success' });
      await loadData();
    } catch (err) {
      pushToast({ title: 'Upload failed', body: (err as Error).message, tone: 'error' });
    }
  };

  const toggleOnline = async () => {
    if (!profile) return;
    try {
      const next = !profile.isOnline;
      await apiRequest('/pharmacist/status', {
        method: 'PATCH',
        body: JSON.stringify({ isOnline: next }),
      });
      setProfile({ ...profile, isOnline: next });
      pushToast({ title: next ? 'Store is LIVE' : 'Store paused', body: next ? 'Receiving 3 km broadcasts.' : 'Paused incoming pings.', tone: 'info' });
    } catch (err) {
      pushToast({ title: 'Error', body: (err as Error).message, tone: 'error' });
    }
  };

  const sendResponse = async (ping: IncomingPing, available: boolean) => {
    try {
      await apiRequest(`/pharmacist/broadcasts/${ping.id}/respond`, {
        method: 'POST',
        body: JSON.stringify({
          available,
          price: available && price ? Number(price) : null,
          quantityNote: available ? quantityNote : null,
          pickupWindow: available ? pickupWindow : null,
          rxVerifyNote: available && ping.requiresRx ? rxVerifyNote : null,
        }),
      });
      setIncoming((prev) =>
        prev.map((x) =>
          x.id === ping.id
            ? { ...x, myResponse: { available, price: price ? Number(price) : null, quantityNote } }
            : x
        )
      );
      setSelectedPing(null);
      setPrice('');
      setRxVerifyNote('');
      pushToast({
        title: available ? 'Match pushed to user!' : 'Declined',
        body: available ? 'Customer received your location & Google Maps link.' : 'Marked unavailable.',
        tone: available ? 'success' : 'info',
      });
    } catch (err) {
      pushToast({ title: 'Response error', body: (err as Error).message, tone: 'error' });
    }
  };

  if (loading) {
    return <div className="p-10 text-center text-sm text-slate-400">Loading pharmacy console...</div>;
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
      <ImageLightbox url={lightbox?.url || null} title={lightbox?.title} onClose={() => setLightbox(null)} />

      {/* Live New Medicine Request Popup Modal */}
      {popupPing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-emerald-400/60 bg-slate-900 p-5 shadow-2xl shadow-emerald-500/20 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 animate-pulse">
                  <BellRing className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-widest text-emerald-300">
                    New Medicine Request
                  </div>
                  <h3 className="text-xl font-extrabold text-white leading-tight">
                    {popupPing.medicineQuery}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPopupPing(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition"
                aria-label="Close popup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <StatusBadge value={popupPing.classification} />
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-[11px] text-slate-200">
                <MapPin className="h-3 w-3 text-emerald-400" /> {formatDistance(popupPing.distanceKm)} away
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-mono text-amber-200">
                <Clock className="h-3 w-3" />{' '}
                {Math.max(0, Math.round((new Date(popupPing.expiresAt).getTime() - nowMs) / 1000))}s left
              </span>
            </div>

            {popupPing.imageUrl && (
              <img
                src={popupPing.imageUrl}
                alt={popupPing.medicineQuery}
                className="h-36 w-full rounded-xl object-cover border border-slate-700 cursor-pointer"
                onClick={() => setLightbox({ url: popupPing.imageUrl!, title: popupPing.medicineQuery })}
              />
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedPing(popupPing);
                  setPopupPing(null);
                }}
                className="btn-primary flex-1 !py-2.5"
              >
                <CheckCircle2 className="h-4 w-4" /> Yes, Answer Now
              </button>
              <button
                type="button"
                onClick={() => setPopupPing(null)}
                className="btn-secondary !py-2.5"
              >
                Later
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Store Status Banner */}
      {profile && (
        <div className="card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Store className="h-5 w-5 text-emerald-400" />
              <h2 className="text-lg font-extrabold text-white">{profile.name}</h2>
              <StatusBadge value={profile.verificationStatus} />
              {profile.isFeatured && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 border border-amber-400/40 px-2.5 py-0.5 text-[11px] font-bold text-amber-200">
                  <Sparkles className="h-3 w-3" /> {profile.promoBadge || 'Featured'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Masked ID: <span className="font-mono text-slate-200">{profile.maskedIdRef}</span> • Shop Lic: {profile.shopLicenseNo} • Total Matches: {profile.totalMatches}
            </p>
            {profile.rejectionReason && (
              <p className="text-xs text-rose-300">Review note: {profile.rejectionReason}</p>
            )}
          </div>
          {profile.verificationStatus === 'VERIFIED' && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) playNewRequestChime();
                }}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition inline-flex items-center gap-1.5 ${
                  soundEnabled
                    ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
                title={soundEnabled ? 'Mute alert chime (click to test)' : 'Enable alert chime'}
              >
                {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                {soundEnabled ? 'Tone ON' : 'Muted'}
              </button>
              <button
                onClick={() => {
                  unlockAudio();
                  void toggleOnline();
                }}
                className={`rounded-xl border px-4 py-2 text-xs font-bold transition ${
                  profile.isOnline
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-300'
                }`}
              >
                <Radio className={`inline h-3.5 w-3.5 mr-1.5 ${profile.isOnline ? 'animate-pulse' : ''}`} />
                {profile.isOnline ? 'LIVE — Receiving Pings' : 'OFFLINE — Paused'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Live Broadcast Inbox (for verified stores) */}
      {profile?.verificationStatus === 'VERIFIED' && (
        <section className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white">Live Incoming 3 km Requests</h3>
              <p className="text-xs text-slate-400">
                No inventory catalog required — tap &ldquo;Yes, Available&rdquo; to instantly match customers.
              </p>
            </div>
            <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-bold text-emerald-300">
              {incoming.length} active
            </span>
          </div>

          {incoming.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-8 text-center text-xs text-slate-400">
              Standing by for real-time WebSocket broadcasts from nearby patients...
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {incoming.map((ping) => {
                const secsLeft = Math.max(
                  0,
                  Math.round((new Date(ping.expiresAt).getTime() - nowMs) / 1000)
                );
                return (
                  <div key={ping.id} className="rounded-xl border border-slate-700 bg-slate-950/80 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white">{ping.medicineQuery}</span>
                          <StatusBadge value={ping.classification} />
                        </div>
                        <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-400">
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3 text-emerald-400" /> {formatDistance(ping.distanceKm)} away
                          </span>
                          <span className="flex items-center gap-1 font-mono text-amber-300">
                            <Clock className="h-3 w-3" /> {secsLeft}s left
                          </span>
                        </div>
                      </div>
                      {ping.rxUrl && (
                        <button
                          onClick={() => setLightbox({ url: ping.rxUrl!, title: `Rx — ${ping.medicineQuery}` })}
                          className="btn-secondary !py-1 !px-2 !text-[11px]"
                        >
                          <FileCheck2 className="h-3.5 w-3.5 text-amber-300" /> View Rx
                        </button>
                      )}
                    </div>

                    {ping.imageUrl && (
                      <img
                        src={ping.imageUrl}
                        alt="Medicine"
                        onClick={() => setLightbox({ url: ping.imageUrl!, title: ping.medicineQuery })}
                        className="h-16 w-16 rounded-lg object-cover border border-slate-700 cursor-pointer"
                      />
                    )}

                    {ping.myResponse ? (
                      <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-300 font-medium">
                        {ping.myResponse.available
                          ? `Replied: Available${ping.myResponse.price ? ` • ₹${ping.myResponse.price}` : ''}`
                          : 'Replied: Out of stock'}
                      </div>
                    ) : selectedPing?.id === ping.id ? (
                      <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-900 p-3">
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="number"
                            placeholder="Price (₹ optional)"
                            value={price}
                            onChange={(e) => setPrice(e.target.value)}
                            className="!text-xs"
                          />
                          <input
                            placeholder="Qty (e.g. 2 strips)"
                            value={quantityNote}
                            onChange={(e) => setQuantityNote(e.target.value)}
                            className="!text-xs"
                          />
                        </div>
                        <input
                          placeholder="Pickup window"
                          value={pickupWindow}
                          onChange={(e) => setPickupWindow(e.target.value)}
                          className="w-full !text-xs"
                        />
                        {ping.requiresRx && (
                          <input
                            placeholder="Required: Pharmacist Rx verification note"
                            value={rxVerifyNote}
                            onChange={(e) => setRxVerifyNote(e.target.value)}
                            className="w-full !text-xs border-amber-500/60"
                          />
                        )}
                        <div className="flex gap-2">
                          <button onClick={() => void sendResponse(ping, true)} className="btn-primary flex-1 !py-1.5 !text-xs">
                            Confirm Match
                          </button>
                          <button onClick={() => setSelectedPing(null)} className="btn-secondary !py-1.5 !text-xs">
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          onClick={() => setSelectedPing(ping)}
                          disabled={secsLeft === 0}
                          className="btn-primary flex-1 !py-2 !text-xs"
                        >
                          <CheckCircle2 className="h-4 w-4" /> {secsLeft === 0 ? 'Expired' : 'Yes, Available'}
                        </button>
                        <button
                          onClick={() => void sendResponse(ping, false)}
                          disabled={secsLeft === 0}
                          className="btn-danger !py-2 !text-xs"
                        >
                          <XCircle className="h-4 w-4" /> No
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Onboarding & Verification Documents */}
      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleOnboard} className="card p-5 lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              <div>
                <h3 className="text-base font-bold text-white">Pharmacy Onboarding & ID Verification</h3>
                <p className="text-xs text-slate-400">
                  Aadhaar/ID is encrypted at rest (AES-256-GCM) and masked (`XXXX-XXXX-1234`) immediately.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!navigator.geolocation) {
                  pushToast({ title: 'GPS unavailable', body: 'Enter store coordinates manually.', tone: 'warn' });
                  return;
                }
                navigator.geolocation.getCurrentPosition(
                  (pos) => {
                    setForm((f) => ({
                      ...f,
                      latitude: pos.coords.latitude.toFixed(6),
                      longitude: pos.coords.longitude.toFixed(6),
                    }));
                    pushToast({
                      title: 'Store GPS locked',
                      body: `Accuracy ±${Math.round(pos.coords.accuracy)} m`,
                      tone: 'success',
                    });
                  },
                  () => pushToast({ title: 'Location permission denied', body: 'Allow GPS in browser settings.', tone: 'error' }),
                  { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
                );
              }}
              className="btn-secondary !py-1.5 !px-3 !text-xs shrink-0"
            >
              <LocateFixed className="h-3.5 w-3.5 text-emerald-400" />
              Pin Store GPS
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <input placeholder="Pharmacy Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <input placeholder="Contact Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required />
            <input className="sm:col-span-2" placeholder="Street Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} required />
            <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} required />
            <input placeholder="Pincode" value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} required />
            <input type="number" step="0.0001" placeholder="GPS Latitude" value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} required />
            <input type="number" step="0.0001" placeholder="GPS Longitude" value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} required />
            <input placeholder="Shop License No." value={form.shopLicenseNo} onChange={(e) => setForm({ ...form, shopLicenseNo: e.target.value })} required />
            <input placeholder="Pharmacist License No." value={form.pharmacistLicenseNo} onChange={(e) => setForm({ ...form, pharmacistLicenseNo: e.target.value })} required />
            <input
              className="sm:col-span-2"
              placeholder="Aadhaar / Gov ID (encrypted & masked on submit)"
              value={form.rawGovernmentId}
              onChange={(e) => setForm({ ...form, rawGovernmentId: e.target.value })}
              required={!profile}
            />
          </div>

          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? 'Saving...' : profile ? 'Update Pharmacy Profile' : 'Submit Pharmacy Application'}
          </button>
        </form>

        {/* Verification Document Slots */}
        <div className="card p-5 lg:col-span-5 space-y-3">
          <h3 className="text-base font-bold text-white">Verification Documents</h3>
          <p className="text-xs text-slate-400">
            All images are magic-byte checked and EXIF-stripped before storage.
          </p>
          {(
            [
              { type: 'LIVE_STORE_PHOTO', label: 'Live In-Store Photo' },
              { type: 'SHOP_LICENSE', label: 'Shop / Drug License' },
              { type: 'PHARMACIST_LICENSE', label: 'Pharmacist Registration' },
              { type: 'MASKED_ID_PROOF', label: 'Masked ID Proof' },
            ] as const
          ).map((slot) => {
            const uploaded = profile?.documents.find((d) => d.docType === slot.type);
            return (
              <div key={slot.type} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">{slot.label}</div>
                  {uploaded ? (
                    <div className="flex items-center gap-2 mt-0.5">
                      <StatusBadge value={uploaded.status} />
                      <button
                        onClick={() => setLightbox({ url: uploaded.url, title: slot.label })}
                        className="text-[11px] text-emerald-400 underline"
                      >
                        Preview
                      </button>
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-500">Not uploaded yet</div>
                  )}
                </div>
                <label className="btn-secondary !py-1.5 !px-3 !text-xs cursor-pointer shrink-0">
                  <Upload className="h-3.5 w-3.5" />
                  Upload
                  <input
                    type="file"
                    accept={slot.type === 'LIVE_STORE_PHOTO' ? 'image/*' : 'image/*,application/pdf'}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleDocUpload(slot.type, f);
                    }}
                  />
                </label>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
