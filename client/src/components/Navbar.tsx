import React from 'react';
import { Activity, LogOut, ShieldCheck, Store, User, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const Navbar: React.FC = () => {
  const { user, logout, socketConnected, config } = useAuth();

  const roleBadge = {
    USER: { label: 'Patient', icon: User, cls: 'bg-sky-500/12 text-sky-300 border-sky-500/30' },
    PHARMACIST: { label: 'Pharmacy', icon: Store, cls: 'bg-amber-500/12 text-amber-300 border-amber-500/30' },
    ADMIN: { label: 'Admin', icon: ShieldCheck, cls: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30' },
  }[user?.role || 'USER'];

  const RoleIcon = roleBadge.icon;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-xl">
      {config.maintenanceMode && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-center text-[11px] font-semibold text-amber-200 tracking-wide">
          Maintenance mode active — non-admin broadcasts and writes are temporarily paused.
        </div>
      )}
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 via-emerald-500 to-teal-600 text-slate-950 shadow-glow">
            <Activity className="h-5 w-5" strokeWidth={2.75} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-base sm:text-lg font-extrabold tracking-tight text-white">
                Dose<span className="text-emerald-400">Ping</span>
              </span>
              <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${roleBadge.cls}`}>
                <RoleIcon className="h-3 w-3" />
                <span className="hidden xs:inline sm:inline">{roleBadge.label}</span>
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate font-mono">
              {config.searchRadiusKm} km radius · {config.requestTtlSeconds}s TTL
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              socketConnected
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
            title={socketConnected ? 'Real-time WebSocket connected' : 'Reconnecting WebSocket'}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${socketConnected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`} />
            {socketConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            <span className="hidden sm:inline">{socketConnected ? 'Live' : 'Offline'}</span>
          </div>

          {user && (
            <div className="flex items-center gap-2.5 pl-1 sm:pl-2 sm:border-l border-slate-800">
              <div className="hidden md:block text-right leading-tight">
                <div className="text-xs font-bold text-slate-100">{user.fullName}</div>
                <div className="text-[10px] text-slate-400 font-mono">{user.email}</div>
              </div>
              <button
                onClick={logout}
                className="btn-secondary !px-2.5 sm:!px-3 !py-1.5 !text-xs"
                title="Sign Out"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
