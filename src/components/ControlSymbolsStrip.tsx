import React from 'react';
import { Shield } from 'lucide-react';

interface ControlSymbolsStripProps {
  compact?: boolean;
}

/**
 * Visual-first control & obstacle avoidance guide with minimal text.
 * Clearly shows Left Turn, Right Turn, Obstacle Dodge path, and Helmet Shield.
 */
export const ControlSymbolsStrip: React.FC<ControlSymbolsStripProps> = ({
  compact = false,
}) => {
  return (
    <div
      className={`grid grid-cols-2 sm:grid-cols-5 gap-2.5 ${
        compact ? 'text-[11px]' : 'text-xs'
      }`}
    >
      {/* Left Turn Symbol */}
      <div className="rounded-xl border border-slate-700/80 bg-gradient-to-b from-slate-900/95 to-slate-950/95 p-3 flex flex-col items-center justify-center gap-1.5 shadow-inner">
        <svg viewBox="0 0 64 40" className="h-9 w-14" aria-hidden="true">
          {/* Left Turn Arrow */}
          <path
            d="M22 20 H6 M12 13 L5 20 L12 27"
            fill="none"
            stroke="#FBBF24"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Rider leaning left */}
          <g transform="translate(42, 32) rotate(-20)">
            <rect x="-5" y="-14" width="10" height="14" rx="4" fill="#38BDF8" />
            <circle cx="0" cy="-19" r="5" fill="#FBBF24" />
          </g>
        </svg>
        <div className="font-display font-bold text-slate-100 whitespace-nowrap">
          Left Turn
        </div>
        <div className="font-mono-num text-[10px] font-semibold text-amber-400">
          LEAN ← · A
        </div>
      </div>

      {/* Right Turn Symbol */}
      <div className="rounded-xl border border-slate-700/80 bg-gradient-to-b from-slate-900/95 to-slate-950/95 p-3 flex flex-col items-center justify-center gap-1.5 shadow-inner">
        <svg viewBox="0 0 64 40" className="h-9 w-14" aria-hidden="true">
          {/* Rider leaning right */}
          <g transform="translate(22, 32) rotate(20)">
            <rect x="-5" y="-14" width="10" height="14" rx="4" fill="#38BDF8" />
            <circle cx="0" cy="-19" r="5" fill="#FBBF24" />
          </g>
          {/* Right Turn Arrow */}
          <path
            d="M42 20 H58 M52 13 L59 20 L52 27"
            fill="none"
            stroke="#FBBF24"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div className="font-display font-bold text-slate-100 whitespace-nowrap">
          Right Turn
        </div>
        <div className="font-mono-num text-[10px] font-semibold text-amber-400">
          LEAN → · D
        </div>
      </div>

      {/* Avoid Obstacles Symbol */}
      <div className="rounded-xl border border-slate-700/80 bg-gradient-to-b from-slate-900/95 to-slate-950/95 p-3 flex flex-col items-center justify-center gap-1.5 shadow-inner">
        <svg viewBox="0 0 64 40" className="h-9 w-14" aria-hidden="true">
          {/* Hazard cone/triangle */}
          <path
            d="M32 10 L40 26 H24 Z"
            fill="#EF4444"
            stroke="#FCA5A5"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          {/* Dotted swerve path around obstacle */}
          <path
            d="M12 36 C12 22, 14 10, 20 8 M44 8 C50 10, 52 22, 52 36"
            fill="none"
            stroke="#34D399"
            strokeWidth="2.5"
            strokeDasharray="3 3"
            strokeLinecap="round"
          />
          <path
            d="M16 11 L21 7 L20 13 M44 13 L43 7 L48 11"
            fill="none"
            stroke="#34D399"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div className="font-display font-bold text-slate-100 whitespace-nowrap">
          Avoid Objects
        </div>
        <div className="font-mono-num text-[10px] font-semibold text-emerald-400">
          SWERVE CLEAR
        </div>
      </div>

      {/* Speed Control & 100 km/h Limit Symbol */}
      <div className="rounded-xl border border-slate-700/80 bg-gradient-to-b from-slate-900/95 to-slate-950/95 p-3 flex flex-col items-center justify-center gap-1.5 shadow-inner">
        <svg viewBox="0 0 64 40" className="h-9 w-14" aria-hidden="true">
          <circle cx="32" cy="20" r="15" fill="#0F172A" stroke="#EF4444" strokeWidth="3" />
          <text
            x="32"
            y="24"
            textAnchor="middle"
            fill="#F8FAFC"
            fontSize="11"
            fontWeight="800"
            fontFamily="JetBrains Mono, monospace"
          >
            100
          </text>
        </svg>
        <div className="font-display font-bold text-slate-100 whitespace-nowrap">
          Speed & Brake
        </div>
        <div className="font-mono-num text-[10px] font-semibold text-rose-400">
          R-HAND GAS · 2-HAND BRAKE
        </div>
      </div>

      {/* Helmet / Gesture Shield Symbol */}
      <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-700/80 bg-gradient-to-b from-slate-900/95 to-slate-950/95 p-3 flex flex-col items-center justify-center gap-1.5 shadow-inner">
        <div className="flex h-9 w-9 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-500/15">
          <Shield className="h-5 w-5 text-emerald-400" aria-hidden="true" />
        </div>
        <div className="font-display font-bold text-slate-100 whitespace-nowrap">
          Shield Bubble
        </div>
        <div className="font-mono-num text-[10px] font-semibold text-emerald-400">
          L-HAND UP · SPACE
        </div>
      </div>
    </div>
  );
};
