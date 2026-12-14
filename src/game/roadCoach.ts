import { HazardType, RunStats, SPEED_LIMIT_KMH } from './entities';

export interface RoadCoachReport {
  focusTag: string;
  headline: string;
  advice: string;
}

/**
 * Deterministic On-Device Road Coach.
 * Analyses run telemetry (overspeeding, distraction, ambulance yielding,
 * lane-change frequency, reaction latency, and helmet retention) completely
 * offline with zero cloud APIs.
 */
export function analyzeRunForRoadCoach(
  stats: RunStats,
  weakestHazard: HazardType
): RoadCoachReport {
  if (stats.overspeeding) {
    return {
      focusTag: 'Speed Discipline',
      headline: `Crossed ${SPEED_LIMIT_KMH} km/h ceiling (peaked at ${stats.peakSpeedKmh} km/h)`,
      advice:
        'Ease off throttle before blind bends and crowded lanes—braking early keeps stopping distance safe.',
    };
  }

  if (stats.crashedBy === 'ambulance' || stats.ambulancesHit > 0) {
    return {
      focusTag: 'Emergency Priority',
      headline: 'Late ambulance corridor clearance',
      advice:
        'On hearing the siren or seeing the GIVE WAY alert, move out of the ambulance lane right away.',
    };
  }

  if (stats.distractionEvents >= 2) {
    return {
      focusTag: 'Eyes Up',
      headline: `${stats.distractionEvents} head-away distraction alerts recorded`,
      advice:
        'Keep your gaze locked ahead on Bengaluru traffic; brief glances away shrink reaction margin.',
    };
  }

  if (stats.laneChangesPerMin >= 28) {
    return {
      focusTag: 'Smooth Lane Control',
      headline: `High lane-weaving rate (${stats.laneChangesPerMin} lane shifts/min)`,
      advice:
        'Hold a steady line and commit early instead of rapid back-and-forth swerves between lanes.',
    };
  }

  if (stats.potholesHit >= 2 && stats.potholesHit >= stats.potholesAvoided) {
    return {
      focusTag: 'Rain Surface Scanning',
      headline: `Hit ${stats.potholesHit} flooded potholes`,
      advice:
        'Look two seconds ahead of the front wheel during downpours to spot dark reflective puddles early.',
    };
  }

  if (stats.avgReactionMs !== null && stats.avgReactionMs > 560) {
    return {
      focusTag: 'Early Hazard Cueing',
      headline: `Average dodge reaction was ${stats.avgReactionMs} ms`,
      advice: `Initiate your lean earlier as ${weakestHazard} hazards enter mid-screen rather than waiting for close range.`,
    };
  }

  if (stats.helmetsCollected === 0 && stats.crashedBy !== null) {
    return {
      focusTag: 'Protection Priority',
      headline: 'No helmet pickup collected before impact',
      advice:
        'Prioritize +HELMET pickups and keep your Left-Hand Shield Bubble ready for tight traffic waves.',
    };
  }

  return {
    focusTag: 'Balanced Defensive Ride',
    headline: `Strong control (${stats.leanControlScore}/100) with ${stats.pedestriansSaved + stats.cowsSaved} hazards cleared`,
    advice:
      'Keep combining steady lane positioning, helmet protection, and early ambulance yields.',
  };
}
