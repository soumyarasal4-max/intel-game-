import React, { useEffect, useRef } from 'react';
import { soundEngine } from './audio';
import { CityConfig, getCityById } from './cities';
import { AdaptiveDirector } from './director';
import {
  BadgeId,
  CollectibleEntity,
  CollectibleType,
  FloatingPopup,
  HazardEntity,
  HazardType,
  LANE_CENTERS,
  PLAYER_HALF_WIDTH,
  Particle,
  ROAD_HALF_BOUND,
  RoadSide,
  RoadsideProp,
  RunStats,
  SPEED_LIMIT_KMH,
  xToRoadSide,
} from './entities';
import { GameplayRecorder, RecordedGameplay } from './gameplayRecorder';

export type CanvasPlayMode = 'attract' | 'playing' | 'paused' | 'replay' | 'ended';

export interface LiveHudSnapshot {
  score: number;
  distanceM: number;
  combo: number;
  cleanStreak: number;
  lives: number;
  maxLives: number;
  hasHelmet: boolean;
  shieldBubbleSec: number;
  shieldCooldownSec: number;
  boostRemainingSec: number;
  slowRemainingSec: number;
  speedKmh: number;
  speedRatio: number;
  renderFps: number;
  droppedFrames: number;
  dropRatePct: number;
  difficultyLevel: number;
  difficultyLabel: string;
  crashRatePct: number;
  laneChangesPerMin: number;
  rainIntensityLabel: 'Light' | 'Moderate' | 'Downpour';
  isNightPhase: boolean;
  truckWarningLaneX: number | null;
  ambulanceWarningLaneX: number | null;
}

interface WeatherDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
}

interface GameCanvasProps {
  city: CityConfig;
  mode: CanvasPlayMode;
  controlMode: 'pose' | 'keyboard';
  /** External continuous steering input in [-1, 1] from PoseEngine or Intel Mode */
  poseSteerRef: React.MutableRefObject<number>;
  /** External speed input (-1 = brake, 0 = coast, +1 = throttle) from UI buttons */
  throttleInputRef: React.MutableRefObject<number>;
  /** Optional body-gesture speed input (-1 = brake, 0 = coast, +1 = accel) from PoseEngine */
  poseSpeedInputRef?: React.MutableRefObject<number>;
  /** Optional left-hand / open-palm gesture shield trigger */
  poseShieldRef?: React.MutableRefObject<boolean>;
  /** Optional UI Shield button trigger */
  shieldButtonInputRef?: React.MutableRefObject<boolean>;
  /** Whether the rider is currently distracted (head turned away) */
  isDistracted: boolean;
  /** Increment to reset & start a fresh run */
  runId: number;
  director: AdaptiveDirector;
  colorBlindSafe: boolean;
  highContrast: boolean;
  audioCues: boolean;
  reducedMotion: boolean;
  recordGameplay: boolean;
  onHudUpdate: (hud: LiveHudSnapshot) => void;
  onCrashReplayStart: (crashedBy: HazardType) => void;
  onOverspeedGameOver: (stats: RunStats) => void;
  onRunEnd: (stats: RunStats) => void;
  onRecordingReady?: (recording: RecordedGameplay | null) => void;
  onDistractionCounted?: () => void;
}

interface EffectivePalette {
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
  helmet: string;
  coin: string;
  boost: string;
  danger: string;
  truckBody: string;
  autoBody: string;
  autoTop: string;
  pedestrianShirt: string;
}

function resolvePalette(city: CityConfig, colorBlindSafe: boolean): EffectivePalette {
  const cp = city.palette;
  if (colorBlindSafe) {
    return {
      ...cp,
      helmet: '#0072B2',
      coin: '#F0E442',
      boost: '#56B4E9',
      danger: '#D55E00',
      truckBody: '#D55E00',
      autoBody: '#E69F00',
      autoTop: '#0072B2',
      pedestrianShirt: '#CC79A7',
    };
  }
  return {
    ...cp,
    helmet: '#10B981',
    coin: '#FBBF24',
    boost: '#22C55E',
    danger: '#EF4444',
    truckBody: '#DC2626',
    autoBody: '#16A34A',
    autoTop: '#FACC15',
    pedestrianShirt: '#F43F5E',
  };
}

const CITY_SIGNS: Record<string, string[]> = {
  bengaluru: ['TECH', 'METRO', 'CAFE', 'CYBER', 'FILTER', 'HUB'],
  mumbai: ['SEA', 'CHAI', 'PORT', 'TAXI', 'BHEL', 'DOCK'],
  delhi: ['METRO', 'CHAAT', 'GATE', 'BOOK', 'SPICE', 'FORT'],
  jaipur: ['FORT', 'GEMS', 'PALACE', 'CHAI', 'TEXTILE', 'ARTS'],
};

const GameCanvasInner: React.FC<GameCanvasProps> = ({
  city,
  mode,
  controlMode,
  poseSteerRef,
  throttleInputRef,
  poseSpeedInputRef,
  poseShieldRef,
  shieldButtonInputRef,
  isDistracted,
  runId,
  director,
  colorBlindSafe,
  highContrast,
  audioCues,
  reducedMotion,
  recordGameplay,
  onHudUpdate,
  onCrashReplayStart,
  onOverspeedGameOver,
  onRunEnd,
  onRecordingReady,
  onDistractionCounted,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<CanvasPlayMode>(mode);
  const cityRef = useRef<CityConfig>(city);
  const controlModeRef = useRef(controlMode);
  const distractedRef = useRef(isDistracted);
  const colorBlindRef = useRef(colorBlindSafe);
  const highContrastRef = useRef(highContrast);
  const audioCuesRef = useRef(audioCues);
  const reducedMotionRef = useRef(reducedMotion);
  const recorderRef = useRef<GameplayRecorder>(new GameplayRecorder());
  const recordedRunIdRef = useRef<number | null>(null);
  const onRecordingReadyRef = useRef(onRecordingReady);

  modeRef.current = mode;
  cityRef.current = city;
  controlModeRef.current = controlMode;
  distractedRef.current = isDistracted;
  colorBlindRef.current = colorBlindSafe;
  highContrastRef.current = highContrast;
  audioCuesRef.current = audioCues;
  reducedMotionRef.current = reducedMotion;
  onRecordingReadyRef.current = onRecordingReady;

  const keysRef = useRef<{
    left: boolean;
    right: boolean;
    up: boolean;
    down: boolean;
    shield: boolean;
  }>({
    left: false,
    right: false,
    up: false,
    down: false,
    shield: false,
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = true;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') keysRef.current.up = true;
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') keysRef.current.down = true;
      if (e.key === ' ' || e.key === 'e' || e.key === 'E') keysRef.current.shield = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = false;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') keysRef.current.up = false;
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') keysRef.current.down = false;
      if (e.key === ' ' || e.key === 'e' || e.key === 'E') keysRef.current.shield = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const simRef = useRef({
    playerX: 0,
    playerVx: 0,
    playerLean: 0,
    keyboardSteer: 0,
    lives: 3,
    maxLives: 3,
    hasHelmet: false,
    shieldBubbleTimer: 0,
    shieldCooldown: 0,
    invulnTimer: 0,
    boostTimer: 0,
    slowTimer: 0,
    throttleSpeedOffset: 0,
    peakSpeedKmh: 36,
    overspeeding: false,
    hitStopTimer: 0,
    shakeIntensity: 0,
    elapsedSec: 0,
    distanceM: 0,
    score: 0,
    coins: 0,
    combo: 1,
    maxCombo: 1,
    cleanStreak: 0,
    nearMisses: 0,
    helmetsCollected: 0,
    helmetsLost: 0,
    potholesHit: 0,
    potholesAvoided: 0,
    pedestriansSaved: 0,
    cowsSaved: 0,
    ambulancesYielded: 0,
    ambulancesHit: 0,
    lastRoadSide: 'center' as RoadSide,
    totalFrames: 0,
    droppedFrames: 0,
    lastDropLogAt: 0,
    distractionEvents: 0,
    wasDistractedPrev: false,
    lastDifficultyLevel: 1,
    steerSmoothAccum: 0,
    steerSamples: 0,
    prevSteer: 0,
    roadScroll: 0,
    spawnTimer: 0.9,
    collectibleTimer: 1.4,
    nextCollectibleId: 1,
    nextPopupId: 1,
    hazards: [] as HazardEntity[],
    collectibles: [] as CollectibleEntity[],
    particles: [] as Particle[],
    popups: [] as FloatingPopup[],
    props: [] as RoadsideProp[],
    weatherDrops: [] as WeatherDrop[],
    replayTimer: 0,
    crashedBy: null as HazardType | null,
    crashEndedReported: false,
  });

  // Reset simulation on runId or city switch
  useEffect(() => {
    const s = simRef.current;
    const activeCity = getCityById(city.id);
    s.playerX = 0;
    s.playerVx = 0;
    s.playerLean = 0;
    s.keyboardSteer = 0;
    s.lives = 3;
    s.maxLives = 3;
    s.hasHelmet = false;
    s.shieldBubbleTimer = 0;
    s.shieldCooldown = 0;
    s.invulnTimer = 0;
    s.boostTimer = 0;
    s.slowTimer = 0;
    s.throttleSpeedOffset = 0;
    s.peakSpeedKmh = 36;
    s.overspeeding = false;
    s.hitStopTimer = 0;
    s.shakeIntensity = 0;
    s.elapsedSec = 0;
    s.distanceM = 0;
    s.score = 0;
    s.coins = 0;
    s.combo = 1;
    s.maxCombo = 1;
    s.cleanStreak = 0;
    s.nearMisses = 0;
    s.helmetsCollected = 0;
    s.helmetsLost = 0;
    s.potholesHit = 0;
    s.potholesAvoided = 0;
    s.pedestriansSaved = 0;
    s.cowsSaved = 0;
    s.ambulancesYielded = 0;
    s.ambulancesHit = 0;
    s.lastRoadSide = 'center';
    s.totalFrames = 0;
    s.droppedFrames = 0;
    s.lastDropLogAt = 0;
    s.distractionEvents = 0;
    s.wasDistractedPrev = false;
    s.lastDifficultyLevel = 1;
    s.steerSmoothAccum = 0;
    s.steerSamples = 0;
    s.prevSteer = 0;
    s.roadScroll = 0;
    s.spawnTimer = 0.85;
    s.collectibleTimer = 1.1;
    s.hazards = [];
    s.collectibles = [];
    s.particles = [];
    s.popups = [];
    s.replayTimer = 0;
    s.crashedBy = null;
    s.crashEndedReported = false;
    director.resetRunSession();
    recorderRef.current.abort();
    recordedRunIdRef.current = null;

    const signs = CITY_SIGNS[activeCity.id] ?? CITY_SIGNS.bengaluru;
    const shopPal =
      activeCity.id === 'jaipur'
        ? [
            ['#DB2777', '#FBCFE8'],
            ['#E11D48', '#FCE7F3'],
            ['#F59E0B', '#FEF3C7'],
          ]
        : activeCity.id === 'bengaluru'
          ? [
              ['#7C3AED', '#EDE9FE'],
              ['#4F46E5', '#E0E7FF'],
              ['#0D9488', '#CCFBF1'],
            ]
          : activeCity.id === 'mumbai'
            ? [
                ['#0284C7', '#E0F2FE'],
                ['#CA8A04', '#FEF9C3'],
                ['#DC2626', '#FEE2E2'],
              ]
            : [
                ['#0891B2', '#CFFAFE'],
                ['#D97706', '#FEF3C7'],
                ['#334155', '#E2E8F0'],
              ];

    const initialProps: RoadsideProp[] = [];
    for (let i = 0; i < 16; i++) {
      const z = 0.06 + (i / 16) * 0.94;
      const side: -1 | 1 = i % 2 === 0 ? -1 : 1;
      const roll = i % 4;
      const col = shopPal[i % shopPal.length];
      initialProps.push({
        side,
        z,
        kind: roll === 0 ? 'shop' : roll === 1 ? 'tree' : roll === 2 ? 'lamp' : 'parkedAuto',
        colorA: col[0],
        colorB: col[1],
        label: signs[i % signs.length],
      });
    }
    s.props = initialProps;

    const drops: WeatherDrop[] = [];
    const dropCount = activeCity.weather === 'monsoon' ? 120 : activeCity.weather === 'drizzle' ? 75 : 32;
    for (let i = 0; i < dropCount; i++) {
      drops.push({
        x: Math.random(),
        y: Math.random(),
        len: activeCity.weather === 'monsoon' ? 18 + Math.random() * 14 : 9 + Math.random() * 9,
        speed: activeCity.weather === 'monsoon' ? 1.45 + Math.random() * 0.6 : 0.78 + Math.random() * 0.42,
        alpha: 0.22 + Math.random() * 0.38,
      });
    }
    s.weatherDrops = drops;
  }, [runId, city.id, director]);

  // Manage local canvas MediaRecorder lifecycle across play/pause/replay/ended
  useEffect(() => {
    const rec = recorderRef.current;

    if (mode === 'playing') {
      if (recordGameplay && canvasRef.current && recordedRunIdRef.current !== runId) {
        recordedRunIdRef.current = runId;
        rec.start(canvasRef.current, 30);
      } else if (rec.isRecording()) {
        rec.resume();
      }
    } else if (mode === 'paused') {
      rec.pause();
    } else if (mode === 'ended') {
      if (rec.isRecording()) {
        void rec.stop().then((result) => {
          onRecordingReadyRef.current?.(result);
        });
      }
    } else if (mode === 'attract') {
      rec.abort();
      recordedRunIdRef.current = null;
    }
  }, [mode, recordGameplay, runId]);

  useEffect(() => {
    const rec = recorderRef.current;
    return () => {
      rec.abort();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let fpsCounterFrames = 0;
    let fpsCounterTime = lastTime;
    let currentRenderFps = 60;
    let lastHudEmit = 0;

    // Reusable gradient cache + drawList buffer to avoid per-frame GC spikes
    let cachedGradKey = '';
    let cachedSkyGrad: CanvasGradient | null = null;
    let cachedGroundGrad: CanvasGradient | null = null;
    let cachedFogGrad: CanvasGradient | null = null;
    let cachedDistractGrad: CanvasGradient | null = null;

    type DrawItem =
      | { kind: 'prop'; z: number; prop: RoadsideProp }
      | { kind: 'collectible'; z: number; col: CollectibleEntity }
      | { kind: 'hazard'; z: number; hz: HazardEntity };
    const drawList: DrawItem[] = [];

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cachedGradKey = '';
    };
    resize();
    window.addEventListener('resize', resize);

    const project = (roadX: number, z: number, w: number, h: number) => {
      const horizonY = h * 0.34;
      const bottomY = h * 0.95;
      const persp = 1 - Math.pow(Math.max(0, Math.min(1.08, z)), 0.72);
      const scale = 0.14 + persp * 0.96;
      const y = horizonY + persp * (bottomY - horizonY);
      const roadHalfAtY = w * (0.045 + persp * 0.38);
      const x = w * 0.5 + roadX * roadHalfAtY;
      return { x, y, scale, roadHalfAtY, horizonY, bottomY };
    };

    const emitParticles = (
      px: number,
      py: number,
      color: string,
      count: number,
      speed = 220
    ) => {
      const s = simRef.current;
      const cap = reducedMotionRef.current ? Math.min(4, count) : count;
      for (let i = 0; i < cap; i++) {
        const ang = Math.random() * Math.PI * 2;
        const mag = (0.35 + Math.random() * 0.8) * speed;
        s.particles.push({
          x: px,
          y: py,
          vx: Math.cos(ang) * mag,
          vy: Math.sin(ang) * mag - 45,
          size: 3 + Math.random() * 5,
          color,
          alpha: 1,
          life: 0,
          maxLife: 0.35 + Math.random() * 0.35,
        });
      }
    };

    const addPopup = (text: string, x: number, y: number, color: string) => {
      const s = simRef.current;
      s.popups.push({
        id: s.nextPopupId++,
        text,
        x,
        y,
        color,
        life: 0,
        maxLife: 0.95,
      });
    };

    const computeAttractSteer = (playerX: number, hazards: HazardEntity[]): number => {
      const candidates = [-0.64, -0.32, 0, 0.32, 0.64];
      let bestX = 0;
      let bestScore = -9999;
      for (const cx of candidates) {
        let penalty = Math.abs(cx) * 0.08;
        for (const h of hazards) {
          if (h.z < 0 || h.z > 0.72) continue;
          const dist = Math.abs(cx - h.x);
          const danger = h.halfWidth + PLAYER_HALF_WIDTH + 0.12;
          if (dist < danger) {
            penalty += (danger - dist) * (1.2 - h.z) * 18;
          }
        }
        const score = -penalty;
        if (score > bestScore) {
          bestScore = score;
          bestX = cx;
        }
      }
      return Math.max(-1, Math.min(1, (bestX - playerX) * 2.8));
    };

    const buildRunStats = (): RunStats => {
      const s = simRef.current;
      const avgDelta = s.steerSamples > 0 ? s.steerSmoothAccum / s.steerSamples : 0.03;
      const leanControlScore = Math.max(35, Math.min(99, Math.round(100 - avgDelta * 620)));
      const finalized = director.finalizeRun(leanControlScore);

      const badges: BadgeId[] = [];
      if ((s.helmetsCollected > 0 && s.helmetsLost === 0 && s.crashedBy === null) || (s.helmetsLost === 0 && s.hasHelmet)) {
        badges.push('helmet_hero');
      }
      if (s.distractionEvents === 0) {
        badges.push('eyes_up');
      }
      if (s.maxCombo >= 4 && leanControlScore >= 72) {
        badges.push('lane_discipline');
      }

      return {
        score: Math.floor(s.score),
        distanceM: Math.floor(s.distanceM),
        coins: s.coins,
        maxCombo: s.maxCombo,
        nearMisses: s.nearMisses,
        helmetsCollected: s.helmetsCollected,
        helmetsLost: s.helmetsLost,
        potholesHit: s.potholesHit,
        potholesAvoided: s.potholesAvoided,
        pedestriansSaved: s.pedestriansSaved,
        cowsSaved: s.cowsSaved,
        ambulancesYielded: s.ambulancesYielded,
        ambulancesHit: s.ambulancesHit,
        laneChangesPerMin: director.getLaneChangesPerMin(),
        distractionEvents: s.distractionEvents,
        crashedBy: s.crashedBy,
        overspeeding: s.overspeeding,
        peakSpeedKmh: s.peakSpeedKmh,
        badges,
        leanControlScore,
        avgReactionMs: finalized.avgReactionMs,
      };
    };

    const stepSimulation = (rawDt: number, now: number, w: number, h: number) => {
      const s = simRef.current;
      const m = modeRef.current;
      const activeCity = cityRef.current;
      const pal = resolvePalette(activeCity, colorBlindRef.current);

      if (m === 'paused' || m === 'ended') {
        return;
      }

      if (s.hitStopTimer > 0) {
        s.hitStopTimer = Math.max(0, s.hitStopTimer - rawDt);
        return;
      }

      let dt = rawDt;
      if (m === 'replay') {
        dt = rawDt * 0.22;
        s.replayTimer += rawDt;
        if (s.replayTimer >= 1.55 && !s.crashEndedReported) {
          s.crashEndedReported = true;
          onRunEnd(buildRunStats());
        }
      }

      const isPlaying = m === 'playing';
      const isAttract = m === 'attract';

      if (isPlaying || isAttract) {
        s.elapsedSec += dt;
        if (s.invulnTimer > 0) s.invulnTimer = Math.max(0, s.invulnTimer - dt);
        if (s.boostTimer > 0) s.boostTimer = Math.max(0, s.boostTimer - dt);
        if (s.slowTimer > 0) s.slowTimer = Math.max(0, s.slowTimer - dt);
        if (s.shieldBubbleTimer > 0) s.shieldBubbleTimer = Math.max(0, s.shieldBubbleTimer - dt);
        if (s.shieldCooldown > 0) s.shieldCooldown = Math.max(0, s.shieldCooldown - dt);
      }

      if (s.shakeIntensity > 0) {
        s.shakeIntensity = Math.max(0, s.shakeIntensity - rawDt * 28);
      }

      const rainIntensity =
        activeCity.weather === 'monsoon' || activeCity.weather === 'drizzle'
          ? 0.5 + 0.5 * Math.sin(s.elapsedSec * 0.14 - 0.7)
          : 0.25;
      const nightPhase =
        s.elapsedSec > 18
          ? Math.max(0, Math.min(1, Math.sin((s.elapsedSec - 18) * 0.085)))
          : 0;
      const isNightPhase = nightPhase > 0.35;
      const rainIntensityLabel: 'Light' | 'Moderate' | 'Downpour' =
        rainIntensity > 0.72 ? 'Downpour' : rainIntensity > 0.38 ? 'Moderate' : 'Light';

      // Animate city weather particles (faster in downpour)
      const rainSpeedMul = 0.85 + rainIntensity * 0.7;
      for (const drop of s.weatherDrops) {
        drop.y += drop.speed * rainSpeedMul * dt;
        if (activeCity.weather === 'monsoon' || activeCity.weather === 'drizzle') {
          drop.x -= drop.speed * 0.22 * rainSpeedMul * dt;
        } else if (activeCity.weather === 'fog') {
          drop.x += drop.speed * 0.14 * dt;
        }
        if (drop.y > 1.05) drop.y = -0.05;
        if (drop.x < -0.05) drop.x = 1.05;
        if (drop.x > 1.05) drop.x = -0.05;
      }

      if (isPlaying) {
        if (distractedRef.current && !s.wasDistractedPrev) {
          s.distractionEvents += 1;
          soundEngine.playDistractionAlert();
          onDistractionCounted?.();
        }
        s.wasDistractedPrev = distractedRef.current;

        // Trigger gesture/key/button Shield Bubble (10s cooldown)
        const wantShield =
          keysRef.current.shield ||
          Boolean(shieldButtonInputRef?.current) ||
          (controlModeRef.current === 'pose' && Boolean(poseShieldRef?.current));
        if (wantShield && s.shieldCooldown <= 0 && s.shieldBubbleTimer <= 0) {
          s.shieldBubbleTimer = 3.5;
          s.shieldCooldown = 10.0;
          if (shieldButtonInputRef) shieldButtonInputRef.current = false;
          soundEngine.playShieldActivate();
          const pShield = project(s.playerX, 0.04, w, h);
          emitParticles(pShield.x, pShield.y - 36, '#38BDF8', 18, 220);
          addPopup('SHIELD ON!', pShield.x, pShield.y - 72, '#38BDF8');
        }
      }

      let steerInput = 0;
      if (m === 'replay') {
        steerInput = s.playerLean * 0.85;
      } else if (isAttract) {
        steerInput = computeAttractSteer(s.playerX, s.hazards);
      } else if (controlModeRef.current === 'keyboard') {
        const target = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
        const lerpRate = 1 - Math.exp(-14 * dt);
        s.keyboardSteer += (target - s.keyboardSteer) * lerpRate;
        steerInput = s.keyboardSteer;
      } else {
        steerInput = Math.max(-1, Math.min(1, poseSteerRef.current));
      }

      if (isPlaying) {
        const delta = Math.abs(steerInput - s.prevSteer);
        s.steerSmoothAccum += delta;
        s.steerSamples += 1;
        s.prevSteer = steerInput;
      }

      const adaptive = director.getAdaptiveStatus(s.elapsedSec, s.score, now);
      const diff = adaptive.factor;
      if (isPlaying && adaptive.level !== s.lastDifficultyLevel) {
        if (audioCuesRef.current) {
          soundEngine.playAudioCue(
            adaptive.level > s.lastDifficultyLevel ? 'difficulty_up' : 'difficulty_down'
          );
        }
        s.lastDifficultyLevel = adaptive.level;
      }

      let baseScrollSpeed = (0.42 + diff * 0.34) * adaptive.speedMultiplier;
      if (s.boostTimer > 0) baseScrollSpeed = Math.min(1.06, baseScrollSpeed * 1.42);
      if (s.slowTimer > 0) baseScrollSpeed *= 0.62;

      // Player speed control via UI buttons, W/S or ArrowUp/ArrowDown, or Pose gesture
      if (isPlaying) {
        const keySpeed = (keysRef.current.up ? 1 : 0) - (keysRef.current.down ? 1 : 0);
        const btnSpeed = throttleInputRef.current;
        const gestureSpeed =
          controlModeRef.current === 'pose' ? (poseSpeedInputRef?.current ?? 0) : 0;
        const speedInput = Math.max(-1, Math.min(1, keySpeed + btnSpeed + gestureSpeed));

        if (speedInput > 0) {
          s.throttleSpeedOffset = Math.min(0.75, s.throttleSpeedOffset + 0.34 * dt);
        } else if (speedInput < 0) {
          s.throttleSpeedOffset = Math.max(-0.34, s.throttleSpeedOffset - 0.52 * dt);
        } else {
          s.throttleSpeedOffset *= Math.exp(-0.6 * dt);
        }
      } else {
        s.throttleSpeedOffset = 0;
      }

      const effectiveScrollSpeed = Math.max(0.24, baseScrollSpeed + s.throttleSpeedOffset);
      const currentSpeedKmh = Math.round(effectiveScrollSpeed * 84);
      if (isPlaying) {
        s.peakSpeedKmh = Math.max(s.peakSpeedKmh, currentSpeedKmh);
      }

      // Sudden Game Over if crossing the 100 km/h speed limit!
      if (isPlaying && currentSpeedKmh > SPEED_LIMIT_KMH && !s.overspeeding) {
        s.overspeeding = true;
        s.crashEndedReported = true;
        s.hitStopTimer = 0.08;
        if (!reducedMotionRef.current) s.shakeIntensity = 20;
        soundEngine.playCrash();
        const pProj = project(s.playerX, 0.04, w, h);
        emitParticles(pProj.x, pProj.y - 26, '#EF4444', 28, 340);
        addPopup(`${currentSpeedKmh} KM/H!`, pProj.x, pProj.y - 68, '#EF4444');
        onHudUpdate({
          score: Math.floor(s.score),
          distanceM: Math.floor(s.distanceM),
          combo: s.combo,
          cleanStreak: s.cleanStreak,
          lives: s.lives,
          maxLives: s.maxLives,
          hasHelmet: s.hasHelmet,
          shieldBubbleSec: s.shieldBubbleTimer,
          shieldCooldownSec: s.shieldCooldown,
          boostRemainingSec: s.boostTimer,
          slowRemainingSec: s.slowTimer,
          speedKmh: currentSpeedKmh,
          speedRatio: 1,
          renderFps: currentRenderFps,
          droppedFrames: s.droppedFrames,
          dropRatePct:
            s.totalFrames > 0 ? (s.droppedFrames / s.totalFrames) * 100 : 0,
          difficultyLevel: adaptive.level,
          difficultyLabel: adaptive.label,
          crashRatePct: adaptive.crashRatePct,
          laneChangesPerMin: adaptive.laneChangesPerMin,
          rainIntensityLabel,
          isNightPhase,
          truckWarningLaneX: null,
          ambulanceWarningLaneX: null,
        });
        onOverspeedGameOver(buildRunStats());
        return;
      }

      // Apply city steering grip (e.g. Mumbai monsoon wet road has slightly looser inertia!)
      const steerSpeed = 1.7 + diff * 0.25;
      const targetVx = steerInput * steerSpeed;
      const gripBlend =
        activeCity.steeringGrip < 0.9
          ? 1 - Math.exp(-6.5 * activeCity.steeringGrip * dt)
          : 1 - Math.exp(-18 * dt);

      if (m !== 'replay') {
        s.playerVx += (targetVx - s.playerVx) * gripBlend;
        s.playerX = Math.max(
          -ROAD_HALF_BOUND,
          Math.min(ROAD_HALF_BOUND, s.playerX + s.playerVx * dt)
        );
        s.playerLean += (steerInput - s.playerLean) * Math.min(1, dt * 15);
        if (isPlaying) {
          const nextSide = xToRoadSide(s.playerX);
          if (nextSide !== s.lastRoadSide) {
            s.lastRoadSide = nextSide;
            director.recordLaneChange(now);
          }
        }
      }

      s.roadScroll = (s.roadScroll + effectiveScrollSpeed * 4.5 * dt) % 1;

      if (isPlaying) {
        const metersDelta = effectiveScrollSpeed * 52 * dt;
        s.distanceM += metersDelta;
        const mult = s.combo * (s.boostTimer > 0 ? 2 : 1);
        s.score += metersDelta * 0.8 * mult;
      }

      for (const prop of s.props) {
        prop.z -= effectiveScrollSpeed * dt * 0.95;
        if (prop.z < -0.05) {
          prop.z += 1.05;
        }
      }

      const breathing = director.tickBreathingRoom(dt);
      s.spawnTimer -= dt;
      if ((isPlaying || isAttract) && s.spawnTimer <= 0 && !breathing) {
        const newHazards = director.spawnHazardWave(
          s.hazards,
          s.elapsedSec,
          activeCity.id,
          activeCity.hazardWeights,
          s.score
        );
        s.hazards.push(...newHazards);
        const scoreDensity = Math.min(0.45, s.score / 4800);
        const baseGap = Math.max(0.36, 1.28 - diff * 0.54 - scoreDensity * 0.34);
        // Adaptive density multiplier widens gap when player struggles, tightens when excelling
        const adaptiveGap = baseGap / adaptive.densityMultiplier;
        s.spawnTimer = Math.max(0.36, adaptiveGap) + Math.random() * 0.32;
      }

      s.collectibleTimer -= dt;
      if ((isPlaying || isAttract) && s.collectibleTimer <= 0) {
        const lanes = [LANE_CENTERS.left, LANE_CENTERS.center, LANE_CENTERS.right];
        const cx = lanes[Math.floor(Math.random() * lanes.length)] + (Math.random() - 0.5) * 0.16;
        const overlapsHazard = s.hazards.some(
          (hz) => hz.z > 0.78 && Math.abs(hz.x - cx) < hz.halfWidth + 0.18
        );
        if (!overlapsHazard) {
          let cType: CollectibleType = 'coin';
          const roll = Math.random();
          if (!s.hasHelmet && roll < 0.21) {
            cType = 'helmet';
          } else if (roll > 0.91 && s.boostTimer <= 0) {
            cType = 'boost';
          }
          s.collectibles.push({
            id: s.nextCollectibleId++,
            type: cType,
            x: cx,
            z: 1.02,
            halfWidth: 0.12,
            collected: false,
            phase: Math.random() * Math.PI * 2,
          });
        }
        s.collectibleTimer = 0.85 + Math.random() * 0.7;
      }

      const playerProj = project(s.playerX, 0.04, w, h);

      for (const col of s.collectibles) {
        col.z -= effectiveScrollSpeed * dt;
        col.phase += dt * 5;

        if (!col.collected && col.z <= 0.1 && col.z >= -0.04) {
          const hitDist = Math.abs(col.x - s.playerX);
          if (hitDist < PLAYER_HALF_WIDTH + col.halfWidth) {
            col.collected = true;
            if (isPlaying) {
              const pProj = project(col.x, 0.05, w, h);
              if (col.type === 'coin') {
                const pts = 25 * s.combo * (s.boostTimer > 0 ? 2 : 1);
                s.coins += 1;
                s.score += pts;
                soundEngine.playCoin(s.combo);
                emitParticles(pProj.x, pProj.y - 20, pal.coin, 10, 180);
                addPopup(`+${pts}`, pProj.x, pProj.y - 45, pal.coin);
              } else if (col.type === 'helmet') {
                s.hasHelmet = true;
                s.helmetsCollected += 1;
                s.score += 50;
                soundEngine.playHelmetPickup();
                emitParticles(pProj.x, pProj.y - 24, pal.helmet, 16, 230);
                addPopup('+HELMET', pProj.x, pProj.y - 52, pal.helmet);
              } else if (col.type === 'boost') {
                s.boostTimer = 3.5;
                s.score += 100;
                soundEngine.playGreenSignalBoost();
                emitParticles(pProj.x, pProj.y - 24, pal.boost, 18, 270);
                addPopup('GREEN x2', pProj.x, pProj.y - 54, pal.boost);
              }
            }
          }
        }
      }
      s.collectibles = s.collectibles.filter((c) => !c.collected && c.z > -0.15);

      for (const hz of s.hazards) {
        hz.z -= effectiveScrollSpeed * hz.speedFactor * dt;
        hz.phase += dt * 6;

        if (hz.type === 'pedestrian') {
          if (Math.random() < dt * 1.4) hz.vx = -hz.vx;
          hz.x += hz.vx * dt;
          if (hz.x < -ROAD_HALF_BOUND + 0.1 || hz.x > ROAD_HALF_BOUND - 0.1) {
            hz.vx = -hz.vx;
            hz.x = Math.max(-ROAD_HALF_BOUND + 0.1, Math.min(ROAD_HALF_BOUND - 0.1, hz.x));
          }
        } else if (hz.type === 'cow') {
          hz.x += hz.vx * dt;
          if (hz.x < -ROAD_HALF_BOUND + 0.18 || hz.x > ROAD_HALF_BOUND - 0.18) {
            hz.vx = -hz.vx;
          }
        } else if (hz.type === 'auto' && hz.targetX !== undefined) {
          if (!hz.cutTriggered && hz.z < 0.62) {
            hz.cutTriggered = true;
            if (isPlaying) soundEngine.playAutoHorn();
          }
          if (hz.cutTriggered) {
            const dx = hz.targetX - hz.x;
            hz.x += Math.sign(dx) * Math.min(Math.abs(dx), 0.92 * dt);
          }
        } else if (hz.type === 'truck' && !hz.warned && hz.z < 0.96) {
          hz.warned = true;
          if (isPlaying) {
            soundEngine.playTruckWarning();
            if (audioCuesRef.current) soundEngine.playAudioCue('truck');
          }
        } else if (hz.type === 'ambulance' && !hz.warned && hz.z < 0.98) {
          hz.warned = true;
          if (isPlaying) {
            soundEngine.playAmbulanceSiren();
            if (audioCuesRef.current) soundEngine.playAudioCue('ambulance');
          }
        } else if (hz.type === 'pothole' && !hz.warned && hz.z < 0.65) {
          hz.warned = true;
          if (isPlaying && audioCuesRef.current && Math.abs(hz.x - s.playerX) < 0.35) {
            soundEngine.playAudioCue('pothole');
          }
        }

        if (isPlaying && !hz.reactionRecorded) {
          if (hz.z <= 0.56 && hz.enteredDangerAtMs === undefined) {
            hz.enteredDangerAtMs = now;
            hz.playerXAtDanger = s.playerX;
          } else if (
            hz.enteredDangerAtMs !== undefined &&
            hz.playerXAtDanger !== undefined &&
            Math.abs(s.playerX - hz.playerXAtDanger) > 0.11
          ) {
            hz.reactionRecorded = true;
            director.recordReactionTime(hz.type, now - hz.enteredDangerAtMs);
          }
        }

        const zOverlap = hz.z <= 0.06 + hz.zThickness && hz.z >= -0.03;
        if (!hz.hitHandled && zOverlap) {
          const lateralDist = Math.abs(hz.x - s.playerX);
          const hitThreshold = PLAYER_HALF_WIDTH + hz.halfWidth * 0.85;
          if (lateralDist < hitThreshold) {
            hz.hitHandled = true;
            if (isPlaying) {
              if (hz.type === 'pothole') {
                if (s.boostTimer <= 0 && s.shieldBubbleTimer <= 0) {
                  s.slowTimer = 1.45;
                  s.potholesHit += 1;
                  s.combo = 1;
                  s.cleanStreak = 0;
                  director.recordOutcome('pothole', hz.x, true);
                  director.triggerBreathingRoom(0.8);
                  soundEngine.playPotholeSplash();
                  if (!reducedMotionRef.current) s.shakeIntensity = 7;
                  const splashCount = activeCity.weather === 'monsoon' ? 24 : 14;
                  emitParticles(playerProj.x, playerProj.y, '#60A5FA', splashCount, 240);
                  addPopup('SPLASH!', playerProj.x, playerProj.y - 50, '#38BDF8');
                }
              } else if (s.boostTimer > 0 || s.invulnTimer > 0) {
                emitParticles(playerProj.x, playerProj.y - 20, pal.boost, 10, 200);
              } else if (s.shieldBubbleTimer > 0) {
                s.shieldBubbleTimer = 0;
                s.invulnTimer = 1.35;
                s.hitStopTimer = 0.05;
                director.recordOutcome(hz.type, hz.x, true);
                director.triggerBreathingRoom(1.2);
                soundEngine.playHelmetSave();
                if (!reducedMotionRef.current) s.shakeIntensity = 10;
                emitParticles(playerProj.x, playerProj.y - 36, '#38BDF8', 22, 260);
                addPopup('SHIELD SAVED!', playerProj.x, playerProj.y - 72, '#38BDF8');
              } else if (s.hasHelmet) {
                s.hasHelmet = false;
                s.helmetsLost += 1;
                s.invulnTimer = 1.65;
                s.hitStopTimer = 0.065;
                s.combo = 1;
                s.cleanStreak = 0;
                director.recordOutcome(hz.type, hz.x, true);
                director.triggerBreathingRoom(1.4);
                soundEngine.playHelmetSave();
                if (!reducedMotionRef.current) s.shakeIntensity = 12;
                emitParticles(playerProj.x, playerProj.y - 36, pal.helmet, 24, 290);
                addPopup('SAVED!', playerProj.x, playerProj.y - 72, pal.helmet);
              } else if (s.lives > 1) {
                s.lives -= 1;
                if (hz.type === 'ambulance') s.ambulancesHit += 1;
                s.invulnTimer = 1.75;
                s.hitStopTimer = 0.07;
                s.combo = 1;
                s.cleanStreak = 0;
                director.recordOutcome(hz.type, hz.x, true);
                director.triggerBreathingRoom(1.55);
                soundEngine.playCrash();
                if (!reducedMotionRef.current) s.shakeIntensity = 14;
                emitParticles(playerProj.x, playerProj.y - 26, pal.danger, 20, 280);
                addPopup(`LIFE -1 (${s.lives} LEFT)`, playerProj.x, playerProj.y - 68, pal.danger);
              } else {
                s.lives = 0;
                if (hz.type === 'ambulance') s.ambulancesHit += 1;
                s.crashedBy = hz.type;
                s.hitStopTimer = 0.08;
                director.recordOutcome(hz.type, hz.x, true);
                soundEngine.playCrash();
                if (!reducedMotionRef.current) s.shakeIntensity = 18;
                emitParticles(playerProj.x, playerProj.y - 26, pal.danger, 26, 320);
                onCrashReplayStart(hz.type);
              }
            } else if (isAttract) {
              emitParticles(playerProj.x, playerProj.y - 18, pal.coin, 8, 160);
            }
          }
        }

        if (!hz.hitHandled && !hz.nearMissAwarded && hz.z < -0.03) {
          hz.nearMissAwarded = true;
          if (isPlaying) {
            director.recordOutcome(hz.type, hz.x, false);
            s.cleanStreak += 1;

            if (hz.type === 'pothole') s.potholesAvoided += 1;
            if (hz.type === 'pedestrian') s.pedestriansSaved += 1;
            if (hz.type === 'cow') s.cowsSaved += 1;
            if (hz.type === 'ambulance' && !hz.yieldAwarded) {
              hz.yieldAwarded = true;
              s.ambulancesYielded += 1;
              s.score += 100;
              soundEngine.playCoin(s.combo + 1);
              addPopup('GIVE WAY! +100', playerProj.x, playerProj.y - 74, '#38BDF8');
            }

            const edgeGap = Math.abs(hz.x - s.playerX) - (PLAYER_HALF_WIDTH + hz.halfWidth * 0.85);
            if (edgeGap >= 0 && edgeGap < 0.22 && hz.type !== 'pothole') {
              s.nearMisses += 1;
              s.combo = Math.min(8, s.combo + 1);
              s.maxCombo = Math.max(s.maxCombo, s.combo);
              const bonus = 50 * s.combo;
              s.score += bonus;
              soundEngine.playNearMiss(s.combo);
              emitParticles(playerProj.x, playerProj.y - 22, '#FBBF24', 10, 170);
              addPopup(`+${bonus} (${s.combo}x)`, playerProj.x, playerProj.y - 60, '#FBBF24');
            } else if (s.cleanStreak % 5 === 0) {
              s.combo = Math.min(8, s.combo + 1);
              s.maxCombo = Math.max(s.maxCombo, s.combo);
            }
          }
        }
      }
      s.hazards = s.hazards.filter((hz) => hz.z > -0.16);

      for (const p of s.particles) {
        p.life += rawDt;
        p.x += p.vx * rawDt;
        p.y += p.vy * rawDt;
        p.vy += 420 * rawDt;
        p.alpha = Math.max(0, 1 - p.life / p.maxLife);
      }
      s.particles = s.particles.filter((p) => p.life < p.maxLife);

      for (const pop of s.popups) {
        pop.life += rawDt;
        pop.y -= 48 * rawDt;
      }
      s.popups = s.popups.filter((pop) => pop.life < pop.maxLife);

      let truckWarningLaneX: number | null = null;
      let ambulanceWarningLaneX: number | null = null;
      for (const hz of s.hazards) {
        if (hz.type === 'truck' && hz.z > 0.32 && hz.z < 1.0 && truckWarningLaneX === null) {
          truckWarningLaneX = hz.x;
        }
        if (hz.type === 'ambulance' && hz.z > 0.28 && hz.z < 1.0 && ambulanceWarningLaneX === null) {
          ambulanceWarningLaneX = hz.x;
        }
      }

      if (now - lastHudEmit > 80) {
        lastHudEmit = now;
        onHudUpdate({
          score: Math.floor(s.score),
          distanceM: Math.floor(s.distanceM),
          combo: s.combo,
          cleanStreak: s.cleanStreak,
          lives: s.lives,
          maxLives: s.maxLives,
          hasHelmet: s.hasHelmet,
          shieldBubbleSec: s.shieldBubbleTimer,
          shieldCooldownSec: s.shieldCooldown,
          boostRemainingSec: s.boostTimer,
          slowRemainingSec: s.slowTimer,
          speedKmh: currentSpeedKmh,
          speedRatio: Math.min(1, Math.max(0.12, currentSpeedKmh / SPEED_LIMIT_KMH)),
          renderFps: currentRenderFps,
          droppedFrames: s.droppedFrames,
          dropRatePct:
            s.totalFrames > 0 ? (s.droppedFrames / s.totalFrames) * 100 : 0,
          difficultyLevel: adaptive.level,
          difficultyLabel: adaptive.label,
          crashRatePct: adaptive.crashRatePct,
          laneChangesPerMin: adaptive.laneChangesPerMin,
          rainIntensityLabel,
          isNightPhase,
          truckWarningLaneX,
          ambulanceWarningLaneX,
        });
      }
    };

    const drawCityLandmark = (
      activeCity: CityConfig,
      pal: EffectivePalette,
      w: number,
      horizonY: number,
      parallaxFar: number
    ) => {
      ctx.save();
      const cx = w * 0.5 + parallaxFar * 0.55;

      if (activeCity.id === 'mumbai') {
        // Shimmering Arabian Sea horizon band behind Sea-Link
        ctx.fillStyle = 'rgba(14, 165, 233, 0.25)';
        ctx.fillRect(0, horizonY - 12, w, 12);

        // Bandra-Worli Sea-Link cable-stayed pylons & fan cables
        const pylonA = cx - w * 0.2;
        const pylonB = cx + w * 0.14;
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 3.5;
        for (const px of [pylonA, pylonB]) {
          ctx.beginPath();
          ctx.moveTo(px - 10, horizonY);
          ctx.lineTo(px, horizonY - 98);
          ctx.lineTo(px + 10, horizonY);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
          ctx.lineWidth = 1.1;
          for (let c = 1; c <= 6; c++) {
            ctx.beginPath();
            ctx.moveTo(px, horizonY - 92 + c * 7);
            ctx.lineTo(px - c * 24, horizonY - 10);
            ctx.moveTo(px, horizonY - 92 + c * 7);
            ctx.lineTo(px + c * 24, horizonY - 10);
            ctx.stroke();
          }
          ctx.strokeStyle = '#94A3B8';
          ctx.lineWidth = 3.5;
        }
        ctx.fillStyle = '#475569';
        ctx.fillRect(0, horizonY - 13, w, 5);

        // Heritage Indo-Saracenic dome tower silhouette on right
        const hx = cx + w * 0.3;
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(hx - 36, horizonY - 48, 72, 48);
        ctx.beginPath();
        ctx.arc(hx, horizonY - 48, 22, Math.PI, 0);
        ctx.fill();
        ctx.fillRect(hx - 2, horizonY - 82, 4, 14);
      } else if (activeCity.id === 'delhi') {
        // Sandstone India Gate monument with stepped cornice & central arch
        const gw = 98;
        const gh = 92;
        ctx.fillStyle = '#B49A78';
        ctx.fillRect(cx - gw * 0.5, horizonY - gh, gw, gh);
        // Stepped crown & cornice
        ctx.fillStyle = '#927B5E';
        ctx.fillRect(cx - gw * 0.54, horizonY - gh - 6, gw * 1.08, 7);
        ctx.fillRect(cx - 24, horizonY - gh - 16, 48, 10);
        ctx.fillRect(cx - 10, horizonY - gh - 24, 20, 8);
        // Inner arch cutout
        ctx.fillStyle = pal.skyHorizon;
        ctx.beginPath();
        ctx.arc(cx, horizonY - 36, 22, Math.PI, 0);
        ctx.lineTo(cx + 22, horizonY);
        ctx.lineTo(cx - 22, horizonY);
        ctx.closePath();
        ctx.fill();

        // Connaught Place white colonnaded arcades flanking
        ctx.fillStyle = '#E2E8F0';
        for (const sideX of [cx - 140, cx + 80]) {
          ctx.fillRect(sideX, horizonY - 32, 60, 32);
          ctx.fillStyle = '#475569';
          for (let a = 6; a < 54; a += 14) {
            ctx.beginPath();
            ctx.arc(sideX + a + 4, horizonY - 12, 4, Math.PI, 0);
            ctx.lineTo(sideX + a + 8, horizonY);
            ctx.lineTo(sideX + a, horizonY);
            ctx.closePath();
            ctx.fill();
          }
          ctx.fillStyle = '#E2E8F0';
        }
      } else if (activeCity.id === 'jaipur') {
        // Authentic Hawa Mahal tiered pink sandstone facade with jharokha windows & chhatris
        const pw = 166;
        const ph = 94;
        const leftX = cx - pw * 0.5;
        ctx.fillStyle = '#BE4B65';
        ctx.fillRect(leftX, horizonY - ph, pw, ph);
        // White lime-plaster horizontal cornices
        ctx.fillStyle = '#FDE68A';
        for (let row = 1; row <= 4; row++) {
          ctx.fillRect(leftX - 3, horizonY - ph + row * 19, pw + 6, 2.5);
        }
        // Pyramid-tiered top & chhatri domes
        ctx.fillStyle = '#9D174D';
        ctx.fillRect(cx - 52, horizonY - ph - 14, 104, 14);
        ctx.fillRect(cx - 26, horizonY - ph - 26, 52, 12);
        for (const dx of [-58, -28, 0, 28, 58]) {
          ctx.fillStyle = '#FBCFE8';
          ctx.beginPath();
          ctx.arc(cx + dx, horizonY - ph - (Math.abs(dx) < 35 ? 14 : 0), 10, Math.PI, 0);
          ctx.fill();
        }
        // Rows of arched jharokha windows
        ctx.fillStyle = '#4C0519';
        for (let row = 0; row < 4; row++) {
          const wy = horizonY - ph + 6 + row * 19;
          for (let col = 0; col < 7; col++) {
            const wx = leftX + 12 + col * 22;
            ctx.beginPath();
            ctx.arc(wx + 4, wy + 5, 4, Math.PI, 0);
            ctx.lineTo(wx + 8, wy + 12);
            ctx.lineTo(wx, wy + 12);
            ctx.closePath();
            ctx.fill();
          }
        }
      } else {
        // Bengaluru: Vidhana Soudha granite dome + modern glass IT park skyscrapers
        // 1. Vidhana Soudha inspired classical granite building on left
        const vx = cx - 125;
        ctx.fillStyle = '#94A3B8';
        ctx.fillRect(vx - 54, horizonY - 46, 108, 46);
        ctx.fillStyle = '#CBD5E1';
        ctx.fillRect(vx - 58, horizonY - 50, 116, 5);
        ctx.beginPath();
        ctx.arc(vx, horizonY - 50, 18, Math.PI, 0);
        ctx.fill();
        ctx.fillRect(vx - 2, horizonY - 76, 4, 10);
        ctx.fillStyle = '#475569';
        for (let col = -42; col <= 42; col += 12) {
          ctx.fillRect(vx + col - 2, horizonY - 40, 4, 34);
        }

        // 2. Glass tech-park towers with reflective curtain-wall grid
        const towers = [
          { x: cx - 32, w: 38, h: 118, glass: '#0EA5E9' },
          { x: cx + 14, w: 46, h: 136, glass: '#38BDF8' },
          { x: cx + 68, w: 34, h: 92, glass: '#0284C7' },
        ];
        for (const t of towers) {
          ctx.fillStyle = '#1E293B';
          ctx.fillRect(t.x, horizonY - t.h, t.w, t.h);
          ctx.fillStyle = t.glass;
          ctx.globalAlpha = 0.42;
          ctx.fillRect(t.x + 3, horizonY - t.h + 4, t.w - 6, t.h - 8);
          ctx.globalAlpha = 1;
          // Architectural mullions
          ctx.fillStyle = '#334155';
          for (let wy = horizonY - t.h + 12; wy < horizonY - 8; wy += 12) {
            ctx.fillRect(t.x + 2, wy, t.w - 4, 2);
          }
          // Rooftop spire
          ctx.fillStyle = '#94A3B8';
          ctx.fillRect(t.x + t.w * 0.5 - 1.5, horizonY - t.h - 14, 3, 14);
        }
      }
      ctx.restore();
    };

    const drawScene = (w: number, h: number, now: number) => {
      const s = simRef.current;
      const m = modeRef.current;
      const activeCity = cityRef.current;
      const pal = resolvePalette(activeCity, colorBlindRef.current);

      const horizonY = h * 0.34;
      const gradKey = `${activeCity.id}-${w}-${h}-${colorBlindRef.current ? 1 : 0}`;
      if (gradKey !== cachedGradKey) {
        cachedGradKey = gradKey;
        cachedSkyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
        cachedSkyGrad.addColorStop(0, pal.skyTop);
        cachedSkyGrad.addColorStop(1, pal.skyHorizon);

        cachedGroundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
        cachedGroundGrad.addColorStop(0, pal.groundTop);
        cachedGroundGrad.addColorStop(1, pal.groundBottom);

        cachedFogGrad = ctx.createLinearGradient(0, horizonY - 10, 0, h * 0.72);
        cachedFogGrad.addColorStop(0, 'rgba(226, 232, 240, 0.92)');
        cachedFogGrad.addColorStop(0.42, 'rgba(203, 213, 225, 0.55)');
        cachedFogGrad.addColorStop(1, 'rgba(203, 213, 225, 0)');

        cachedDistractGrad = ctx.createRadialGradient(
          w * 0.5,
          h * 0.5,
          w * 0.16,
          w * 0.5,
          h * 0.5,
          w * 0.62
        );
        cachedDistractGrad.addColorStop(0, 'rgba(15, 23, 42, 0)');
        cachedDistractGrad.addColorStop(1, 'rgba(239, 68, 68, 0.55)');
      }

      ctx.save();

      // Subtle speed zoom + 1.5s replay zoom + camera shake
      const speedZoom =
        !reducedMotionRef.current && m === 'playing'
          ? 1 + Math.min(0.035, (s.elapsedSec / 60) * 0.025 + (s.boostTimer > 0 ? 0.02 : 0))
          : 1;

      if (m === 'replay') {
        const zoom = reducedMotionRef.current ? 1.03 : 1 + Math.min(0.16, s.replayTimer * 0.12);
        const focusX = w * 0.5 + s.playerX * w * 0.18;
        const focusY = h * 0.78;
        ctx.translate(focusX, focusY);
        ctx.scale(zoom, zoom);
        ctx.translate(-focusX, -focusY);
      } else if (speedZoom > 1) {
        ctx.translate(w * 0.5, h * 0.55);
        ctx.scale(speedZoom, speedZoom);
        ctx.translate(-w * 0.5, -h * 0.55);
      }

      if (s.shakeIntensity > 0 && !reducedMotionRef.current) {
        const sx = (Math.random() - 0.5) * s.shakeIntensity;
        const sy = (Math.random() - 0.5) * s.shakeIntensity;
        ctx.translate(sx, sy);
      }

      // 1. City sky gradient (cached)
      ctx.fillStyle = cachedSkyGrad!;
      ctx.fillRect(0, 0, w, horizonY + 4);

      if (activeCity.id !== 'mumbai') {
        ctx.fillStyle =
          activeCity.id === 'jaipur'
            ? 'rgba(251, 146, 60, 0.85)'
            : activeCity.id === 'delhi'
              ? 'rgba(241, 245, 249, 0.45)'
              : 'rgba(254, 249, 195, 0.78)';
        ctx.beginPath();
        ctx.arc(w * 0.78, horizonY * 0.48, Math.min(w, h) * 0.055, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Parallax Skyline Layer 1 (Far realistic towers & heritage silhouettes)
      const parallaxFar = -s.playerX * 14;
      const farWidths = [68, 52, 86, 48, 76, 60, 92, 54];
      let bx = -100 + parallaxFar;
      let idx = 0;
      while (bx < w + 100) {
        const bw = farWidths[idx % farWidths.length];
        const bh = 36 + ((idx * 41) % 68);
        ctx.fillStyle = pal.skylineFar;
        ctx.fillRect(bx, horizonY - bh, bw - 3, bh + 2);
        // Subtle window bands for realistic depth
        ctx.fillStyle =
          activeCity.id === 'jaipur'
            ? 'rgba(253, 224, 71, 0.22)'
            : 'rgba(186, 230, 253, 0.2)';
        for (let wy = horizonY - bh + 8; wy < horizonY - 8; wy += 11) {
          ctx.fillRect(bx + 6, wy, bw - 15, 4);
        }
        bx += bw;
        idx++;
      }

      drawCityLandmark(activeCity, pal, w, horizonY, parallaxFar);

      // Parallax Skyline Layer 2 (Near urban blocks with rooftop details)
      const parallaxNear = -s.playerX * 28;
      const nearWidths = [55, 42, 74, 38, 66, 52, 84, 46];
      bx = -120 + parallaxNear;
      idx = 0;
      while (bx < w + 120) {
        const bw = nearWidths[idx % nearWidths.length];
        const bh = 22 + ((idx * 31) % 48);
        ctx.fillStyle = pal.skylineNear;
        ctx.fillRect(bx, horizonY - bh, bw - 3, bh + 2);
        if (activeCity.id === 'jaipur') {
          // Terracotta roofline domes on near Jaipur skyline
          ctx.fillStyle = '#9D174D';
          ctx.fillRect(bx, horizonY - bh - 4, bw - 3, 4);
          ctx.beginPath();
          ctx.arc(bx + (bw - 3) * 0.5, horizonY - bh - 4, 8, Math.PI, 0);
          ctx.fill();
        } else if (idx % 3 === 0) {
          // Realistic rooftop water tank / AC penthouse
          ctx.fillStyle = '#475569';
          ctx.fillRect(bx + 8, horizonY - bh - 7, 14, 7);
        }
        bx += bw;
        idx++;
      }

      // 3. Roadside ground plane (cached gradient)
      ctx.fillStyle = cachedGroundGrad!;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // 4. Perspective 3-lane asphalt road
      const topHalfW = w * 0.045;
      const botHalfW = w * 0.425;

      ctx.fillStyle = pal.road;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - topHalfW, horizonY);
      ctx.lineTo(w * 0.5 + topHalfW, horizonY);
      ctx.lineTo(w * 0.5 + botHalfW, h);
      ctx.lineTo(w * 0.5 - botHalfW, h);
      ctx.closePath();
      ctx.fill();

      // Painted roadside kerbs & lane dashes
      const segments = 18;
      for (let i = 0; i < segments; i++) {
        const z1 = (i + s.roadScroll) / segments;
        const z0 = Math.max(0, (i - 1 + s.roadScroll) / segments);
        const p0 = project(1, z0, w, h);
        const p1 = project(1, z1, w, h);
        const kerbColor = i % 2 === 0 ? pal.kerbA : pal.kerbB;

        const kw0 = Math.max(2, p0.scale * 14);
        const kw1 = Math.max(2, p1.scale * 14);

        ctx.fillStyle = kerbColor;
        ctx.beginPath();
        ctx.moveTo(w * 0.5 - p0.roadHalfAtY - kw0, p0.y);
        ctx.lineTo(w * 0.5 - p0.roadHalfAtY, p0.y);
        ctx.lineTo(w * 0.5 - p1.roadHalfAtY, p1.y);
        ctx.lineTo(w * 0.5 - p1.roadHalfAtY - kw1, p1.y);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(w * 0.5 + p0.roadHalfAtY, p0.y);
        ctx.lineTo(w * 0.5 + p0.roadHalfAtY + kw0, p0.y);
        ctx.lineTo(w * 0.5 + p1.roadHalfAtY + kw1, p1.y);
        ctx.lineTo(w * 0.5 + p1.roadHalfAtY, p1.y);
        ctx.closePath();
        ctx.fill();

        if (i % 2 === 0) {
          ctx.fillStyle = pal.laneDash;
          for (const divX of [-0.33, 0.33]) {
            const d0 = project(divX, z0, w, h);
            const d1 = project(divX, z1, w, h);
            const lw0 = Math.max(1.5, d0.scale * 5);
            const lw1 = Math.max(1.5, d1.scale * 5);
            ctx.beginPath();
            ctx.moveTo(d0.x - lw0 * 0.5, d0.y);
            ctx.lineTo(d0.x + lw0 * 0.5, d0.y);
            ctx.lineTo(d1.x + lw1 * 0.5, d1.y);
            ctx.lineTo(d1.x - lw1 * 0.5, d1.y);
            ctx.closePath();
            ctx.fill();
          }
        }
      }

      // Bengaluru: realistic concrete Namma Metro viaduct strictly along far-left roadside
      if (activeCity.id === 'bengaluru') {
        const vFar = project(-1.82, 0.98, w, h);
        const vNear = project(-1.82, 0.04, w, h);
        // Continuous concrete box-girder viaduct along left sidewalk
        ctx.fillStyle = '#94A3B8';
        ctx.beginPath();
        ctx.moveTo(vFar.x - 10 * vFar.scale, vFar.y - 120 * vFar.scale);
        ctx.lineTo(vFar.x + 28 * vFar.scale, vFar.y - 120 * vFar.scale);
        ctx.lineTo(vNear.x + 28 * vNear.scale, vNear.y - 120 * vNear.scale);
        ctx.lineTo(vNear.x - 10 * vNear.scale, vNear.y - 120 * vNear.scale);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#64748B';
        ctx.beginPath();
        ctx.moveTo(vFar.x - 10 * vFar.scale, vFar.y - 105 * vFar.scale);
        ctx.lineTo(vFar.x + 28 * vFar.scale, vFar.y - 105 * vFar.scale);
        ctx.lineTo(vNear.x + 28 * vNear.scale, vNear.y - 105 * vNear.scale);
        ctx.lineTo(vNear.x - 10 * vNear.scale, vNear.y - 105 * vNear.scale);
        ctx.closePath();
        ctx.fill();

        // Concrete cylindrical T-piers along far-left sidewalk
        for (let i = 0; i < 4; i++) {
          const mz = (i * 0.25 + (1 - s.roadScroll * 0.25)) % 1;
          if (mz < 0.06 || mz > 0.96) continue;
          const mp = project(-1.74, mz, w, h);
          const sc = mp.scale;
          ctx.fillStyle = '#64748B';
          ctx.fillRect(mp.x - 7 * sc, mp.y - 108 * sc, 14 * sc, 108 * sc);
          ctx.fillStyle = '#475569';
          ctx.fillRect(mp.x - 18 * sc, mp.y - 114 * sc, 36 * sc, 8 * sc);
        }
      }

      // 5. Depth-sorted roadside props, collectibles, and hazards (reusing buffer)
      drawList.length = 0;
      for (let i = 0; i < s.props.length; i++) {
        const prop = s.props[i];
        drawList.push({ kind: 'prop', z: prop.z, prop });
      }
      for (let i = 0; i < s.collectibles.length; i++) {
        const col = s.collectibles[i];
        drawList.push({ kind: 'collectible', z: col.z, col });
      }
      for (let i = 0; i < s.hazards.length; i++) {
        const hz = s.hazards[i];
        drawList.push({ kind: 'hazard', z: hz.z, hz });
      }
      drawList.sort((a, b) => b.z - a.z);

      for (const item of drawList) {
        if (item.z < -0.08 || item.z > 1.05) continue;
        // Delhi fog visibility occlusion for distant objects
        if (activeCity.visibilityDepth < 0.8 && item.z > activeCity.visibilityDepth + 0.18) {
          continue;
        }

        if (item.kind === 'prop') {
          const { prop } = item;
          const p = project(prop.side * 1.32, prop.z, w, h);
          const sc = p.scale;
          if (prop.kind === 'shop') {
            const sw = 88 * sc;
            const sh = 86 * sc;
            const sx = prop.side < 0 ? p.x - sw : p.x;

            if (activeCity.id === 'jaipur') {
              // Realistic Jaipur Pink Sandstone Haveli with ancient jharokha arched windows
              ctx.fillStyle = '#E16E82';
              ctx.fillRect(sx, p.y - sh, sw, sh);
              // White sandstone cornice & carved brackets
              ctx.fillStyle = '#FDE68A';
              ctx.fillRect(sx - 3 * sc, p.y - sh, sw + 6 * sc, 6 * sc);
              ctx.fillRect(sx - 2 * sc, p.y - sh * 0.54, sw + 4 * sc, 4 * sc);
              // Rooftop chhatri dome
              ctx.fillStyle = '#BE4B65';
              ctx.beginPath();
              ctx.arc(sx + sw * 0.5, p.y - sh - 2 * sc, 15 * sc, Math.PI, 0);
              ctx.fill();
              // Upper ancient cusped jharokha windows (2 arched bays)
              ctx.fillStyle = '#4C0519';
              for (const wxOff of [0.24, 0.62]) {
                const wx = sx + sw * wxOff;
                const wy = p.y - sh * 0.84;
                ctx.beginPath();
                ctx.arc(wx + 6 * sc, wy + 7 * sc, 6 * sc, Math.PI, 0);
                ctx.lineTo(wx + 12 * sc, wy + 22 * sc);
                ctx.lineTo(wx, wy + 22 * sc);
                ctx.closePath();
                ctx.fill();
                // Carved lattice border
                ctx.strokeStyle = '#FEF3C7';
                ctx.lineWidth = Math.max(1, 1.4 * sc);
                ctx.stroke();
              }
              // Ground-floor arched storefront
              ctx.fillStyle = '#3B0718';
              ctx.beginPath();
              ctx.arc(sx + sw * 0.5, p.y - sh * 0.34, 15 * sc, Math.PI, 0);
              ctx.lineTo(sx + sw * 0.5 + 15 * sc, p.y);
              ctx.lineTo(sx + sw * 0.5 - 15 * sc, p.y);
              ctx.closePath();
              ctx.fill();
            } else if (activeCity.id === 'bengaluru') {
              // Modern Bengaluru glass & concrete tech/cafe building
              ctx.fillStyle = '#334155';
              ctx.fillRect(sx, p.y - sh * 1.15, sw, sh * 1.15);
              // Glass upper facade with horizontal louvers
              ctx.fillStyle = '#38BDF8';
              ctx.globalAlpha = 0.45;
              ctx.fillRect(sx + 6 * sc, p.y - sh * 1.06, sw - 12 * sc, sh * 0.52);
              ctx.globalAlpha = 1;
              ctx.fillStyle = '#1E293B';
              ctx.fillRect(sx + 4 * sc, p.y - sh * 0.82, sw - 8 * sc, 3 * sc);
              // Ground storefront awning + warm interior
              ctx.fillStyle = prop.colorA;
              ctx.fillRect(sx - 2 * sc, p.y - sh * 0.5, sw + 4 * sc, 11 * sc);
              if (sc > 0.35 && prop.label) {
                ctx.fillStyle = '#FFFFFF';
                ctx.font = `700 ${Math.max(8, Math.round(9 * sc))}px Outfit, sans-serif`;
                ctx.textAlign = 'center';
                ctx.fillText(prop.label, sx + sw * 0.5, p.y - sh * 0.5 + 8.5 * sc);
              }
              ctx.fillStyle = '#FDE68A';
              ctx.globalAlpha = 0.65;
              ctx.fillRect(sx + sw * 0.2, p.y - sh * 0.36, sw * 0.6, sh * 0.36);
              ctx.globalAlpha = 1;
            } else if (activeCity.id === 'delhi') {
              // Delhi colonnaded plaster shopfront with arched bays
              ctx.fillStyle = '#E2E8F0';
              ctx.fillRect(sx, p.y - sh, sw, sh);
              ctx.fillStyle = '#64748B';
              ctx.fillRect(sx - 2 * sc, p.y - sh, sw + 4 * sc, 8 * sc);
              ctx.fillStyle = '#1E293B';
              for (const ox of [0.28, 0.72]) {
                ctx.beginPath();
                ctx.arc(sx + sw * ox, p.y - sh * 0.44, 11 * sc, Math.PI, 0);
                ctx.lineTo(sx + sw * ox + 11 * sc, p.y);
                ctx.lineTo(sx + sw * ox - 11 * sc, p.y);
                ctx.closePath();
                ctx.fill();
              }
            } else {
              // Mumbai heritage Art Deco multi-story building with louvered shutters
              ctx.fillStyle = '#CBD5E1';
              ctx.fillRect(sx, p.y - sh * 1.1, sw, sh * 1.1);
              ctx.fillStyle = '#475569';
              ctx.fillRect(sx + 10 * sc, p.y - sh * 0.96, 16 * sc, 20 * sc);
              ctx.fillRect(sx + sw - 26 * sc, p.y - sh * 0.96, 16 * sc, 20 * sc);
              ctx.fillStyle = prop.colorA;
              ctx.fillRect(sx - 3 * sc, p.y - sh * 0.52, sw + 6 * sc, 13 * sc);
              if (sc > 0.35 && prop.label) {
                ctx.fillStyle = '#FFFFFF';
                ctx.font = `700 ${Math.max(8, Math.round(9 * sc))}px Outfit, sans-serif`;
                ctx.textAlign = 'center';
                ctx.fillText(prop.label, sx + sw * 0.5, p.y - sh * 0.52 + 9.5 * sc);
              }
              ctx.fillStyle = '#0F172A';
              ctx.fillRect(sx + sw * 0.22, p.y - sh * 0.36, sw * 0.56, sh * 0.36);
            }
          } else if (prop.kind === 'tree') {
            ctx.fillStyle = '#5C3A21';
            ctx.fillRect(p.x - 4.5 * sc, p.y - 38 * sc, 9 * sc, 38 * sc);
            ctx.fillStyle = '#14532D';
            ctx.beginPath();
            ctx.arc(p.x, p.y - 48 * sc, 25 * sc, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#16A34A';
            ctx.beginPath();
            ctx.arc(p.x - 5 * sc, p.y - 54 * sc, 16 * sc, 0, Math.PI * 2);
            ctx.fill();
          } else if (prop.kind === 'lamp') {
            ctx.fillStyle = '#475569';
            ctx.fillRect(p.x - 2.5 * sc, p.y - 72 * sc, 5 * sc, 72 * sc);
            ctx.fillStyle = activeCity.headlightsOn ? '#FDE047' : '#CBD5E1';
            ctx.beginPath();
            ctx.arc(p.x - prop.side * 10 * sc, p.y - 70 * sc, 5 * sc, 0, Math.PI * 2);
            ctx.fill();
          } else {
            const aw = 42 * sc;
            const ah = 34 * sc;
            const ax = prop.side < 0 ? p.x - aw * 0.7 : p.x - aw * 0.3;
            ctx.fillStyle = activeCity.id === 'mumbai' ? '#090D16' : '#16A34A';
            ctx.fillRect(ax, p.y - ah * 0.6, aw, ah * 0.55);
            ctx.fillStyle = '#FACC15';
            ctx.fillRect(ax + 3 * sc, p.y - ah, aw - 6 * sc, ah * 0.45);
          }
        } else if (item.kind === 'collectible') {
          const { col } = item;
          const p = project(col.x, col.z, w, h);
          const sc = p.scale;
          const bob = Math.sin(col.phase) * 5 * sc;
          const cy = p.y - 24 * sc + bob;

          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, 14 * sc, 5 * sc, 0, 0, Math.PI * 2);
          ctx.fill();

          if (col.type === 'coin') {
            ctx.fillStyle = pal.coin;
            ctx.beginPath();
            ctx.arc(p.x, cy, 15 * sc, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = Math.max(1.5, 2.5 * sc);
            ctx.stroke();
            ctx.fillStyle = '#0F172A';
            ctx.font = `800 ${Math.max(8, Math.round(13 * sc))}px Outfit, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('★', p.x, cy + 1 * sc);
          } else if (col.type === 'helmet') {
            ctx.strokeStyle = pal.helmet;
            ctx.lineWidth = Math.max(2, 3 * sc);
            ctx.beginPath();
            ctx.arc(p.x, cy, 22 * sc, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = pal.helmet;
            ctx.beginPath();
            ctx.arc(p.x, cy + 2 * sc, 15 * sc, Math.PI, 0);
            ctx.lineTo(p.x + 17 * sc, cy + 7 * sc);
            ctx.lineTo(p.x - 15 * sc, cy + 7 * sc);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#E0F2FE';
            ctx.fillRect(p.x + 2 * sc, cy - 5 * sc, 11 * sc, 6 * sc);
          } else {
            ctx.fillStyle = '#0F172A';
            ctx.fillRect(p.x - 12 * sc, cy - 20 * sc, 24 * sc, 38 * sc);
            ctx.fillStyle = pal.boost;
            ctx.beginPath();
            ctx.arc(p.x, cy + 5 * sc, 8 * sc, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          const { hz } = item;
          const p = project(hz.x, hz.z, w, h);
          const sc = p.scale;

          if (hz.type === 'pothole') {
            const pw = (activeCity.weather === 'monsoon' ? 62 : 54) * sc;
            const ph = 18 * sc;
            ctx.fillStyle = '#020617';
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, pw, ph, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#0EA5E9';
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, pw * 0.72, ph * 0.65, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = colorBlindRef.current ? '#F0E442' : '#38BDF8';
            ctx.lineWidth = Math.max(1.5, 2 * sc);
            ctx.stroke();
          } else if (hz.type === 'pedestrian') {
            const walkBob = Math.abs(Math.sin(hz.phase)) * 4 * sc;
            ctx.fillStyle = 'rgba(0,0,0,0.35)';
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, 16 * sc, 5 * sc, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#1E3A8A';
            ctx.fillRect(p.x - 8 * sc, p.y - 26 * sc, 6 * sc, 26 * sc);
            ctx.fillRect(p.x + 2 * sc, p.y - 26 * sc, 6 * sc, 26 * sc);
            ctx.fillStyle = pal.pedestrianShirt;
            ctx.fillRect(p.x - 11 * sc, p.y - 54 * sc - walkBob, 22 * sc, 30 * sc);
            ctx.fillStyle = '#FDBA74';
            ctx.beginPath();
            ctx.arc(p.x, p.y - 62 * sc - walkBob, 9 * sc, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#38BDF8';
            ctx.fillRect(p.x - 6 * sc, p.y - 90 * sc - walkBob, 12 * sc, 17 * sc);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(p.x - 4 * sc, p.y - 87 * sc - walkBob, 8 * sc, 11 * sc);
          } else if (hz.type === 'cow') {
            if (hz.visualVariant === 'camel') {
              // Jaipur Camel crossing!
              const cw = 84 * sc;
              const ch = 64 * sc;
              ctx.fillStyle = 'rgba(0,0,0,0.35)';
              ctx.beginPath();
              ctx.ellipse(p.x, p.y, cw * 0.55, 8 * sc, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#D97706';
              ctx.fillRect(p.x - cw * 0.34, p.y - 30 * sc, 7 * sc, 30 * sc);
              ctx.fillRect(p.x + cw * 0.22, p.y - 30 * sc, 7 * sc, 30 * sc);
              ctx.beginPath();
              ctx.ellipse(p.x, p.y - ch * 0.58, cw * 0.42, 18 * sc, 0, 0, Math.PI * 2);
              ctx.fill();
              // Hump
              ctx.beginPath();
              ctx.arc(p.x, p.y - ch * 0.78, 16 * sc, Math.PI, 0);
              ctx.fill();
              // Long neck & head
              const dir = hz.vx >= 0 ? 1 : -1;
              ctx.fillRect(p.x + dir * cw * 0.34 - 5 * sc, p.y - ch * 0.95, 10 * sc, 36 * sc);
              ctx.beginPath();
              ctx.arc(p.x + dir * cw * 0.38, p.y - ch * 0.98, 10 * sc, 0, Math.PI * 2);
              ctx.fill();
            } else {
              const sw = 78 * sc;
              const sh = 46 * sc;
              ctx.fillStyle = 'rgba(0,0,0,0.35)';
              ctx.beginPath();
              ctx.ellipse(p.x, p.y, sw * 0.55, 8 * sc, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#E2E8F0';
              ctx.fillRect(p.x - sw * 0.36, p.y - 22 * sc, 7 * sc, 22 * sc);
              ctx.fillRect(p.x + sw * 0.24, p.y - 22 * sc, 7 * sc, 22 * sc);
              ctx.fillStyle = '#F8FAFC';
              ctx.beginPath();
              ctx.roundRect(p.x - sw * 0.45, p.y - sh - 12 * sc, sw * 0.9, sh * 0.72, 10 * sc);
              ctx.fill();
              ctx.fillStyle = '#78350F';
              ctx.beginPath();
              ctx.arc(p.x - 12 * sc, p.y - sh + 6 * sc, 10 * sc, 0, Math.PI * 2);
              ctx.arc(p.x + 14 * sc, p.y - sh + 12 * sc, 8 * sc, 0, Math.PI * 2);
              ctx.fill();
              const dir = hz.vx >= 0 ? 1 : -1;
              const hx = p.x + dir * sw * 0.42;
              const hy = p.y - sh * 0.85;
              ctx.fillStyle = '#F8FAFC';
              ctx.beginPath();
              ctx.arc(hx, hy, 12 * sc, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (hz.type === 'auto') {
            const aw = 64 * sc;
            const ah = 62 * sc;
            ctx.fillStyle = 'rgba(0,0,0,0.38)';
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, aw * 0.55, 8 * sc, 0, 0, Math.PI * 2);
            ctx.fill();

            if (hz.visualVariant === 'taxi') {
              // Mumbai Black-Yellow Kaali-Peeli Taxi
              ctx.fillStyle = '#0F172A';
              ctx.beginPath();
              ctx.roundRect(p.x - aw * 0.52, p.y - ah * 0.55, aw * 1.04, ah * 0.48, 8 * sc);
              ctx.fill();
              ctx.fillStyle = '#FACC15';
              ctx.beginPath();
              ctx.roundRect(p.x - aw * 0.4, p.y - ah * 0.92, aw * 0.8, ah * 0.42, 8 * sc);
              ctx.fill();
            } else if (hz.visualVariant === 'erickshaw') {
              // Delhi Cyan & White E-Rickshaw
              ctx.fillStyle = '#0891B2';
              ctx.beginPath();
              ctx.roundRect(p.x - aw * 0.48, p.y - ah * 0.52, aw * 0.96, ah * 0.46, 8 * sc);
              ctx.fill();
              ctx.fillStyle = '#F8FAFC';
              ctx.beginPath();
              ctx.roundRect(p.x - aw * 0.44, p.y - ah, aw * 0.88, ah * 0.5, 9 * sc);
              ctx.fill();
            } else if (hz.visualVariant === 'touristvan') {
              // Jaipur Tourist Shuttle Van
              ctx.fillStyle = '#F472B6';
              ctx.beginPath();
              ctx.roundRect(p.x - aw * 0.54, p.y - ah * 0.95, aw * 1.08, ah * 0.88, 9 * sc);
              ctx.fill();
              ctx.fillStyle = '#FDE68A';
              ctx.fillRect(p.x - aw * 0.44, p.y - ah * 0.82, aw * 0.88, ah * 0.32);
            } else if (hz.visualVariant === 'shuttle') {
              // Bengaluru Tech Shuttle
              ctx.fillStyle = '#E2E8F0';
              ctx.beginPath();
              ctx.roundRect(p.x - aw * 0.54, p.y - ah * 0.96, aw * 1.08, ah * 0.9, 8 * sc);
              ctx.fill();
              ctx.fillStyle = '#7C3AED';
              ctx.fillRect(p.x - aw * 0.54, p.y - ah * 0.45, aw * 1.08, 10 * sc);
            } else {
              // Classic Green-Yellow Auto-Rickshaw
              ctx.fillStyle = pal.autoBody;
              ctx.beginPath();
              ctx.roundRect(p.x - aw * 0.48, p.y - ah * 0.52, aw * 0.96, ah * 0.46, 8 * sc);
              ctx.fill();
              ctx.fillStyle = pal.autoTop;
              ctx.beginPath();
              ctx.roundRect(p.x - aw * 0.42, p.y - ah, aw * 0.84, ah * 0.52, 10 * sc);
              ctx.fill();
            }
            ctx.fillStyle = '#FEF08A';
            ctx.beginPath();
            ctx.arc(p.x, p.y - ah * 0.28, 6 * sc, 0, Math.PI * 2);
            ctx.fill();
          } else if (hz.type === 'truck') {
            const tw = 88 * sc;
            const th = hz.visualVariant === 'doubledecker' ? 124 * sc : 96 * sc;
            ctx.fillStyle = 'rgba(0,0,0,0.45)';
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, tw * 0.58, 10 * sc, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle =
              hz.visualVariant === 'doubledecker'
                ? '#DC2626'
                : hz.visualVariant === 'shuttle'
                  ? '#7C3AED'
                  : pal.truckBody;
            ctx.beginPath();
            ctx.roundRect(p.x - tw * 0.5, p.y - th, tw, th * 0.88, 8 * sc);
            ctx.fill();
            ctx.fillStyle = '#FACC15';
            ctx.fillRect(p.x - tw * 0.5, p.y - th * 0.36, tw, 10 * sc);
            ctx.fillStyle = '#1E293B';
            ctx.fillRect(p.x - tw * 0.38, p.y - th * 0.78, tw * 0.76, th * 0.24);
            if (hz.visualVariant === 'doubledecker') {
              ctx.fillRect(p.x - tw * 0.38, p.y - th * 0.92, tw * 0.76, th * 0.14);
            }
            ctx.fillStyle = '#FEF9C3';
            ctx.beginPath();
            ctx.arc(p.x - tw * 0.32, p.y - th * 0.2, 9 * sc, 0, Math.PI * 2);
            ctx.arc(p.x + tw * 0.32, p.y - th * 0.2, 9 * sc, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(254, 240, 138, 0.28)';
            ctx.beginPath();
            ctx.moveTo(p.x - tw * 0.32, p.y - th * 0.2);
            ctx.lineTo(p.x - tw * 0.58, p.y + 18 * sc);
            ctx.lineTo(p.x + tw * 0.58, p.y + 18 * sc);
            ctx.lineTo(p.x + tw * 0.32, p.y - th * 0.2);
            ctx.closePath();
            ctx.fill();
          } else if (hz.type === 'ambulance') {
            const aw = 82 * sc;
            const ah = 84 * sc;
            ctx.fillStyle = 'rgba(0,0,0,0.45)';
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, aw * 0.58, 9 * sc, 0, 0, Math.PI * 2);
            ctx.fill();
            // White ambulance body
            ctx.fillStyle = '#F8FAFC';
            ctx.beginPath();
            ctx.roundRect(p.x - aw * 0.5, p.y - ah * 0.9, aw, ah * 0.84, 9 * sc);
            ctx.fill();
            // Red emergency stripe & cross
            ctx.fillStyle = '#EF4444';
            ctx.fillRect(p.x - aw * 0.5, p.y - ah * 0.36, aw, 10 * sc);
            ctx.fillRect(p.x - 4 * sc, p.y - ah * 0.78, 8 * sc, 20 * sc);
            ctx.fillRect(p.x - 10 * sc, p.y - ah * 0.71, 20 * sc, 7 * sc);
            // Windshield
            ctx.fillStyle = '#1E293B';
            ctx.fillRect(p.x - aw * 0.36, p.y - ah * 0.54, aw * 0.72, ah * 0.16);
            // Flashing Red / Blue siren light bar on roof
            const sirenFlip = Math.floor(now / 120) % 2 === 0;
            ctx.fillStyle = sirenFlip ? '#EF4444' : '#3B82F6';
            ctx.fillRect(p.x - aw * 0.28, p.y - ah * 0.98, aw * 0.26, 7 * sc);
            ctx.fillStyle = sirenFlip ? '#3B82F6' : '#EF4444';
            ctx.fillRect(p.x + aw * 0.02, p.y - ah * 0.98, aw * 0.26, 7 * sc);
            // Headlights
            ctx.fillStyle = '#FEF9C3';
            ctx.beginPath();
            ctx.arc(p.x - aw * 0.3, p.y - ah * 0.18, 7 * sc, 0, Math.PI * 2);
            ctx.arc(p.x + aw * 0.3, p.y - ah * 0.18, 7 * sc, 0, Math.PI * 2);
            ctx.fill();
          }

          if (highContrastRef.current) {
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = Math.max(2, 2.5 * sc);
            ctx.strokeRect(p.x - 36 * sc, p.y - 68 * sc, 72 * sc, 66 * sc);
          }
        }
      }

      const rainIntensityNow =
        activeCity.weather === 'monsoon' || activeCity.weather === 'drizzle'
          ? 0.5 + 0.5 * Math.sin(s.elapsedSec * 0.14 - 0.7)
          : 0.25;
      const nightPhaseNow =
        s.elapsedSec > 18
          ? Math.max(0, Math.min(1, Math.sin((s.elapsedSec - 18) * 0.085)))
          : 0;

      // Delhi fog OR heavy downpour visibility mist
      if (activeCity.visibilityDepth < 0.8 && cachedFogGrad) {
        ctx.fillStyle = cachedFogGrad;
        ctx.fillRect(0, horizonY - 10, w, h * 0.72 - horizonY + 10);
      } else if (rainIntensityNow > 0.55) {
        ctx.fillStyle = `rgba(15, 23, 42, ${((rainIntensityNow - 0.55) * 0.45).toFixed(3)})`;
        ctx.fillRect(0, horizonY - 10, w, h - horizonY + 10);
      }

      // Dynamic Night Phase atmospheric darkening
      if (nightPhaseNow > 0.05) {
        ctx.fillStyle = `rgba(2, 6, 23, ${(nightPhaseNow * 0.52).toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      }

      // 6. Player Scooter + Rider + Dusk/Fog/Night Headlight Cone
      const pPos = project(s.playerX, 0.04, w, h);

      if (activeCity.headlightsOn || nightPhaseNow > 0.25) {
        const beamAlpha = Math.max(activeCity.headlightsOn ? 0.36 : 0, nightPhaseNow * 0.5);
        const beamGrad = ctx.createLinearGradient(pPos.x, pPos.y - 45, pPos.x, h * 0.42);
        beamGrad.addColorStop(0, `rgba(254, 249, 195, ${beamAlpha.toFixed(2)})`);
        beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(pPos.x - 16, pPos.y - 42);
        ctx.lineTo(pPos.x - 140 + s.playerLean * 50, h * 0.42);
        ctx.lineTo(pPos.x + 140 + s.playerLean * 50, h * 0.42);
        ctx.lineTo(pPos.x + 16, pPos.y - 42);
        ctx.closePath();
        ctx.fill();
      }

      const blinkHide = s.invulnTimer > 0 && Math.floor(s.invulnTimer * 14) % 2 === 0;
      if (!blinkHide) {
        ctx.save();
        ctx.translate(pPos.x, pPos.y);

        if (s.hasHelmet || s.boostTimer > 0 || s.shieldBubbleTimer > 0) {
          ctx.strokeStyle =
            s.shieldBubbleTimer > 0 ? '#38BDF8' : s.boostTimer > 0 ? pal.boost : pal.helmet;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.ellipse(0, -44, 48, 56, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle =
            s.shieldBubbleTimer > 0
              ? 'rgba(56, 189, 248, 0.2)'
              : s.boostTimer > 0
                ? 'rgba(34, 197, 94, 0.14)'
                : 'rgba(16, 185, 129, 0.14)';
          ctx.fill();
        }

        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.ellipse(0, 4, 26, 8, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.rotate(s.playerLean * 0.28);

        ctx.fillStyle = '#090D16';
        ctx.beginPath();
        ctx.roundRect(-9, -18, 18, 22, 6);
        ctx.fill();

        ctx.fillStyle = s.boostTimer > 0 ? '#22C55E' : '#F59E0B';
        ctx.beginPath();
        ctx.roundRect(-20, -48, 40, 34, 12);
        ctx.fill();

        ctx.fillStyle = '#EF4444';
        ctx.fillRect(-10, -34, 20, 6);

        ctx.fillStyle = '#1E293B';
        ctx.beginPath();
        ctx.roundRect(-15, -84, 30, 38, 9);
        ctx.fill();

        ctx.fillStyle = '#FACC15';
        ctx.fillRect(-13, -74, 5, 22);
        ctx.fillRect(8, -74, 5, 22);

        if (s.hasHelmet) {
          ctx.fillStyle = pal.helmet;
          ctx.beginPath();
          ctx.arc(0, -98, 15, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#E0F2FE';
          ctx.fillRect(-9, -102, 18, 6);
        } else {
          ctx.fillStyle = '#FDBA74';
          ctx.beginPath();
          ctx.arc(0, -97, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1E293B';
          ctx.beginPath();
          ctx.arc(0, -101, 12, Math.PI, 0);
          ctx.fill();
        }

        ctx.restore();
      }

      // 7. Batched Weather Particles (scaled dynamically with rain intensity) & Speed Lines
      if (!reducedMotionRef.current) {
        if (activeCity.weather === 'monsoon' || activeCity.weather === 'drizzle') {
          const activeDrops = Math.max(
            20,
            Math.floor(s.weatherDrops.length * (0.4 + 0.6 * rainIntensityNow))
          );
          ctx.strokeStyle =
            rainIntensityNow > 0.65 || activeCity.weather === 'monsoon'
              ? 'rgba(186, 230, 253, 0.62)'
              : 'rgba(224, 231, 255, 0.34)';
          ctx.lineWidth = rainIntensityNow > 0.65 ? 2.0 : 1.2;
          const slant = rainIntensityNow > 0.65 ? -7 : -3;
          ctx.beginPath();
          for (let i = 0; i < activeDrops; i++) {
            const drop = s.weatherDrops[i];
            const dx = drop.x * w;
            const dy = drop.y * h;
            ctx.moveTo(dx, dy);
            ctx.lineTo(dx + slant, dy + drop.len * (0.8 + rainIntensityNow * 0.5));
          }
          ctx.stroke();
        } else if (activeCity.weather === 'dusk') {
          ctx.fillStyle = 'rgba(253, 186, 116, 0.28)';
          ctx.beginPath();
          for (let i = 0; i < s.weatherDrops.length; i++) {
            const drop = s.weatherDrops[i];
            const dx = drop.x * w;
            const dy = drop.y * h;
            ctx.rect(dx, dy, 3, 3);
          }
          ctx.fill();
        }

        if (s.boostTimer > 0 || s.elapsedSec > 18) {
          const lineCount = s.boostTimer > 0 ? 16 : 6;
          ctx.strokeStyle =
            s.boostTimer > 0 ? 'rgba(74, 222, 128, 0.35)' : 'rgba(248, 250, 252, 0.16)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let i = 0; i < lineCount; i++) {
            const side = i % 2 === 0 ? -1 : 1;
            const lx = w * 0.5 + side * (w * 0.24 + ((i * 53) % (w * 0.25)));
            const ly = (s.roadScroll * 600 + i * 110) % h;
            ctx.moveTo(lx, ly);
            ctx.lineTo(lx + side * 14, ly + 56);
          }
          ctx.stroke();
        }
      }

      // Per-city colour grading veil
      ctx.fillStyle = pal.tintOverlay;
      ctx.fillRect(0, 0, w, h);

      // 8. Particles & Floating Popups
      for (const p of s.particles) {
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      for (const pop of s.popups) {
        const alpha = Math.max(0, 1 - pop.life / pop.maxLife);
        ctx.globalAlpha = alpha;
        ctx.font = '800 18px Outfit, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#0F172A';
        ctx.fillText(pop.text, pop.x + 1.5, pop.y + 1.5);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.globalAlpha = 1;

      // 9. Wrong-way truck & Emergency Ambulance edge warnings
      for (const hz of s.hazards) {
        if (hz.type === 'truck' && hz.z > 0.35 && hz.z < 1.0) {
          const warnProj = project(hz.x, 0.55, w, h);
          const pulse = reducedMotionRef.current ? 0.85 : 0.5 + 0.5 * Math.sin(now * 0.018);
          ctx.fillStyle = `rgba(239, 68, 68, ${0.22 * pulse})`;
          ctx.fillRect(0, 0, w, 10);
          ctx.fillStyle = '#EF4444';
          ctx.beginPath();
          ctx.roundRect(warnProj.x - 24, 72, 48, 36, 8);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '800 20px Outfit, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('!', warnProj.x, 90);
        } else if (hz.type === 'ambulance' && hz.z > 0.25 && hz.z < 1.0) {
          const warnProj = project(hz.x, 0.55, w, h);
          const sirenFlip = Math.floor(now / 150) % 2 === 0;
          ctx.fillStyle = sirenFlip ? '#EF4444' : '#2563EB';
          ctx.beginPath();
          ctx.roundRect(warnProj.x - 54, 72, 108, 28, 8);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '800 12px Outfit, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('GIVE WAY!', warnProj.x, 86);
        }
      }

      // 10. Distraction vignette (cached gradient)
      if (distractedRef.current && m === 'playing' && cachedDistractGrad) {
        ctx.fillStyle = cachedDistractGrad;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();
    };

    const loop = (now: number) => {
      const frameDeltaSec = Math.max(0.001, (now - lastTime) / 1000);
      const rawDt = Math.min(0.05, frameDeltaSec);
      lastTime = now;

      if (modeRef.current === 'playing') {
        const s = simRef.current;
        s.totalFrames += 1;
        if (frameDeltaSec > 0.025) {
          s.droppedFrames += 1;
          if (controlModeRef.current === 'pose' && now - s.lastDropLogAt > 4000) {
            s.lastDropLogAt = now;
            console.warn(
              `[Perf] Frame drop detected during pose inference (${Math.round(
                frameDeltaSec * 1000
              )} ms, drops=${s.droppedFrames}/${s.totalFrames})`
            );
          }
        }
      }

      fpsCounterFrames++;
      if (now - fpsCounterTime >= 500) {
        currentRenderFps = Math.round((fpsCounterFrames * 1000) / (now - fpsCounterTime));
        fpsCounterFrames = 0;
        fpsCounterTime = now;
      }

      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;

      stepSimulation(rawDt, now, w, h);
      drawScene(w, h, now);

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [
    director,
    onCrashReplayStart,
    onDistractionCounted,
    onHudUpdate,
    onOverspeedGameOver,
    onRunEnd,
    poseShieldRef,
    poseSpeedInputRef,
    poseSteerRef,
    shieldButtonInputRef,
    throttleInputRef,
  ]);

  return (
    <canvas
      ref={canvasRef}
      className="block h-full w-full"
      aria-label="Lean Rider city road game canvas"
    />
  );
};

export const GameCanvas = React.memo(GameCanvasInner);
