import React from 'react';
import { Award, Check, Lock, X } from 'lucide-react';
import { CITIES, CityId, PassportState } from '../game/cities';

interface PassportModalProps {
  passport: PassportState;
  onClose: () => void;
  onReset: () => void;
}

function StampArt({ shape, stamped }: { shape: 'metro' | 'bridge' | 'arch' | 'palace'; stamped: boolean }) {
  const stroke = stamped ? 'currentColor' : '#475569';
  return (
    <svg viewBox="0 0 64 64" className="h-14 w-14" fill="none" stroke={stroke} strokeWidth="2.5">
      <circle cx="32" cy="32" r="28" strokeDasharray={stamped ? undefined : '4 4'} />
      {shape === 'metro' && (
        <>
          <rect x="18" y="20" width="28" height="18" rx="4" />
          <line x1="22" y1="38" x2="22" y2="48" />
          <line x1="42" y1="38" x2="42" y2="48" />
          <line x1="14" y1="48" x2="50" y2="48" />
        </>
      )}
      {shape === 'bridge' && (
        <>
          <path d="M12 44 L24 20 L36 44 M28 44 L40 20 L52 44" />
          <line x1="10" y1="44" x2="54" y2="44" />
        </>
      )}
      {shape === 'arch' && (
        <>
          <rect x="18" y="18" width="28" height="28" />
          <path d="M26 46 V33 A6 6 0 0 1 38 33 V46" />
        </>
      )}
      {shape === 'palace' && (
        <>
          <path d="M16 46 V26 L24 18 L32 24 L40 18 L48 26 V46 Z" />
          <path d="M27 46 V36 A5 5 0 0 1 37 36 V46" />
        </>
      )}
    </svg>
  );
}

export const PassportModal: React.FC<PassportModalProps> = ({
  passport,
  onClose,
  onReset,
}) => {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md">
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Award className="h-6 w-6 text-amber-400" aria-hidden="true" />
            <h2 className="font-display text-2xl font-bold text-slate-50">
              City Passport
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close passport"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4">
          {CITIES.map((city) => {
            const stamped = passport.stamps.includes(city.id as CityId);
            const unlocked = passport.unlocked.includes(city.id as CityId);
            return (
              <div
                key={city.id}
                className={`flex flex-col items-center gap-2 rounded-xl border p-4 text-center ${
                  stamped
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                    : unlocked
                      ? 'border-slate-700 bg-slate-950/70 text-slate-300'
                      : 'border-slate-800 bg-slate-950/40 text-slate-500'
                }`}
              >
                <StampArt shape={city.stampShape} stamped={stamped} />
                <div className="font-display text-base font-bold text-slate-100">
                  {city.name}
                </div>
                <div className="flex items-center gap-1.5 font-mono-num text-xs">
                  {stamped ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                      <span className="text-emerald-300">Stamped</span>
                    </>
                  ) : unlocked ? (
                    <span className="text-amber-400">Target {city.targetDistanceM}m</span>
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Locked</span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onReset}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-800 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-200 cursor-pointer"
          >
            Reset Stamps
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-6 py-2 rounded-xl bg-amber-500 text-sm font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
