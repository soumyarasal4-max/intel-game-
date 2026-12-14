import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Accessibility,
  AlertTriangle,
  Award,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Cpu,
  Eye,
  EyeOff,
  Film,
  Gauge,
  Heart,
  Keyboard,
  Map,
  Pause,
  Play,
  RotateCcw,
  Shield,
  ShieldAlert,
  Smartphone,
  Store,
  UserX,
  Volume2,
  VolumeX,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  clearStoredBenchmarks,
  loadStoredBenchmarks,
  mapRawDeviceToSlot,
  MeasuredBenchmarkEntry,
  saveMeasuredBenchmarks,
  StoredBenchmarkReport,
} from './ai/benchmarkStore';
import { getBrowserCpuSummary, getHonestGpuInfo, HonestGpuInfo } from './ai/gpuInfo';
import { IntelModeState, intelWsClient } from './ai/intelWsClient';
import { PoseTelemetry, poseEngine } from './ai/poseEngine';
import { CalibrationScreen } from './components/CalibrationScreen';
import { ControlSymbolsStrip } from './components/ControlSymbolsStrip';
import { IntelHUD } from './components/IntelHUD';
import {
  clearCityLeaderboard,
  Leaderboard,
  LeaderboardEntry,
  loadCityLeaderboard,
  saveCityScore,
} from './components/Leaderboard';
import { MapSelectScreen } from './components/MapSelectScreen';
import { PassportModal } from './components/PassportModal';
import { PcComparisonModal } from './components/PcComparisonModal';
import { ResultCard } from './components/ResultCard';
import { StoreInventoryModal } from './components/StoreInventoryModal';
import { CanvasPlayMode, GameCanvas, LiveHudSnapshot } from './game/GameCanvas';
import { soundEngine } from './game/audio';
import {
  CityId,
  getCityById,
  loadPassport,
  PassportState,
  recordCityProgress,
  resetPassport,
} from './game/cities';
import { AdaptiveDirector, clearRiderProfile, loadRiderProfile } from './game/director';
import {
  HAZARD_FAILURE_REASONS,
  HazardType,
  pickFunAdvice,
  pickSafetyFact,
  RunStats,
  SPEED_LIMIT_KMH,
} from './game/entities';
import { GameplayRecorder, RecordedGameplay } from './game/gameplayRecorder';
import {
  fetchStoreInventoryFromUrl,
  loadStoreInventory,
  saveStoreInventory,
  StoreInventoryState,
} from './services/storeInventory';

type AppScreenState =
  | 'menu'
  | 'attract'
  | 'map'
  | 'calibrating'
  | 'playing'
  | 'paused'
  | 'replay'
  | 'overspeed'
  | 'result';

const INITIAL_HUD: LiveHudSnapshot = {
  score: 0,
  distanceM: 0,
  combo: 1,
  cleanStreak: 0,
  lives: 3,
  maxLives: 3,
  hasHelmet: false,
  shieldBubbleSec: 0,
  shieldCooldownSec: 0,
  boostRemainingSec: 0,
  slowRemainingSec: 0,
  speedKmh: 36,
  speedRatio: 0.25,
  renderFps: 60,
  droppedFrames: 0,
  dropRatePct: 0,
  difficultyLevel: 1,
  difficultyLabel: 'Steady',
  crashRatePct: 0,
  laneChangesPerMin: 0,
  rainIntensityLabel: 'Moderate',
  isNightPhase: false,
  truckWarningLaneX: null,
  ambulanceWarningLaneX: null,
};

interface PlayHudProps {
  hudSubscribeRef: React.MutableRefObject<((next: LiveHudSnapshot) => void) | null>;
  online: boolean;
  muted: boolean;
  isPaused: boolean;
  recordingActive: boolean;
  showCamPreview: boolean;
  canToggleCamPreview: boolean;
  onToggleCamPreview: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onToggleIntel: () => void;
}

const PlayHud = React.memo<PlayHudProps>(
  ({
    hudSubscribeRef,
    online,
    muted,
    isPaused,
    recordingActive,
    showCamPreview,
    canToggleCamPreview,
    onToggleCamPreview,
    onToggleMute,
    onTogglePause,
    onToggleIntel,
  }) => {
    const [hud, setHud] = useState<LiveHudSnapshot>(INITIAL_HUD);

    useEffect(() => {
      hudSubscribeRef.current = setHud;
      return () => {
        hudSubscribeRef.current = null;
      };
    }, [hudSubscribeRef]);

    const shieldActive = hud.shieldBubbleSec > 0;
    const shieldReady = hud.shieldCooldownSec <= 0 && !shieldActive;

    return (
      <header className="pointer-events-none fixed top-0 left-0 right-0 z-20 flex items-start justify-between gap-4 p-4">
        {/* Left Cluster: Shield/Helmet Status, Lives, Score/Streak/Distance, Speed & Difficulty */}
        <div className="pointer-events-auto flex items-center gap-4 rounded-2xl border border-slate-700/80 bg-gradient-to-r from-slate-950/90 to-slate-900/90 px-4 py-3 shadow-2xl backdrop-blur-md">
          {/* Helmet / Shield Bubble Status Icon */}
          <div className="flex flex-col items-center gap-1">
            <div
              aria-label={
                shieldActive
                  ? 'Shield Bubble Active'
                  : hud.hasHelmet
                    ? 'Helmet Shield Active'
                    : shieldReady
                      ? 'Shield Bubble Ready'
                      : 'Shield Recharging'
              }
              className={`flex h-12 w-12 items-center justify-center rounded-xl border-2 transition-colors ${
                shieldActive
                  ? 'border-sky-400 bg-sky-500/25 text-sky-300 shadow-[0_0_20px_rgba(56,189,248,0.35)]'
                  : hud.hasHelmet
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.25)]'
                    : shieldReady
                      ? 'border-sky-500/50 bg-slate-900 text-sky-400'
                      : 'border-slate-700 bg-slate-900 text-slate-500'
              }`}
            >
              <Shield className="h-7 w-7" />
            </div>
            <span className="font-mono-num text-[10px] font-bold text-slate-300 whitespace-nowrap">
              {shieldActive
                ? `${hud.shieldBubbleSec.toFixed(1)}s`
                : hud.hasHelmet
                  ? 'HELMET'
                  : shieldReady
                    ? 'SHIELD'
                    : `${Math.ceil(hud.shieldCooldownSec)}s`}
            </span>
          </div>

          {/* Score + Combo + Streak + Distance + Hearts */}
          <div className="min-w-[180px]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <span className="font-display font-mono-num text-3xl sm:text-4xl font-extrabold leading-none text-amber-400">
                  {hud.score.toLocaleString()}
                </span>
                {hud.combo > 1 && (
                  <span className="font-display font-mono-num text-xl font-extrabold text-emerald-400">
                    {hud.combo}x
                  </span>
                )}
              </div>

              {/* Lives (3 Hearts) */}
              <div className="flex items-center gap-1" aria-label={`Lives: ${hud.lives} of ${hud.maxLives}`}>
                {Array.from({ length: hud.maxLives }).map((_, i) => (
                  <Heart
                    key={i}
                    className={`h-4 w-4 ${
                      i < hud.lives
                        ? 'fill-rose-500 text-rose-500'
                        : 'text-slate-700'
                    }`}
                    aria-hidden="true"
                  />
                ))}
              </div>
            </div>

            {/* Distance, Streak, Adaptive Level, Weather */}
            <div className="mt-1 flex items-center gap-2.5 font-mono-num text-[11px] font-bold text-slate-300">
              <span>{hud.distanceM} m</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-emerald-300">Streak {hud.cleanStreak}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-amber-300">
                Lv {hud.difficultyLevel} {hud.difficultyLabel}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-sky-300">
                {hud.isNightPhase ? 'Night' : hud.rainIntensityLabel}
              </span>
            </div>

            {/* Speed Bar + 100 km/h Speed Limit */}
            <div className="mt-1.5 flex items-center gap-2.5">
              <div className="h-2.5 w-32 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full transition-[width] duration-75 ${
                    hud.speedKmh >= 88
                      ? 'bg-red-500'
                      : hud.boostRemainingSec > 0
                        ? 'bg-emerald-400'
                        : hud.slowRemainingSec > 0
                          ? 'bg-sky-400'
                          : 'bg-amber-400'
                  }`}
                  style={{ width: `${Math.round(hud.speedRatio * 100)}%` }}
                />
              </div>
              <span
                className={`font-mono-num text-sm font-extrabold ${
                  hud.speedKmh >= 88 ? 'text-red-400' : 'text-slate-200'
                }`}
              >
                {hud.speedKmh}
                <span className="text-[11px] font-normal text-slate-400">/{SPEED_LIMIT_KMH}</span>
              </span>
              {hud.boostRemainingSec > 0 && (
                <Zap className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              )}
            </div>
          </div>
        </div>

        {/* Right Cluster: Icon Controls */}
        <div className="pointer-events-auto flex items-center gap-2">
          {recordingActive && (
            <div
              aria-label="Recording gameplay locally"
              className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border border-red-500/50 bg-red-950/85 px-3 text-xs font-extrabold tracking-wider text-red-200"
            >
              <Circle className="h-3 w-3 fill-red-500 text-red-500 shrink-0" aria-hidden="true" />
              <span>REC</span>
            </div>
          )}

          {!online && (
            <div
              aria-label="Offline mode active"
              className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-emerald-500/50 bg-emerald-950/85 text-emerald-300"
            >
              <WifiOff className="h-5 w-5" />
            </div>
          )}

          {canToggleCamPreview && (
            <button
              type="button"
              onClick={onToggleCamPreview}
              aria-label={showCamPreview ? 'Hide webcam landmark preview (V)' : 'Show webcam landmark preview (V)'}
              className={`min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap cursor-pointer ${
                showCamPreview
                  ? 'border-slate-700/80 bg-slate-950/85 text-slate-100 hover:bg-slate-800'
                  : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:bg-slate-800'
              }`}
            >
              {showCamPreview ? (
                <Eye className="h-5 w-5 shrink-0" aria-hidden="true" />
              ) : (
                <EyeOff className="h-5 w-5 shrink-0" aria-hidden="true" />
              )}
              <span>V</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-950/85 text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            {muted ? <VolumeX className="h-6 w-6" /> : <Volume2 className="h-6 w-6" />}
          </button>

          <button
            type="button"
            onClick={onTogglePause}
            aria-label={isPaused ? 'Resume game' : 'Pause game'}
            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-950/85 text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            {isPaused ? <Play className="h-6 w-6" /> : <Pause className="h-6 w-6" />}
          </button>

          <button
            type="button"
            onClick={onToggleIntel}
            aria-label="Toggle Intel Telemetry (T or F2)"
            className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-950/85 px-3.5 text-sm font-bold text-sky-400 hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <Cpu className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>T</span>
          </button>
        </div>
      </header>
    );
  }
);

export function App() {
  const director = useMemo(() => new AdaptiveDirector(loadRiderProfile()), []);

  const [screen, setScreen] = useState<AppScreenState>('menu');
  const [selectedCityId, setSelectedCityId] = useState<CityId>('bengaluru');
  const [passport, setPassport] = useState<PassportState>(() => loadPassport());
  const [showPassport, setShowPassport] = useState(false);

  const [controlMode, setControlMode] = useState<'pose' | 'keyboard'>('pose');
  const [cameraFallbackMessage, setCameraFallbackMessage] = useState<string | null>(null);
  const [seatedFriendly, setSeatedFriendly] = useState(false);
  const [distractionEnabled, setDistractionEnabled] = useState(true);
  const [largeDeadzone, setLargeDeadzone] = useState(false);
  const [poseSensitivity, setPoseSensitivity] = useState(1.0);
  const [highContrast, setHighContrast] = useState(false);
  const [audioCues, setAudioCues] = useState(true);
  const [colorBlindSafe, setColorBlindSafe] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  const [showCamPreview, setShowCamPreview] = useState(true);
  const [muted, setMuted] = useState(false);
  const [recordGameplay, setRecordGameplay] = useState(false);
  const [recordedGameplay, setRecordedGameplay] = useState<RecordedGameplay | null>(null);
  const recorderSupported = useMemo(() => GameplayRecorder.isSupported(), []);
  const [showIntelHud, setShowIntelHud] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [showInventoryModal, setShowInventoryModal] = useState(false);
  const [storeInventory, setStoreInventory] = useState<StoreInventoryState>(() =>
    loadStoreInventory()
  );

  const [runId, setRunId] = useState(1);
  const [crashedBy, setCrashedBy] = useState<HazardType | null>(null);
  const [lastStats, setLastStats] = useState<RunStats | null>(null);
  const [newlyStamped, setNewlyStamped] = useState(false);
  const [newlyUnlockedCity, setNewlyUnlockedCity] = useState<CityId | null>(null);
  const [factIndex, setFactIndex] = useState(0);
  const [adviceIndex, setAdviceIndex] = useState(0);
  const [safetyFact, setSafetyFact] = useState('');
  const [funAdvice, setFunAdvice] = useState('');
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() =>
    loadCityLeaderboard('bengaluru')
  );
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [gpuInfo, setGpuInfo] = useState<HonestGpuInfo>({
    available: false,
    vendor: 'Detecting...',
    architecture: '',
    device: '',
    description: '',
    summary: 'Detecting GPU...',
  });

  const [telemetry, setTelemetry] = useState<PoseTelemetry>(() => ({
    ready: false,
    cameraActive: false,
    cameraError: null,
    modelLoadFailed: false,
    delegate: 'GPU',
    executionMode: 'Uninitialized',
    poseDetected: false,
    poseLost: false,
    isDistracted: false,
    steerValue: 0,
    speedGesture: 'neutral',
    shieldGesture: false,
    lastLatencyMs: 0,
    avg30LatencyMs: 0,
    p50LatencyMs: 0,
    p95LatencyMs: 0,
    e2eLatencyMs: 0,
    poseFps: 0,
    benchmarkProgress: null,
    benchmarkStageLabel: null,
  }));

  const [intelState, setIntelState] = useState<IntelModeState>(() =>
    intelWsClient.getState()
  );

  const [storedReport, setStoredReport] = useState<StoredBenchmarkReport | null>(() =>
    loadStoredBenchmarks()
  );

  const [intelRenderFps, setIntelRenderFps] = useState<number>(60);
  const [intelDiffMeta, setIntelDiffMeta] = useState<{
    level: number;
    label: string;
    crashRatePct: number;
    droppedFrames: number;
    dropRatePct: number;
    laneChangesPerMin: number;
  }>({
    level: 1,
    label: 'Steady',
    crashRatePct: 0,
    droppedFrames: 0,
    dropRatePct: 0,
    laneChangesPerMin: 0,
  });

  const hudSubscribeRef = useRef<((next: LiveHudSnapshot) => void) | null>(null);
  const latestRenderFpsRef = useRef<number>(60);
  const latestDiffMetaRef = useRef<{
    level: number;
    label: string;
    crashRatePct: number;
    droppedFrames: number;
    dropRatePct: number;
    laneChangesPerMin: number;
  }>({
    level: 1,
    label: 'Steady',
    crashRatePct: 0,
    droppedFrames: 0,
    dropRatePct: 0,
    laneChangesPerMin: 0,
  });
  const showIntelHudRef = useRef<boolean>(false);
  showIntelHudRef.current = showIntelHud;
  const throttleInputRef = useRef<number>(0);
  const shieldButtonInputRef = useRef<boolean>(false);

  const handleHudUpdate = useCallback((snapshot: LiveHudSnapshot) => {
    latestRenderFpsRef.current = snapshot.renderFps;
    latestDiffMetaRef.current = {
      level: snapshot.difficultyLevel,
      label: snapshot.difficultyLabel,
      crashRatePct: snapshot.crashRatePct,
      droppedFrames: snapshot.droppedFrames,
      dropRatePct: snapshot.dropRatePct,
      laneChangesPerMin: snapshot.laneChangesPerMin,
    };
    hudSubscribeRef.current?.(snapshot);
    if (showIntelHudRef.current) {
      setIntelRenderFps(snapshot.renderFps);
      setIntelDiffMeta(latestDiffMetaRef.current);
    }
  }, []);

  const pipCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const idleTimerRef = useRef<number>(0);
  const overspeedTimerRef = useRef<number>(0);

  const activeCity = useMemo(() => getCityById(selectedCityId), [selectedCityId]);
  const usingIntelHelper = intelState.enabled && intelState.connected;
  const activeSteerRef = usingIntelHelper ? intelWsClient.steerRef : poseEngine.steerRef;

  useEffect(() => {
    const unsubPose = poseEngine.subscribe(setTelemetry);
    const unsubIntel = intelWsClient.subscribe(setIntelState);
    void getHonestGpuInfo().then(setGpuInfo);
    return () => {
      unsubPose();
      unsubIntel();
    };
  }, []);

  // Persist OpenVINO helper benchmark results when completed
  useEffect(() => {
    if (intelState.benchmarkRunning || intelState.benchmarkResults.length === 0) return;
    const machine = intelState.benchmarkMachineName || intelState.machineName || 'Intel PC';
    const cpu = intelState.cpuModel || getBrowserCpuSummary();
    const date = intelState.benchmarkDate || new Date().toISOString().slice(0, 10);
    const entries: MeasuredBenchmarkEntry[] = intelState.benchmarkResults.map((row) => ({
      slot: mapRawDeviceToSlot(row.device, true),
      runtime: 'OpenVINO',
      deviceName: row.deviceName || `${row.device} (OpenVINO)`,
      machineName: machine,
      date,
      durationSec: intelState.benchmarkDurationSec || 15,
      samples: row.samples,
      meanLatencyMs: row.meanLatencyMs,
      p50LatencyMs: row.p50LatencyMs,
      p95LatencyMs: row.p95LatencyMs,
      poseFps: row.poseFps,
      gameFps: row.gameFps,
    }));
    setStoredReport(saveMeasuredBenchmarks(machine, cpu, date, entries));
  }, [
    intelState.benchmarkRunning,
    intelState.benchmarkResults,
    intelState.benchmarkMachineName,
    intelState.machineName,
    intelState.cpuModel,
    intelState.benchmarkDate,
    intelState.benchmarkDurationSec,
  ]);

  const handleRunBenchmark = useCallback(async () => {
    if (usingIntelHelper) {
      if (intelState.benchmarkRunning) return;
      intelWsClient.runBenchmark(15, () => latestRenderFpsRef.current);
      return;
    }

    if (telemetry.benchmarkProgress !== null) return;
    if (!telemetry.cameraActive) {
      const ok = await poseEngine.startCamera();
      if (!ok) return;
    }

    const browserCpu = getBrowserCpuSummary();
    poseEngine.startBenchmark(
      browserCpu,
      gpuInfo.summary,
      () => latestRenderFpsRef.current,
      (res) => {
        const entries: MeasuredBenchmarkEntry[] = res.results.map((row) => ({
          slot: mapRawDeviceToSlot(row.device, false),
          runtime: 'Browser MediaPipe',
          deviceName: row.deviceName || row.device,
          machineName: res.machineName,
          date: res.date,
          durationSec: res.durationSecPerDevice,
          samples: row.sampleCount,
          meanLatencyMs: row.meanLatencyMs,
          p50LatencyMs: row.p50LatencyMs,
          p95LatencyMs: row.p95LatencyMs,
          poseFps: row.poseFps,
          gameFps: row.gameFps,
        }));
        setStoredReport(saveMeasuredBenchmarks(res.machineName, browserCpu, res.date, entries));
      }
    );
  }, [
    usingIntelHelper,
    intelState.benchmarkRunning,
    telemetry.benchmarkProgress,
    telemetry.cameraActive,
    gpuInfo.summary,
  ]);

  useEffect(() => {
    poseEngine.setSeatedFriendly(seatedFriendly);
  }, [seatedFriendly]);

  useEffect(() => {
    poseEngine.setDistractionEnabled(distractionEnabled);
  }, [distractionEnabled]);

  useEffect(() => {
    poseEngine.setLargeDeadzone(largeDeadzone);
  }, [largeDeadzone]);

  useEffect(() => {
    poseEngine.setSensitivity(poseSensitivity);
  }, [poseSensitivity]);

  useEffect(() => {
    poseEngine.setHighContrastPreview(highContrast);
  }, [highContrast]);

  useEffect(() => {
    soundEngine.setMuted(muted);
  }, [muted]);

  // Revoke previous gameplay recording Blob URL whenever replaced or unmounted
  useEffect(() => {
    const currentUrl = recordedGameplay?.url;
    return () => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }
    };
  }, [recordedGameplay]);

  // Per-city synthesized ambient audio during active play
  useEffect(() => {
    if (screen === 'playing' && !muted) {
      soundEngine.startAmbient(activeCity.ambientMood);
    } else {
      soundEngine.stopAmbient();
    }
  }, [screen, activeCity.ambientMood, muted]);

  useEffect(() => {
    setLeaderboard(loadCityLeaderboard(selectedCityId));
  }, [selectedCityId]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Poll connected store inventory API every 30s when configured
  useEffect(() => {
    if (storeInventory.source !== 'api' || !storeInventory.endpointUrl) return;
    const id = window.setInterval(() => {
      void fetchStoreInventoryFromUrl(storeInventory.endpointUrl)
        .then((res) => {
          const next: StoreInventoryState = {
            storeName: res.storeName,
            endpointUrl: storeInventory.endpointUrl,
            source: 'api',
            lastSyncedAt: Date.now(),
            error: null,
            items: res.items,
          };
          saveStoreInventory(next);
          setStoreInventory(next);
        })
        .catch(() => {
          // Keep last valid stock snapshot if offline temporarily
        });
    }, 30_000);
    return () => window.clearInterval(id);
  }, [storeInventory.endpointUrl, storeInventory.source]);

  // Attach PiP preview canvas during active play in browser Pose mode when visible
  useEffect(() => {
    if (
      (screen === 'playing' || screen === 'paused') &&
      controlMode === 'pose' &&
      !usingIntelHelper &&
      showCamPreview
    ) {
      poseEngine.setPreviewCanvas(pipCanvasRef.current);
    } else if (screen !== 'calibrating') {
      poseEngine.setPreviewCanvas(null);
    }
  }, [screen, controlMode, usingIntelHelper, showCamPreview]);

  // 20s Idle Timer for Booth Attract Mode
  useEffect(() => {
    if (screen !== 'menu') {
      window.clearTimeout(idleTimerRef.current);
      return;
    }
    const resetIdle = () => {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        setScreen((curr) => (curr === 'menu' ? 'attract' : curr));
      }, 20_000);
    };
    resetIdle();
    window.addEventListener('pointerdown', resetIdle);
    window.addEventListener('keydown', resetIdle);
    return () => {
      window.clearTimeout(idleTimerRef.current);
      window.removeEventListener('pointerdown', resetIdle);
      window.removeEventListener('keydown', resetIdle);
    };
  }, [screen]);

  const startCityRide = useCallback(
    (cityId: CityId) => {
      soundEngine.unlock();
      setSelectedCityId(cityId);
      setCrashedBy(null);
      setRecordedGameplay(null);
      if (controlMode === 'keyboard' || usingIntelHelper || telemetry.cameraActive) {
        setRunId((n) => n + 1);
        setScreen('playing');
      } else {
        setScreen('calibrating');
      }
    },
    [controlMode, telemetry.cameraActive, usingIntelHelper]
  );

  useEffect(() => {
    if (!cameraFallbackMessage) return;
    const id = window.setTimeout(() => setCameraFallbackMessage(null), 5500);
    return () => window.clearTimeout(id);
  }, [cameraFallbackMessage]);

  useEffect(() => {
    if (
      controlMode === 'pose' &&
      !usingIntelHelper &&
      telemetry.cameraError &&
      screen !== 'calibrating'
    ) {
      poseEngine.stopCamera();
      setControlMode('keyboard');
      setCameraFallbackMessage('Camera control unavailable, using keyboard');
    }
  }, [controlMode, usingIntelHelper, telemetry.cameraError, screen]);

  const openCityMap = useCallback(async () => {
    soundEngine.unlock();
    setScreen('map');
    if (controlMode === 'pose' && !usingIntelHelper && !telemetry.cameraActive) {
      const ok = await poseEngine.startCamera();
      if (!ok) {
        setControlMode('keyboard');
        setCameraFallbackMessage('Camera control unavailable, using keyboard');
      }
    }
  }, [controlMode, telemetry.cameraActive, usingIntelHelper]);

  const handleCalibrated = useCallback(() => {
    setCameraFallbackMessage(null);
    setRecordedGameplay(null);
    setRunId((n) => n + 1);
    setScreen('playing');
  }, []);

  const handleFallbackKeyboard = useCallback(() => {
    if (telemetry.cameraError) {
      setCameraFallbackMessage('Camera control unavailable, using keyboard');
    }
    poseEngine.stopCamera();
    setControlMode('keyboard');
    setRecordedGameplay(null);
    setRunId((n) => n + 1);
    setScreen('playing');
  }, [telemetry.cameraError]);

  const handleRestart = useCallback(() => {
    window.clearTimeout(overspeedTimerRef.current);
    soundEngine.unlock();
    setCrashedBy(null);
    setRecordedGameplay(null);
    setRunId((n) => n + 1);
    setScreen('playing');
  }, []);

  const handleNextRider = useCallback(() => {
    window.clearTimeout(overspeedTimerRef.current);
    clearRiderProfile();
    setLastStats(null);
    setCrashedBy(null);
    setRecordedGameplay(null);
    setRunId((n) => n + 1);
    setScreen('menu');
  }, []);

  // Global keyboard shortcuts: T/F2 (Intel telemetry), V (webcam preview), P (pause), R (restart)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;

      if (e.key === 'F2' || e.key === 't' || e.key === 'T') {
        e.preventDefault();
        setIntelRenderFps(latestRenderFpsRef.current);
        setIntelDiffMeta(latestDiffMetaRef.current);
        setShowIntelHud((v) => !v);
        return;
      }
      if (e.key === 'v' || e.key === 'V') {
        setShowCamPreview((v) => !v);
        return;
      }
      if (e.key === 'p' || e.key === 'P') {
        setScreen((curr) => (curr === 'playing' ? 'paused' : curr === 'paused' ? 'playing' : curr));
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        if (
          screen === 'playing' ||
          screen === 'paused' ||
          screen === 'result' ||
          screen === 'overspeed'
        ) {
          handleRestart();
        }
        return;
      }
      if (screen === 'attract' && (e.key === ' ' || e.key === 'Enter')) {
        void openCityMap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRestart, openCityMap, screen]);

  useEffect(() => {
    if (screen !== 'playing') {
      throttleInputRef.current = 0;
      shieldButtonInputRef.current = false;
    }
  }, [screen]);

  useEffect(() => {
    return () => {
      window.clearTimeout(overspeedTimerRef.current);
    };
  }, []);

  const handleCrashReplayStart = useCallback((hazard: HazardType) => {
    setCrashedBy(hazard);
    setScreen('replay');
  }, []);

  const finalizeRunData = useCallback(
    (stats: RunStats) => {
      const picked = pickSafetyFact(factIndex);
      setFactIndex(picked.index);
      setSafetyFact(picked.fact);

      const adv = pickFunAdvice(adviceIndex);
      setAdviceIndex(adv.index);
      setFunAdvice(adv.advice);

      const prog = recordCityProgress(selectedCityId, stats.distanceM);
      setPassport(prog.passport);
      setNewlyStamped(prog.newlyStamped);
      setNewlyUnlockedCity(prog.newlyUnlocked);
      setLeaderboard(loadCityLeaderboard(selectedCityId));

      setLastStats(stats);
    },
    [adviceIndex, factIndex, selectedCityId]
  );

  const handleRunEnd = useCallback(
    (stats: RunStats) => {
      finalizeRunData(stats);
      setScreen('result');
    },
    [finalizeRunData]
  );

  const handleOverspeedGameOver = useCallback(
    (stats: RunStats) => {
      finalizeRunData(stats);
      setScreen('overspeed');
      window.clearTimeout(overspeedTimerRef.current);
      overspeedTimerRef.current = window.setTimeout(() => {
        setScreen((curr) => (curr === 'overspeed' ? 'result' : curr));
      }, 1500);
    },
    [finalizeRunData]
  );

  const handleSaveInitials = useCallback(
    (initials: string) => {
      if (!lastStats) return '';
      const updated = saveCityScore(selectedCityId, {
        initials,
        score: lastStats.score,
        distanceM: lastStats.distanceM,
        controlMode,
      });
      setLeaderboard(updated);
      return updated.find((u) => u.score === lastStats.score)?.id ?? updated[0]?.id ?? '';
    },
    [controlMode, lastStats, selectedCityId]
  );

  const cameraErrorPause =
    screen === 'playing' &&
    controlMode === 'pose' &&
    !usingIntelHelper &&
    Boolean(telemetry.cameraError);

  const poseLostPause =
    screen === 'playing' &&
    controlMode === 'pose' &&
    !usingIntelHelper &&
    !cameraErrorPause &&
    telemetry.poseLost;

  const isDistractedNow = usingIntelHelper
    ? intelState.isDistracted
    : telemetry.isDistracted;

  const canvasMode: CanvasPlayMode =
    screen === 'attract' || screen === 'menu' || screen === 'map' || screen === 'calibrating'
      ? 'attract'
      : poseLostPause || cameraErrorPause
        ? 'paused'
        : screen === 'playing'
          ? 'playing'
          : screen === 'paused'
            ? 'paused'
            : screen === 'replay'
              ? 'replay'
              : 'ended';

  const weakestHazard = director.getWeakestHazard();
  const profileAvgReaction = director.getOverallAverageReactionMs();
  const storeAvailableCount = storeInventory.items.filter((i) => i.inStock).length;
  const storeTotalCount = storeInventory.items.length;
  const replayCrashReason = crashedBy ? HAZARD_FAILURE_REASONS[crashedBy] : null;
  const shieldGestureActive = usingIntelHelper
    ? intelState.shieldGesture
    : telemetry.shieldGesture;
  const speedGestureActive = usingIntelHelper
    ? intelState.speedGesture
    : telemetry.speedGesture;

  const toggleMuted = useCallback(() => setMuted((m) => !m), []);
  const togglePaused = useCallback(
    () => setScreen((s) => (s === 'playing' ? 'paused' : s === 'paused' ? 'playing' : s)),
    []
  );
  const toggleCamPreview = useCallback(() => setShowCamPreview((v) => !v), []);
  const toggleIntelHud = useCallback(() => {
    setIntelRenderFps(latestRenderFpsRef.current);
    setIntelDiffMeta(latestDiffMetaRef.current);
    setShowIntelHud((v) => !v);
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950 select-none">
      {/* Full-viewport 60 FPS Pseudo-3D Game Canvas */}
      <GameCanvas
        city={activeCity}
        mode={canvasMode}
        controlMode={controlMode}
        poseSteerRef={activeSteerRef}
        throttleInputRef={throttleInputRef}
        poseSpeedInputRef={usingIntelHelper ? intelWsClient.speedInputRef : poseEngine.speedInputRef}
        poseShieldRef={usingIntelHelper ? intelWsClient.shieldGestureRef : poseEngine.shieldGestureRef}
        shieldButtonInputRef={shieldButtonInputRef}
        isDistracted={isDistractedNow}
        runId={runId}
        director={director}
        colorBlindSafe={colorBlindSafe}
        highContrast={highContrast}
        audioCues={audioCues}
        reducedMotion={reducedMotion}
        recordGameplay={recordGameplay && recorderSupported}
        onHudUpdate={handleHudUpdate}
        onCrashReplayStart={handleCrashReplayStart}
        onOverspeedGameOver={handleOverspeedGameOver}
        onRunEnd={handleRunEnd}
        onRecordingReady={setRecordedGameplay}
      />

      {/* Minimal High-Contrast HUD (Isolated from root state to keep 60 FPS locked) */}
      {(screen === 'playing' || screen === 'paused' || screen === 'replay' || screen === 'overspeed') && (
        <PlayHud
          hudSubscribeRef={hudSubscribeRef}
          online={online}
          muted={muted}
          isPaused={screen === 'paused'}
          recordingActive={recordGameplay && recorderSupported && (screen === 'playing' || screen === 'replay')}
          showCamPreview={showCamPreview}
          canToggleCamPreview={controlMode === 'pose' && !usingIntelHelper}
          onToggleCamPreview={toggleCamPreview}
          onToggleMute={toggleMuted}
          onTogglePause={togglePaused}
          onToggleIntel={toggleIntelHud}
        />
      )}

      {/* Automatic Keyboard Fallback Notification Banner */}
      {cameraFallbackMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 rounded-xl border border-amber-400/70 bg-slate-950/95 px-4 py-2.5 text-xs font-bold text-amber-200 shadow-2xl backdrop-blur-md"
        >
          <Keyboard className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
          <span>{cameraFallbackMessage}</span>
        </div>
      )}

      {/* Distraction Warning Icon (No text clutter) */}
      {screen === 'playing' && isDistractedNow && (
        <div className="pointer-events-none fixed inset-x-0 top-28 z-20 flex justify-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-red-500 bg-red-950/90 text-red-400 shadow-2xl">
            <Smartphone className="h-9 w-9" aria-hidden="true" />
          </div>
        </div>
      )}

      {/* Speed & Shield Controls: Brake, Gas, Shield Bubble (+ W/S/E/Space or Hand Gestures) */}
      {screen === 'playing' && !poseLostPause && !cameraErrorPause && (
        <div className="fixed bottom-4 left-4 z-20 flex items-center gap-2.5">
          <button
            type="button"
            onPointerDown={() => {
              throttleInputRef.current = -1;
            }}
            onPointerUp={() => {
              if (throttleInputRef.current < 0) throttleInputRef.current = 0;
            }}
            onPointerLeave={() => {
              if (throttleInputRef.current < 0) throttleInputRef.current = 0;
            }}
            onPointerCancel={() => {
              if (throttleInputRef.current < 0) throttleInputRef.current = 0;
            }}
            aria-label="Brake slower"
            className={`min-h-[54px] min-w-[78px] flex flex-col items-center justify-center rounded-2xl border-2 px-3 py-2 shadow-2xl backdrop-blur-md cursor-pointer active:scale-95 transition-transform ${
              speedGestureActive === 'brake'
                ? 'border-sky-300 bg-sky-500/35 text-white'
                : 'border-slate-700/90 bg-slate-950/85 text-sky-300 hover:bg-slate-900'
            }`}
          >
            <ChevronDown className="h-5 w-5" aria-hidden="true" />
            <span className="font-display text-[11px] font-extrabold tracking-wide">
              BRAKE · S
            </span>
          </button>

          <button
            type="button"
            onPointerDown={() => {
              throttleInputRef.current = 1;
            }}
            onPointerUp={() => {
              if (throttleInputRef.current > 0) throttleInputRef.current = 0;
            }}
            onPointerLeave={() => {
              if (throttleInputRef.current > 0) throttleInputRef.current = 0;
            }}
            onPointerCancel={() => {
              if (throttleInputRef.current > 0) throttleInputRef.current = 0;
            }}
            aria-label="Accelerate faster"
            className={`min-h-[54px] min-w-[78px] flex flex-col items-center justify-center rounded-2xl border-2 px-3 py-2 shadow-2xl backdrop-blur-md cursor-pointer active:scale-95 transition-transform ${
              speedGestureActive === 'accel'
                ? 'border-amber-300 bg-amber-500/35 text-white'
                : 'border-amber-500/60 bg-slate-950/85 text-amber-300 hover:bg-slate-900'
            }`}
          >
            <ChevronUp className="h-5 w-5" aria-hidden="true" />
            <span className="font-display text-[11px] font-extrabold tracking-wide">
              GAS · W
            </span>
          </button>

          <button
            type="button"
            onPointerDown={() => {
              shieldButtonInputRef.current = true;
            }}
            onClick={() => {
              shieldButtonInputRef.current = true;
            }}
            aria-label="Activate Shield Bubble (Left Hand Up or E / Space)"
            className={`min-h-[54px] min-w-[82px] flex flex-col items-center justify-center rounded-2xl border-2 px-3 py-2 shadow-2xl backdrop-blur-md cursor-pointer active:scale-95 transition-transform ${
              shieldGestureActive
                ? 'border-sky-300 bg-sky-500/40 text-white'
                : 'border-sky-500/60 bg-slate-950/85 text-sky-300 hover:bg-slate-900'
            }`}
          >
            <Shield className="h-5 w-5" aria-hidden="true" />
            <span className="font-display text-[11px] font-extrabold tracking-wide">
              SHIELD · E
            </span>
          </button>
        </div>
      )}

      {/* Compact Mirrored Camera PiP with Pose Skeleton (Toggleable via V or HUD button) */}
      {(screen === 'playing' || screen === 'paused') &&
        controlMode === 'pose' &&
        !usingIntelHelper &&
        showCamPreview && (
          <div className="fixed bottom-4 right-4 z-20 w-44 overflow-hidden rounded-xl border-2 border-slate-700 bg-slate-950/90 shadow-2xl">
            <canvas ref={pipCanvasRef} width={220} height={140} className="block w-full h-auto" />
          </div>
        )}

      {/* Sudden Overspeeding Game Over Splash (> 100 km/h) */}
      {screen === 'overspeed' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-red-950/75 p-4 backdrop-blur-sm">
          <div className="max-w-md w-full rounded-3xl border-2 border-red-500 bg-slate-950/95 p-7 text-center shadow-2xl space-y-3">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-red-500/60 bg-red-500/20 text-red-400">
              <Gauge className="h-9 w-9" aria-hidden="true" />
            </div>
            <h2 className="font-display text-3xl font-extrabold text-red-400">
              GAME OVER
            </h2>
            <p className="font-display text-lg font-bold text-white">
              Game Over due to Overspeeding
            </p>
            <p className="font-mono-num text-xs font-semibold text-rose-300">
              Crossed {SPEED_LIMIT_KMH} km/h Speed Limit
            </p>
          </div>
        </div>
      )}

      {/* Mid-Run Webcam Disconnected / Permission Failure Recovery */}
      {cameraErrorPause && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-rose-500/50 bg-slate-900 p-6 text-center max-w-sm shadow-2xl">
            <AlertTriangle className="h-12 w-12 text-rose-400" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-slate-50">
              Webcam Unavailable
            </h2>
            <p className="text-xs text-slate-300">{telemetry.cameraError}</p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 w-full">
              <button
                type="button"
                onClick={() => void poseEngine.startCamera()}
                className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700 whitespace-nowrap cursor-pointer"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>Retry Camera</span>
              </button>
              <button
                type="button"
                onClick={handleFallbackKeyboard}
                className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 whitespace-nowrap cursor-pointer"
              >
                <Keyboard className="h-4 w-4" aria-hidden="true" />
                <span>Use Keyboard</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lost Tracking Auto-Pause (>500ms) */}
      {poseLostPause && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center max-w-sm shadow-2xl">
            <UserX className="h-14 w-14 text-amber-400" aria-hidden="true" />
            <h2 className="font-display text-2xl font-bold text-slate-50">
              Step back into view
            </h2>
            <button
              type="button"
              onClick={handleFallbackKeyboard}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 whitespace-nowrap cursor-pointer"
            >
              <Keyboard className="h-4 w-4" aria-hidden="true" />
              <span>Use Keyboard</span>
            </button>
          </div>
        </div>
      )}

      {/* Manual Pause Overlay */}
      {screen === 'paused' && !poseLostPause && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center shadow-2xl space-y-4">
            <h2 className="font-display text-3xl font-bold text-slate-50">Paused</h2>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setScreen('playing')}
                className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Resume (P)</span>
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-5 py-2.5 text-sm font-bold text-slate-100 hover:bg-slate-700 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Restart (R)</span>
              </button>
              <button
                type="button"
                onClick={() => setScreen('map')}
                className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-5 py-2.5 text-sm font-bold text-slate-100 hover:bg-slate-700 cursor-pointer"
              >
                <Map className="h-4 w-4" aria-hidden="true" />
                <span>City Map</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  poseEngine.stopCamera();
                  setScreen('menu');
                }}
                className="min-h-[44px] w-full rounded-xl border border-slate-800 px-5 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1.5s Stylized Slow-Motion Impact Comparison + Crash Cause */}
      {screen === 'replay' && (
        <div className="pointer-events-none fixed inset-0 z-30 flex items-end justify-center pb-10 p-4">
          <div className="flex flex-col items-center gap-3 rounded-3xl border border-rose-500/50 bg-slate-950/92 px-6 py-4 shadow-2xl backdrop-blur-md max-w-xl w-full">
            {replayCrashReason && (
              <div className="flex items-center gap-3 w-full border-b border-slate-800 pb-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-400 shrink-0">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm font-extrabold text-rose-300">
                    {replayCrashReason.title}
                  </div>
                  <div className="text-xs text-slate-200">{replayCrashReason.reason}</div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-center gap-6">
              <div className="flex items-center gap-2.5 text-emerald-400">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/40">
                  <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="font-display text-sm font-bold">With Helmet · Saved</div>
              </div>

              <div className="h-9 w-px bg-slate-800" aria-hidden="true" />

              <div className="flex items-center gap-2.5 text-red-400">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-500/15 border border-red-500/40">
                  <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="font-display text-sm font-bold">Without Helmet · Crash</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Booth Attract Mode */}
      {screen === 'attract' && (
        <div
          onClick={() => void openCityMap()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') void openCityMap();
          }}
          className="fixed inset-0 z-30 flex flex-col items-center justify-between bg-slate-950/35 p-8 cursor-pointer"
        >
          <div className="mt-8 text-center">
            <h1 className="font-display text-6xl sm:text-7xl font-extrabold tracking-tight text-white drop-shadow-lg">
              LEAN RIDER
            </h1>
            <p className="mt-2 text-sm font-semibold text-amber-300">
              Humanity XP · India Road Safety
            </p>
          </div>

          <div className="mb-10 flex flex-col items-center gap-4">
            <div className="rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-8 py-4 font-display text-2xl font-extrabold text-slate-950 shadow-2xl">
              Lean to Start!
            </div>
            <span className="text-xs font-medium text-slate-100 bg-slate-950/75 px-3 py-1.5 rounded-lg">
              Click or press Space · F2 Intel Monitor
            </span>
          </div>
        </div>
      )}

      {/* Main Title Menu */}
      {screen === 'menu' && (
        <main className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-4xl rounded-3xl border border-slate-700/80 bg-gradient-to-b from-slate-900/95 via-slate-900/95 to-slate-950/95 p-6 sm:p-8 shadow-2xl">
            <div className="grid grid-cols-1 gap-7 md:grid-cols-12 items-start">
              <div className="md:col-span-7 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-300/90">
                      <span>Game for Good 2026</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-sky-300">On-Device AI</span>
                      {!online && (
                        <>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="text-emerald-400 font-semibold">
                            Offline Ready
                          </span>
                        </>
                      )}
                    </div>
                    <h1 className="mt-1 font-display text-4xl sm:text-5xl font-extrabold tracking-tight bg-gradient-to-r from-white via-slate-100 to-amber-300 bg-clip-text text-transparent">
                      Lean Rider
                    </h1>
                    <p className="mt-1.5 text-sm text-slate-300">
                      Learn road safety on Bengaluru&apos;s rain-hit roads while playing hands-free.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowInventoryModal(true)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap cursor-pointer"
                    >
                      <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="font-mono-num">
                        {storeTotalCount > 0
                          ? `Store: ${storeAvailableCount}/${storeTotalCount}`
                          : 'Store PCs'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowPassport(true)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/20 whitespace-nowrap cursor-pointer"
                    >
                      <Award className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="font-mono-num">{passport.stamps.length}/4</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleIntelHud}
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-bold text-sky-400 hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      <Cpu className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>T / F2</span>
                    </button>
                  </div>
                </div>

                {/* Pre-game Visual Control Symbols (Left Turn, Right Turn, Dodge, Helmet) */}
                <ControlSymbolsStrip />

                {/* Control Mode Selector + Record Gameplay Option */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div className="flex flex-1 items-center gap-2 rounded-xl bg-slate-950 p-1.5 border border-slate-800">
                    <button
                      type="button"
                      onClick={() => setControlMode('pose')}
                      className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                        controlMode === 'pose'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Webcam Body-Lean</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setControlMode('keyboard')}
                      className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                        controlMode === 'keyboard'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Keyboard className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Keyboard (A/D)</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={!recorderSupported}
                    aria-pressed={recordGameplay}
                    onClick={() => setRecordGameplay((v) => !v)}
                    className={`min-h-[56px] inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                      !recorderSupported
                        ? 'border-slate-800 bg-slate-950/60 text-slate-500 cursor-not-allowed'
                        : recordGameplay
                          ? 'border-red-500/60 bg-red-500/15 text-red-200 hover:bg-red-500/25 cursor-pointer'
                          : 'border-slate-800 bg-slate-950 text-slate-300 hover:bg-slate-800 cursor-pointer'
                    }`}
                  >
                    <Film
                      className={`h-4 w-4 shrink-0 ${recordGameplay ? 'text-red-400' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span>
                      {!recorderSupported
                        ? 'Recording Unsupported'
                        : recordGameplay
                          ? 'Record Gameplay: ON'
                          : 'Record Gameplay: OFF'}
                    </span>
                  </button>
                </div>

                {/* Primary Map / Ride CTAs */}
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void openCityMap()}
                    className="flex-1 min-h-[54px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-amber-500 px-6 py-3 font-display text-lg font-extrabold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Map className="h-5 w-5" aria-hidden="true" />
                    <span>Choose City</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => startCityRide(selectedCityId)}
                    className="min-h-[54px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-5 py-3 font-display text-base font-bold text-slate-100 hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                  >
                    <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>{activeCity.name}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowOptions((o) => !o)}
                    aria-expanded={showOptions}
                    aria-label="Accessibility and Intel Mode options"
                    className="min-h-[54px] min-w-[54px] inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer"
                  >
                    <Accessibility className="h-5 w-5" />
                  </button>
                </div>

                {/* Expandable Hands-Free Accessibility Mode + Intel Mode Options */}
                {showOptions && (
                  <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/85 p-3.5 text-xs">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      <span>Hands-Free Accessibility Mode &amp; Intel Options</span>
                      <span className="text-slate-400 font-normal normal-case">On-device</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="flex items-center gap-2 cursor-pointer py-1">
                        <input
                          type="checkbox"
                          checked={intelState.enabled}
                          onChange={(e) => intelWsClient.setEnabled(e.target.checked)}
                          className="h-4 w-4 accent-sky-400"
                        />
                        <span className="font-semibold text-sky-300">Intel Mode (OpenVINO)</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer py-1">
                        <input
                          type="checkbox"
                          checked={largeDeadzone}
                          onChange={(e) => setLargeDeadzone(e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span className="text-slate-200">Large gesture deadzone</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer py-1">
                        <input
                          type="checkbox"
                          checked={highContrast}
                          onChange={(e) => setHighContrast(e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span className="text-slate-200">High-contrast visuals</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer py-1">
                        <input
                          type="checkbox"
                          checked={audioCues}
                          onChange={(e) => setAudioCues(e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span className="text-slate-200">Audio cues</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer py-1">
                        <input
                          type="checkbox"
                          checked={seatedFriendly}
                          onChange={(e) => setSeatedFriendly(e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span className="text-slate-200">Seated-friendly lean</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer py-1">
                        <input
                          type="checkbox"
                          checked={distractionEnabled}
                          onChange={(e) => setDistractionEnabled(e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span className="text-slate-200">Head-yaw distraction</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer py-1">
                        <input
                          type="checkbox"
                          checked={colorBlindSafe}
                          onChange={(e) => setColorBlindSafe(e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span className="text-slate-200">Colour-blind palette</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer py-1">
                        <input
                          type="checkbox"
                          checked={reducedMotion}
                          onChange={(e) => setReducedMotion(e.target.checked)}
                          className="h-4 w-4 accent-amber-500"
                        />
                        <span className="text-slate-200">Reduced motion</span>
                      </label>
                    </div>

                    <label className="flex items-center justify-between gap-3 border-t border-slate-800 pt-2.5">
                      <span className="text-slate-200 font-semibold whitespace-nowrap">
                        Gesture sensitivity
                      </span>
                      <input
                        type="range"
                        min={0.6}
                        max={2.2}
                        step={0.1}
                        value={poseSensitivity}
                        onChange={(e) => setPoseSensitivity(Number(e.target.value))}
                        className="flex-1 accent-amber-500 cursor-pointer"
                      />
                      <span className="font-mono-num text-amber-300 font-bold w-10 text-right">
                        {poseSensitivity.toFixed(1)}x
                      </span>
                    </label>
                  </div>
                )}

                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    {recordGameplay && recorderSupported
                      ? 'Camera stays private · Gameplay clip saved locally'
                      : 'Camera stays on this PC · Never recorded'}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowCompareModal(true)}
                      className="text-sky-400 hover:text-sky-300 font-semibold cursor-pointer"
                    >
                      Intel AI PC vs. Others
                    </button>
                    <button
                      type="button"
                      onClick={() => setMuted((m) => !m)}
                      className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white cursor-pointer"
                    >
                      {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                      <span>{muted ? 'Muted' : 'Sound On'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="md:col-span-5 space-y-4">
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Adaptive Focus</span>
                    <span className="font-mono-num">{director.getProfile().runsCompleted} runs</span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-xs">
                    <span className="capitalize font-semibold text-slate-200">{weakestHazard}</span>
                    <div className="flex items-center gap-1.5 font-mono-num text-slate-200">
                      <Gauge className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      <span>{director.getProfile().leanControlScore}</span>
                    </div>
                  </div>
                </div>

                <Leaderboard
                  cityName={activeCity.name}
                  entries={leaderboard}
                  onClear={() => setLeaderboard(clearCityLeaderboard(selectedCityId))}
                />
              </div>
            </div>
          </div>
        </main>
      )}

      {/* Map Select Screen */}
      {screen === 'map' && (
        <MapSelectScreen
          passport={passport}
          selectedCityId={selectedCityId}
          controlMode={controlMode}
          steerRef={activeSteerRef}
          onSelectCity={setSelectedCityId}
          onStartCity={startCityRide}
          onOpenPassport={() => setShowPassport(true)}
          onBack={() => setScreen('menu')}
        />
      )}

      {/* City Passport Modal */}
      {showPassport && (
        <PassportModal
          passport={passport}
          onClose={() => setShowPassport(false)}
          onReset={() => {
            setPassport(resetPassport());
            setSelectedCityId('bengaluru');
          }}
        />
      )}

      {/* 3-Second Upright Calibration Modal */}
      {screen === 'calibrating' && (
        <CalibrationScreen
          telemetry={telemetry}
          onCalibrated={handleCalibrated}
          onFallbackKeyboard={handleFallbackKeyboard}
          onCancel={() => {
            poseEngine.stopCamera();
            setScreen('map');
          }}
        />
      )}

      {/* End-of-Run Result Card */}
      {screen === 'result' && lastStats && (
        <ResultCard
          city={activeCity}
          stats={lastStats}
          weakestHazard={weakestHazard}
          profileReactionMs={profileAvgReaction}
          safetyFact={safetyFact}
          funAdvice={funAdvice}
          newlyStamped={newlyStamped}
          newlyUnlockedCity={newlyUnlockedCity}
          leaderboard={leaderboard}
          recordedGameplay={recordedGameplay}
          recordingEnabled={recordGameplay && recorderSupported}
          onSaveInitials={handleSaveInitials}
          onRideAgain={handleRestart}
          onOpenMap={() => setScreen('map')}
          onOpenCompare={() => setShowCompareModal(true)}
          onNextRider={handleNextRider}
        />
      )}

      {/* PC Comparison Table Modal */}
      {showCompareModal && (
        <PcComparisonModal
          report={storedReport}
          intelState={intelState}
          telemetry={telemetry}
          machineName={intelState.machineName || getBrowserCpuSummary()}
          onRunBenchmark={() => void handleRunBenchmark()}
          onClearReport={() => {
            clearStoredBenchmarks();
            setStoredReport(null);
          }}
          onClose={() => setShowCompareModal(false)}
        />
      )}

      {/* Store PC Availability Modal */}
      {showInventoryModal && (
        <StoreInventoryModal
          inventory={storeInventory}
          onUpdateInventory={setStoreInventory}
          onClose={() => setShowInventoryModal(false)}
        />
      )}

      {/* Intel AI PC Corner Telemetry Overlay (T / F2) */}
      <IntelHUD
        visible={showIntelHud}
        onClose={() => setShowIntelHud(false)}
        onOpenCompare={() => setShowCompareModal(true)}
        onRunBenchmark={() => void handleRunBenchmark()}
        gpuInfo={gpuInfo}
        telemetry={telemetry}
        intelState={intelState}
        storedReport={storedReport}
        renderFps={intelRenderFps}
        droppedFrames={intelDiffMeta.droppedFrames}
        dropRatePct={intelDiffMeta.dropRatePct}
        difficultyLevel={intelDiffMeta.level}
        difficultyLabel={intelDiffMeta.label}
        crashRatePct={intelDiffMeta.crashRatePct}
        laneChangesPerMin={intelDiffMeta.laneChangesPerMin}
        controlMode={controlMode}
      />
    </div>
  );
}

export default App;
