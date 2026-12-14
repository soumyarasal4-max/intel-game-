/**
 * Stores and exports real measured 15-second pose benchmarks across devices
 * (OpenVINO NPU / GPU / CPU and Browser iGPU / WASM). Never fabricates numbers.
 */

export type BenchmarkSlot = 'NPU' | 'iGPU' | 'CPU' | 'WASM';

export interface MeasuredBenchmarkEntry {
  slot: BenchmarkSlot;
  runtime: string;
  deviceName: string;
  machineName: string;
  date: string;
  durationSec: number;
  samples: number;
  meanLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  poseFps: number;
  gameFps?: number;
}

export interface StoredBenchmarkReport {
  machineName: string;
  cpuModel: string;
  date: string;
  entries: Partial<Record<BenchmarkSlot, MeasuredBenchmarkEntry>>;
}

const STORAGE_KEY = 'lean_rider_measured_benchmarks_v1';

export function loadStoredBenchmarks(): StoredBenchmarkReport | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredBenchmarkReport;
  } catch {
    return null;
  }
}

export function saveMeasuredBenchmarks(
  machineName: string,
  cpuModel: string,
  date: string,
  incoming: MeasuredBenchmarkEntry[]
): StoredBenchmarkReport {
  const existing = loadStoredBenchmarks();
  const next: StoredBenchmarkReport = {
    machineName: machineName || existing?.machineName || 'Local PC',
    cpuModel: cpuModel || existing?.cpuModel || 'Unknown CPU',
    date: date || new Date().toISOString().slice(0, 10),
    entries: { ...(existing?.entries ?? {}) },
  };
  for (const item of incoming) {
    next.entries[item.slot] = item;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearStoredBenchmarks(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function mapRawDeviceToSlot(device: string, isOpenVino: boolean): BenchmarkSlot {
  const upper = device.toUpperCase();
  if (upper.includes('NPU')) return 'NPU';
  if (upper.includes('GPU') || upper.includes('WEBGPU') || upper.includes('WEBGL')) return 'iGPU';
  if (!isOpenVino || upper.includes('WASM')) return 'WASM';
  return 'CPU';
}

export function buildWhyThisMattersLine(
  entries: Partial<Record<BenchmarkSlot, MeasuredBenchmarkEntry>>,
  machineName: string
): string {
  const npu = entries.NPU;
  const igpu = entries.iGPU;
  const cpu = entries.CPU;
  const wasm = entries.WASM;
  const baseline = wasm ?? cpu;

  if (npu && baseline) {
    const gameNote =
      npu.gameFps !== undefined ? ` while rendering at ${npu.gameFps} game FPS` : '';
    return `Measured on ${machineName}: NPU averaged ${npu.meanLatencyMs} ms (${npu.poseFps} pose FPS)${gameNote}, compared to ${baseline.meanLatencyMs} ms on ${baseline.slot}.`;
  }
  if (igpu && baseline) {
    const gameNote =
      igpu.gameFps !== undefined ? ` with ${igpu.gameFps} game FPS` : '';
    return `Measured on ${machineName}: iGPU averaged ${igpu.meanLatencyMs} ms (${igpu.poseFps} pose FPS)${gameNote} vs. ${baseline.meanLatencyMs} ms on ${baseline.slot}.`;
  }
  const anyEntry = npu ?? igpu ?? cpu ?? wasm;
  if (anyEntry) {
    const gameNote =
      anyEntry.gameFps !== undefined ? ` at ${anyEntry.gameFps} game FPS` : '';
    return `Measured on ${machineName}: ${anyEntry.slot} averaged ${anyEntry.meanLatencyMs} ms (p95 ${anyEntry.p95LatencyMs} ms, ${anyEntry.poseFps} pose FPS)${gameNote}.`;
  }
  return 'Not yet benchmarked on this machine — run the 15s benchmark to populate measured latency and FPS evidence.';
}

export function formatBenchmarkMarkdown(report: StoredBenchmarkReport | null): string {
  if (!report) {
    return '# Lean Rider — Measured Hardware Benchmarks\n\nNo benchmark run recorded yet.\n';
  }
  const slots: BenchmarkSlot[] = ['NPU', 'iGPU', 'CPU', 'WASM'];
  const lines = [
    '# Lean Rider — Measured Hardware Benchmarks',
    '',
    `- **Machine**: \`${report.machineName}\``,
    `- **CPU**: \`${report.cpuModel}\``,
    `- **Date**: \`${report.date}\``,
    '',
    '| Device | Runtime / Hardware | Mean (ms) | p95 (ms) | Pose FPS | Game FPS | Status |',
    '| :--- | :--- | :---: | :---: | :---: | :---: | :--- |',
  ];
  for (const s of slots) {
    const e = report.entries[s];
    if (e) {
      lines.push(
        `| ${s} | ${e.deviceName} | ${e.meanLatencyMs} | ${e.p95LatencyMs} | ${e.poseFps} | ${
          e.gameFps ?? 'n/a'
        } | measured (${e.durationSec}s) |`
      );
    } else {
      lines.push(`| ${s} | — | — | — | — | — | not tested |`);
    }
  }
  lines.push('| Apple Silicon Mac | — | — | — | — | — | not tested |');
  lines.push('| Legacy Non-AI PC | — | — | — | — | — | not tested |');
  lines.push('');
  lines.push(`> ${buildWhyThisMattersLine(report.entries, report.machineName)}`);
  return lines.join('\n') + '\n';
}

export function buildBenchmarkSvg(report: StoredBenchmarkReport | null): string {
  const slots: BenchmarkSlot[] = ['NPU', 'iGPU', 'CPU', 'WASM'];
  const entries = slots
    .map((s) => report?.entries[s])
    .filter((e): e is MeasuredBenchmarkEntry => Boolean(e));

  const maxFps = Math.max(...entries.map((e) => e.poseFps), 1);
  const height = 84 + Math.max(1, entries.length) * 44;
  const rows = entries
    .map((e, idx) => {
      const y = 58 + idx * 44;
      const w = Math.max(8, Math.round((e.poseFps / maxFps) * 300));
      const color =
        e.slot === 'NPU'
          ? '#38BDF8'
          : e.slot === 'iGPU'
            ? '#34D399'
            : e.slot === 'CPU'
              ? '#FBBF24'
              : '#94A3B8';
      const gNote = e.gameFps !== undefined ? `, ${e.gameFps} game FPS` : '';
      return `<text x="16" y="${y + 18}" fill="#E2E8F0" font-family="monospace" font-size="13" font-weight="bold">${e.slot}</text><rect x="76" y="${y + 4}" width="${w}" height="18" rx="4" fill="${color}" /><text x="${84 + w}" y="${y + 18}" fill="#F8FAFC" font-family="monospace" font-size="12">${e.poseFps} pose FPS (${e.meanLatencyMs} ms, p95 ${e.p95LatencyMs} ms${gNote})</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="${height}" viewBox="0 0 720 ${height}"><rect width="720" height="${height}" fill="#0F172A" rx="12" /><text x="16" y="26" fill="#F8FAFC" font-family="sans-serif" font-size="14" font-weight="bold">Lean Rider Measured Benchmarks — ${report?.machineName ?? 'Unmeasured'} (${report?.date ?? 'n/a'})</text><text x="16" y="42" fill="#94A3B8" font-family="monospace" font-size="11">${report?.cpuModel ?? 'Run 15s benchmark first'}</text>${rows}</svg>`;
}
