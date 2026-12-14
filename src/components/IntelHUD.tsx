import React, { useEffect, useRef, useState } from 'react';
import { Cpu, Download, Play, Wifi, WifiOff, X } from 'lucide-react';
import {
  buildBenchmarkSvg,
  formatBenchmarkMarkdown,
  StoredBenchmarkReport,
} from '../ai/benchmarkStore';
import { selectInferenceDevice } from '../ai/deviceSelection';
import { HonestGpuInfo, getBrowserCpuSummary } from '../ai/gpuInfo';
import { IntelModeState, intelWsClient } from '../ai/intelWsClient';
import { PoseTelemetry } from '../ai/poseEngine';

interface IntelHUDProps {
  visible: boolean;
  onClose: () => void;
  onOpenCompare?: () => void;
  onRunBenchmark: () => void;
  gpuInfo: HonestGpuInfo;
  telemetry: PoseTelemetry;
  intelState: IntelModeState;
  storedReport: StoredBenchmarkReport | null;
  renderFps: number;
  droppedFrames: number;
  dropRatePct: number;
  difficultyLevel: number;
  difficultyLabel: string;
  crashRatePct: number;
  laneChangesPerMin: number;
  controlMode: 'pose' | 'keyboard';
}

interface TelemetrySample {
  t: number;
  inferMs: number;
  gameFps: number;
}

function RollingTelemetryGraph({ samples }: { samples: TelemetrySample[] }) {
  const width = 336;
  const height = 68;
  if (samples.length < 2) {
    return (
      <div className="h-[68px] flex items-center justify-center rounded-lg border border-slate-800 bg-slate-950/70 text-[11px] text-slate-500">
        Collecting 30s live timer samples...
      </div>
    );
  }

  const maxMs = Math.max(30, ...samples.map((s) => s.inferMs));
  const fpsPath = samples
    .map((s, idx) => {
      const x = (idx / Math.max(1, samples.length - 1)) * (width - 8) + 4;
      const y = height - 6 - (Math.min(75, Math.max(0, s.gameFps)) / 75) * (height - 14);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const msPath = samples
    .map((s, idx) => {
      const x = (idx / Math.max(1, samples.length - 1)) * (width - 8) + 4;
      const y = height - 6 - (Math.min(maxMs, Math.max(0, s.inferMs)) / maxMs) * (height - 14);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2">
      <div className="flex items-center justify-between text-[10px] font-mono-num mb-1">
        <span className="text-emerald-400">Game FPS (0–75)</span>
        <span className="text-slate-400">Last 30s</span>
        <span className="text-sky-400">Infer ms (0–{Math.round(maxMs)})</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-14 overflow-visible">
        <line x1="4" y1={height - 6} x2={width - 4} y2={height - 6} stroke="#1E293B" strokeWidth="1" />
        <path d={fpsPath} fill="none" stroke="#34D399" strokeWidth="1.8" strokeLinejoin="round" />
        <path d={msPath} fill="none" stroke="#38BDF8" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export const IntelHUD: React.FC<IntelHUDProps> = ({
  visible,
  onClose,
  onOpenCompare,
  onRunBenchmark,
  gpuInfo,
  telemetry,
  intelState,
  storedReport,
  renderFps,
  droppedFrames,
  dropRatePct,
  difficultyLevel,
  difficultyLabel,
  crashRatePct,
  laneChangesPerMin,
  controlMode,
}) => {
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [graphSamples, setGraphSamples] = useState<TelemetrySample[]>([]);
  const browserCpu = getBrowserCpuSummary();

  const usingHelper = intelState.enabled && intelState.connected;
  const activeAvg30 = usingHelper ? intelState.avg30LatencyMs : telemetry.avg30LatencyMs;
  const activeP95 = usingHelper ? intelState.p95LatencyMs : telemetry.p95LatencyMs;
  const activeE2E = usingHelper ? intelState.e2eLatencyMs : telemetry.e2eLatencyMs;
  const activePoseFps = usingHelper ? intelState.poseFps : telemetry.poseFps;

  const latestMetricsRef = useRef({ inferMs: 0, gameFps: 60 });
  latestMetricsRef.current = { inferMs: activeAvg30, gameFps: renderFps };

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

  // Sample real timer telemetry every 500ms for a 30-second rolling chart (60 samples)
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setGraphSamples((prev) => {
        const next = [
          ...prev.filter((s) => now - s.t <= 30_000),
          {
            t: now,
            inferMs: Number(latestMetricsRef.current.inferMs.toFixed(2)),
            gameFps: latestMetricsRef.current.gameFps,
          },
        ];
        return next.slice(-60);
      });
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  if (!visible) return null;

  const selection = selectInferenceDevice({
    openVinoConnected: usingHelper,
    openVinoDevices: intelState.availableDevices,
    openVinoActiveDevice: intelState.activeDevice,
    openVinoDeviceNames: intelState.deviceNames,
    cameraAvailable: usingHelper || telemetry.cameraActive,
    browserGpuAvailable: telemetry.ready && telemetry.delegate === 'GPU',
    browserWasmAvailable: telemetry.ready && !telemetry.modelLoadFailed,
    forceKeyboard: controlMode === 'keyboard' && !usingHelper,
  });

  const displayCpu = usingHelper && intelState.cpuModel ? intelState.cpuModel : browserCpu;
  const cpuUtilText =
    usingHelper && intelState.cpuUtilPct !== null
      ? `${intelState.cpuUtilPct.toFixed(1)}%`
      : 'unavailable in browser';

  const benchRows = storedReport
    ? Object.values(storedReport.entries).filter((r): r is NonNullable<typeof r> => Boolean(r))
    : [];

  const downloadText = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside
      aria-label="Intel AI PC Telemetry"
      className="fixed bottom-4 left-4 z-40 w-[400px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] overflow-y-auto rounded-xl border border-slate-700 bg-slate-900/95 p-4 text-slate-100 shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
          <span className="font-display text-sm font-bold text-slate-50 whitespace-nowrap">
            Intel Live Telemetry
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono-num text-xs text-slate-400">T / F2</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close telemetry panel"
            className="p-1.5 rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Intel Mode Toggle (OpenVINO ws://localhost:8765 vs Off-Main-Thread Browser Worker) */}
      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/75 px-3 py-2 text-xs">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={intelState.enabled}
            onChange={(e) => intelWsClient.setEnabled(e.target.checked)}
            className="h-4 w-4 accent-sky-400"
          />
          <span className="font-bold text-slate-100">Intel Mode (OpenVINO)</span>
        </label>
        <span
          className={`font-mono-num text-[11px] font-bold ${
            usingHelper
              ? 'text-emerald-400'
              : intelState.enabled
                ? 'text-amber-400'
                : 'text-slate-400'
          }`}
        >
          {usingHelper ? 'WS :8765' : intelState.enabled ? 'Fallback' : 'Browser'}
        </span>
      </div>

      {intelState.enabled && !usingHelper && intelState.fallbackReason && (
        <p className="mt-1 text-[11px] text-amber-300">{intelState.fallbackReason}</p>
      )}

      {usingHelper && (
        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <label htmlFor="ov-device-select" className="text-slate-400">
            OpenVINO Device
          </label>
          <select
            id="ov-device-select"
            value={intelState.activeDevice}
            onChange={(e) => intelWsClient.selectDevice(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono-num text-xs font-bold text-sky-400 focus:border-sky-400 focus:outline-none"
          >
            {(intelState.availableDevices.length > 0
              ? intelState.availableDevices
              : ['NPU', 'GPU', 'CPU']
            ).map((dev) => (
              <option key={dev} value={dev}>
                {dev}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="mt-2.5 space-y-1 text-xs border-t border-slate-800 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">CPU Model</span>
          <span className="font-mono-num text-slate-200 truncate max-w-[220px]" title={displayCpu}>
            {displayCpu}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">Active Device</span>
          <span
            className="font-mono-num font-bold text-sky-400 truncate max-w-[220px]"
            title={selection.runtimeLabel}
          >
            {selection.tier} · {selection.runtimeLabel}
          </span>
        </div>

        <p className="text-[11px] text-slate-400 leading-snug">
          {usingHelper && intelState.deviceChoiceReason
            ? intelState.deviceChoiceReason
            : selection.reason}
        </p>

        {!usingHelper && controlMode === 'pose' && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Execution Thread</span>
            <span className="font-mono-num text-emerald-300">{telemetry.executionMode}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">GPU Adapter</span>
          <span className="font-mono-num text-slate-300 truncate max-w-[220px]" title={gpuInfo.summary}>
            {gpuInfo.summary}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">Pose Infer (30f avg / p95)</span>
          <span className="font-mono-num text-slate-100 font-semibold">
            {activeAvg30.toFixed(1)} ms / {activeP95.toFixed(1)} ms
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">E2E Gesture Latency</span>
          <span className="font-mono-num text-slate-100">{activeE2E.toFixed(1)} ms</span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">Game / Webcam FPS</span>
          <span className="font-mono-num text-slate-100">
            {renderFps} FPS · {activePoseFps.toFixed(0)} FPS
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">Frame Drops (&lt;40 FPS)</span>
          <span
            className={`font-mono-num font-semibold ${
              droppedFrames > 0 ? 'text-amber-300' : 'text-emerald-400'
            }`}
          >
            {droppedFrames} ({dropRatePct.toFixed(1)}%)
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">CPU Utilization</span>
          <span className="font-mono-num text-slate-300">{cpuUtilText}</span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">Adaptive Difficulty</span>
          <span className="font-mono-num font-semibold text-amber-300">
            Lv {difficultyLevel} ({difficultyLabel}) · Crash {crashRatePct}% · {laneChangesPerMin}/m
          </span>
        </div>
      </div>

      {/* 30-second rolling Inference ms & Game FPS sparkline */}
      <div className="mt-2.5">
        <RollingTelemetryGraph samples={graphSamples} />
      </div>

      {/* Measured 15-Second Multi-Device Benchmark Table */}
      {benchRows.length > 0 && storedReport && (
        <div className="mt-2.5 border-t border-slate-800 pt-2 text-[11px]">
          <div className="flex items-center justify-between mb-1">
            <span className="font-bold text-slate-200">
              Measured ({storedReport.machineName} · {storedReport.date})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadText(
                    JSON.stringify(storedReport, null, 2),
                    'results.json',
                    'application/json'
                  )
                }
                className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-semibold cursor-pointer"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadText(
                    formatBenchmarkMarkdown(storedReport),
                    'results.md',
                    'text/markdown'
                  )
                }
                className="text-sky-400 hover:text-sky-300 font-semibold cursor-pointer"
              >
                MD
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadText(
                    buildBenchmarkSvg(storedReport),
                    'results.svg',
                    'image/svg+xml'
                  )
                }
                className="text-sky-400 hover:text-sky-300 font-semibold cursor-pointer"
              >
                SVG
              </button>
            </div>
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-800">
            <table className="w-full text-left font-mono-num">
              <thead className="bg-slate-950 text-slate-400">
                <tr>
                  <th className="px-2 py-1">Dev</th>
                  <th className="px-2 py-1 text-right">Avg</th>
                  <th className="px-2 py-1 text-right">p95</th>
                  <th className="px-2 py-1 text-right">Pose</th>
                  <th className="px-2 py-1 text-right">Game</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 bg-slate-950/60 text-slate-200">
                {benchRows.map((row) => (
                  <tr key={row.slot}>
                    <td className="px-2 py-1 font-bold text-sky-300">{row.slot}</td>
                    <td className="px-2 py-1 text-right">{row.meanLatencyMs}</td>
                    <td className="px-2 py-1 text-right">{row.p95LatencyMs}</td>
                    <td className="px-2 py-1 text-right text-emerald-400">{row.poseFps}</td>
                    <td className="px-2 py-1 text-right text-amber-300">
                      {row.gameFps ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-800 pt-2.5 text-xs">
        <div className="flex items-center gap-1.5">
          {online ? (
            <>
              <Wifi className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
              <span className="text-slate-300">On-device AI</span>
            </>
          ) : (
            <>
              <WifiOff className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span className="font-semibold text-emerald-400">Offline active</span>
            </>
          )}
        </div>
        <span className="text-slate-400">Camera video never uploaded/stored</span>
      </div>

      <div className="mt-2.5 space-y-2">
        <button
          type="button"
          onClick={onRunBenchmark}
          disabled={
            usingHelper ? intelState.benchmarkRunning : telemetry.benchmarkProgress !== null
          }
          className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 whitespace-nowrap cursor-pointer"
        >
          <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {usingHelper
              ? intelState.benchmarkRunning
                ? 'Running 15s/Device OpenVINO Benchmark...'
                : 'Run 15s Multi-Device Benchmark'
              : telemetry.benchmarkProgress !== null
                ? `Benchmarking ${telemetry.benchmarkStageLabel ?? ''}`
                : 'Run 15s Benchmark (GPU + WASM)'}
          </span>
        </button>

        {onOpenCompare && (
          <button
            type="button"
            onClick={onOpenCompare}
            className="w-full min-h-[36px] rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
          >
            View Measured Hardware Benchmark Table
          </button>
        )}
      </div>
    </aside>
  );
};
