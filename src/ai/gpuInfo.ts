export interface HonestGpuInfo {
  available: boolean;
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  summary: string;
}

interface GPUAdapterInfoLike {
  vendor?: string;
  architecture?: string;
  device?: string;
  description?: string;
}

interface GPUAdapterLike {
  info?: GPUAdapterInfoLike;
  requestAdapterInfo?: () => Promise<GPUAdapterInfoLike>;
}

interface GpuLike {
  requestAdapter: (options?: { powerPreference?: string }) => Promise<GPUAdapterLike | null>;
}

export async function getHonestGpuInfo(): Promise<HonestGpuInfo> {
  try {
    const gpu = (navigator as unknown as { gpu?: GpuLike }).gpu;
    if (!gpu || typeof gpu.requestAdapter !== 'function') {
      return {
        available: false,
        vendor: 'Unavailable',
        architecture: 'WebGPU not exposed',
        device: 'Browser fallback',
        description: 'Using WebGL / WASM CPU path',
        summary: 'WebGPU unavailable (WebGL / WASM)',
      };
    }

    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      return {
        available: false,
        vendor: 'No GPU Adapter',
        architecture: 'Software / Restricted',
        device: 'Browser fallback',
        description: 'Adapter returned null',
        summary: 'No WebGPU adapter (WASM / WebGL)',
      };
    }

    let info: GPUAdapterInfoLike | undefined = adapter.info;
    if (!info && typeof adapter.requestAdapterInfo === 'function') {
      info = await adapter.requestAdapterInfo();
    }

    const vendor = info?.vendor?.trim() || 'Unknown Vendor';
    const architecture = info?.architecture?.trim() || 'Unknown Arch';
    const device = info?.device?.trim() || '';
    const description = info?.description?.trim() || '';

    const parts = [vendor, architecture, device || description].filter(
      (p) => p && p !== 'Unknown Vendor' && p !== 'Unknown Arch'
    );

    return {
      available: true,
      vendor,
      architecture,
      device,
      description,
      summary: parts.length > 0 ? parts.join(' · ') : 'WebGPU Adapter Ready',
    };
  } catch {
    return {
      available: false,
      vendor: 'Unavailable',
      architecture: 'Browser restricted',
      device: '',
      description: 'Could not query navigator.gpu',
      summary: 'WebGPU query restricted',
    };
  }
}

export function getBrowserCpuSummary(): string {
  if (typeof navigator === 'undefined') return 'Browser JS Host';
  const cores = navigator.hardwareConcurrency;
  const plat = (navigator as unknown as { userAgentData?: { platform?: string } }).userAgentData
    ?.platform;
  const os = plat || (navigator.userAgent.includes('Windows') ? 'Windows PC' : 'Local PC');
  return cores ? `${os} · ${cores} Logical Cores` : os;
}
