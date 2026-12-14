export type HazardType = 'pedestrian' | 'cow' | 'truck' | 'auto' | 'pothole' | 'ambulance';
export type CollectibleType = 'helmet' | 'coin' | 'boost';
export type RoadSide = 'left' | 'center' | 'right';

export interface HazardEntity {
  id: number;
  type: HazardType;
  /** Continuous road X coordinate in [-1.0, 1.0]. Lanes are -0.66, 0, +0.66 */
  x: number;
  /** Depth from horizon: 1.0 = far horizon, 0.0 = player scooter line */
  z: number;
  /** Half-width in normalized road units */
  halfWidth: number;
  /** Depth thickness in z units */
  zThickness: number;
  /** Relative speed multiplier compared to road scroll speed */
  speedFactor: number;
  /** Lateral velocity (road units / sec) */
  vx: number;
  /** Optional city-specific visual flavor */
  visualVariant?: 'shuttle' | 'taxi' | 'doubledecker' | 'erickshaw' | 'camel' | 'touristvan';
  /** Target lane/x for auto-rickshaw cut-ins */
  targetX?: number;
  /** Whether auto-rickshaw already triggered its sudden lane cut */
  cutTriggered?: boolean;
  /** Whether wrong-way truck / ambulance warning has fired */
  warned?: boolean;
  /** Whether player already triggered near-miss bonus for this hazard */
  nearMissAwarded?: boolean;
  /** Whether player yielded cleanly to an ambulance */
  yieldAwarded?: boolean;
  /** Whether collision already handled */
  hitHandled?: boolean;
  /** Timestamp when hazard entered reaction zone (z <= 0.55) */
  enteredDangerAtMs?: number;
  /** Player X when hazard entered reaction zone */
  playerXAtDanger?: number;
  /** Whether player reaction time was recorded */
  reactionRecorded?: boolean;
  /** Animation phase seed */
  phase: number;
}

export interface CollectibleEntity {
  id: number;
  type: CollectibleType;
  x: number;
  z: number;
  halfWidth: number;
  collected: boolean;
  phase: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

export interface FloatingPopup {
  id: number;
  text: string;
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface RoadsideProp {
  side: -1 | 1;
  z: number;
  kind: 'shop' | 'tree' | 'lamp' | 'banner' | 'parkedAuto';
  colorA: string;
  colorB: string;
  label?: string;
}

export const SPEED_LIMIT_KMH = 100;

export interface RunStats {
  score: number;
  distanceM: number;
  coins: number;
  maxCombo: number;
  nearMisses: number;
  helmetsCollected: number;
  helmetsLost: number;
  potholesHit: number;
  potholesAvoided: number;
  pedestriansSaved: number;
  cowsSaved: number;
  ambulancesYielded: number;
  ambulancesHit: number;
  laneChangesPerMin: number;
  distractionEvents: number;
  crashedBy: HazardType | null;
  overspeeding: boolean;
  peakSpeedKmh: number;
  badges: BadgeId[];
  leanControlScore: number;
  avgReactionMs: number | null;
}

export type BadgeId = 'helmet_hero' | 'eyes_up' | 'lane_discipline';

export const BADGE_META: Record<BadgeId, { title: string; subtitle: string }> = {
  helmet_hero: {
    title: 'Helmet Hero',
    subtitle: 'Finished safe without losing a helmet',
  },
  eyes_up: {
    title: 'Eyes Up',
    subtitle: 'Zero phone distraction alerts',
  },
  lane_discipline: {
    title: 'Lane Discipline',
    subtitle: 'Smooth control & high clean streak',
  },
};

export const LANE_CENTERS: Record<RoadSide, number> = {
  left: -0.64,
  center: 0,
  right: 0.64,
};

export const ROAD_HALF_BOUND = 0.86;
export const PLAYER_HALF_WIDTH = 0.14;

export function xToRoadSide(x: number): RoadSide {
  if (x < -0.28) return 'left';
  if (x > 0.28) return 'right';
  return 'center';
}

export const HAZARD_CONFIG: Record<
  HazardType,
  {
    label: string;
    halfWidth: number;
    zThickness: number;
    speedFactor: number;
  }
> = {
  pedestrian: {
    label: 'Phone Walker',
    halfWidth: 0.13,
    zThickness: 0.045,
    speedFactor: 0.85,
  },
  cow: {
    label: 'Stray Cow',
    halfWidth: 0.25,
    zThickness: 0.06,
    speedFactor: 0.68,
  },
  truck: {
    label: 'Wrong-Way Truck',
    halfWidth: 0.23,
    zThickness: 0.085,
    speedFactor: 1.55,
  },
  auto: {
    label: 'Cutting Auto',
    halfWidth: 0.19,
    zThickness: 0.065,
    speedFactor: 1.05,
  },
  pothole: {
    label: 'Pothole Puddle',
    halfWidth: 0.2,
    zThickness: 0.055,
    speedFactor: 1.0,
  },
  ambulance: {
    label: 'Emergency Ambulance',
    halfWidth: 0.22,
    zThickness: 0.08,
    speedFactor: 1.48,
  },
};

export const HAZARD_FAILURE_REASONS: Record<
  HazardType,
  { title: string; reason: string; tip: string }
> = {
  pedestrian: {
    title: 'Phone Walker Drift',
    reason: 'Pedestrian stared at their phone and drifted sideways into your path.',
    tip: 'Swerve early when someone ahead has a glowing phone.',
  },
  cow: {
    title: 'Wide Road Crossing',
    reason: 'Stray animal moved slowly across multiple lanes with a wide body.',
    tip: 'Give slow crossings an extra full lane of clearance.',
  },
  truck: {
    title: 'Wrong-Way Head-On',
    reason: 'Oncoming heavy vehicle charged down your lane—missed the red top alert.',
    tip: 'Watch the top red lane arrow 1 second before impact.',
  },
  auto: {
    title: 'Sudden Unsignaled Cut',
    reason: 'Auto swerved across lanes abruptly without using turn indicators.',
    tip: 'Stay out of blind spots when autos approach mid-screen.',
  },
  pothole: {
    title: 'Flooded Crater Splash',
    reason: 'Water-filled pothole dragged your front tire and killed momentum.',
    tip: 'Steer around dark reflective puddles before entering the splash zone.',
  },
  ambulance: {
    title: 'Blocked Emergency Ambulance',
    reason: 'Emergency ambulance needed an open corridor with siren and beacons active.',
    tip: 'Yield early and clear the ambulance lane when you hear the siren.',
  },
};

/**
 * Qualitative road-safety facts shown after a crash.
 * Numeric statistics are intentionally avoided unless verified and cited.
 */
export const ROAD_SAFETY_FACTS: string[] = [
  'A buckled helmet protects your head on every short scooter trip.',
  'Looking at a phone while walking or riding steals crucial reaction time.',
  'Wrong-way vehicles leave almost zero margin—stay alert in every lane.',
  'Always leave extra space around autos that swerve without signaling.',
  'Stray animals can step onto city roads suddenly—scan ahead early.',
  'Keep both eyes up; sudden potholes and puddles hide in busy traffic.',
  'Yielding a lane early gives ambulances vital seconds during emergencies.',
  'Slowing down near crowded intersections gives everyone time to react safely.',
  'Wearing a visible helmet helps drivers spot two-wheeler riders sooner.',
  'Predictable lane riding keeps you and nearby pedestrians much safer.',
  'A properly strapped chin guard keeps your helmet secure during impact.',
  // TODO: verify and cite official MoRTH / Bengaluru Traffic Police statistics before adding numeric claims
  'Heads-up riding beats last-second swerving on unpredictable city streets.',
];

export function pickSafetyFact(lastIndex: number): { fact: string; index: number } {
  const next = (lastIndex + 1 + Math.floor(Math.random() * 3)) % ROAD_SAFETY_FACTS.length;
  return { fact: ROAD_SAFETY_FACTS[next], index: next };
}

export const FUN_RIDING_ADVICE: string[] = [
  'Your helmet looks way cooler than hospital ceilings—buckle up every trip!',
  'Turn signals are free to use; don’t make traffic play a guessing game.',
  'Cows have zero respect for your schedule—slow down and give them space!',
  'Only scroll on the road with your tires, never on your phone screen.',
  'Monsoon puddles hide secret craters—treat every splash like a surprise test.',
  'When an ambulance siren rings, clearing the lane makes you a road hero!',
  'Green signal means go, not teleport—peek both ways for late crossers.',
  'Leave room around autos; they turn faster than plot twists in cinema!',
];

export function pickFunAdvice(lastIndex: number): { advice: string; index: number } {
  const next = (lastIndex + 1) % FUN_RIDING_ADVICE.length;
  return { advice: FUN_RIDING_ADVICE[next], index: next };
}
