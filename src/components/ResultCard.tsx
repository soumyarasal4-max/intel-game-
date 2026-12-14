import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  Car,
  Cpu,
  Download,
  Eye,
  Film,
  Gauge,
  Map,
  RotateCcw,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Timer,
  Truck,
  UserPlus,
  Waves,
} from 'lucide-react';
import { CityConfig, CityId } from '../game/cities';
import {
  BADGE_META,
  HAZARD_FAILURE_REASONS,
  HazardType,
  RunStats,
  SPEED_LIMIT_KMH,
} from '../game/entities';
import { RecordedGameplay } from '../game/gameplayRecorder';
import { analyzeRunForRoadCoach } from '../game/roadCoach';
import { Leaderboard, LeaderboardEntry } from './Leaderboard';

interface ResultCardProps {
  city: CityConfig;
  stats: RunStats;
  weakestHazard: HazardType;
  profileReactionMs: number;
  safetyFact: string;
  funAdvice: string;
  newlyStamped: boolean;
  newlyUnlockedCity: CityId | null;
  leaderboard: LeaderboardEntry[];
  recordedGameplay: RecordedGameplay | null;
  recordingEnabled: boolean;
  onSaveInitials: (initials: string) => string;
  onRideAgain: () => void;
  onOpenMap: () => void;
  onOpenCompare: () => void;
  onNextRider: () => void;
}

function HazardIcon({ type }: { type: HazardType }) {
  switch (type) {
    case 'pedestrian':
      return <Smartphone className="h-5 w-5 text-rose-400" aria-hidden="true" />;
    case 'cow':
      return <AlertTriangle className="h-5 w-5 text-amber-300" aria-hidden="true" />;
    case 'truck':
      return <Truck className="h-5 w-5 text-red-400" aria-hidden="true" />;
    case 'ambulance':
      return <Truck className="h-5 w-5 text-sky-400" aria-hidden="true" />;
    case 'auto':
      return <Car className="h-5 w-5 text-emerald-400" aria-hidden="true" />;
    case 'pothole':
      return <Waves className="h-5 w-5 text-sky-400" aria-hidden="true" />;
  }
}

function CityPostcardBackdrop({ city }: { city: CityConfig }) {
  return (
    <svg
      viewBox="0 0 400 180"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-45"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id="pcGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={city.palette.skyTop} />
          <stop offset="100%" stopColor={city.palette.skyHorizon} />
        </linearGradient>
      </defs>
      <rect width="400" height="180" fill="url(#pcGrad)" />
      {city.id === 'bengaluru' && (
        <g>
          {/* Vidhana Soudha granite dome + modern glass towers */}
          <rect x="30" y="110" width="110" height="70" fill="#64748B" />
          <path d="M62 110 A23 23 0 0 1 108 110 Z" fill="#94A3B8" />
          <rect x="175" y="46" width="44" height="134" fill="#1E293B" />
          <rect x="180" y="52" width="34" height="120" fill="#38BDF8" opacity="0.45" />
          <rect x="232" y="34" width="52" height="146" fill="#0F172A" />
          <rect x="238" y="40" width="40" height="132" fill="#0EA5E9" opacity="0.45" />
          <rect x="296" y="68" width="40" height="112" fill="#334155" />
        </g>
      )}
      {city.id === 'mumbai' && (
        <g stroke={city.palette.landmark} fill="none" strokeWidth="3">
          <path d="M90 155 L125 48 L160 155 M240 155 L275 48 L310 155" />
          <line x1="20" y1="145" x2="380" y2="145" strokeWidth="6" />
          <line x1="125" y1="54" x2="60" y2="145" strokeWidth="1.2" />
          <line x1="125" y1="54" x2="190" y2="145" strokeWidth="1.2" />
          <line x1="275" y1="54" x2="210" y2="145" strokeWidth="1.2" />
          <line x1="275" y1="54" x2="340" y2="145" strokeWidth="1.2" />
        </g>
      )}
      {city.id === 'delhi' && (
        <g fill="#B49A78">
          <rect x="145" y="45" width="110" height="135" />
          <rect x="140" y="38" width="120" height="8" fill="#927B5E" />
          <path d="M175 180 V115 A25 25 0 0 1 225 115 V180 Z" fill={city.palette.skyHorizon} />
        </g>
      )}
      {city.id === 'jaipur' && (
        <g>
          {/* Hawa Mahal tiered facade with jharokha arched windows */}
          <rect x="96" y="56" width="208" height="124" fill="#BE4B65" />
          <rect x="130" y="38" width="140" height="18" fill="#9D174D" />
          <circle cx="145" cy="56" r="14" fill="#FBCFE8" />
          <circle cx="200" cy="38" r="16" fill="#FBCFE8" />
          <circle cx="255" cy="56" r="14" fill="#FBCFE8" />
          {[118, 152, 186, 220, 254].map((wx) => (
            <path
              key={wx}
              d={`M${wx} 130 V96 A10 10 0 0 1 ${wx + 20} 96 V130 Z`}
              fill="#4C0519"
              stroke="#FDE68A"
              strokeWidth="1.5"
            />
          ))}
        </g>
      )}
    </svg>
  );
}

export const ResultCard: React.FC<ResultCardProps> = ({
  city,
  stats,
  weakestHazard,
  profileReactionMs,
  safetyFact,
  funAdvice,
  newlyStamped,
  newlyUnlockedCity,
  leaderboard,
  recordedGameplay,
  recordingEnabled,
  onSaveInitials,
  onRideAgain,
  onOpenMap,
  onOpenCompare,
  onNextRider,
}) => {
  const [initials, setInitials] = useState('IND');
  const [savedId, setSavedId] = useState<string | null>(null);
  const crashReason = stats.crashedBy ? HAZARD_FAILURE_REASONS[stats.crashedBy] : null;
  const coachReport = analyzeRunForRoadCoach(stats, weakestHazard);
  const ext = recordedGameplay?.mimeType.includes('mp4') ? 'mp4' : 'webm';

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (savedId) return;
    const id = onSaveInitials(initials);
    setSavedId(id);
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-4xl rounded-3xl border border-slate-700/80 bg-gradient-to-b from-slate-900 to-slate-950 p-6 shadow-2xl space-y-4">
        {/* Ride safely & follow traffic rules banner + short safety fact */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-gradient-to-r from-emerald-500/15 via-emerald-500/5 to-transparent px-4 py-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-400 shrink-0" aria-hidden="true" />
            <div>
              <div className="font-display text-sm font-bold text-emerald-200">
                Ride safely and follow traffic rules.
              </div>
              <div className="text-xs text-slate-300">{safetyFact}</div>
            </div>
          </div>
          {newlyStamped && (
            <span className="font-display text-xs font-bold text-amber-300 whitespace-nowrap">
              {city.name} Stamp Earned!
              {newlyUnlockedCity ? ` · ${newlyUnlockedCity.toUpperCase()} Unlocked` : ''}
            </span>
          )}
        </div>

        {/* Sudden Overspeeding Game Over Banner */}
        {stats.overspeeding && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-red-500/70 bg-gradient-to-r from-red-600/25 via-rose-950/60 to-slate-900 px-4 py-3.5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-500/60 bg-red-950 text-red-400 shrink-0">
                <Gauge className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="font-display text-base font-extrabold text-red-300">
                  Game Over due to Overspeeding
                </div>
                <p className="mt-0.5 text-xs text-slate-200">
                  You crossed the {SPEED_LIMIT_KMH} km/h speed limit (reached{' '}
                  <span className="font-mono-num font-bold text-white">
                    {stats.peakSpeedKmh} km/h
                  </span>
                  ). Always brake before corners and heavy traffic.
                </p>
              </div>
            </div>
            <div className="font-mono-num text-xs font-extrabold text-red-200 shrink-0">
              LIMIT: {SPEED_LIMIT_KMH} KM/H
            </div>
          </div>
        )}

        {/* Crash Cause Breakdown: Why You Hit The Object */}
        {!stats.overspeeding && stats.crashedBy && crashReason && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-rose-500/45 bg-gradient-to-r from-rose-500/15 via-slate-900 to-slate-900 px-4 py-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-950/60 shrink-0">
                <HazardIcon type={stats.crashedBy} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                    Why You Crashed
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="font-display text-sm font-extrabold text-white">
                    {crashReason.title}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-200">{crashReason.reason}</p>
              </div>
            </div>
            <div className="text-xs font-semibold text-amber-300 sm:text-right shrink-0 max-w-xs">
              {crashReason.tip}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          {/* Left column: City Postcard + Rider Profile + Fun Advice */}
          <div className="md:col-span-7 space-y-4">
            <div
              className={`relative overflow-hidden rounded-2xl border border-slate-700/80 bg-gradient-to-br ${city.palette.postcardBg} p-5 shadow-inner`}
            >
              <CityPostcardBackdrop city={city} />

              <div className="relative z-10 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-100/90">
                      <span>{city.name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{stats.distanceM} m</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{stats.maxCombo}x</span>
                    </div>
                    <div className="mt-1 font-display font-mono-num text-5xl font-extrabold text-amber-400 drop-shadow">
                      {stats.score.toLocaleString()}
                    </div>
                  </div>

                  {stats.badges.length > 0 && (
                    <div className="flex items-center gap-1.5 rounded-xl bg-slate-950/80 px-3 py-1.5 text-xs font-bold text-emerald-300 border border-emerald-500/40">
                      {stats.badges[0] === 'helmet_hero' ? (
                        <Shield className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      ) : stats.badges[0] === 'eyes_up' ? (
                        <Eye className="h-4 w-4 text-sky-400" aria-hidden="true" />
                      ) : (
                        <Award className="h-4 w-4 text-amber-400" aria-hidden="true" />
                      )}
                      <span>{BADGE_META[stats.badges[0]].title}</span>
                    </div>
                  )}
                </div>

                {/* Rider Profile */}
                <div className="grid grid-cols-3 gap-3 rounded-xl bg-slate-950/85 p-3.5 text-center backdrop-blur-sm border border-slate-800/80">
                  <div className="flex flex-col items-center gap-1">
                    <HazardIcon type={weakestHazard} />
                    <span className="font-mono-num text-sm font-bold text-slate-100 capitalize">
                      {weakestHazard}
                    </span>
                    <span className="text-[11px] text-slate-400">Weak Spot</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <Timer className="h-5 w-5 text-sky-400" aria-hidden="true" />
                    <span className="font-mono-num text-sm font-bold text-slate-100">
                      {stats.avgReactionMs ?? profileReactionMs} ms
                    </span>
                    <span className="text-[11px] text-slate-400">Reaction</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <Gauge className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                    <span className="font-mono-num text-sm font-bold text-slate-100">
                      {stats.leanControlScore}
                    </span>
                    <span className="text-[11px] text-slate-400">Control</span>
                  </div>
                </div>
                {/* Road Safety Impact Breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-xl bg-slate-950/85 p-3 text-center backdrop-blur-sm border border-slate-800/80">
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-sky-300">
                      {stats.potholesHit} / {stats.potholesAvoided}
                    </div>
                    <div className="text-[11px] text-slate-400">Potholes Hit / Avoided</div>
                  </div>
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-emerald-400">
                      {stats.pedestriansSaved}
                    </div>
                    <div className="text-[11px] text-slate-400">Pedestrians Saved</div>
                  </div>
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-amber-300">
                      {stats.cowsSaved}
                    </div>
                    <div className="text-[11px] text-slate-400">Cows Saved</div>
                  </div>
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-rose-300">
                      {stats.ambulancesYielded}
                    </div>
                    <div className="text-[11px] text-slate-400">Ambulances Yielded</div>
                  </div>
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-emerald-300">
                      {stats.helmetsCollected}
                    </div>
                    <div className="text-[11px] text-slate-400">Helmets Collected</div>
                  </div>
                </div>
              </div>
            </div>

            {/* On-Device AI Road Coach Analysis */}
            <div className="flex items-start gap-2.5 rounded-xl border border-sky-500/35 bg-sky-500/10 px-4 py-3 text-xs text-sky-100">
              <Cpu className="h-4 w-4 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-bold text-sky-300">
                  On-Device Road Coach · {coachReport.focusTag}
                </div>
                <div className="font-semibold text-slate-100 mt-0.5">{coachReport.headline}</div>
                <div className="text-slate-300 mt-0.5">{coachReport.advice}</div>
              </div>
            </div>

            {/* Fun End-of-Ride Road Advice + Sourced Statistics Honesty Note */}
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
              <Sparkles className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <div>
                  <span className="font-bold text-amber-300">Road Safety Tip: </span>
                  <span>{funAdvice}</span>
                </div>
                <div className="text-[11px] text-amber-200/80">
                  Statistics citation: TODO — verify and cite official MoRTH / Bengaluru Traffic Police numbers before adding numeric stats.
                </div>
              </div>
            </div>

            {/* Recorded Gameplay Video Replay */}
            {recordingEnabled && (
              <div className="rounded-2xl border border-slate-700/80 bg-slate-950/90 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Film className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
                    <span className="font-display text-xs font-bold text-slate-100">
                      Your Gameplay Replay
                    </span>
                    {recordedGameplay && (
                      <span className="font-mono-num text-[11px] text-slate-400">
                        · {recordedGameplay.durationSec}s
                      </span>
                    )}
                  </div>
                  {recordedGameplay && (
                    <a
                      href={recordedGameplay.url}
                      download={`lean-rider-${city.id}-${stats.score}.${ext}`}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-300 hover:bg-sky-500/25 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Download Clip</span>
                    </a>
                  )}
                </div>

                {recordedGameplay ? (
                  <video
                    src={recordedGameplay.url}
                    controls
                    playsInline
                    className="w-full rounded-xl border border-slate-800 bg-black aspect-video max-h-52 object-contain"
                  />
                ) : (
                  <p className="text-xs text-slate-400 py-2">
                    Finalizing local gameplay clip...
                  </p>
                )}
              </div>
            )}

            {/* 3-letter Initials Entry */}
            {!savedId ? (
              <form onSubmit={handleSave} className="flex items-center gap-2">
                <label htmlFor="rider-initials" className="text-xs font-semibold text-slate-300 shrink-0">
                  Initials
                </label>
                <input
                  id="rider-initials"
                  type="text"
                  maxLength={3}
                  value={initials}
                  onChange={(e) => setInitials(e.target.value.toUpperCase())}
                  className="w-20 min-h-[44px] rounded-lg border border-slate-700 bg-slate-950 px-3 text-center font-mono-num text-base font-bold uppercase text-amber-400 focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-slate-800 text-xs font-bold text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Save to {city.name}
                </button>
              </form>
            ) : (
              <p className="text-xs font-semibold text-emerald-400">
                Saved to {city.name} leaderboard.
              </p>
            )}
          </div>

          {/* Right column: Per-City Leaderboard + Big Next Rider Button */}
          <div className="md:col-span-5 flex flex-col justify-between gap-4">
            <Leaderboard
              cityName={city.name}
              entries={leaderboard}
              highlightId={savedId}
            />

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={onNextRider}
                className="w-full min-h-[54px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-amber-500 px-5 py-3 font-display text-lg font-extrabold text-slate-950 hover:bg-amber-400 whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Next Rider</span>
              </button>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={onRideAgain}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-2.5 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Again</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenMap}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-2.5 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                >
                  <Map className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Map</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenCompare}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-2.5 py-2 text-xs font-bold text-sky-300 hover:bg-sky-500/20 whitespace-nowrap cursor-pointer"
                >
                  <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Compare</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
