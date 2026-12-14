import React from 'react';
import { Award, Cpu, Download, Laptop, Play, Trash2, X } from 'lucide-react';
import {
  BenchmarkSlot,
  buildBenchmarkSvg,
  buildWhyThisMattersLine,
  formatBenchmarkMarkdown,
  StoredBenchmarkReport,
} from '../ai/benchmarkStore';
import { IntelModeState } from '../ai/intelWsClient';
import { PoseTelemetry } from '../ai/poseEngine';

interface PcComparisonModalProps {
  report: StoredBenchmarkReport | null;
  intelState: IntelModeState;
  telemetry: PoseTelemetry;
  machineName: string;
  onRunBenchmark: () => void;
  onClearReport: () => void;
  onClose: () => void;
}

function downloadText(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const PcComparisonModal: React.FC<PcComparisonModalProps> = ({
  report,
  intelState,
  telemetry,
  machineName,
  onRunBenchmark,
  onClearReport,
  onClose,
}) => {
  const usingHelper = intelState.enabled && intelState.connected;
  const benchmarkBusy = usingHelper
    ? intelState.benchmarkRunning
    : telemetry.benchmarkProgress !== null;

  const slots: Array<{
    slot: BenchmarkSlot;
    label: string;
    availability: 'available' | 'missing' | 'unknown';
  }> = [
    {
      slot: 'NPU',
      label: 'Intel NPU (OpenVINO)',
      availability: usingHelper
        ? intelState.availableDevices.includes('NPU')
          ? 'available'
          : 'missing'
        : 'unknown',
    },
    {
      slot: 'iGPU',
      label: 'Intel iGPU (OpenVINO / WebGPU)',
      availability: usingHelper
        ? intelState.availableDevices.includes('GPU')
          ? 'available'
          : 'missing'
        : telemetry.delegate === 'GPU'
          ? 'available'
          : 'unknown',
    },
    {
      slot: 'CPU',
      label: 'CPU (OpenVINO)',
      availability: usingHelper
        ? intelState.availableDevices.includes('CPU')
          ? 'available'
          : 'missing'
        : 'unknown',
    },
    {
      slot: 'WASM',
      label: 'Browser WASM (MediaPipe CPU)',
      availability: 'available',
    },
  ];

  const entries = report?.entries ?? {};
  const whyLine = buildWhyThisMattersLine(
    entries,
    report?.machineName || machineName
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-4xl rounded-3xl border border-slate-700/80 bg-gradient-to-b from-slate-900 to-slate-950 p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-6 w-6 text-sky-400" aria-hidden="true" />
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-50">
                Measured Hardware Benchmarks (15s / Device)
              </h2>
              <p className="text-xs text-slate-400 font-mono-num">
                Machine: {report?.machineName || machineName} · Date:{' '}
                {report?.date || 'not tested yet'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close benchmark comparison modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 text-xs text-slate-300">
          Every number below is measured directly on-device with real timers—no estimated FPS, latency, or power claims.
        </p>

        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-300">
              <tr>
                <th className="px-4 py-3 font-semibold">Hardware / Runtime</th>
                <th className="px-4 py-3 font-semibold">Detected Device</th>
                <th className="px-4 py-3 font-semibold text-right">Avg ms</th>
                <th className="px-4 py-3 font-semibold text-right">p95 ms</th>
                <th className="px-4 py-3 font-semibold text-right">Pose FPS</th>
                <th className="px-4 py-3 font-semibold text-right">Game FPS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 font-mono-num">
              {slots.map(({ slot, label, availability }) => {
                const measured = entries[slot];
                const notAvailable = !measured && availability === 'missing';
                return (
                  <tr
                    key={slot}
                    className={
                      slot === 'NPU' && measured
                        ? 'bg-sky-500/10 text-slate-100'
                        : 'bg-slate-900 text-slate-300'
                    }
                  >
                    <td className="px-4 py-3 font-sans font-semibold whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {slot === 'NPU' ? (
                          <Award className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <Laptop className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
                        )}
                        <span>{label}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-300 max-w-[220px] truncate">
                      {measured ? (
                        measured.deviceName
                      ) : notAvailable ? (
                        <span className="text-slate-500">not available on this machine</span>
                      ) : (
                        <span className="text-amber-300/90">not tested</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {measured ? `${measured.meanLatencyMs} ms` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {measured ? `${measured.p95LatencyMs} ms` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-emerald-400">
                      {measured ? measured.poseFps : '—'}
                    </td>
                    <td className="px-4 py-3 text-right text-sky-300">
                      {measured?.gameFps !== undefined ? measured.gameFps : '—'}
                    </td>
                  </tr>
                );
              })}

              <tr className="bg-slate-950/70 text-slate-500">
                <td className="px-4 py-2.5 font-sans">Apple Silicon Mac</td>
                <td className="px-4 py-2.5" colSpan={5}>
                  not tested on this machine
                </td>
              </tr>
              <tr className="bg-slate-950/70 text-slate-500">
                <td className="px-4 py-2.5 font-sans">Other Non-Intel / Legacy PC</td>
                <td className="px-4 py-2.5" colSpan={5}>
                  not tested on this machine
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Dynamic "Why this matters" based solely on measured entries */}
        <div className="mt-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-100">
          <span className="font-bold text-sky-300">Why this matters: </span>
          <span>{whyLine}</span>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={benchmarkBusy}
              onClick={onRunBenchmark}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {benchmarkBusy
                  ? telemetry.benchmarkStageLabel || 'Running 15s Benchmark...'
                  : 'Run 15s Benchmark'}
              </span>
            </button>

            {report && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    downloadText(
                      JSON.stringify(report, null, 2),
                      'results.json',
                      'application/json'
                    )
                  }
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>results.json</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadText(
                      formatBenchmarkMarkdown(report),
                      'results.md',
                      'text/markdown'
                    )
                  }
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>results.md</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadText(
                      buildBenchmarkSvg(report),
                      'results.svg',
                      'image/svg+xml'
                    )
                  }
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>chart.svg</span>
                </button>
                <button
                  type="button"
                  onClick={onClearReport}
                  aria-label="Clear saved benchmark results"
                  className="min-h-[42px] inline-flex items-center gap-1 rounded-xl border border-slate-800 px-3 py-2 text-slate-400 hover:text-rose-300 hover:bg-slate-900 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-5 py-2 rounded-xl border border-slate-700 bg-slate-800 text-xs font-bold text-slate-100 hover:bg-slate-700 whitespace-nowrap cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
