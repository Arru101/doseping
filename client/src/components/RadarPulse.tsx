import React from 'react';
import { Radio } from 'lucide-react';

export const RadarPulse: React.FC<{
  radiusKm: number;
  active: boolean;
  notifiedCount?: number;
}> = ({ radiusKm, active, notifiedCount = 0 }) => {
  return (
    <div className="relative flex h-44 w-44 items-center justify-center rounded-full border border-emerald-500/25 bg-emerald-950/20">
      <div className="h-32 w-32 rounded-full border border-emerald-500/20" />
      <div className="absolute h-20 w-20 rounded-full border border-emerald-500/25" />
      {active && (
        <>
          <span className="absolute h-24 w-24 rounded-full border-2 border-emerald-400/50 animate-radar will-change-transform pointer-events-none" />
          <span
            className="absolute h-24 w-24 rounded-full border-2 border-teal-400/40 animate-radar will-change-transform pointer-events-none"
            style={{ animationDelay: '0.8s' }}
          />
          <span
            className="absolute h-24 w-24 rounded-full border-2 border-emerald-300/30 animate-radar will-change-transform pointer-events-none"
            style={{ animationDelay: '1.6s' }}
          />
        </>
      )}
      <div className="relative z-10 flex flex-col items-center justify-center rounded-full bg-slate-950/90 border border-emerald-500/40 h-16 w-16 shadow-lg shadow-emerald-500/20">
        <Radio className={`h-5 w-5 ${active ? 'text-emerald-400 animate-pulse' : 'text-slate-400'}`} />
        <span className="text-[11px] font-bold text-white">{radiusKm} km</span>
      </div>
      {active && (
        <div className="absolute -bottom-3 rounded-full bg-emerald-500 px-2.5 py-0.5 text-[11px] font-bold text-slate-950 shadow">
          {notifiedCount} pinged
        </div>
      )}
    </div>
  );
};
