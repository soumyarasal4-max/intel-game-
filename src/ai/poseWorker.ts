/// <reference lib="webworker" />
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

export type WorkerDelegate = 'GPU' | 'CPU';

interface InitMsg {
  type: 'init';
  delegate: WorkerDelegate;
  wasmBase?: string;
  modelUrl?: string;
}

interface FrameMsg {
  type: 'frame';
  bitmap: ImageBitmap;
  capturedAtMs: number;
}

interface CloseMsg {
  type: 'close';
}

type WorkerInMsg = InitMsg | FrameMsg | CloseMsg;

let visionFileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
let landmarker: PoseLandmarker | null = null;
let activeDelegate: WorkerDelegate = 'GPU';

function resolveWorkerMediapipeUrls() {
  const origin =
    typeof self !== 'undefined' && self.location?.origin
      ? self.location.origin
      : 'http://localhost';
  const rawBase = new URL(import.meta.env.BASE_URL, origin).href;
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return {
    wasmBase: new URL('mediapipe/wasm', base).href,
    modelUrl: new URL('mediapipe/models/pose_landmarker_lite.task', base).href,
  };
}

async function initLandmarker(
  preferred: WorkerDelegate,
  wasmBaseArg?: string,
  modelUrlArg?: string
) {
  const fallbackUrls = resolveWorkerMediapipeUrls();
  const wasmBase = wasmBaseArg || fallbackUrls.wasmBase;
  const modelAssetPath = modelUrlArg || fallbackUrls.modelUrl;

  if (!visionFileset) {
    visionFileset = await FilesetResolver.forVisionTasks(wasmBase);
  }
  if (landmarker) {
    try {
      landmarker.close();
    } catch {
      // Ignore close error
    }
    landmarker = null;
  }

  try {
    landmarker = await PoseLandmarker.createFromOptions(visionFileset, {
      baseOptions: {
        modelAssetPath,
        delegate: preferred,
      },
      runningMode: 'IMAGE',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    activeDelegate = preferred;
    console.info(`[Lean Rider] MediaPipe PoseLandmarker loaded (worker/${activeDelegate})`);
    self.postMessage({ type: 'ready', delegate: activeDelegate });
  } catch (gpuErr) {
    if (preferred === 'GPU') {
      try {
        landmarker = await PoseLandmarker.createFromOptions(visionFileset, {
          baseOptions: {
            modelAssetPath,
            delegate: 'CPU',
          },
          runningMode: 'IMAGE',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        activeDelegate = 'CPU';
        console.info('[Lean Rider] MediaPipe PoseLandmarker loaded (worker/CPU)');
        self.postMessage({ type: 'ready', delegate: 'CPU' });
        return;
      } catch (cpuErr) {
        console.error('[Lean Rider] Worker PoseLandmarker CPU fallback failed:', cpuErr);
        const msg = cpuErr instanceof Error ? cpuErr.message : String(cpuErr);
        self.postMessage({ type: 'init_error', error: msg });
        return;
      }
    }
    console.error('[Lean Rider] Worker PoseLandmarker init failed:', gpuErr);
    const msg = gpuErr instanceof Error ? gpuErr.message : String(gpuErr);
    self.postMessage({ type: 'init_error', error: msg });
  }
}

self.onmessage = async (event: MessageEvent<WorkerInMsg>) => {
  const msg = event.data;
  if (msg.type === 'init') {
    try {
      await initLandmarker(msg.delegate, msg.wasmBase, msg.modelUrl);
    } catch (err) {
      console.error('[Lean Rider] Worker init error:', err);
      const text = err instanceof Error ? err.message : String(err);
      self.postMessage({ type: 'init_error', error: text });
    }
    return;
  }

  if (msg.type === 'frame') {
    const { bitmap, capturedAtMs } = msg;
    if (!landmarker) {
      bitmap.close();
      self.postMessage({
        type: 'result',
        landmarks: null,
        inferMs: 0,
        capturedAtMs,
        delegate: activeDelegate,
      });
      return;
    }

    const t0 = performance.now();
    try {
      const result = landmarker.detect(bitmap);
      const inferMs = performance.now() - t0;
      const lm = result.landmarks?.[0] ?? null;
      const compact = lm
        ? lm.map((p) => ({
            x: p.x,
            y: p.y,
            z: p.z,
            visibility: p.visibility ?? 1,
          }))
        : null;
      self.postMessage({
        type: 'result',
        landmarks: compact,
        inferMs,
        capturedAtMs,
        delegate: activeDelegate,
      });
    } catch {
      self.postMessage({
        type: 'result',
        landmarks: null,
        inferMs: performance.now() - t0,
        capturedAtMs,
        delegate: activeDelegate,
      });
    } finally {
      bitmap.close();
    }
    return;
  }

  if (msg.type === 'close') {
    if (landmarker) {
      try {
        landmarker.close();
      } catch {
        // Ignore
      }
      landmarker = null;
    }
  }
};
