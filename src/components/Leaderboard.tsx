import React from 'react';
import { Trophy, Trash2 } from 'lucide-react';
import { CityId } from '../game/cities';

export interface LeaderboardEntry {
  id: string;
  initials: string;
  score: number;
  distanceM: number;
  controlMode: 'pose' | 'keyboard';
  createdAt: number;
}

function getStorageKey(cityId: CityId): string {
  return `lean_rider_leaderboard_${cityId}_v1`;
}

export function loadCityLeaderboard(cityId: CityId): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(getStorageKey(cityId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LeaderboardEntry[];
    return Array.isArray(parsed) ? parsed.slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function saveCityScore(
  cityId: CityId,
  entry: Omit<LeaderboardEntry, 'id' | 'createdAt'>
): LeaderboardEntry[] {
  const current = loadCityLeaderboard(cityId);
  const next: LeaderboardEntry[] = [
    ...current,
    {
      ...entry,
      initials: entry.initials.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'RDR',
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    },
  ]
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  try {
    localStorage.setItem(getStorageKey(cityId), JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearCityLeaderboard(cityId: CityId): LeaderboardEntry[] {
  try {
    localStorage.removeItem(getStorageKey(cityId));
  } catch {
    // Ignore
  }
  return [];
}

interface LeaderboardProps {
  cityName: string;
  entries: LeaderboardEntry[];
  highlightId?: string | null;
  onClear?: () => void;
}

export const Leaderboard: React.FC<LeaderboardProps> = ({
  cityName,
  entries,
  highlightId,
  onClear,
}) => {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <h3 className="font-display text-sm font-bold text-slate-100">
            {cityName} Top 10
          </h3>
        </div>
        {onClear && entries.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            aria-label="Reset city leaderboard"
            className="p-1.5 rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-200 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <p className="mt-3 text-xs text-slate-400">No rides logged in {cityName} yet.</p>
      ) : (
        <ol className="mt-3 divide-y divide-slate-800/80 text-xs">
          {entries.map((entry, idx) => {
            const isHighlighted = highlightId && entry.id === highlightId;
            return (
              <li
                key={entry.id}
                className={`flex items-center justify-between py-2 ${
                  isHighlighted ? 'text-amber-400 font-bold' : 'text-slate-200'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono-num w-5 text-slate-500">{idx + 1}.</span>
                  <span className="font-mono-num tracking-wider">{entry.initials}</span>
                  <span className="text-[11px] text-slate-400">
                    {entry.controlMode === 'pose' ? 'Lean' : 'Keys'}
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono-num">
                  <span className="text-slate-400">{entry.distanceM}m</span>
                  <span className="font-bold">{entry.score.toLocaleString()}</span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};
