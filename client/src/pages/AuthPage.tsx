import React, { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Lock,
  Mail,
  Navigation,
  ShieldCheck,
  Sparkles,
  Store,
  User,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';

const ROLE_META: Record<
  UserRole,
  {
    title: string;
    subtitle: string;
    description: string;
    demoEmail: string;
    demoPass: string;
    accentBorder: string;
    accentBg: string;
    accentText: string;
    glow: string;
    icon: React.ComponentType<{ className?: string }>;
    allowRegister: boolean;
  }
> = {
  USER: {
    title: 'Patient',
    subtitle: 'Find medicines nearby',
    description: 'Broadcast live searches to verified pharmacies within 3 km and get turn-by-turn Maps directions.',
    demoEmail: 'user@doseping.in',
    demoPass: 'User@123',
    accentBorder: 'hover:border-sky-400/60 border-sky-500/30',
    accentBg: 'bg-sky-500/10',
    accentText: 'text-sky-300',
    glow: 'hover:shadow-[0_0_32px_-8px_rgba(56,189,248,0.35)]',
    icon: User,
    allowRegister: true,
  },
  PHARMACIST: {
    title: 'Pharmacist',
    subtitle: 'Respond to live requests',
    description: 'No static inventory needed. Get instant 3 km alerts and tap "Yes, Available" to match patients.',
    demoEmail: 'apollo@doseping.in',
    demoPass: 'Pharma@123',
    accentBorder: 'hover:border-amber-400/60 border-amber-500/30',
    accentBg: 'bg-amber-500/10',
    accentText: 'text-amber-300',
    glow: 'hover:shadow-[0_0_32px_-8px_rgba(251,191,36,0.35)]',
    icon: Store,
    allowRegister: true,
  },
  ADMIN: {
    title: 'Admin',
    subtitle: 'Full-control command center',
    description: 'Review verification documents, monitor live broadcasts, manage Rx policies & audit logs.',
    demoEmail: 'admin@doseping.in',
    demoPass: 'Admin@123',
    accentBorder: 'hover:border-emerald-400/60 border-emerald-500/30',
    accentBg: 'bg-emerald-500/10',
    accentText: 'text-emerald-300',
    glow: 'hover:shadow-[0_0_32px_-8px_rgba(16,185,129,0.35)]',
    icon: ShieldCheck,
    allowRegister: false,
  },
};

export const AuthPage: React.FC = () => {
  const { login, register } = useAuth();
  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const pickRole = (role: UserRole) => {
    setSelectedRole(role);
    setMode('login');
    setMfaRequired(false);
    setError('');
    setEmail('');
    setPassword('');
    setTotpCode('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRole) return;
    setError('');
    setBusy(true);
    try {
      if (mode === 'login' || selectedRole === 'ADMIN') {
        const res = await login(email, password, mfaRequired ? totpCode : undefined);
        if (res.mfaRequired) {
          setMfaRequired(true);
        }
      } else {
        await register({
          email,
          password,
          fullName,
          phone,
          role: selectedRole === 'PHARMACIST' ? 'PHARMACIST' : 'USER',
        });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // STEP 1: Role / Category Selector Gate
  if (!selectedRole) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 py-10 sm:py-14">
        <div className="w-full max-w-5xl space-y-10">
          {/* Brand Header */}
          <div className="text-center space-y-4">
            <div className="inline-flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950 shadow-glow">
                <Activity className="h-6 w-6" strokeWidth={2.75} />
              </div>
              <span className="text-3xl font-extrabold tracking-tight text-white">
                Dose<span className="text-emerald-400">Ping</span>
              </span>
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                3 km Live
              </div>
              <h1 className="fluid-hero font-extrabold tracking-tight text-white">
                Choose your role
              </h1>
            </div>
          </div>

          {/* 3 Icon-First Role Cards */}
          <div className="grid gap-4 sm:gap-5 md:grid-cols-3 safe-pb">
            {(['USER', 'PHARMACIST', 'ADMIN'] as UserRole[]).map((role, i) => {
              const meta = ROLE_META[role];
              const Icon = meta.icon;
              const topBar =
                role === 'USER'
                  ? 'from-sky-400/0 via-sky-400/80 to-sky-400/0'
                  : role === 'PHARMACIST'
                    ? 'from-amber-400/0 via-amber-400/80 to-amber-400/0'
                    : 'from-emerald-400/0 via-emerald-400/80 to-emerald-400/0';
              const ringColor =
                role === 'USER'
                  ? 'border-sky-400/30'
                  : role === 'PHARMACIST'
                    ? 'border-amber-400/30'
                    : 'border-emerald-400/30';
              const highlights =
                role === 'USER'
                  ? [
                      { icon: Zap, label: 'Live Ping' },
                      { icon: Navigation, label: 'Maps' },
                    ]
                  : role === 'PHARMACIST'
                    ? [
                        { icon: Zap, label: 'Instant' },
                        { icon: Sparkles, label: 'Promo' },
                      ]
                    : [
                        { icon: ShieldCheck, label: 'Verify' },
                        { icon: Activity, label: 'Ops' },
                      ];
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() => pickRole(role)}
                  className={`group relative overflow-hidden card p-7 text-center flex flex-col items-center gap-5 border transition-all duration-300 hover:-translate-y-1.5 active:scale-[0.98] ${meta.accentBorder} ${meta.glow}`}
                >
                  <span className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r opacity-0 group-hover:opacity-100 transition-opacity duration-300 ${topBar}`} />

                  {/* Animated Hero Icon */}
                  <div className="relative flex h-20 w-20 items-center justify-center">
                    <span className={`absolute inset-0 rounded-3xl border ${ringColor} opacity-40 group-hover:scale-125 group-hover:opacity-0 transition-all duration-500`} />
                    <div
                      className={`relative flex h-16 w-16 items-center justify-center rounded-2xl border ${meta.accentBorder} ${meta.accentBg} ${meta.accentText} shadow-lg animate-float transition-transform duration-300 group-hover:scale-110 group-hover:rotate-3`}
                      style={{ animationDelay: `${i * 0.35}s` }}
                    >
                      <Icon className="h-8 w-8" />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-xl font-extrabold text-white tracking-tight">{meta.title}</h2>
                    <p className={`text-xs font-semibold ${meta.accentText}`}>{meta.subtitle}</p>
                  </div>

                  {/* Icon Pills */}
                  <div className="flex items-center justify-center gap-2">
                    {highlights.map(({ icon: ChipIcon, label }) => (
                      <span
                        key={label}
                        className="inline-flex items-center gap-1 rounded-full border border-slate-800 bg-slate-950/75 px-2.5 py-1 text-[10px] font-semibold text-slate-300"
                      >
                        <ChipIcon className={`h-3 w-3 ${meta.accentText}`} />
                        {label}
                      </span>
                    ))}
                  </div>

                  <div className={`inline-flex items-center gap-1.5 text-xs font-bold ${meta.accentText}`}>
                    Enter
                    <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Minimal Icon Strip */}
          <div className="flex flex-wrap items-center justify-center gap-5 text-[11px] font-semibold text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-emerald-400 animate-pulse" /> Real-Time
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Navigation className="h-3.5 w-3.5 text-sky-400" /> GPS
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-400" /> Verified
            </span>
          </div>
        </div>
      </div>
    );
  }

  // STEP 2: Role-Tailored Sign In / Register Form
  const meta = ROLE_META[selectedRole];
  const RoleIcon = meta.icon;

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-4">
        <button
          type="button"
          onClick={() => setSelectedRole(null)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Choose a different role
        </button>

        <div className="card p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${meta.accentBorder} ${meta.accentBg} ${meta.accentText}`}>
                <RoleIcon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-xl font-extrabold text-white tracking-tight">
                  {meta.title} Portal
                </h2>
                <p className="text-xs text-slate-400">
                  {selectedRole === 'ADMIN'
                    ? 'Protected by RBAC & TOTP MFA'
                    : meta.subtitle}
                </p>
              </div>
            </div>
          </div>

          {meta.allowRegister && (
            <div className="flex rounded-xl bg-slate-950/90 p-1 border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setMfaRequired(false);
                  setError('');
                }}
                className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                  mode === 'login' ? 'bg-slate-800 text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setMfaRequired(false);
                  setError('');
                }}
                className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                  mode === 'register' ? 'bg-slate-800 text-white shadow' : 'text-slate-400 hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {/* One-click Demo Autofill */}
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setMfaRequired(false);
              setEmail(meta.demoEmail);
              setPassword(meta.demoPass);
              setError('');
            }}
            className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs transition ${meta.accentBorder} ${meta.accentBg}`}
          >
            <span className={`inline-flex items-center gap-1.5 font-semibold ${meta.accentText}`}>
              <Sparkles className="h-3.5 w-3.5" />
              Fill Demo {meta.title} Account
            </span>
            <span className="font-mono text-[10px] text-slate-300 truncate">{meta.demoEmail}</span>
          </button>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && meta.allowRegister && (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">Full Name</label>
                  <input
                    className="w-full"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">Phone (optional)</label>
                  <input
                    className="w-full font-mono"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98000 00000"
                  />
                </div>
              </>
            )}

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <Mail className="h-3.5 w-3.5 text-slate-400" /> Email Address
              </label>
              <input
                type="email"
                className="w-full"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={meta.demoEmail}
                required
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <Lock className="h-3.5 w-3.5 text-slate-400" /> Password
              </label>
              <input
                type="password"
                className="w-full"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>

            {mfaRequired && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                  <KeyRound className="h-3.5 w-3.5" /> 6-Digit Authenticator Code
                </label>
                <input
                  className="w-full font-mono tracking-[0.35em] text-center text-base"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="000000"
                  maxLength={6}
                  required
                />
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-200">
                {error}
              </div>
            )}

            <button type="submit" disabled={busy} className="btn-primary w-full py-3">
              {busy
                ? 'Authenticating...'
                : mfaRequired
                  ? 'Verify MFA & Sign In'
                  : mode === 'login'
                    ? `Sign In as ${meta.title}`
                    : `Create ${meta.title} Account`}
              {!busy && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
