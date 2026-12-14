import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  CloudDrizzle,
  CloudFog,
  CloudRain,
  Lock,
  Play,
  Sun,
} from 'lucide-react';
import { CITIES, CityConfig, CityId, PassportState } from '../game/cities';

interface MapSelectScreenProps {
  passport: PassportState;
  selectedCityId: CityId;
  controlMode: 'pose' | 'keyboard';
  steerRef: React.MutableRefObject<number>;
  onSelectCity: (id: CityId) => void;
  onStartCity: (id: CityId) => void;
  onOpenPassport: () => void;
  onBack: () => void;
}

function WeatherIcon({ weather }: { weather: CityConfig['weather'] }) {
  switch (weather) {
    case 'drizzle':
      return <CloudDrizzle className="h-5 w-5 text-purple-300" aria-hidden="true" />;
    case 'monsoon':
      return <CloudRain className="h-5 w-5 text-sky-300" aria-hidden="true" />;
    case 'fog':
      return <CloudFog className="h-5 w-5 text-slate-300" aria-hidden="true" />;
    case 'dusk':
      return <Sun className="h-5 w-5 text-rose-300" aria-hidden="true" />;
  }
}

export const MapSelectScreen: React.FC<MapSelectScreenProps> = ({
  passport,
  selectedCityId,
  controlMode,
  steerRef,
  onSelectCity,
  onStartCity,
  onOpenPassport,
  onBack,
}) => {
  const unlockedCities = CITIES.filter((c) => passport.unlocked.includes(c.id));
  const [holdProgress, setHoldProgress] = useState(0);
  const selectedRef = useRef<CityId>(selectedCityId);
  selectedRef.current = selectedCityId;

  // Keyboard navigation + Enter to launch
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A' || e.key === 'ArrowUp') {
        const idx = unlockedCities.findIndex((c) => c.id === selectedRef.current);
        const prev = unlockedCities[(idx - 1 + unlockedCities.length) % unlockedCities.length];
        if (prev) onSelectCity(prev.id);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D' || e.key === 'ArrowDown') {
        const idx = unlockedCities.findIndex((c) => c.id === selectedRef.current);
        const next = unlockedCities[(idx + 1) % unlockedCities.length];
        if (next) onSelectCity(next.id);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (passport.unlocked.includes(selectedRef.current)) {
          onStartCity(selectedRef.current);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSelectCity, onStartCity, passport.unlocked, unlockedCities]);

  // Lean left/right & hold 1s to select & launch in pose mode
  useEffect(() => {
    if (controlMode !== 'pose') {
      setHoldProgress(0);
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();
    let holdSec = 0;
    let lastSteerDir: -1 | 0 | 1 = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const s = steerRef.current;
      const dir: -1 | 0 | 1 = s < -0.35 ? -1 : s > 0.35 ? 1 : 0;

      if (dir !== 0) {
        if (dir !== lastSteerDir) {
          // Leaning moves selection across unlocked cities
          const idx = unlockedCities.findIndex((c) => c.id === selectedRef.current);
          const nextIdx =
            dir > 0
              ? (idx + 1) % unlockedCities.length
              : (idx - 1 + unlockedCities.length) % unlockedCities.length;
          if (unlockedCities[nextIdx]) {
            onSelectCity(unlockedCities[nextIdx].id);
          }
          holdSec = 0;
        } else {
          holdSec += dt;
          if (holdSec >= 1.0) {
            setHoldProgress(1);
            onStartCity(selectedRef.current);
            return;
          }
        }
        setHoldProgress(Math.min(1, holdSec / 1.0));
      } else {
        holdSec = 0;
        setHoldProgress(0);
      }

      lastSteerDir = dir;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [controlMode, onSelectCity, onStartCity, steerRef, unlockedCities]);

  const activeCity = CITIES.find((c) => c.id === selectedCityId) ?? CITIES[0];

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-4xl rounded-3xl border border-slate-700/80 bg-gradient-to-b from-slate-900 to-slate-950 p-6 shadow-2xl">
        {/* Top Action Bar */}
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/80 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back</span>
          </button>

          <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-50">
            Select City
          </h2>

          <button
            type="button"
            onClick={onOpenPassport}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm font-bold text-amber-300 hover:bg-amber-500/20 whitespace-nowrap cursor-pointer"
          >
            <Award className="h-4 w-4" aria-hidden="true" />
            <span className="font-mono-num">
              {passport.stamps.length}/{CITIES.length}
            </span>
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-12 items-center">
          {/* Stylized India Vector Map Outline with Glowing City Pins */}
          <div className="md:col-span-7 relative rounded-2xl border border-slate-800 bg-[radial-gradient(circle_at_50%_40%,rgba(56,189,248,0.09),rgba(2,6,23,0.92))] p-4 flex items-center justify-center aspect-[4/3]">
            <svg viewBox="0 0 100 100" className="h-full w-full max-h-[360px]">
              {/* Simplified stylized India silhouette */}
              <path
                d="M36 8 L46 6 L52 14 L49 22 L60 28 L75 30 L86 26 L90 32 L82 40 L74 42 L68 50 L56 62 L49 77 L44 92 L39 90 L34 75 L26 60 L22 48 L15 44 L14 36 L22 30 L28 24 L33 14 Z"
                fill="#0F172A"
                stroke="#334155"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />

              {/* Route lines connecting cities in progression order */}
              <polyline
                points={CITIES.map((c) => `${c.mapPin.x},${c.mapPin.y}`).join(' ')}
                fill="none"
                stroke="#334155"
                strokeWidth="1"
                strokeDasharray="2 2"
              />

              {CITIES.map((c) => {
                const unlocked = passport.unlocked.includes(c.id);
                const stamped = passport.stamps.includes(c.id);
                const isSelected = c.id === selectedCityId;

                return (
                  <g
                    key={c.id}
                    onClick={() => unlocked && onSelectCity(c.id)}
                    onDoubleClick={() => unlocked && onStartCity(c.id)}
                    className={unlocked ? 'cursor-pointer' : 'cursor-not-allowed'}
                  >
                    {/* Outer glow / 1s hold ring */}
                    {isSelected && (
                      <circle
                        cx={c.mapPin.x}
                        cy={c.mapPin.y}
                        r="6.2"
                        fill="none"
                        stroke={c.palette.accent}
                        strokeWidth="1.6"
                        strokeDasharray="39"
                        strokeDashoffset={39 * (1 - holdProgress)}
                        transform={`rotate(-90 ${c.mapPin.x} ${c.mapPin.y})`}
                      />
                    )}
                    <circle
                      cx={c.mapPin.x}
                      cy={c.mapPin.y}
                      r={isSelected ? '3.8' : '2.8'}
                      fill={
                        !unlocked
                          ? '#475569'
                          : stamped
                            ? '#10B981'
                            : c.palette.accent
                      }
                      stroke="#F8FAFC"
                      strokeWidth={isSelected ? '1.2' : '0.6'}
                    />
                    <text
                      x={c.mapPin.x + 5.5}
                      y={c.mapPin.y + 1.5}
                      fill={unlocked ? '#F8FAFC' : '#64748B'}
                      fontSize="4.6"
                      fontWeight={isSelected ? '800' : '600'}
                      fontFamily="Outfit, sans-serif"
                    >
                      {c.name}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Right Column: City Cards (Name + Icon only, no paragraphs!) */}
          <div className="md:col-span-5 flex flex-col gap-3">
            {CITIES.map((city) => {
              const unlocked = passport.unlocked.includes(city.id);
              const stamped = passport.stamps.includes(city.id);
              const isSelected = city.id === selectedCityId;

              return (
                <button
                  key={city.id}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => onSelectCity(city.id)}
                  className={`min-h-[64px] flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                    !unlocked
                      ? 'border-slate-800/80 bg-slate-950/40 text-slate-500 cursor-not-allowed'
                      : isSelected
                        ? 'border-amber-400 bg-slate-800/90 text-white cursor-pointer'
                        : 'border-slate-800 bg-slate-950/70 text-slate-200 hover:bg-slate-800/60 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-lg shrink-0"
                      style={{ backgroundColor: `${city.palette.accent}28` }}
                    >
                      {unlocked ? (
                        <WeatherIcon weather={city.weather} />
                      ) : (
                        <Lock className="h-5 w-5 text-slate-500" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-display text-lg font-bold truncate">
                        {city.name}
                      </div>
                      <div className="font-mono-num text-xs text-slate-400">
                        {city.targetDistanceM}m
                      </div>
                    </div>
                  </div>

                  {stamped && (
                    <Check className="h-5 w-5 text-emerald-400 shrink-0" aria-hidden="true" />
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => onStartCity(activeCity.id)}
              className="mt-2 min-h-[54px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-amber-500 px-6 py-3 font-display text-lg font-extrabold text-slate-950 hover:bg-amber-400 whitespace-nowrap cursor-pointer"
            >
              <Play className="h-5 w-5 fill-current" aria-hidden="true" />
              <span>Ride {activeCity.name}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
