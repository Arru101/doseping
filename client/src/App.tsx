import React from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { AuthPage } from './pages/AuthPage';
import { UserPortal } from './pages/UserPortal';
import { PharmacistPortal } from './pages/PharmacistPortal';
import { AdminPanel } from './pages/AdminPanel';

const AppRouter: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300 text-sm">
        Initializing DosePing...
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
        {user.role === 'ADMIN' ? (
          <AdminPanel />
        ) : user.role === 'PHARMACIST' ? (
          <PharmacistPortal />
        ) : (
          <UserPortal />
        )}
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
