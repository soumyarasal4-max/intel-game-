export interface IntelDeviceMetrics {
  device: string;
  samples: number;
  lastMs: number;
  avg30Ms: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  poseFps: number;
}

export interface IntelBenchmarkRow {
  device: string;
  deviceName?: string;
  samples: number;
  meanLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  poseFps: number;
  gameFps?: number;
}

export interface IntelModeState {
  enabled: boolean;
  connected: boolean;
  connecting: boolean;
  machineName: string;
  cpuModel: string;
  availableDevices: string[];
  deviceNames: Record<string, string>;
  activeDevice: string;
  activeDeviceName: string;
  deviceChoiceReason: string;
  modelName: string;
  poseDetected: boolean;
  isDistracted: boolean;
  steerValue: number;
  speedGesture: 'accel' | 'brake' | 'neutral';
  shieldGesture: boolean;
  lastLatencyMs: number;
  avg30LatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  e2eLatencyMs: number;
  cpuUtilPct: number | null;
  poseFps: number;
  fallbackReason: string | null;
  deviceLogs: Record<string, IntelDeviceMetrics>;
  benchmarkRunning: boolean;
  benchmarkMachineName: string;
  benchmarkDate: string;
  benchmarkDurationSec: number;
  benchmarkResults: IntelBenchmarkRow[];
}

interface HelperPayload {
  type?: string;
  machineName?: string;
  date?: string;
  cpuModel?: string;
  devices?: string[];
  deviceNames?: Record<string, string>;
  activeDevice?: string;
  activeDeviceName?: string;
  deviceChoiceReason?: string;
  model?: string;
  steer?: number;
  speedGesture?: 'accel' | 'brake' | 'neutral';
  shieldGesture?: boolean;
  latencyMs?: number;
  pipelineMs?: number;
  cpuUtilPct?: number | null;
  poseFps?: number;
  poseDetected?: boolean;
  isDistracted?: boolean;
  durationSecPerDevice?: number;
  results?: IntelBenchmarkRow[];
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

class IntelWsClient {
  private ws: WebSocket | null = null;
  private url = 'ws://localhost:8765';
  private listeners = new Set<(s: IntelModeState) => void>();
  private latencyByDevice: Record<string, number[]> = {};
  private reconnectTimer = 0;
  private benchFpsTimer = 0;
  private benchGameFpsSamples: number[] = [];

  public steerRef = { current: 0 };
  public speedInputRef = { current: 0 };
  public shieldGestureRef = { current: false };

  private state: IntelModeState = {
    enabled: false,
    connected: false,
    connecting: false,
    machineName: '',
    cpuModel: '',
    availableDevices: [],
    deviceNames: {},
    activeDevice: 'NPU',
    activeDeviceName: '',
    deviceChoiceReason: '',
    modelName: 'yolov8n-pose (OpenVINO)',
    poseDetected: false,
    isDistracted: false,
    steerValue: 0,
    speedGesture: 'neutral',
    shieldGesture: false,
    lastLatencyMs: 0,
    avg30LatencyMs: 0,
    p50LatencyMs: 0,
    p95LatencyMs: 0,
    e2eLatencyMs: 0,
    cpuUtilPct: null,
    poseFps: 0,
    fallbackReason: null,
    deviceLogs: {},
    benchmarkRunning: false,
    benchmarkMachineName: '',
    benchmarkDate: '',
    benchmarkDurationSec: 15,
    benchmarkResults: [],
  };

  public subscribe(fn: (s: IntelModeState) => void): () => void {
    this.listeners.add(fn);
    fn({ ...this.state });
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    const snap: IntelModeState = {
      ...this.state,
      availableDevices: [...this.state.availableDevices],
      deviceNames: { ...this.state.deviceNames },
      deviceLogs: { ...this.state.deviceLogs },
      benchmarkResults: [...this.state.benchmarkResults],
    };
    this.listeners.forEach((fn) => fn(snap));
  }

  public setEnabled(enabled: boolean) {
    if (this.state.enabled === enabled) return;
    this.state.enabled = enabled;
    if (enabled) {
      this.connect();
    } else {
      this.disconnect();
    }
    this.emit();
  }

  public getState(): IntelModeState {
    return this.state;
  }

  public connect() {
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    window.clearTimeout(this.reconnectTimer);
    this.state.connecting = true;
    this.state.fallbackReason = null;
    this.emit();

    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.onopen = () => {
        this.state.connected = true;
        this.state.connecting = false;
        this.state.fallbackReason = null;
        this.emit();
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data)) as HelperPayload;
          if (data.machineName) this.state.machineName = data.machineName;
          if (data.cpuModel) this.state.cpuModel = data.cpuModel;
          if (data.deviceNames) this.state.deviceNames = data.deviceNames;

          if (data.type === 'benchmark_results' && Array.isArray(data.results)) {
            window.clearInterval(this.benchFpsTimer);
            const avgGameFps =
              this.benchGameFpsSamples.length > 0
                ? Number(
                    (
                      this.benchGameFpsSamples.reduce((a, b) => a + b, 0) /
                      this.benchGameFpsSamples.length
                    ).toFixed(1)
                  )
                : undefined;

            this.state.benchmarkRunning = false;
            this.state.benchmarkMachineName = data.machineName || this.state.machineName;
            this.state.benchmarkDate =
              data.date || new Date().toISOString().slice(0, 10);
            this.state.benchmarkDurationSec = Number(data.durationSecPerDevice ?? 15);
            this.state.benchmarkResults = data.results.map((r) => ({
              ...r,
              gameFps: r.gameFps ?? avgGameFps,
            }));
            this.emit();
            return;
          }

          if (Array.isArray(data.devices) && data.devices.length > 0) {
            this.state.availableDevices = data.devices;
          }
          if (data.activeDevice) {
            this.state.activeDevice = data.activeDevice;
          }
          if (data.activeDeviceName) {
            this.state.activeDeviceName = data.activeDeviceName;
          }
          if (data.deviceChoiceReason) {
            this.state.deviceChoiceReason = data.deviceChoiceReason;
          }
          if (data.model) {
            this.state.modelName = data.model;
          }
          if (data.cpuUtilPct !== undefined) {
            this.state.cpuUtilPct =
              data.cpuUtilPct === null ? null : Number(data.cpuUtilPct);
          }

          const steer = Math.max(-1, Math.min(1, Number(data.steer ?? 0)));
          this.steerRef.current = steer;
          this.state.steerValue = steer;
          this.state.poseDetected = Boolean(data.poseDetected);
          this.state.isDistracted = Boolean(data.isDistracted);

          const speedGesture =
            data.speedGesture === 'accel' || data.speedGesture === 'brake'
              ? data.speedGesture
              : 'neutral';
          this.state.speedGesture = speedGesture;
          this.speedInputRef.current =
            speedGesture === 'accel' ? 1 : speedGesture === 'brake' ? -1 : 0;

          const shield = Boolean(data.shieldGesture);
          this.state.shieldGesture = shield;
          this.shieldGestureRef.current = shield;

          const lat = Math.max(0, Number(data.latencyMs ?? 0));
          const pipeline = Math.max(lat, Number(data.pipelineMs ?? lat));
          const fps = Math.max(0, Number(data.poseFps ?? 0));
          const dev = this.state.activeDevice;

          if (!this.latencyByDevice[dev]) {
            this.latencyByDevice[dev] = [];
          }
          const hist = this.latencyByDevice[dev];
          hist.push(lat);
          if (hist.length > 200) hist.shift();

          const last30 = hist.slice(-30);
          const avg30 = last30.reduce((a, b) => a + b, 0) / Math.max(1, last30.length);

          const sorted = [...hist].sort((a, b) => a - b);
          const mean = hist.reduce((a, b) => a + b, 0) / hist.length;
          const p50 = percentile(sorted, 50);
          const p95 = percentile(sorted, 95);

          this.state.lastLatencyMs = lat;
          this.state.avg30LatencyMs = avg30;
          this.state.p50LatencyMs = p50;
          this.state.p95LatencyMs = p95;
          this.state.e2eLatencyMs = pipeline;
          this.state.poseFps = fps;

          this.state.deviceLogs[dev] = {
            device: dev,
            samples: hist.length,
            lastMs: Number(lat.toFixed(2)),
            avg30Ms: Number(avg30.toFixed(2)),
            meanMs: Number(mean.toFixed(2)),
            p50Ms: Number(p50.toFixed(2)),
            p95Ms: Number(p95.toFixed(2)),
            poseFps: Number(fps.toFixed(1)),
          };

          this.emit();
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        this.state.fallbackReason =
          'OpenVINO helper offline (ws://localhost:8765) · Automatic browser/keyboard fallback active';
      };

      ws.onclose = () => {
        window.clearInterval(this.benchFpsTimer);
        this.ws = null;
        this.state.connected = false;
        this.state.connecting = false;
        this.state.benchmarkRunning = false;
        this.speedInputRef.current = 0;
        this.shieldGestureRef.current = false;
        if (this.state.enabled && !this.state.fallbackReason) {
          this.state.fallbackReason =
            'OpenVINO helper disconnected · Fell back to Browser MediaPipe / Keyboard';
        }
        this.emit();
      };
    } catch {
      this.state.connected = false;
      this.state.connecting = false;
      this.state.fallbackReason = 'WebSocket blocked · Using Browser MediaPipe / Keyboard';
      this.emit();
    }
  }

  public disconnect() {
    window.clearTimeout(this.reconnectTimer);
    window.clearInterval(this.benchFpsTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.state.connected = false;
    this.state.connecting = false;
    this.state.benchmarkRunning = false;
    this.steerRef.current = 0;
    this.speedInputRef.current = 0;
    this.shieldGestureRef.current = false;
    this.emit();
  }

  public selectDevice(device: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'set_device', device }));
  }

  public runBenchmark(durationSec = 15, getGameFps?: () => number) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.state.benchmarkRunning = true;
    this.state.benchmarkResults = [];
    this.benchGameFpsSamples = [];
    window.clearInterval(this.benchFpsTimer);
    if (getGameFps) {
      this.benchFpsTimer = window.setInterval(() => {
        const fps = getGameFps();
        if (fps > 0) this.benchGameFpsSamples.push(fps);
      }, 500);
    }
    this.emit();
    this.ws.send(JSON.stringify({ type: 'run_benchmark', durationSec }));
  }
}

export const intelWsClient = new IntelWsClient();
