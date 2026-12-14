import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { computeSteerCommand, OneEuroFilter } from './gestureMath';

export type PoseDelegate = 'GPU' | 'CPU';

export type SpeedGesture = 'accel' | 'brake' | 'neutral';

export type ExecutionMode =
  | 'Web Worker (off main thread)'
  | 'Main Thread Fallback'
  | 'Uninitialized';

export interface PoseTelemetry {
  ready: boolean;
  cameraActive: boolean;
  cameraError: string | null;
  modelLoadFailed: boolean;
  delegate: PoseDelegate;
  executionMode: ExecutionMode;
  poseDetected: boolean;
  poseLost: boolean;
  isDistracted: boolean;
  steerValue: number;
  speedGesture: SpeedGesture;
  shieldGesture: boolean;
  lastLatencyMs: number;
  avg30LatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  e2eLatencyMs: number;
  poseFps: number;
  benchmarkProgress: number | null; // 0..1 overall across devices
  benchmarkStageLabel: string | null;
}

export interface BenchmarkDeviceRow {
  device: string;
  deviceName?: string;
  sampleCount: number;
  meanLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  poseFps: number;
  gameFps: number;
}

export interface BenchmarkExport {
  app: string;
  machineName: string;
  date: string;
  model: string;
  delegate: PoseDelegate;
  cpuSummary: string;
  gpuSummary: string;
  durationSecPerDevice: number;
  results: BenchmarkDeviceRow[];
  meanLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  poseFps: number;
  timestampIso: string;
}

interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

function resolveMediapipeUrls() {
  const origin =
    typeof window !== 'undefined'
      ? window.location.origin
      : typeof self !== 'undefined'
        ? self.location.origin
        : 'http://localhost';
  const rawBase = new URL(import.meta.env.BASE_URL, origin).href;
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const wasmBase = new URL('mediapipe/wasm', base).href;
  const modelUrl = new URL('mediapipe/models/pose_landmarker_lite.task', base).href;
  return { wasmBase, modelUrl };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

export class PoseEngine {
  // Off-main-thread Web Worker state
  private worker: Worker | null = null;
  private workerReady = false;
  private workerFailed = false;
  private workerBusy = false;
  private workerInitResolve: ((delegate: PoseDelegate) => void) | null = null;
  private workerInitReject: ((err: Error) => void) | null = null;

  // Main-thread fallback landmarker
  private landmarker: PoseLandmarker | null = null;
  private visionFileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;

  private stream: MediaStream | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private previewCanvas: HTMLCanvasElement | null = null;

  private delegate: PoseDelegate = 'GPU';
  private running = false;
  private rafId = 0;
  private lastVideoTime = -1;
  private lastInferTimestamp = 0;

  private filter = new OneEuroFilter(1.8, 0.14, 1.0);
  private neutralOffset = 0;
  private neutralShoulderWidth = 0.22;
  private calibrating = false;
  private calibOffsets: number[] = [];
  private calibWidths: number[] = [];

  private seatedFriendly = false;
  private distractionEnabled = false;
  private largeDeadzone = false;
  private sensitivityMultiplier = 1.0;
  private highContrastPreview = false;

  private lastDetectedAt = 0;
  private distractedSince: number | null = null;

  private latencyHistory: number[] = [];
  private poseTimestamps: number[] = [];
  private lastEmitTimestamp = 0;

  // 15-second per-device multi-delegate benchmark state
  private benchmarkActive = false;
  private benchmarkTargets: PoseDelegate[] = [];
  private benchmarkStageIdx = 0;
  private benchmarkSwitching = false;
  private benchmarkStageStartMs = 0;
  private benchmarkStageLatencies: number[] = [];
  private benchmarkStageGameFps: number[] = [];
  private benchmarkCollectedRows: BenchmarkDeviceRow[] = [];
  private benchmarkDoneCb: ((result: BenchmarkExport) => void) | null = null;
  private benchmarkCpuSummary = 'Browser CPU';
  private benchmarkGpuSummary = 'Unknown';
  private benchmarkOrigDelegate: PoseDelegate = 'GPU';
  private getGameFpsFn: () => number = () => 60;

  public steerRef = { current: 0 };
  /** -1 = brake, 0 = coast, +1 = accelerate */
  public speedInputRef = { current: 0 };
  /** true while left hand raised (shield bubble trigger) */
  public shieldGestureRef = { current: false };

  private telemetry: PoseTelemetry = {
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
  };

  private listeners = new Set<(t: PoseTelemetry) => void>();

  public subscribe(fn: (t: PoseTelemetry) => void): () => void {
    this.listeners.add(fn);
    fn({ ...this.telemetry });
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    const snap = { ...this.telemetry };
    this.listeners.forEach((fn) => fn(snap));
  }

  public setPreviewCanvas(canvas: HTMLCanvasElement | null) {
    this.previewCanvas = canvas;
  }

  public setSeatedFriendly(enabled: boolean) {
    this.seatedFriendly = enabled;
  }

  public setDistractionEnabled(enabled: boolean) {
    this.distractionEnabled = enabled;
    if (!enabled) {
      this.distractedSince = null;
      this.telemetry.isDistracted = false;
    }
  }

  public setLargeDeadzone(enabled: boolean) {
    this.largeDeadzone = enabled;
  }

  public setSensitivity(multiplier: number) {
    this.sensitivityMultiplier = Math.max(0.55, Math.min(2.3, multiplier));
  }

  public setHighContrastPreview(enabled: boolean) {
    this.highContrastPreview = enabled;
  }

  private async initWorker(preferred: PoseDelegate): Promise<PoseDelegate> {
    if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') {
      throw new Error('Web Workers or ImageBitmap unavailable');
    }

    if (!this.worker) {
      this.worker = new Worker(new URL('./poseWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent) => {
        const msg = event.data as {
          type: string;
          delegate?: PoseDelegate;
          error?: string;
          landmarks?: LandmarkPoint[] | null;
          inferMs?: number;
          capturedAtMs?: number;
        };

        if (msg.type === 'ready') {
          const actual = msg.delegate ?? 'GPU';
          this.workerReady = true;
          this.workerBusy = false;
          this.delegate = actual;
          this.telemetry.delegate = actual;
          this.telemetry.executionMode = 'Web Worker (off main thread)';
          this.workerInitResolve?.(actual);
          this.workerInitResolve = null;
          this.workerInitReject = null;
          return;
        }

        if (msg.type === 'init_error') {
          this.workerReady = false;
          this.workerBusy = false;
          this.workerFailed = true;
          this.workerInitReject?.(new Error(msg.error || 'Worker pose init failed'));
          this.workerInitResolve = null;
          this.workerInitReject = null;
          return;
        }

        if (msg.type === 'result') {
          this.workerBusy = false;
          if (!this.running || this.benchmarkSwitching) return;
          const inferMs = Number(msg.inferMs ?? 0);
          const capturedAtMs = Number(msg.capturedAtMs ?? performance.now());
          this.applyLandmarksAndUpdateMetrics(
            msg.landmarks ?? null,
            inferMs,
            capturedAtMs
          );
        }
      };

      this.worker.onerror = () => {
        this.workerReady = false;
        this.workerBusy = false;
        this.workerFailed = true;
        this.workerInitReject?.(new Error('Pose Web Worker crashed'));
        this.workerInitResolve = null;
        this.workerInitReject = null;
      };
    }

    return new Promise<PoseDelegate>((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        this.workerInitResolve = null;
        this.workerInitReject = null;
        reject(new Error('Pose worker initialization timed out'));
      }, 9000);

      this.workerInitResolve = (d) => {
        window.clearTimeout(timeoutId);
        resolve(d);
      };
      this.workerInitReject = (err) => {
        window.clearTimeout(timeoutId);
        reject(err);
      };

      const { wasmBase, modelUrl } = resolveMediapipeUrls();
      this.worker?.postMessage({
        type: 'init',
        delegate: preferred,
        wasmBase,
        modelUrl,
      });
    });
  }

  private async createMainThreadLandmarker(preferred: PoseDelegate): Promise<PoseDelegate> {
    const { wasmBase, modelUrl } = resolveMediapipeUrls();
    if (!this.visionFileset) {
      this.visionFileset = await FilesetResolver.forVisionTasks(wasmBase);
    }
    const modelAssetPath = modelUrl;
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // Ignore close errors
      }
      this.landmarker = null;
    }

    try {
      this.landmarker = await PoseLandmarker.createFromOptions(this.visionFileset, {
        baseOptions: {
          modelAssetPath,
          delegate: preferred,
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      this.delegate = preferred;
      this.telemetry.executionMode = 'Main Thread Fallback';
      console.info(`[Lean Rider] MediaPipe PoseLandmarker loaded (main/${preferred})`);
      return preferred;
    } catch (gpuErr) {
      if (preferred === 'GPU') {
        console.warn('[Lean Rider] GPU delegate unavailable, falling back to CPU:', gpuErr);
      }
      this.landmarker = await PoseLandmarker.createFromOptions(this.visionFileset, {
        baseOptions: {
          modelAssetPath,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      this.delegate = 'CPU';
      this.telemetry.executionMode = 'Main Thread Fallback';
      console.info('[Lean Rider] MediaPipe PoseLandmarker loaded (main/CPU)');
      return 'CPU';
    }
  }

  private async createLandmarkerForDelegate(preferred: PoseDelegate): Promise<PoseDelegate> {
    if (!this.workerFailed) {
      try {
        return await this.initWorker(preferred);
      } catch {
        this.workerFailed = true;
        if (this.worker) {
          this.worker.terminate();
          this.worker = null;
        }
      }
    }
    return this.createMainThreadLandmarker(preferred);
  }

  public async initLandmarker(): Promise<void> {
    if (this.workerReady || this.landmarker) return;
    try {
      await this.createLandmarkerForDelegate('GPU');
      this.telemetry.ready = true;
      this.telemetry.modelLoadFailed = false;
      this.telemetry.delegate = this.delegate;
      this.emit();
    } catch (err) {
      console.error('[Lean Rider] Pose model failed to load:', err);
      this.telemetry.ready = false;
      this.telemetry.modelLoadFailed = true;
      this.telemetry.cameraError = 'Camera control unavailable, using keyboard';
      this.emit();
      throw err;
    }
  }

  public async startCamera(): Promise<boolean> {
    if (this.stream && this.videoEl) {
      this.startLoop();
      return true;
    }

    try {
      await this.initLandmarker();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        console.error('[Lean Rider] navigator.mediaDevices.getUserMedia unavailable');
        this.telemetry.cameraError = 'Camera control unavailable, using keyboard';
        this.emit();
        return false;
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
          frameRate: { ideal: 30 },
        },
        audio: false,
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.addEventListener('ended', () => {
          this.stopCamera('Camera control unavailable, using keyboard');
        });
      }

      const video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      video.srcObject = stream;
      await video.play();

      this.stream = stream;
      this.videoEl = video;
      this.telemetry.cameraActive = true;
      this.telemetry.cameraError = null;
      this.lastDetectedAt = performance.now();
      this.emit();
      this.startLoop();
      return true;
    } catch (err) {
      console.error('[Lean Rider] Camera or pose initialization error:', err);
      this.telemetry.cameraActive = false;
      this.telemetry.cameraError = 'Camera control unavailable, using keyboard';
      this.emit();
      return false;
    }
  }

  public stopCamera(errorMessage: string | null = null) {
    this.running = false;
    this.workerBusy = false;
    cancelAnimationFrame(this.rafId);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.videoEl = null;
    this.telemetry.cameraActive = false;
    this.telemetry.cameraError = errorMessage;
    this.telemetry.poseDetected = false;
    this.telemetry.poseLost = false;
    this.telemetry.isDistracted = false;
    this.telemetry.speedGesture = 'neutral';
    this.telemetry.shieldGesture = false;
    this.steerRef.current = 0;
    this.speedInputRef.current = 0;
    this.shieldGestureRef.current = false;
    this.emit();
  }

  public beginCalibration() {
    this.calibrating = true;
    this.calibOffsets = [];
    this.calibWidths = [];
    this.filter.reset();
  }

  public finishCalibration(): { ok: boolean; samples: number } {
    this.calibrating = false;
    if (this.calibOffsets.length >= 4) {
      const sumOff = this.calibOffsets.reduce((a, b) => a + b, 0);
      const sumW = this.calibWidths.reduce((a, b) => a + b, 0);
      this.neutralOffset = sumOff / this.calibOffsets.length;
      this.neutralShoulderWidth = Math.max(0.08, sumW / this.calibWidths.length);
      return { ok: true, samples: this.calibOffsets.length };
    }
    this.neutralOffset = 0;
    return { ok: false, samples: this.calibOffsets.length };
  }

  public startBenchmark(
    cpuSummary: string,
    gpuSummary: string,
    getGameFps: () => number,
    onDone: (result: BenchmarkExport) => void
  ) {
    this.benchmarkOrigDelegate = this.delegate;
    this.benchmarkTargets = this.delegate === 'GPU' ? ['GPU', 'CPU'] : ['CPU'];
    this.benchmarkStageIdx = 0;
    this.benchmarkSwitching = false;
    this.benchmarkActive = true;
    this.benchmarkStageStartMs = performance.now();
    this.benchmarkStageLatencies = [];
    this.benchmarkStageGameFps = [];
    this.benchmarkCollectedRows = [];
    this.benchmarkCpuSummary = cpuSummary;
    this.benchmarkGpuSummary = gpuSummary;
    this.getGameFpsFn = getGameFps;
    this.benchmarkDoneCb = onDone;
    this.telemetry.benchmarkProgress = 0;
    this.telemetry.benchmarkStageLabel = `${this.benchmarkTargets[0]} (1/${this.benchmarkTargets.length})`;
    this.emit();
  }

  private startLoop() {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      if (!this.running) return;
      this.processFrame();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private processFrame() {
    const video = this.videoEl;
    if (!video || video.readyState < 2 || this.benchmarkSwitching) return;

    const now = performance.now();
    // Decoupled ~30 FPS pose capture budget (every ~32ms)
    if (now - this.lastInferTimestamp < 31 || video.currentTime === this.lastVideoTime) {
      return;
    }

    if (this.workerReady && this.worker && !this.workerFailed) {
      if (this.workerBusy) return;
      this.lastVideoTime = video.currentTime;
      this.lastInferTimestamp = now;
      this.workerBusy = true;
      const capturedAtMs = performance.now();
      void createImageBitmap(video)
        .then((bitmap) => {
          if (!this.running || !this.worker) {
            bitmap.close();
            this.workerBusy = false;
            return;
          }
          this.worker.postMessage({ type: 'frame', bitmap, capturedAtMs }, [bitmap]);
        })
        .catch(() => {
          this.workerBusy = false;
        });
      return;
    }

    const landmarker = this.landmarker;
    if (!landmarker) return;

    this.lastVideoTime = video.currentTime;
    this.lastInferTimestamp = now;

    const capturedAtMs = performance.now();
    let result;
    try {
      result = landmarker.detectForVideo(video, now);
    } catch {
      return;
    }
    const inferMs = performance.now() - capturedAtMs;
    this.applyLandmarksAndUpdateMetrics(result.landmarks?.[0] ?? null, inferMs, capturedAtMs);
  }

  private applyLandmarksAndUpdateMetrics(
    landmarks: LandmarkPoint[] | null,
    inferMs: number,
    capturedAtMs: number
  ) {
    const now = performance.now();
    const video = this.videoEl;

    this.latencyHistory.push(inferMs);
    if (this.latencyHistory.length > 120) this.latencyHistory.shift();

    this.poseTimestamps.push(now);
    while (this.poseTimestamps.length > 0 && now - this.poseTimestamps[0] > 1000) {
      this.poseTimestamps.shift();
    }

    const prevLost = this.telemetry.poseLost;
    const prevDistracted = this.telemetry.isDistracted;
    const prevDetected = this.telemetry.poseDetected;
    const prevSpeedGesture = this.telemetry.speedGesture;
    const prevShieldGesture = this.telemetry.shieldGesture;

    if (landmarks && landmarks.length > 12) {
      this.lastDetectedAt = now;
      this.telemetry.poseDetected = true;
      this.telemetry.poseLost = false;

      const nose = landmarks[0];
      const leftEar = landmarks[7];
      const rightEar = landmarks[8];
      const leftShoulder = landmarks[11];
      const rightShoulder = landmarks[12];
      const leftWrist = landmarks[15];
      const rightWrist = landmarks[16];

      const shoulderMidX = (leftShoulder.x + rightShoulder.x) * 0.5;
      const shoulderWidth = Math.max(0.08, Math.abs(leftShoulder.x - rightShoulder.x));

      const rawNoseOffset = -((nose.x - shoulderMidX) / shoulderWidth);
      const shoulderTilt = -Math.atan2(
        leftShoulder.y - rightShoulder.y,
        leftShoulder.x - rightShoulder.x
      );
      const tiltComponent = Math.max(-1, Math.min(1, shoulderTilt / 0.45));
      const combinedRaw = rawNoseOffset * 0.72 + tiltComponent * 0.28;

      if (this.calibrating) {
        this.calibOffsets.push(combinedRaw);
        this.calibWidths.push(shoulderWidth);
      }

      const curved = computeSteerCommand({
        combinedRaw,
        neutralOffset: this.neutralOffset,
        neutralShoulderWidth: this.neutralShoulderWidth,
        shoulderWidth,
        seatedFriendly: this.seatedFriendly,
        sensitivityMultiplier: this.sensitivityMultiplier,
        largeDeadzone: this.largeDeadzone,
        filter: this.filter,
        timestampMs: now,
      });

      this.steerRef.current = curved;
      this.telemetry.steerValue = curved;

      // Clear 1-to-1 gestures:
      // Left hand raised alone = Shield Bubble
      // Right hand raised alone = Accelerate (+1)
      // Both hands raised = Brake (-1)
      let leftUp = false;
      let rightUp = false;
      if (leftWrist && (leftWrist.visibility ?? 1) > 0.45) {
        leftUp = leftWrist.y < leftShoulder.y - 0.03;
      }
      if (rightWrist && (rightWrist.visibility ?? 1) > 0.45) {
        rightUp = rightWrist.y < rightShoulder.y - 0.03;
      }

      const shieldActive = leftUp && !rightUp;
      this.shieldGestureRef.current = shieldActive;
      this.telemetry.shieldGesture = shieldActive;

      if (leftUp && rightUp) {
        this.speedInputRef.current = -1;
        this.telemetry.speedGesture = 'brake';
      } else if (rightUp) {
        this.speedInputRef.current = 1;
        this.telemetry.speedGesture = 'accel';
      } else {
        this.speedInputRef.current = 0;
        this.telemetry.speedGesture = 'neutral';
      }

      if (this.distractionEnabled && leftEar && rightEar) {
        const earSpan = Math.max(0.05, Math.abs(leftEar.x - rightEar.x));
        const earMidX = (leftEar.x + rightEar.x) * 0.5;
        const yawRatio = Math.abs(nose.x - earMidX) / earSpan;
        if (yawRatio > 0.34) {
          if (this.distractedSince === null) this.distractedSince = now;
          if (now - this.distractedSince > 1200) {
            this.telemetry.isDistracted = true;
          }
        } else {
          this.distractedSince = null;
          this.telemetry.isDistracted = false;
        }
      } else {
        this.distractedSince = null;
        this.telemetry.isDistracted = false;
      }

      if (video) this.drawPreview(video, landmarks);
    } else {
      this.telemetry.poseDetected = false;
      this.telemetry.speedGesture = 'neutral';
      this.telemetry.shieldGesture = false;
      this.speedInputRef.current = 0;
      this.shieldGestureRef.current = false;
      if (now - this.lastDetectedAt > 500) {
        this.telemetry.poseLost = true;
      }
      if (video) this.drawPreview(video, null);
    }

    // End-to-end latency from frame capture to steering value applied
    this.telemetry.e2eLatencyMs = Math.max(inferMs, performance.now() - capturedAtMs);
    this.telemetry.lastLatencyMs = inferMs;
    const last30 = this.latencyHistory.slice(-30);
    this.telemetry.avg30LatencyMs =
      last30.reduce((a, b) => a + b, 0) / Math.max(1, last30.length);
    this.telemetry.poseFps = this.poseTimestamps.length;

    const flagChanged =
      prevLost !== this.telemetry.poseLost ||
      prevDistracted !== this.telemetry.isDistracted ||
      prevDetected !== this.telemetry.poseDetected ||
      prevSpeedGesture !== this.telemetry.speedGesture ||
      prevShieldGesture !== this.telemetry.shieldGesture;

    if (flagChanged || now - this.lastEmitTimestamp >= 160) {
      const sorted = [...this.latencyHistory].sort((a, b) => a - b);
      this.telemetry.p50LatencyMs = percentile(sorted, 50);
      this.telemetry.p95LatencyMs = percentile(sorted, 95);
      this.lastEmitTimestamp = now;
    }

    // 15-second per-device multi-delegate Benchmark collector
    if (this.benchmarkActive) {
      this.benchmarkStageLatencies.push(inferMs);
      const currentGameFps = this.getGameFpsFn();
      if (currentGameFps > 0) this.benchmarkStageGameFps.push(currentGameFps);

      const stageDurationMs = 15_000;
      const elapsed = now - this.benchmarkStageStartMs;
      const totalStages = Math.max(1, this.benchmarkTargets.length);
      const stageFrac = Math.min(1, elapsed / stageDurationMs);
      this.telemetry.benchmarkProgress = (this.benchmarkStageIdx + stageFrac) / totalStages;
      const activeTarget = this.benchmarkTargets[this.benchmarkStageIdx];
      this.telemetry.benchmarkStageLabel = `${activeTarget} (${Math.min(
        15,
        Math.ceil(elapsed / 1000)
      )}s / 15s)`;

      if (elapsed >= stageDurationMs) {
        const bSorted = [...this.benchmarkStageLatencies].sort((a, b) => a - b);
        const mean =
          this.benchmarkStageLatencies.reduce((a, b) => a + b, 0) /
          Math.max(1, this.benchmarkStageLatencies.length);
        const avgGameFps =
          this.benchmarkStageGameFps.reduce((a, b) => a + b, 0) /
          Math.max(1, this.benchmarkStageGameFps.length);
        const actualSec = Math.max(1, elapsed / 1000);
        this.benchmarkCollectedRows.push({
          device: activeTarget === 'GPU' ? 'iGPU (WebGPU/WebGL)' : 'WASM (CPU)',
          deviceName:
            activeTarget === 'GPU'
              ? `MediaPipe GPU Delegate (${this.telemetry.executionMode})`
              : `MediaPipe WASM CPU (${this.telemetry.executionMode})`,
          sampleCount: this.benchmarkStageLatencies.length,
          meanLatencyMs: Number(mean.toFixed(2)),
          p50LatencyMs: Number(percentile(bSorted, 50).toFixed(2)),
          p95LatencyMs: Number(percentile(bSorted, 95).toFixed(2)),
          poseFps: Number((this.benchmarkStageLatencies.length / actualSec).toFixed(1)),
          gameFps: Number(avgGameFps.toFixed(1)),
        });

        this.benchmarkStageIdx += 1;
        if (this.benchmarkStageIdx < this.benchmarkTargets.length) {
          const nextDev = this.benchmarkTargets[this.benchmarkStageIdx];
          this.benchmarkSwitching = true;
          this.telemetry.benchmarkStageLabel = `Switching to ${nextDev}...`;
          this.emit();
          void this.createLandmarkerForDelegate(nextDev).then((actual) => {
            this.telemetry.delegate = actual;
            this.benchmarkStageLatencies = [];
            this.benchmarkStageGameFps = [];
            this.benchmarkStageStartMs = performance.now();
            this.benchmarkSwitching = false;
            this.emit();
          });
        } else {
          this.benchmarkActive = false;
          this.telemetry.benchmarkProgress = null;
          this.telemetry.benchmarkStageLabel = null;
          const primary = this.benchmarkCollectedRows[0];
          const nowDate = new Date();
          const exportPayload: BenchmarkExport = {
            app: 'Lean Rider',
            machineName: this.benchmarkCpuSummary,
            date: nowDate.toISOString().slice(0, 10),
            model: 'pose_landmarker_lite.task',
            delegate: this.benchmarkOrigDelegate,
            cpuSummary: this.benchmarkCpuSummary,
            gpuSummary: this.benchmarkGpuSummary,
            durationSecPerDevice: 15,
            results: [...this.benchmarkCollectedRows],
            meanLatencyMs: primary?.meanLatencyMs ?? 0,
            p50LatencyMs: primary?.p50LatencyMs ?? 0,
            p95LatencyMs: primary?.p95LatencyMs ?? 0,
            poseFps: primary?.poseFps ?? 0,
            timestampIso: nowDate.toISOString(),
          };
          if (this.delegate !== this.benchmarkOrigDelegate) {
            this.benchmarkSwitching = true;
            void this.createLandmarkerForDelegate(this.benchmarkOrigDelegate).then((actual) => {
              this.telemetry.delegate = actual;
              this.benchmarkSwitching = false;
              this.emit();
            });
          }
          this.benchmarkDoneCb?.(exportPayload);
          this.benchmarkDoneCb = null;
        }
      }
    }

    if (flagChanged || now - this.lastEmitTimestamp < 20 || this.benchmarkActive) {
      this.emit();
    }
  }

  private drawPreview(
    video: HTMLVideoElement,
    landmarks: LandmarkPoint[] | null
  ) {
    const canvas = this.previewCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, w, h);

    if (this.highContrastPreview) {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.35)';
      ctx.fillRect(0, 0, w, h);
    }

    if (landmarks) {
      ctx.strokeStyle = this.highContrastPreview ? '#FACC15' : '#38BDF8';
      ctx.lineWidth = this.highContrastPreview ? 3 : 2;
      for (const conn of PoseLandmarker.POSE_CONNECTIONS) {
        const a = landmarks[conn.start];
        const b = landmarks[conn.end];
        if (!a || !b) continue;
        ctx.beginPath();
        ctx.moveTo(a.x * w, a.y * h);
        ctx.lineTo(b.x * w, b.y * h);
        ctx.stroke();
      }
      const keyIndices = [0, 11, 12, 15, 16];
      ctx.fillStyle = this.highContrastPreview ? '#22D3EE' : '#FACC15';
      for (const idx of keyIndices) {
        const pt = landmarks[idx];
        if (!pt) continue;
        ctx.beginPath();
        ctx.arc(pt.x * w, pt.y * h, idx === 15 || idx === 16 ? 5 : 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

export const poseEngine = new PoseEngine();
