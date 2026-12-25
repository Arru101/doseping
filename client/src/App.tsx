import React, { Suspense, lazy } from 'react';
import { Activity } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { AuthPage } from './pages/AuthPage';

// Code-split role portals so users only download the portal they actually open (O(1) bundle overhead)
const UserPortal = lazy(() => import('./pages/UserPortal').then((m) => ({ default: m.UserPortal })));
const PharmacistPortal = lazy(() =>
  import('./pages/PharmacistPortal').then((m) => ({ default: m.PharmacistPortal }))
);
const AdminPanel = lazy(() => import('./pages/AdminPanel').then((m) => ({ default: m.AdminPanel })));

const PortalLoader: React.FC = () => (
  <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 animate-pulse">
      <Activity className="h-5 w-5" />
    </div>
    <span>Loading workspace...</span>
  </div>
);

const AppRouter: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-950 text-slate-300 text-xs">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950 shadow-glow animate-pulse">
          <Activity className="h-5 w-5" />
        </div>
        <span>Initializing DosePing...</span>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="flex-1">
        <Suspense fallback={<PortalLoader />}>
          {user.role === 'ADMIN' ? (
            <AdminPanel />
          ) : user.role === 'PHARMACIST' ? (
            <PharmacistPortal />
          ) : (
            <UserPortal />
          )}
        </Suspense>
      </main>
      <footer className="mt-auto border-t border-slate-800/70 bg-slate-950/60 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-2 px-4 py-3 text-[11px] text-slate-400 sm:px-6">
          <div>
            <span className="font-bold text-slate-200">DosePing</span> · Real-time Haversine medicine broadcast network
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 font-mono text-[10px] text-slate-500">
            <span>EXIF-Stripped Uploads</span>
            <span>·</span>
            <span>AES-256-GCM Masked IDs</span>
            <span>·</span>
            <span>Schedule H/H1/X Guardrails</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export const App: React.FC = () => (
  <AuthProvider>
    <AppRouter />
  </AuthProvider>
);

export default App;
