import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Flag,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { API_ORIGIN, apiRequest } from '../api';
import { useAuth } from '../context/AuthContext';
import { getSocket } from '../socket';
import {
  BroadcastRequestItem,
  LiveConfig,
  PharmacyProfile,
  PolicyCategory,
  ToastMessage,
} from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { ToastStack } from '../components/ToastStack';
import { ImageLightbox } from '../components/ImageLightbox';

type Tab = 'verifications' | 'operations' | 'rules' | 'users' | 'settings' | 'analytics';

interface RuleRow {
  id: string;
  keyword: string;
  category: PolicyCategory;
  requiresRx: boolean;
  blockBroadcast: boolean;
  strictness: 'LOW' | 'MEDIUM' | 'HIGH';
  description?: string | null;
  isActive: boolean;
}

interface UserRow {
  id: string;
  email: string;
  fullName: string;
  role: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'BANNED';
  mfaEnabled: boolean;
  pharmacy?: {
    id: string;
    name: string;
    verificationStatus: string;
    isFeatured: boolean;
    promoBadge?: string | null;
  } | null;
}

interface RxRow {
  id: string;
  url: string;
  status: string;
  verificationNote?: string | null;
  createdAt: string;
  user: { fullName: string; email: string };
  broadcast: { medicineQuery: string; classification: string };
}

interface AuditRow {
  id: string;
  actorRole: string;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string | null;
  createdAt: string;
}

export const AdminPanel: React.FC = () => {
  const { user, config, setConfig } = useAuth();
  const [tab, setTab] = useState<Tab>('verifications');
  const [verifications, setVerifications] = useState<PharmacyProfile[]>([]);
  const [selectedPharmacy, setSelectedPharmacy] = useState<PharmacyProfile | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [liveOps, setLiveOps] = useState<BroadcastRequestItem[]>([]);
  const [rules, setRules] = useState<RuleRow[]>([]);
  const [prescriptions, setPrescriptions] = useState<RxRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [settingsForm, setSettingsForm] = useState({
    search_radius_km: config.searchRadiusKm,
    request_ttl_seconds: config.requestTtlSeconds,
    rate_limit_broadcast: 10,
    rate_limit_api: 120,
    max_upload_mb: config.maxUploadMb,
    captcha_enabled: config.captchaEnabled,
    maintenance_mode: config.maintenanceMode,
    rx_strict_mode: config.rxStrictMode,
  });
  const [analytics, setAnalytics] = useState<{
    kpis: Record<string, number>;
    dailySeries: Array<{ date: string; requests: number; matches: number }>;
    areaHeatmap: Array<{ lat: number; lng: number; count: number }>;
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [auditFilter, setAuditFilter] = useState('');
  const [newRule, setNewRule] = useState({
    keyword: '',
    category: 'SCHEDULE_H' as PolicyCategory,
    requiresRx: true,
    blockBroadcast: false,
    strictness: 'HIGH' as 'LOW' | 'MEDIUM' | 'HIGH',
    description: '',
  });
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; currentDevCode?: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((t: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [{ ...t, id }, ...prev.slice(0, 3)]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 4500);
  }, []);

  const loadTab = useCallback(async (activeTab: Tab) => {
    try {
      if (activeTab === 'verifications') {
        const res = await apiRequest<{ pharmacies: PharmacyProfile[] }>('/admin/verifications');
        setVerifications(res.pharmacies);
        setSelectedPharmacy((prev) =>
          prev ? res.pharmacies.find((p) => p.id === prev.id) || res.pharmacies[0] || null : res.pharmacies[0] || null
        );
      } else if (activeTab === 'operations') {
        const res = await apiRequest<{ broadcasts: BroadcastRequestItem[] }>('/admin/operations/live');
        setLiveOps(res.broadcasts);
      } else if (activeTab === 'rules') {
        const [rRes, rxRes] = await Promise.all([
          apiRequest<{ rules: RuleRow[] }>('/admin/rules'),
          apiRequest<{ prescriptions: RxRow[] }>('/admin/prescriptions'),
        ]);
        setRules(rRes.rules);
        setPrescriptions(rxRes.prescriptions);
      } else if (activeTab === 'users') {
        const res = await apiRequest<{ users: UserRow[] }>(`/admin/users?q=${encodeURIComponent(userSearch)}`);
        setUsers(res.users);
      } else if (activeTab === 'settings') {
        const res = await apiRequest<{ live: LiveConfig; settings: Array<{ settingKey: string; settingValue: string }> }>('/admin/settings');
        const m = new Map(res.settings.map((s) => [s.settingKey, s.settingValue]));
        setSettingsForm({
          search_radius_km: Number(m.get('search_radius_km') ?? res.live.searchRadiusKm),
          request_ttl_seconds: Number(m.get('request_ttl_seconds') ?? res.live.requestTtlSeconds),
          rate_limit_broadcast: Number(m.get('rate_limit_broadcast') ?? 10),
          rate_limit_api: Number(m.get('rate_limit_api') ?? 120),
          max_upload_mb: Number(m.get('max_upload_mb') ?? res.live.maxUploadMb),
          captcha_enabled: (m.get('captcha_enabled') ?? 'true') === 'true',
          maintenance_mode: (m.get('maintenance_mode') ?? 'false') === 'true',
          rx_strict_mode: (m.get('rx_strict_mode') ?? 'true') === 'true',
        });
      } else if (activeTab === 'analytics') {
        const [aRes, lRes] = await Promise.all([
          apiRequest<typeof analytics>('/admin/analytics'),
          apiRequest<{ logs: AuditRow[] }>(`/admin/audit-logs?q=${encodeURIComponent(auditFilter)}`),
        ]);
        setAnalytics(aRes);
        setAuditLogs(lRes.logs);
      }
    } catch (err) {
      pushToast({ title: 'Load error', body: (err as Error).message, tone: 'error' });
    }
  }, [auditFilter, pushToast, userSearch]);

  useEffect(() => {
    void loadTab(tab);
  }, [tab, loadTab]);

  // Real-time admin socket updates
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const refreshOps = () => {
      if (tab === 'operations') void loadTab('operations');
      if (tab === 'analytics') void loadTab('analytics');
    };
    const refreshVerify = () => {
      if (tab === 'verifications') void loadTab('verifications');
      if (tab === 'analytics') void loadTab('analytics');
    };
    socket.on('admin:broadcast_created', refreshOps);
    socket.on('admin:broadcast_matched', refreshOps);
    socket.on('admin:broadcast_updated', refreshOps);
    socket.on('admin:verification_updated', refreshVerify);
    return () => {
      socket.off('admin:broadcast_created', refreshOps);
      socket.off('admin:broadcast_matched', refreshOps);
      socket.off('admin:broadcast_updated', refreshOps);
      socket.off('admin:verification_updated', refreshVerify);
    };
  }, [tab, loadTab]);

  const handleDecision = async (decision: 'APPROVE' | 'REJECT' | 'REQUEST_REUPLOAD' | 'SUSPEND') => {
    if (!selectedPharmacy) return;
    try {
      await apiRequest(`/admin/verifications/${selectedPharmacy.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason: decisionReason }),
      });
      setDecisionReason('');
      pushToast({ title: `Pharmacy ${decision.replace('_', ' ')}`, body: selectedPharmacy.name, tone: 'success' });
      await loadTab('verifications');
    } catch (err) {
      pushToast({ title: 'Action failed', body: (err as Error).message, tone: 'error' });
    }
  };

  const inspectDoc = async (doc: { id: string; url: string; docType: string }) => {
    setLightbox({ url: doc.url, title: `${selectedPharmacy?.name} — ${doc.docType}` });
    void apiRequest(`/admin/documents/${doc.id}/view-audit`, { method: 'POST' }).catch(() => {});
  };

  const handleBroadcastAction = async (id: string, action: 'FORCE_CLOSE' | 'FLAG') => {
    try {
      await apiRequest(`/admin/operations/broadcasts/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, reason: action === 'FLAG' ? 'Suspicious request pattern' : 'Closed by admin' }),
      });
      pushToast({ title: `Broadcast ${action}`, body: id.slice(0, 8), tone: 'info' });
      await loadTab('operations');
    } catch (err) {
      pushToast({ title: 'Error', body: (err as Error).message, tone: 'error' });
    }
  };

  const addRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/admin/rules', { method: 'POST', body: JSON.stringify(newRule) });
      setNewRule({ keyword: '', category: 'SCHEDULE_H', requiresRx: true, blockBroadcast: false, strictness: 'HIGH', description: '' });
      pushToast({ title: 'Policy rule added', body: 'In-memory Trie rebuilt live.', tone: 'success' });
      await loadTab('rules');
    } catch (err) {
      pushToast({ title: 'Error', body: (err as Error).message, tone: 'error' });
    }
  };

  const toggleRule = async (r: RuleRow) => {
    await apiRequest(`/admin/rules/${r.id}`, {
      method: 'PUT',
      body: JSON.stringify({ isActive: !r.isActive }),
    });
    await loadTab('rules');
  };

  const deleteRule = async (id: string) => {
    await apiRequest(`/admin/rules/${id}`, { method: 'DELETE' });
    pushToast({ title: 'Rule deleted', body: 'Trie updated.', tone: 'info' });
    await loadTab('rules');
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ live: LiveConfig }>('/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      setConfig(res.live);
      pushToast({ title: 'Settings applied live!', body: 'All connected clients updated via WebSocket.', tone: 'success' });
    } catch (err) {
      pushToast({ title: 'Error', body: (err as Error).message, tone: 'error' });
    }
  };

  const setUserStatus = async (id: string, status: 'ACTIVE' | 'SUSPENDED' | 'BANNED') => {
    await apiRequest(`/admin/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    pushToast({ title: 'Account updated', body: `Status set to ${status}`, tone: 'info' });
    await loadTab('users');
  };

  const togglePromo = async (u: UserRow) => {
    if (!u.pharmacy) return;
    await apiRequest(`/admin/pharmacies/${u.pharmacy.id}/promotion`, {
      method: 'POST',
      body: JSON.stringify({
        isFeatured: !u.pharmacy.isFeatured,
        promoBadge: !u.pharmacy.isFeatured ? 'Featured Partner' : null,
        boostWeight: 1.8,
      }),
    });
    pushToast({ title: 'Promotion updated', body: u.pharmacy.name, tone: 'success' });
    await loadTab('users');
  };

  const exportAuditCsv = async () => {
    const token = localStorage.getItem('doseping_token');
    const res = await fetch(`${API_ORIGIN}/api/admin/audit-logs/export.csv`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'doseping-audit-logs.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'verifications', label: 'Verification Queue', icon: ClipboardCheck },
    { id: 'operations', label: 'Live Operations', icon: Activity },
    { id: 'rules', label: 'Policy & Rx', icon: ShieldAlert },
    { id: 'users', label: 'Users & Stores', icon: Users },
    { id: 'settings', label: 'System Controls', icon: Settings },
    { id: 'analytics', label: 'Analytics & Audit', icon: BarChart3 },
  ];

  const maxDailyReq = Math.max(1, ...(analytics?.dailySeries.map((d) => d.requests) || [1]));

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-5">
      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
      <ImageLightbox url={lightbox?.url || null} title={lightbox?.title} onClose={() => setLightbox(null)} />

      {/* Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex max-w-full overflow-x-auto gap-1.5 rounded-2xl border border-slate-800 bg-slate-900 p-1.5">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition whitespace-nowrap ${
                  tab === t.id
                    ? 'bg-emerald-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
        <button onClick={() => void loadTab(tab)} className="btn-secondary !py-2 !px-3 !text-xs">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* 1. VERIFICATION QUEUE */}
      {tab === 'verifications' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="card p-4 lg:col-span-4 space-y-2 max-h-[75vh] overflow-y-auto">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-1">
              Applications ({verifications.length})
            </h3>
            {verifications.map((p) => (
              <button
                key={p.id}
                onClick={() => setSelectedPharmacy(p)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  selectedPharmacy?.id === p.id
                    ? 'border-emerald-400 bg-emerald-500/10'
                    : 'border-slate-800 bg-slate-950/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white truncate">{p.name}</span>
                  <StatusBadge value={p.verificationStatus} />
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  {p.city} • ID: {p.maskedIdRef} • {p.documents.length} docs
                </div>
              </button>
            ))}
          </div>

          <div className="card p-5 lg:col-span-8 space-y-5">
            {selectedPharmacy ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-extrabold text-white">{selectedPharmacy.name}</h3>
                      <StatusBadge value={selectedPharmacy.verificationStatus} />
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {selectedPharmacy.address}, {selectedPharmacy.city} ({selectedPharmacy.pincode})
                    </p>
                    <p className="text-[11px] text-slate-300 mt-1">
                      Shop Lic: <span className="font-mono">{selectedPharmacy.shopLicenseNo}</span> • Pharmacist Lic:{' '}
                      <span className="font-mono">{selectedPharmacy.pharmacistLicenseNo}</span> • Masked ID:{' '}
                      <span className="font-mono text-emerald-300">{selectedPharmacy.maskedIdRef}</span>
                    </p>
                  </div>
                </div>

                {/* Side-by-side document inspector */}
                <div className="grid gap-3 sm:grid-cols-2">
                  {selectedPharmacy.documents.length === 0 ? (
                    <div className="sm:col-span-2 rounded-xl border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
                      No documents uploaded yet for this pharmacy.
                    </div>
                  ) : (
                    selectedPharmacy.documents.map((doc) => (
                      <div key={doc.id} className="rounded-xl border border-slate-700 bg-slate-950 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">
                            {doc.docType.replace(/_/g, ' ')}
                          </span>
                          <StatusBadge value={doc.status} />
                        </div>
                        {doc.mimeType.startsWith('image/') ? (
                          <img
                            src={doc.url}
                            alt={doc.docType}
                            onClick={() => void inspectDoc(doc)}
                            className="h-32 w-full rounded-lg object-cover border border-slate-800 cursor-pointer hover:opacity-90"
                          />
                        ) : (
                          <button
                            onClick={() => void inspectDoc(doc)}
                            className="btn-secondary w-full !text-xs"
                          >
                            Open PDF Document
                          </button>
                        )}
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>{doc.exifStripped ? 'EXIF Stripped ✓' : 'Validated'}</span>
                          <button onClick={() => void inspectDoc(doc)} className="text-emerald-400 underline">
                            Zoom Inspect
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* One-click review actions */}
                <div className="border-t border-slate-800 pt-4 space-y-3">
                  <input
                    className="w-full"
                    placeholder="Reason / note (optional for approve, recommended for reject/re-upload)..."
                    value={decisionReason}
                    onChange={(e) => setDecisionReason(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => void handleDecision('APPROVE')} className="btn-primary !text-xs">
                      <CheckCircle2 className="h-4 w-4" /> Approve & Index Live
                    </button>
                    <button onClick={() => void handleDecision('REQUEST_REUPLOAD')} className="btn-secondary !text-xs">
                      Request Re-upload
                    </button>
                    <button onClick={() => void handleDecision('REJECT')} className="btn-danger !text-xs">
                      <XCircle className="h-4 w-4" /> Reject
                    </button>
                    <button onClick={() => void handleDecision('SUSPEND')} className="btn-danger !text-xs">
                      Suspend
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="p-10 text-center text-sm text-slate-400">Select an application to inspect.</div>
            )}
          </div>
        </div>
      )}

      {/* 2. LIVE OPERATIONS MONITOR */}
      {tab === 'operations' && (
        <div className="card p-5 space-y-4 overflow-x-auto">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white">Real-Time Broadcast Operations Feed</h3>
            <span className="text-xs text-slate-400">{liveOps.length} recent broadcasts</span>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-3">Medicine</th>
                <th className="py-2 pr-3">Policy</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Pinged / Replies</th>
                <th className="py-2 pr-3">First Reply</th>
                <th className="py-2 pr-3">User</th>
                <th className="py-2 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {liveOps.map((b) => (
                <tr key={b.id} className="hover:bg-slate-800/30">
                  <td className="py-2.5 pr-3 font-semibold text-white">{b.medicineQuery}</td>
                  <td className="py-2.5 pr-3"><StatusBadge value={b.classification} /></td>
                  <td className="py-2.5 pr-3"><StatusBadge value={b.status} /></td>
                  <td className="py-2.5 pr-3 text-slate-300">{b.notifiedCount} / {b.responseCount}</td>
                  <td className="py-2.5 pr-3 font-mono text-emerald-300">
                    {b.firstResponseMs ? `${(b.firstResponseMs / 1000).toFixed(1)}s` : '—'}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-400">{b.user?.email || '—'}</td>
                  <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                    {b.status === 'OPEN' || b.status === 'MATCHED' ? (
                      <>
                        <button onClick={() => void handleBroadcastAction(b.id, 'FORCE_CLOSE')} className="btn-secondary !py-1 !px-2 !text-[11px]">
                          Close
                        </button>
                        <button onClick={() => void handleBroadcastAction(b.id, 'FLAG')} className="btn-danger !py-1 !px-2 !text-[11px]">
                          <Flag className="h-3 w-3" /> Flag
                        </button>
                      </>
                    ) : (
                      <span className="text-[11px] text-slate-500">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 3. RESTRICTED MEDICINE & POLICY MANAGER */}
      {tab === 'rules' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="card p-5 lg:col-span-7 space-y-4">
            <h3 className="text-base font-bold text-white">Restricted Medicine Rules (Live Trie Engine)</h3>
            <form onSubmit={addRule} className="grid gap-2 sm:grid-cols-4">
              <input
                className="sm:col-span-2 !text-xs"
                placeholder="Keyword (e.g. oxycodone)"
                value={newRule.keyword}
                onChange={(e) => setNewRule({ ...newRule, keyword: e.target.value })}
                required
              />
              <select
                className="!text-xs"
                value={newRule.category}
                onChange={(e) => setNewRule({ ...newRule, category: e.target.value as PolicyCategory })}
              >
                <option value="SCHEDULE_H">Schedule H</option>
                <option value="SCHEDULE_H1">Schedule H1</option>
                <option value="SCHEDULE_X">Schedule X</option>
                <option value="CONTROLLED">Controlled</option>
                <option value="BANNED">Banned</option>
              </select>
              <button type="submit" className="btn-primary !py-1.5 !text-xs">
                <Plus className="h-3.5 w-3.5" /> Add Rule
              </button>
            </form>

            <div className="divide-y divide-slate-800 max-h-[55vh] overflow-y-auto">
              {rules.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-white capitalize">{r.keyword}</span>
                      <StatusBadge value={r.category} />
                      {r.blockBroadcast && <span className="text-[10px] text-rose-300 font-semibold">HARD BLOCK</span>}
                    </div>
                    <div className="text-[11px] text-slate-400">{r.description || `Strictness: ${r.strictness}`}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => void toggleRule(r)}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        r.isActive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {r.isActive ? 'ACTIVE' : 'OFF'}
                    </button>
                    <button onClick={() => void deleteRule(r.id)} className="text-slate-400 hover:text-rose-400">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card p-5 lg:col-span-5 space-y-3">
            <h3 className="text-base font-bold text-white">Prescription Uploads Queue</h3>
            {prescriptions.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">No prescription uploads yet.</div>
            ) : (
              prescriptions.map((rx) => (
                <div key={rx.id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">{rx.broadcast.medicineQuery}</span>
                    <StatusBadge value={rx.status} />
                  </div>
                  <div className="text-[11px] text-slate-400">{rx.user.email}</div>
                  <button
                    onClick={() => setLightbox({ url: rx.url, title: `Rx — ${rx.broadcast.medicineQuery}` })}
                    className="text-[11px] text-emerald-400 underline"
                  >
                    Inspect Prescription
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 4. USERS & STORES MANAGEMENT */}
      {tab === 'users' && (
        <div className="card p-5 space-y-4 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold text-white">Users & Pharmacies Management</h3>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  className="pl-8 !py-1.5 !text-xs w-56"
                  placeholder="Search email or name..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
              </div>
              <button onClick={() => void loadTab('users')} className="btn-secondary !py-1.5 !px-3 !text-xs">
                Filter
              </button>
            </div>
          </div>

          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-3">Account</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Pharmacy / Promo</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-white">{u.fullName}</div>
                    <div className="text-[11px] text-slate-400">{u.email}</div>
                  </td>
                  <td className="py-2.5 pr-3"><StatusBadge value={u.role} /></td>
                  <td className="py-2.5 pr-3"><StatusBadge value={u.status} /></td>
                  <td className="py-2.5 pr-3">
                    {u.pharmacy ? (
                      <div className="flex items-center gap-2">
                        <span className="text-slate-200">{u.pharmacy.name}</span>
                        <button
                          onClick={() => void togglePromo(u)}
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                            u.pharmacy.isFeatured
                              ? 'bg-amber-400/20 border-amber-400/40 text-amber-200'
                              : 'bg-slate-800 border-slate-700 text-slate-400'
                          }`}
                        >
                          <Sparkles className="h-2.5 w-2.5" />
                          {u.pharmacy.isFeatured ? 'Featured' : 'Promote'}
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                  <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                    {u.status !== 'ACTIVE' && (
                      <button onClick={() => void setUserStatus(u.id, 'ACTIVE')} className="btn-secondary !py-1 !px-2 !text-[11px]">
                        Restore
                      </button>
                    )}
                    {u.status === 'ACTIVE' && u.role !== 'ADMIN' && (
                      <>
                        <button onClick={() => void setUserStatus(u.id, 'SUSPENDED')} className="btn-danger !py-1 !px-2 !text-[11px]">
                          Suspend
                        </button>
                        <button onClick={() => void setUserStatus(u.id, 'BANNED')} className="btn-danger !py-1 !px-2 !text-[11px]">
                          Ban
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 5. SYSTEM SETTINGS & MFA SECURITY */}
      {tab === 'settings' && (
        <div className="grid gap-5 lg:grid-cols-12">
          <form onSubmit={saveSettings} className="card p-5 lg:col-span-7 space-y-4">
            <h3 className="text-base font-bold text-white">Live System Settings (Zero Redeploy)</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-300">Default Search Radius (km)</label>
                <input type="number" step="0.5" className="w-full" value={settingsForm.search_radius_km} onChange={(e) => setSettingsForm({ ...settingsForm, search_radius_km: Number(e.target.value) })} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Request TTL (seconds)</label>
                <input type="number" className="w-full" value={settingsForm.request_ttl_seconds} onChange={(e) => setSettingsForm({ ...settingsForm, request_ttl_seconds: Number(e.target.value) })} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Broadcast Rate Limit (/min/user)</label>
                <input type="number" className="w-full" value={settingsForm.rate_limit_broadcast} onChange={(e) => setSettingsForm({ ...settingsForm, rate_limit_broadcast: Number(e.target.value) })} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-300">Max Upload Size (MB)</label>
                <input type="number" className="w-full" value={settingsForm.max_upload_mb} onChange={(e) => setSettingsForm({ ...settingsForm, max_upload_mb: Number(e.target.value) })} />
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-3 pt-2">
              {(
                [
                  { key: 'captcha_enabled', label: 'CAPTCHA Gate' },
                  { key: 'rx_strict_mode', label: 'Strict Rx Mode' },
                  { key: 'maintenance_mode', label: 'Maintenance Mode' },
                ] as const
              ).map((toggle) => (
                <button
                  key={toggle.key}
                  type="button"
                  onClick={() =>
                    setSettingsForm((s) => ({ ...s, [toggle.key]: !s[toggle.key] }))
                  }
                  className={`rounded-xl border p-3 text-xs font-bold transition ${
                    settingsForm[toggle.key]
                      ? toggle.key === 'maintenance_mode'
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  {toggle.label}: {settingsForm[toggle.key] ? 'ON' : 'OFF'}
                </button>
              ))}
            </div>

            <button type="submit" className="btn-primary">
              Apply Live Settings
            </button>
          </form>

          {/* Admin TOTP MFA Card */}
          <div className="card p-5 lg:col-span-5 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-400" />
              <div>
                <h3 className="text-base font-bold text-white">Admin MFA (TOTP RFC 6238)</h3>
                <p className="text-xs text-slate-400">
                  Status: {user?.mfaEnabled ? 'Enabled ✓' : 'Not yet enabled'}
                </p>
              </div>
            </div>
            {!mfaSetup ? (
              <button
                onClick={async () => {
                  const res = await apiRequest<{ secret: string; currentDevCode?: string }>('/auth/mfa/setup', { method: 'POST' });
                  setMfaSetup(res);
                }}
                className="btn-secondary w-full"
              >
                Generate Authenticator Secret
              </button>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs">
                  <div className="text-slate-400">Base32 Secret Key:</div>
                  <div className="font-mono text-emerald-300 break-all mt-1">{mfaSetup.secret}</div>
                  {mfaSetup.currentDevCode && (
                    <div className="mt-2 text-amber-300">
                      Current dev TOTP code: <span className="font-mono font-bold">{mfaSetup.currentDevCode}</span>
                    </div>
                  )}
                </div>
                <input
                  className="w-full font-mono text-center tracking-widest"
                  placeholder="Enter 6-digit code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  maxLength={6}
                />
                <button
                  onClick={async () => {
                    try {
                      await apiRequest('/auth/mfa/enable', { method: 'POST', body: JSON.stringify({ code: mfaCode }) });
                      pushToast({ title: 'MFA Enabled!', body: 'Next admin sign-in requires TOTP.', tone: 'success' });
                      setMfaSetup(null);
                    } catch (err) {
                      pushToast({ title: 'Invalid code', body: (err as Error).message, tone: 'error' });
                    }
                  }}
                  className="btn-primary w-full"
                >
                  Verify & Enable MFA
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. ANALYTICS & AUDIT LOGS */}
      {tab === 'analytics' && (
        <div className="space-y-5">
          {analytics && (
            <>
              <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                {[
                  { label: '7-Day Broadcasts', value: analytics.kpis.requests7d, sub: 'Live fan-out volume', tone: 'text-sky-300 border-sky-500/25' },
                  { label: 'Match Rate', value: `${analytics.kpis.matchRatePct}%`, sub: 'Fulfilled requests', tone: 'text-emerald-300 border-emerald-500/25' },
                  { label: 'Avg Response', value: `${analytics.kpis.avgResponseSec}s`, sub: 'First pharmacy reply', tone: 'text-amber-300 border-amber-500/25' },
                  { label: 'Verified Indexed', value: analytics.kpis.indexedSpatialPharmacies, sub: 'In spatial grid', tone: 'text-teal-300 border-teal-500/25' },
                ].map((kpi) => (
                  <div key={kpi.label} className={`card p-4 border ${kpi.tone.split(' ')[1]}`}>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{kpi.label}</div>
                    <div className={`text-2xl sm:text-3xl font-extrabold font-mono mt-1 ${kpi.tone.split(' ')[0]}`}>{kpi.value}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{kpi.sub}</div>
                  </div>
                ))}
              </div>

              {analytics.areaHeatmap && analytics.areaHeatmap.length > 0 && (
                <div className="card p-5 space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Area Demand Density (~2.2 km grid buckets)
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {analytics.areaHeatmap.slice(0, 12).map((h) => (
                      <div
                        key={`${h.lat},${h.lng}`}
                        className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-mono text-emerald-200"
                      >
                        {h.lat.toFixed(2)}, {h.lng.toFixed(2)} · <strong className="text-white">{h.count} req</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="card p-5 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  7-Day Request vs Match Volume
                </h4>
                <div className="grid grid-cols-7 gap-2 items-end h-32">
                  {analytics.dailySeries.map((d) => (
                    <div key={d.date} className="flex flex-col items-center gap-1 h-full justify-end">
                      <div className="w-full flex items-end justify-center gap-1 h-24">
                        <div
                          className="w-3 rounded-t bg-sky-500/70"
                          style={{ height: `${Math.max(4, (d.requests / maxDailyReq) * 100)}%` }}
                          title={`Requests: ${d.requests}`}
                        />
                        <div
                          className="w-3 rounded-t bg-emerald-400"
                          style={{ height: `${Math.max(4, (d.matches / maxDailyReq) * 100)}%` }}
                          title={`Matches: ${d.matches}`}
                        />
                      </div>
                      <span className="text-[10px] text-slate-400">{d.date.slice(5)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="card p-5 space-y-4 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-bold text-white">Immutable Audit Trail</h3>
              <div className="flex items-center gap-2">
                <input
                  className="!py-1.5 !text-xs w-48"
                  placeholder="Filter action / email..."
                  value={auditFilter}
                  onChange={(e) => setAuditFilter(e.target.value)}
                />
                <button onClick={() => void exportAuditCsv()} className="btn-secondary !py-1.5 !px-3 !text-xs">
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </button>
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Entity</th>
                  <th className="py-2">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {auditLogs.slice(0, 60).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-400">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 pr-3 text-slate-200">{l.actorEmail || l.actorRole}</td>
                    <td className="py-2 pr-3 font-semibold text-emerald-300">{l.action}</td>
                    <td className="py-2 pr-3 text-slate-400">{l.entityType}</td>
                    <td className="py-2 font-mono text-[11px] text-slate-500">{l.ipAddress || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
