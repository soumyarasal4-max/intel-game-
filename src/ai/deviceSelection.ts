/**
 * Deterministic Intel-first inference device selection chain:
 *   NPU -> iGPU -> CPU -> WASM -> Keyboard
 *
 * Reads runtime device capabilities and produces both the selected device
 * tier and a human-readable explanation of why that device was chosen.
 */

export type InferenceTier = 'NPU' | 'iGPU' | 'CPU' | 'WASM' | 'Keyboard';

export interface DeviceCapabilities {
  /** Whether the local OpenVINO WebSocket helper is connected */
  openVinoConnected: boolean;
  /** OpenVINO devices reported at runtime (e.g. ['CPU', 'GPU', 'NPU']) */
  openVinoDevices: string[];
  /** Currently active OpenVINO device if connected */
  openVinoActiveDevice?: string;
  /** Friendly hardware names keyed by OpenVINO device ('NPU' | 'GPU' | 'CPU') */
  openVinoDeviceNames?: Record<string, string>;
  /** Whether a webcam is available and permitted */
  cameraAvailable: boolean;
  /** Browser GPU/WebGPU delegate succeeded for MediaPipe */
  browserGpuAvailable: boolean;
  /** Browser WASM fallback succeeded for MediaPipe */
  browserWasmAvailable: boolean;
  /** True when user explicitly selected keyboard control */
  forceKeyboard?: boolean;
}

export interface SelectedInferenceDevice {
  tier: InferenceTier;
  runtimeLabel: string;
  reason: string;
  availableTiers: InferenceTier[];
}

export const DEVICE_PRIORITY_CHAIN: InferenceTier[] = [
  'NPU',
  'iGPU',
  'CPU',
  'WASM',
  'Keyboard',
];

export function normalizeOpenVinoDevice(dev: string): 'NPU' | 'iGPU' | 'CPU' | null {
  const upper = dev.trim().toUpperCase();
  if (upper === 'NPU' || upper.startsWith('NPU.')) return 'NPU';
  if (upper === 'GPU' || upper === 'IGPU' || upper.startsWith('GPU.')) return 'iGPU';
  if (upper === 'CPU' || upper.startsWith('CPU.')) return 'CPU';
  return null;
}

export function selectInferenceDevice(
  caps: DeviceCapabilities
): SelectedInferenceDevice {
  const availableTiers: InferenceTier[] = [];

  if (caps.openVinoConnected) {
    for (const raw of caps.openVinoDevices) {
      const norm = normalizeOpenVinoDevice(raw);
      if (norm && !availableTiers.includes(norm)) {
        availableTiers.push(norm);
      }
    }
  }
  if (caps.cameraAvailable) {
    if (caps.browserGpuAvailable && !availableTiers.includes('iGPU')) {
      availableTiers.push('iGPU');
    }
    if (caps.browserWasmAvailable && !availableTiers.includes('WASM')) {
      availableTiers.push('WASM');
    }
  }
  availableTiers.push('Keyboard');

  if (caps.forceKeyboard) {
    return {
      tier: 'Keyboard',
      runtimeLabel: 'Keyboard (A / D)',
      reason: 'User selected Keyboard control mode.',
      availableTiers,
    };
  }

  // 1-3: Local OpenVINO process priority: NPU -> iGPU -> CPU
  if (caps.openVinoConnected) {
    const names = caps.openVinoDeviceNames ?? {};
    if (caps.openVinoActiveDevice) {
      const activeNorm = normalizeOpenVinoDevice(caps.openVinoActiveDevice);
      if (activeNorm === 'NPU') {
        return {
          tier: 'NPU',
          runtimeLabel: names.NPU ? `NPU (${names.NPU})` : 'NPU (OpenVINO)',
          reason: 'Selected NPU first in fallback chain (NPU -> iGPU -> CPU -> WASM -> Keyboard).',
          availableTiers,
        };
      }
      if (activeNorm === 'iGPU') {
        const npuMissing = !availableTiers.includes('NPU');
        return {
          tier: 'iGPU',
          runtimeLabel: names.GPU ? `iGPU (${names.GPU})` : 'iGPU (OpenVINO GPU)',
          reason: npuMissing
            ? 'NPU unavailable on this machine; selected OpenVINO iGPU next.'
            : 'Selected OpenVINO iGPU device.',
          availableTiers,
        };
      }
      if (activeNorm === 'CPU') {
        return {
          tier: 'CPU',
          runtimeLabel: names.CPU ? `CPU (${names.CPU})` : 'CPU (OpenVINO)',
          reason:
            'Neither NPU nor iGPU selected in OpenVINO; running native OpenVINO CPU inference.',
          availableTiers,
        };
      }
    }
  }

  // 4: Browser off-main-thread MediaPipe (GPU delegate or WASM)
  if (!caps.cameraAvailable) {
    return {
      tier: 'Keyboard',
      runtimeLabel: 'Keyboard Fallback',
      reason: 'Webcam unavailable or permission denied; automatically using Keyboard fallback.',
      availableTiers,
    };
  }

  if (caps.browserGpuAvailable) {
    return {
      tier: 'iGPU',
      runtimeLabel: 'Browser GPU Delegate (MediaPipe)',
      reason:
        'OpenVINO helper offline; browser cannot access NPU directly, so using MediaPipe GPU delegate.',
      availableTiers,
    };
  }

  if (caps.browserWasmAvailable) {
    return {
      tier: 'WASM',
      runtimeLabel: 'Browser WASM CPU (MediaPipe)',
      reason:
        'OpenVINO helper offline and browser GPU delegate unavailable; fell back to WASM CPU.',
      availableTiers,
    };
  }

  return {
    tier: 'Keyboard',
    runtimeLabel: 'Keyboard Fallback',
    reason: 'Pose model failed to initialize; fell back to Keyboard control.',
    availableTiers,
  };
}
