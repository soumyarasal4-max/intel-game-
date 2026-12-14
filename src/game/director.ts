/**
 * Adaptive Difficulty Director for Lean Rider.
 *
 * Uses a rolling outcome window (last 12 hazard encounters) + EWMA per-hazard
 * and per-side reaction tracking to dynamically scale difficulty DOWN when
 * the rider struggles and UP when they dodge cleanly and react fast.
 *
 * NOTE: Transparent on-device heuristic model — NOT a deep neural network.
 */

import {
  HAZARD_CONFIG,
  HazardEntity,
  HazardType,
  LANE_CENTERS,
  PLAYER_HALF_WIDTH,
  ROAD_HALF_BOUND,
  RoadSide,
  xToRoadSide,
} from './entities';

const PROFILE_STORAGE_KEY = 'lean_rider_profile_v1';

export interface HazardStats {
  encounters: number;
  /** Exponentially weighted failure rate in [0, 1] */
  ewmaFailRate: number;
  /** Exponentially weighted reaction time in milliseconds */
  ewmaReactionMs: number;
  reactionSamples: number;
}

export interface RiderProfile {
  runsCompleted: number;
  hazardStats: Record<HazardType, HazardStats>;
  sideFailRate: Record<RoadSide, number>;
  leanControlScore: number;
  lastUpdatedAt: number;
}

export type DifficultyLabel = 'Relaxed' | 'Steady' | 'Brisk' | 'Intense' | 'Pro';

export interface AdaptiveStatus {
  factor: number;
  level: 1 | 2 | 3 | 4 | 5;
  label: DifficultyLabel;
  crashRatePct: number;
  laneChangesPerMin: number;
  speedMultiplier: number;
  densityMultiplier: number;
}

const ALL_HAZARDS: HazardType[] = ['pedestrian', 'cow', 'truck', 'auto', 'pothole', 'ambulance'];
const ALL_SIDES: RoadSide[] = ['left', 'center', 'right'];

function createDefaultProfile(): RiderProfile {
  return {
    runsCompleted: 0,
    hazardStats: {
      pedestrian: { encounters: 0, ewmaFailRate: 0.15, ewmaReactionMs: 420, reactionSamples: 0 },
      cow: { encounters: 0, ewmaFailRate: 0.15, ewmaReactionMs: 450, reactionSamples: 0 },
      truck: { encounters: 0, ewmaFailRate: 0.2, ewmaReactionMs: 380, reactionSamples: 0 },
      auto: { encounters: 0, ewmaFailRate: 0.18, ewmaReactionMs: 400, reactionSamples: 0 },
      pothole: { encounters: 0, ewmaFailRate: 0.15, ewmaReactionMs: 430, reactionSamples: 0 },
      ambulance: { encounters: 0, ewmaFailRate: 0.16, ewmaReactionMs: 390, reactionSamples: 0 },
    },
    sideFailRate: {
      left: 0.15,
      center: 0.15,
      right: 0.15,
    },
    leanControlScore: 78,
    lastUpdatedAt: Date.now(),
  };
}

export function loadRiderProfile(): RiderProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return createDefaultProfile();
    const parsed = JSON.parse(raw) as Partial<RiderProfile>;
    const base = createDefaultProfile();
    return {
      runsCompleted: parsed.runsCompleted ?? base.runsCompleted,
      hazardStats: { ...base.hazardStats, ...(parsed.hazardStats ?? {}) },
      sideFailRate: { ...base.sideFailRate, ...(parsed.sideFailRate ?? {}) },
      leanControlScore: parsed.leanControlScore ?? base.leanControlScore,
      lastUpdatedAt: parsed.lastUpdatedAt ?? Date.now(),
    };
  } catch {
    return createDefaultProfile();
  }
}

export function saveRiderProfile(profile: RiderProfile): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors in restricted kiosk browsers
  }
}

export function clearRiderProfile(): RiderProfile {
  const fresh = createDefaultProfile();
  saveRiderProfile(fresh);
  return fresh;
}

export class AdaptiveDirector {
  private profile: RiderProfile;
  private nextId = 1;
  private breathingRoomTimer = 0;
  private runReactionSum = 0;
  private runReactionCount = 0;
  /** Rolling window of last 12 encounter outcomes in current run (true = hit/crash) */
  private rollingOutcomes: boolean[] = [];
  private rollingReactions: number[] = [];
  /** Rolling 15-second window of lane transition timestamps (ms) */
  private laneChangeTimestampsMs: number[] = [];

  constructor(profile?: RiderProfile) {
    this.profile = profile ? structuredClone(profile) : loadRiderProfile();
  }

  public getProfile(): RiderProfile {
    return this.profile;
  }

  public resetRunSession() {
    this.breathingRoomTimer = 0.6;
    this.runReactionSum = 0;
    this.runReactionCount = 0;
    this.rollingOutcomes = [];
    this.rollingReactions = [];
    this.laneChangeTimestampsMs = [];
  }

  public recordLaneChange(nowMs: number) {
    this.laneChangeTimestampsMs.push(nowMs);
    while (
      this.laneChangeTimestampsMs.length > 0 &&
      nowMs - this.laneChangeTimestampsMs[0] > 15_000
    ) {
      this.laneChangeTimestampsMs.shift();
    }
  }

  public getLaneChangesPerMin(nowMs?: number): number {
    if (this.laneChangeTimestampsMs.length === 0) return 0;
    const refNow = nowMs ?? this.laneChangeTimestampsMs[this.laneChangeTimestampsMs.length - 1];
    const recent = this.laneChangeTimestampsMs.filter((t) => refNow - t <= 15_000);
    return Math.round(recent.length * 4);
  }

  /** Give the player fair recovery breathing room after a hit or pothole splash */
  public triggerBreathingRoom(seconds = 1.35) {
    this.breathingRoomTimer = Math.max(this.breathingRoomTimer, seconds);
  }

  public tickBreathingRoom(dt: number): boolean {
    if (this.breathingRoomTimer > 0) {
      this.breathingRoomTimer = Math.max(0, this.breathingRoomTimer - dt);
      return true;
    }
    return false;
  }

  /** Record a hazard outcome (dodged cleanly = failed:false, hit/helmet-lost/crashed = failed:true) */
  public recordOutcome(type: HazardType, roadX: number, failed: boolean) {
    const alpha = 0.25;
    const stat = this.profile.hazardStats[type];
    stat.encounters += 1;
    stat.ewmaFailRate = (1 - alpha) * stat.ewmaFailRate + alpha * (failed ? 1 : 0);

    const side = xToRoadSide(roadX);
    this.profile.sideFailRate[side] =
      (1 - alpha) * this.profile.sideFailRate[side] + alpha * (failed ? 1 : 0);

    this.rollingOutcomes.push(failed);
    if (this.rollingOutcomes.length > 12) {
      this.rollingOutcomes.shift();
    }
  }

  /** Record lateral reaction time in ms once player starts dodging an active hazard */
  public recordReactionTime(type: HazardType, reactionMs: number) {
    const clamped = Math.max(110, Math.min(1200, reactionMs));
    const stat = this.profile.hazardStats[type];
    const alpha = 0.22;
    stat.ewmaReactionMs =
      stat.reactionSamples === 0 ? clamped : (1 - alpha) * stat.ewmaReactionMs + alpha * clamped;
    stat.reactionSamples += 1;
    this.runReactionSum += clamped;
    this.runReactionCount += 1;

    this.rollingReactions.push(clamped);
    if (this.rollingReactions.length > 10) {
      this.rollingReactions.shift();
    }
  }

  public finalizeRun(leanControlScore: number): {
    profile: RiderProfile;
    weakestHazard: HazardType;
    avgReactionMs: number | null;
  } {
    this.profile.runsCompleted += 1;
    this.profile.leanControlScore = Math.round(
      0.65 * leanControlScore + 0.35 * this.profile.leanControlScore
    );
    this.profile.lastUpdatedAt = Date.now();
    saveRiderProfile(this.profile);

    return {
      profile: structuredClone(this.profile),
      weakestHazard: this.getWeakestHazard(),
      avgReactionMs:
        this.runReactionCount > 0 ? Math.round(this.runReactionSum / this.runReactionCount) : null,
    };
  }

  public getWeakestHazard(): HazardType {
    let worst: HazardType = 'truck';
    let highestScore = -1;
    for (const h of ALL_HAZARDS) {
      const s = this.profile.hazardStats[h];
      const score = s.ewmaFailRate + Math.max(0, (s.ewmaReactionMs - 300) / 1500);
      if (score > highestScore) {
        highestScore = score;
        worst = h;
      }
    }
    return worst;
  }

  public getOverallAverageReactionMs(): number {
    let sum = 0;
    let count = 0;
    for (const h of ALL_HAZARDS) {
      const s = this.profile.hazardStats[h];
      if (s.reactionSamples > 0) {
        sum += s.ewmaReactionMs;
        count += 1;
      }
    }
    if (count === 0) return 395;
    return Math.round(sum / count);
  }

  /**
   * Computes adaptive difficulty over rolling crash rate & reaction times:
   * - Struggling players (high crash rate or slow reactions) get reduced speed & hazard density
   * - Clean, fast riders progressively unlock higher density & brisker pace
   */
  public getAdaptiveStatus(elapsedSec: number, score = 0, nowMs?: number): AdaptiveStatus {
    const baseTimeRamp = elapsedSec / 80;
    const baseScoreRamp = score / 3000;
    const baseProgression = Math.min(0.88, Math.max(0.08, Math.max(baseTimeRamp, baseScoreRamp)));

    const totalRecent = this.rollingOutcomes.length;
    const failsRecent = this.rollingOutcomes.filter(Boolean).length;
    const crashRate = totalRecent >= 3 ? failsRecent / totalRecent : 0.1;

    const avgRecentReact =
      this.rollingReactions.length >= 3
        ? this.rollingReactions.reduce((a, b) => a + b, 0) / this.rollingReactions.length
        : 410;

    const laneChangesPerMin = this.getLaneChangesPerMin(nowMs);

    // Performance delta: positive if dodging cleanly & fast, negative if crashing frequently or weaving erratically
    let perfDelta = 0;
    if (totalRecent >= 3) {
      if (crashRate >= 0.35) {
        perfDelta -= 0.28;
      } else if (crashRate >= 0.22) {
        perfDelta -= 0.16;
      } else if (crashRate <= 0.08 && totalRecent >= 6) {
        perfDelta += 0.14;
      }
    }
    if (avgRecentReact > 640) {
      perfDelta -= 0.08;
    } else if (avgRecentReact < 380 && crashRate < 0.15) {
      perfDelta += 0.06;
    }
    if (laneChangesPerMin > 32 && crashRate >= 0.2) {
      perfDelta -= 0.06;
    }

    const factor = Math.min(1.0, Math.max(0.05, baseProgression + perfDelta));
    const speedMultiplier = Math.max(0.82, Math.min(1.16, 1.0 + perfDelta * 0.55));
    const densityMultiplier = Math.max(0.65, Math.min(1.25, 1.0 + perfDelta * 0.95));

    let level: 1 | 2 | 3 | 4 | 5 = 1;
    let label: DifficultyLabel = 'Relaxed';
    if (factor >= 0.82) {
      level = 5;
      label = 'Pro';
    } else if (factor >= 0.62) {
      level = 4;
      label = 'Intense';
    } else if (factor >= 0.42) {
      level = 3;
      label = 'Brisk';
    } else if (factor >= 0.22) {
      level = 2;
      label = 'Steady';
    }

    return {
      factor,
      level,
      label,
      crashRatePct: Math.round(crashRate * 100),
      laneChangesPerMin,
      speedMultiplier,
      densityMultiplier,
    };
  }

  public getDifficultyFactor(elapsedSec: number, score = 0): number {
    return this.getAdaptiveStatus(elapsedSec, score).factor;
  }

  private pickWeightedHazard(
    elapsedSec: number,
    cityWeights?: Record<HazardType, number>
  ): HazardType {
    const weights: number[] = ALL_HAZARDS.map((h) => {
      const base =
        h === 'pedestrian'
          ? 1.0
          : h === 'pothole'
            ? 0.9
            : h === 'cow'
              ? elapsedSec > 3
                ? 0.85
                : 0.35
              : h === 'auto'
                ? elapsedSec > 6
                  ? 0.95
                  : 0.25
                : h === 'ambulance'
                  ? elapsedSec > 12
                    ? 0.48
                    : 0.05
                  : elapsedSec > 9
                    ? 0.85
                    : 0.15; // truck

      const cityMul = cityWeights ? cityWeights[h] ?? 1.0 : 1.0;
      const failBias = 1 + this.profile.hazardStats[h].ewmaFailRate * 1.3;
      return base * failBias * cityMul;
    });

    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < ALL_HAZARDS.length; i++) {
      r -= weights[i];
      if (r <= 0) return ALL_HAZARDS[i];
    }
    return 'pedestrian';
  }

  private pickWeightedSide(): RoadSide {
    const weights = ALL_SIDES.map((side) => 1 + this.profile.sideFailRate[side] * 1.3);
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < ALL_SIDES.length; i++) {
      r -= weights[i];
      if (r <= 0) return ALL_SIDES[i];
    }
    return 'center';
  }

  private hasGuaranteedEscapePath(
    activeHazards: HazardEntity[],
    candidateX: number,
    candidateHalfW: number
  ): boolean {
    const wave = activeHazards.filter((h) => h.z > 0.62 && h.type !== 'pothole');
    const blocks = [
      ...wave.map((h) => ({ min: h.x - h.halfWidth, max: h.x + h.halfWidth })),
      { min: candidateX - candidateHalfW, max: candidateX + candidateHalfW },
    ];

    const requiredGap = PLAYER_HALF_WIDTH * 2 + 0.28;
    const samples = 19;
    let maxContiguousSafe = 0;
    let currentSafe = 0;
    const step = (ROAD_HALF_BOUND * 2) / (samples - 1);

    for (let i = 0; i < samples; i++) {
      const testX = -ROAD_HALF_BOUND + i * step;
      const blocked = blocks.some((b) => testX >= b.min - 0.06 && testX <= b.max + 0.06);
      if (!blocked) {
        currentSafe += step;
        maxContiguousSafe = Math.max(maxContiguousSafe, currentSafe);
      } else {
        currentSafe = 0;
      }
    }

    return maxContiguousSafe >= requiredGap;
  }

  public spawnHazardWave(
    activeHazards: HazardEntity[],
    elapsedSec: number,
    cityId?: string,
    cityWeights?: Record<HazardType, number>,
    score = 0
  ): HazardEntity[] {
    const spawned: HazardEntity[] = [];
    const status = this.getAdaptiveStatus(elapsedSec, score);
    const diff = status.factor;
    const dens = status.densityMultiplier;

    const twoChance = (0.24 + diff * 0.42 + Math.min(0.18, score / 4800)) * dens;
    const threeChance =
      score >= 1200 && dens >= 0.95 ? Math.min(0.38, ((score - 1000) / 5500) * dens) : 0;

    let count = 1;
    const roll = Math.random();
    if (roll < threeChance) {
      count = 3;
    } else if (diff > 0.24 && roll < twoChance) {
      count = 2;
    }

    for (let i = 0; i < count; i++) {
      const type = this.pickWeightedHazard(elapsedSec, cityWeights);
      const cfg = HAZARD_CONFIG[type];
      const side = this.pickWeightedSide();
      let x = LANE_CENTERS[side] + (Math.random() - 0.5) * 0.14;
      x = Math.max(-ROAD_HALF_BOUND + cfg.halfWidth, Math.min(ROAD_HALF_BOUND - cfg.halfWidth, x));

      if (!this.hasGuaranteedEscapePath([...activeHazards, ...spawned], x, cfg.halfWidth)) {
        continue;
      }

      let vx = 0;
      let targetX: number | undefined;
      let speedFactor = cfg.speedFactor;
      let visualVariant: HazardEntity['visualVariant'];

      if (type === 'pedestrian') {
        vx = (Math.random() < 0.5 ? -1 : 1) * (0.14 + Math.random() * 0.12);
      } else if (type === 'cow') {
        const startLeft = x < 0;
        vx = (startLeft ? 1 : -1) * (0.18 + Math.random() * 0.08);
        if (cityId === 'jaipur' && Math.random() < 0.55) {
          visualVariant = 'camel';
        }
      } else if (type === 'auto') {
        const lanes: RoadSide[] = ['left', 'center', 'right'];
        const otherLanes = lanes.filter((l) => l !== side);
        const dest = otherLanes[Math.floor(Math.random() * otherLanes.length)];
        targetX = LANE_CENTERS[dest];

        if (cityId === 'bengaluru' && Math.random() < 0.5) {
          visualVariant = 'shuttle';
        } else if (cityId === 'mumbai' && Math.random() < 0.65) {
          visualVariant = 'taxi';
        } else if (cityId === 'delhi' && Math.random() < 0.7) {
          visualVariant = 'erickshaw';
        } else if (cityId === 'jaipur' && Math.random() < 0.6) {
          visualVariant = 'touristvan';
          speedFactor = 0.78;
        }
      } else if (type === 'truck') {
        if (cityId === 'mumbai' && Math.random() < 0.6) {
          visualVariant = 'doubledecker';
        } else if (cityId === 'bengaluru' && Math.random() < 0.5) {
          visualVariant = 'shuttle';
        }
      }

      spawned.push({
        id: this.nextId++,
        type,
        x,
        z: 1.02 + i * 0.08,
        halfWidth: cfg.halfWidth,
        zThickness: cfg.zThickness,
        speedFactor,
        vx,
        visualVariant,
        targetX,
        cutTriggered: false,
        warned: false,
        phase: Math.random() * Math.PI * 2,
      });
    }

    return spawned;
  }
}
