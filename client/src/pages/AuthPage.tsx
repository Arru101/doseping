import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  KeyRound,
  Lock,
  Mail,
  Navigation,
  ShieldCheck,
  Store,
  User,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const AuthPage: React.FC = () => {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [role, setRole] = useState<'USER' | 'PHARMACIST'>('USER');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') {
        const res = await login(email, password, mfaRequired ? totpCode : undefined);
        if (res.mfaRequired) {
          setMfaRequired(true);
        }
      } else {
        await register({ email, password, fullName, phone, role });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const quickFill = (e: string, p: string) => {
    setMode('login');
    setMfaRequired(false);
    setEmail(e);
    setPassword(p);
    setError('');
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8 sm:py-12 relative overflow-hidden">
      <div className="relative z-10 grid w-full max-w-6xl gap-8 lg:gap-12 lg:grid-cols-12 items-center">
        {/* Left Hero Column */}
        <div className="lg:col-span-7 space-y-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950 shadow-glow">
              <Activity className="h-6 w-6" strokeWidth={2.75} />
            </div>
            <span className="text-2xl font-extrabold tracking-tight text-white">
              Dose<span className="text-emerald-400">Ping</span>
            </span>
            <span className="ml-auto sm:ml-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-300 uppercase tracking-wider">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Live 3 km Network
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            Find verified medicines nearby in{' '}
            <span className="bg-gradient-to-r from-emerald-300 via-emerald-400 to-teal-300 bg-clip-text text-transparent">
              real time.
            </span>
          </h1>

          <p className="text-slate-300/90 text-sm sm:text-base max-w-xl leading-relaxed">
            Zero stale catalogs. DosePing broadcasts live WebSocket availability checks to verified pharmacies within a 3 km Haversine radius — complete with Schedule H/H1/X prescription guardrails and exact turn-by-turn directions.
          </p>

          {/* Feature Highlights */}
          <div className="grid gap-3 sm:grid-cols-3 pt-1">
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-3.5 space-y-1.5">
              <div className="icon-chip !h-8 !w-8 border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                <Zap className="h-4 w-4" />
              </div>
              <div className="text-xs font-bold text-white">Instant Fan-Out</div>
              <div className="text-[11px] text-slate-400 leading-snug">Sub-second WebSocket pings with spatial grid indexing.</div>
            </div>
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-3.5 space-y-1.5">
              <div className="icon-chip !h-8 !w-8 border-sky-500/30 bg-sky-500/10 text-sky-300">
                <Navigation className="h-4 w-4" />
              </div>
              <div className="text-xs font-bold text-white">Exact Directions</div>
              <div className="text-[11px] text-slate-400 leading-snug">High-accuracy GPS with drive &amp; walk Maps routes.</div>
            </div>
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-3.5 space-y-1.5">
              <div className="icon-chip !h-8 !w-8 border-amber-500/30 bg-amber-500/10 text-amber-300">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div className="text-xs font-bold text-white">Verified &amp; Safe</div>
              <div className="text-[11px] text-slate-400 leading-snug">Rx classification, EXIF stripping &amp; masked IDs.</div>
            </div>
          </div>

          {/* Demo Quick-Fill Bar */}
          <div className="card p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Quick Demo Access
              </span>
              <span className="text-[10px] font-mono text-slate-500">Click to autofill</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => quickFill('user@doseping.in', 'User@123')}
                className="group flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 hover:border-sky-400/50 hover:bg-sky-500/5 p-2.5 text-left transition"
              >
                <div className="icon-chip !h-8 !w-8 text-sky-300 group-hover:border-sky-400/40">
                  <User className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">Patient</div>
                  <div className="text-[10px] font-mono text-slate-400 truncate">user@doseping.in</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => quickFill('apollo@doseping.in', 'Pharma@123')}
                className="group flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 hover:border-amber-400/50 hover:bg-amber-500/5 p-2.5 text-left transition"
              >
                <div className="icon-chip !h-8 !w-8 text-amber-300 group-hover:border-amber-400/40">
                  <Store className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">Pharmacy</div>
                  <div className="text-[10px] font-mono text-slate-400 truncate">apollo@doseping.in</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => quickFill('admin@doseping.in', 'Admin@123')}
                className="group flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/70 hover:border-emerald-400/50 hover:bg-emerald-500/5 p-2.5 text-left transition"
              >
                <div className="icon-chip !h-8 !w-8 text-emerald-300 group-hover:border-emerald-400/40">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">Admin</div>
                  <div className="text-[10px] font-mono text-slate-400 truncate">admin@doseping.in</div>
                </div>
              </button>
            </div>
          </div>
        </div>

        {/* Right Auth Form Column */}
        <div className="lg:col-span-5">
          <div className="card p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="text-xl font-extrabold text-white tracking-tight">
                {mode === 'login' ? 'Welcome back' : 'Create your account'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {mode === 'login'
                  ? 'Sign in to access your real-time DosePing workspace.'
                  : 'Join as a patient or onboard your verified pharmacy.'}
              </p>
            </div>

            <div className="flex rounded-xl bg-slate-950/90 p-1 border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setMfaRequired(false);
                  setError('');
                }}
                className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                  mode === 'login'
                    ? 'bg-slate-800 text-white shadow'
                    : 'text-slate-400 hover:text-white'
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
                  mode === 'register'
                    ? 'bg-slate-800 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setRole('USER')}
                      className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition ${
                        role === 'USER'
                          ? 'border-emerald-400/70 bg-emerald-500/12 text-emerald-300'
                          : 'border-slate-700 bg-slate-900/70 text-slate-400 hover:text-white'
                      }`}
                    >
                      <User className="h-4 w-4" /> Patient
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('PHARMACIST')}
                      className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition ${
                        role === 'PHARMACIST'
                          ? 'border-amber-400/70 bg-amber-500/12 text-amber-300'
                          : 'border-slate-700 bg-slate-900/70 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Store className="h-4 w-4" /> Pharmacy
                    </button>
                  </div>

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
                  placeholder="you@example.com"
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
                      ? 'Sign In to DosePing'
                      : 'Create Account'}
                {!busy && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
