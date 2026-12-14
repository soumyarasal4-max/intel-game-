/**
 * Local in-browser canvas gameplay video recorder using MediaRecorder.
 * Never uploads video frames anywhere; creates a local Blob URL for playback/download.
 */

export interface RecordedGameplay {
  url: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) {
        return type;
      }
    } catch {
      // Ignore probe error
    }
  }
  return '';
}

export class GameplayRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private startedAtMs = 0;
  private mimeType = 'video/webm';

  public static isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof MediaRecorder !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function'
    );
  }

  public isRecording(): boolean {
    return this.recorder !== null && this.recorder.state !== 'inactive';
  }

  public start(canvas: HTMLCanvasElement, fps = 30): boolean {
    this.abort();

    if (!GameplayRecorder.isSupported()) {
      return false;
    }

    try {
      const stream = canvas.captureStream(fps);
      const chosenMime = pickSupportedMimeType();
      const recorder = chosenMime
        ? new MediaRecorder(stream, {
            mimeType: chosenMime,
            videoBitsPerSecond: 2_500_000,
          })
        : new MediaRecorder(stream);

      this.stream = stream;
      this.recorder = recorder;
      this.chunks = [];
      this.startedAtMs = performance.now();
      this.mimeType = recorder.mimeType || chosenMime || 'video/webm';

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
        }
      };

      recorder.start(250);
      return true;
    } catch {
      this.abort();
      return false;
    }
  }

  public pause(): void {
    if (this.recorder && this.recorder.state === 'recording') {
      try {
        this.recorder.pause();
      } catch {
        // Ignore if browser does not support pause
      }
    }
  }

  public resume(): void {
    if (this.recorder && this.recorder.state === 'paused') {
      try {
        this.recorder.resume();
      } catch {
        // Ignore if browser does not support resume
      }
    }
  }

  public stop(): Promise<RecordedGameplay | null> {
    const rec = this.recorder;
    if (!rec) {
      return Promise.resolve(null);
    }

    if (rec.state === 'inactive') {
      const result = this.finalizeBlob();
      this.cleanupStream();
      return Promise.resolve(result);
    }

    return new Promise((resolve) => {
      rec.onstop = () => {
        const result = this.finalizeBlob();
        this.cleanupStream();
        resolve(result);
      };
      rec.onerror = () => {
        this.cleanupStream();
        resolve(null);
      };
      try {
        rec.stop();
      } catch {
        this.cleanupStream();
        resolve(null);
      }
    });
  }

  public abort(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.onstop = null;
        this.recorder.ondataavailable = null;
        this.recorder.stop();
      } catch {
        // Ignore abort errors
      }
    }
    this.cleanupStream();
    this.chunks = [];
  }

  private finalizeBlob(): RecordedGameplay | null {
    if (this.chunks.length === 0) return null;
    const blob = new Blob(this.chunks, { type: this.mimeType || 'video/webm' });
    this.chunks = [];
    if (blob.size === 0) return null;
    const durationSec = Math.max(1, Math.round((performance.now() - this.startedAtMs) / 1000));
    const url = URL.createObjectURL(blob);
    return {
      url,
      mimeType: blob.type || 'video/webm',
      sizeBytes: blob.size,
      durationSec,
    };
  }

  private cleanupStream(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.recorder = null;
  }
}
