import { HazardType } from './entities';

export type CityId = 'bengaluru' | 'mumbai' | 'delhi' | 'jaipur';
export type CityWeather = 'drizzle' | 'monsoon' | 'fog' | 'dusk';
export type CityTimeOfDay = 'day' | 'overcast' | 'mist' | 'dusk';

export interface CityPalette {
  skyTop: string;
  skyHorizon: string;
  skylineFar: string;
  skylineNear: string;
  landmark: string;
  groundTop: string;
  groundBottom: string;
  road: string;
  kerbA: string;
  kerbB: string;
  laneDash: string;
  accent: string;
  tintOverlay: string;
  postcardBg: string;
}

export interface CityConfig {
  id: CityId;
  name: string;
  order: number;
  targetDistanceM: number;
  weather: CityWeather;
  timeOfDay: CityTimeOfDay;
  headlightsOn: boolean;
  /** Visibility cutoff depth (1.0 = full horizon, lower = denser fog) */
  visibilityDepth: number;
  /** Steering responsiveness multiplier (1.0 = normal, <1 = slightly looser wet grip) */
  steeringGrip: number;
  /** Map pin coordinates in 0..100 SVG viewBox space */
  mapPin: { x: number; y: number };
  palette: CityPalette;
  hazardWeights: Record<HazardType, number>;
  ambientMood: 'drizzle' | 'monsoon' | 'fog' | 'dusk';
  mechanicTag: string;
  stampShape: 'metro' | 'bridge' | 'arch' | 'palace';
}

export const CITIES: CityConfig[] = [
  {
    id: 'bengaluru',
    name: 'Bengaluru',
    order: 0,
    targetDistanceM: 400,
    weather: 'drizzle',
    timeOfDay: 'day',
    headlightsOn: false,
    visibilityDepth: 1.0,
    steeringGrip: 1.0,
    mapPin: { x: 42, y: 74 },
    palette: {
      skyTop: '#0284C7',
      skyHorizon: '#BAE6FD',
      skylineFar: '#475569',
      skylineNear: '#334155',
      landmark: '#64748B',
      groundTop: '#3F4E4F',
      groundBottom: '#1E293B',
      road: '#1E242B',
      kerbA: '#FACC15',
      kerbB: '#111827',
      laneDash: '#F1F5F9',
      accent: '#7C3AED',
      tintOverlay: 'rgba(14, 165, 233, 0.03)',
      postcardBg: 'from-slate-900 via-sky-950 to-slate-900',
    },
    hazardWeights: {
      pedestrian: 1.0,
      cow: 0.55,
      truck: 0.75,
      auto: 1.15,
      pothole: 1.65,
      ambulance: 0.55,
    },
    ambientMood: 'drizzle',
    mechanicTag: 'Metro & Potholes',
    stampShape: 'metro',
  },
  {
    id: 'mumbai',
    name: 'Mumbai',
    order: 1,
    targetDistanceM: 550,
    weather: 'monsoon',
    timeOfDay: 'overcast',
    headlightsOn: true,
    visibilityDepth: 0.92,
    steeringGrip: 0.76,
    mapPin: { x: 28, y: 60 },
    palette: {
      skyTop: '#0F172A',
      skyHorizon: '#38BDF8',
      skylineFar: '#1E293B',
      skylineNear: '#0F172A',
      landmark: '#0284C7',
      groundTop: '#1E293B',
      groundBottom: '#090D16',
      road: '#141B24',
      kerbA: '#FACC15',
      kerbB: '#0F172A',
      laneDash: '#CBD5E1',
      accent: '#38BDF8',
      tintOverlay: 'rgba(14, 165, 233, 0.08)',
      postcardBg: 'from-sky-950 via-slate-900 to-cyan-950',
    },
    hazardWeights: {
      pedestrian: 0.9,
      cow: 0.35,
      truck: 1.15,
      auto: 1.3,
      pothole: 1.45,
      ambulance: 0.55,
    },
    ambientMood: 'monsoon',
    mechanicTag: 'Wet Monsoon Drift',
    stampShape: 'bridge',
  },
  {
    id: 'delhi',
    name: 'Delhi',
    order: 2,
    targetDistanceM: 700,
    weather: 'fog',
    timeOfDay: 'mist',
    headlightsOn: true,
    visibilityDepth: 0.56,
    steeringGrip: 0.95,
    mapPin: { x: 41, y: 27 },
    palette: {
      skyTop: '#475569',
      skyHorizon: '#CBD5E1',
      skylineFar: '#64748B',
      skylineNear: '#334155',
      landmark: '#94A3B8',
      groundTop: '#475569',
      groundBottom: '#1E293B',
      road: '#1E293B',
      kerbA: '#F8FAFC',
      kerbB: '#0F172A',
      laneDash: '#F1F5F9',
      accent: '#22D3EE',
      tintOverlay: 'rgba(203, 213, 225, 0.14)',
      postcardBg: 'from-slate-800 via-slate-900 to-cyan-950',
    },
    hazardWeights: {
      pedestrian: 1.05,
      cow: 0.65,
      truck: 1.1,
      auto: 1.45,
      pothole: 0.85,
      ambulance: 0.6,
    },
    ambientMood: 'fog',
    mechanicTag: 'Fog & Headlights',
    stampShape: 'arch',
  },
  {
    id: 'jaipur',
    name: 'Jaipur',
    order: 3,
    targetDistanceM: 850,
    weather: 'dusk',
    timeOfDay: 'dusk',
    headlightsOn: true,
    visibilityDepth: 0.96,
    steeringGrip: 0.98,
    mapPin: { x: 34, y: 36 },
    palette: {
      skyTop: '#4C1D95',
      skyHorizon: '#FB7185',
      skylineFar: '#831843',
      skylineNear: '#500724',
      landmark: '#F472B6',
      groundTop: '#9D174D',
      groundBottom: '#4C0519',
      road: '#271726',
      kerbA: '#FBBF24',
      kerbB: '#4C0519',
      laneDash: '#FDE68A',
      accent: '#F472B6',
      tintOverlay: 'rgba(244, 114, 182, 0.08)',
      postcardBg: 'from-rose-950 via-fuchsia-950 to-amber-950',
    },
    hazardWeights: {
      pedestrian: 0.85,
      cow: 1.55,
      truck: 0.75,
      auto: 1.1,
      pothole: 0.75,
      ambulance: 0.45,
    },
    ambientMood: 'dusk',
    mechanicTag: 'Dusk & Camels',
    stampShape: 'palace',
  },
];

export function getCityById(id: CityId): CityConfig {
  return CITIES.find((c) => c.id === id) ?? CITIES[0];
}

const PASSPORT_STORAGE_KEY = 'lean_rider_passport_v1';

export interface PassportState {
  unlocked: CityId[];
  stamps: CityId[];
}

const DEFAULT_PASSPORT: PassportState = {
  unlocked: ['bengaluru'],
  stamps: [],
};

export function loadPassport(): PassportState {
  try {
    const raw = localStorage.getItem(PASSPORT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PASSPORT, unlocked: ['bengaluru'], stamps: [] };
    const parsed = JSON.parse(raw) as Partial<PassportState>;
    const unlocked = Array.isArray(parsed.unlocked) && parsed.unlocked.length > 0
      ? parsed.unlocked
      : (['bengaluru'] as CityId[]);
    const stamps = Array.isArray(parsed.stamps) ? parsed.stamps : [];
    return { unlocked, stamps };
  } catch {
    return { unlocked: ['bengaluru'], stamps: [] };
  }
}

export function savePassport(state: PassportState): void {
  try {
    localStorage.setItem(PASSPORT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function recordCityProgress(cityId: CityId, distanceM: number): {
  passport: PassportState;
  newlyStamped: boolean;
  newlyUnlocked: CityId | null;
} {
  const passport = loadPassport();
  const city = getCityById(cityId);
  let newlyStamped = false;
  let newlyUnlocked: CityId | null = null;

  if (distanceM >= city.targetDistanceM) {
    if (!passport.stamps.includes(cityId)) {
      passport.stamps.push(cityId);
      newlyStamped = true;
    }
    const nextCity = CITIES.find((c) => c.order === city.order + 1);
    if (nextCity && !passport.unlocked.includes(nextCity.id)) {
      passport.unlocked.push(nextCity.id);
      newlyUnlocked = nextCity.id;
    }
    savePassport(passport);
  }

  return { passport, newlyStamped, newlyUnlocked };
}

export function resetPassport(): PassportState {
  const fresh: PassportState = { unlocked: ['bengaluru'], stamps: [] };
  savePassport(fresh);
  return fresh;
}
