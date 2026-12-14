/**
 * Synthesized Web Audio SFX engine for Lean Rider.
 * Runs 100% locally with zero external audio assets.
 */

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientOsc: OscillatorNode | null = null;
  private ambientGain: GainNode | null = null;
  private activeMood: 'drizzle' | 'monsoon' | 'fog' | 'dusk' | null = null;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public unlock() {
    this.ensureContext();
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) {
      this.stopAmbient();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public startAmbient(mood: 'drizzle' | 'monsoon' | 'fog' | 'dusk') {
    if (this.muted) return;
    if (this.activeMood === mood && this.ambientGain) return;
    this.stopAmbient();

    const ctx = this.ensureContext();
    if (!ctx) return;

    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = mood === 'fog' ? 'lowpass' : 'bandpass';
    filter.frequency.value =
      mood === 'monsoon' ? 950 : mood === 'drizzle' ? 1400 : mood === 'fog' ? 240 : 480;
    filter.Q.value = mood === 'monsoon' ? 0.7 : 1.1;

    const gain = ctx.createGain();
    const targetVol =
      mood === 'monsoon' ? 0.045 : mood === 'drizzle' ? 0.025 : mood === 'fog' ? 0.02 : 0.015;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(targetVol, ctx.currentTime + 0.5);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();

    // Subtle warm city drone for dusk/fog
    if (mood === 'dusk' || mood === 'fog') {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = mood === 'dusk' ? 146.83 : 98.0;
      oscGain.gain.value = 0.012;
      osc.connect(oscGain);
      oscGain.connect(gain);
      osc.start();
      this.ambientOsc = osc;
    }

    this.ambientSource = noise;
    this.ambientGain = gain;
    this.activeMood = mood;
  }

  public stopAmbient() {
    try {
      this.ambientSource?.stop();
    } catch {
      // Ignore already stopped
    }
    try {
      this.ambientOsc?.stop();
    } catch {
      // Ignore already stopped
    }
    this.ambientSource = null;
    this.ambientOsc = null;
    this.ambientGain = null;
    this.activeMood = null;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.14,
    delay = 0
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playCoin(combo = 1) {
    const pitchBoost = Math.min(1.5, 1 + (combo - 1) * 0.05);
    this.playTone(660 * pitchBoost, 880 * pitchBoost, 0.09, 'triangle', 0.14, 0);
    this.playTone(990 * pitchBoost, 1320 * pitchBoost, 0.12, 'sine', 0.12, 0.055);
  }

  public playHelmetPickup() {
    this.playTone(440, 554.37, 0.12, 'triangle', 0.16, 0);
    this.playTone(554.37, 659.25, 0.12, 'triangle', 0.15, 0.07);
    this.playTone(659.25, 880, 0.22, 'sine', 0.16, 0.14);
  }

  public playGreenSignalBoost() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, n * 1.04, 0.13, 'sawtooth', 0.09, idx * 0.055);
    });
  }

  public playNearMiss(combo: number) {
    const base = 360 + Math.min(8, combo) * 45;
    // Quick scooter horn chirp + rising combo ping
    this.playTone(490, 470, 0.08, 'square', 0.045, 0);
    this.playTone(base, base * 1.45, 0.14, 'sine', 0.13, 0.025);
    this.playTone(base * 1.5, base * 1.8, 0.09, 'triangle', 0.09, 0.06);
  }

  public playTruckWarning() {
    // Dual-tone Indian highway truck horn warning
    this.playTone(310, 298, 0.14, 'sawtooth', 0.08, 0);
    this.playTone(390, 378, 0.14, 'sawtooth', 0.07, 0);
    this.playTone(310, 298, 0.16, 'sawtooth', 0.08, 0.18);
    this.playTone(390, 378, 0.16, 'sawtooth', 0.07, 0.18);
  }

  public playAutoHorn() {
    this.playTone(540, 510, 0.11, 'square', 0.05, 0);
    this.playTone(540, 510, 0.11, 'square', 0.05, 0.15);
  }

  public playPotholeSplash() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const duration = 0.24;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(160, ctx.currentTime + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();

    this.playTone(150, 72, 0.18, 'sine', 0.16, 0);
  }

  public playHelmetSave() {
    // Shield absorbs impact: resonant metallic ring + rebound
    this.playTone(220, 110, 0.2, 'triangle', 0.2, 0);
    this.playTone(720, 420, 0.26, 'sine', 0.14, 0.02);
    this.playTone(520, 780, 0.18, 'triangle', 0.12, 0.12);
  }

  public playCrash() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    // Low impact thump + descending slow-mo sweep
    this.playTone(140, 38, 0.55, 'sawtooth', 0.22, 0);
    this.playTone(95, 30, 0.65, 'sine', 0.24, 0.02);

    const duration = 0.45;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(750, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(90, ctx.currentTime + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();
  }

  public playTick(final = false) {
    if (final) {
      this.playTone(587.33, 880, 0.24, 'triangle', 0.18, 0);
    } else {
      this.playTone(440, 440, 0.09, 'sine', 0.12, 0);
    }
  }

  public playDistractionAlert() {
    this.playTone(780, 520, 0.14, 'triangle', 0.11, 0);
    this.playTone(780, 520, 0.14, 'triangle', 0.11, 0.16);
  }

  public playAmbulanceSiren() {
    this.playTone(690, 690, 0.15, 'triangle', 0.11, 0);
    this.playTone(920, 920, 0.15, 'triangle', 0.11, 0.16);
    this.playTone(690, 690, 0.15, 'triangle', 0.1, 0.32);
  }

  public playShieldActivate() {
    this.playTone(392, 587.33, 0.14, 'sine', 0.15, 0);
    this.playTone(587.33, 880, 0.18, 'triangle', 0.14, 0.08);
  }

  public playAudioCue(
    kind: 'truck' | 'ambulance' | 'pothole' | 'shield' | 'difficulty_up' | 'difficulty_down'
  ) {
    if (kind === 'truck') {
      this.playTone(260, 220, 0.12, 'sawtooth', 0.09, 0);
    } else if (kind === 'ambulance') {
      this.playTone(880, 660, 0.12, 'sine', 0.1, 0);
    } else if (kind === 'pothole') {
      this.playTone(320, 240, 0.1, 'sine', 0.09, 0);
    } else if (kind === 'shield') {
      this.playShieldActivate();
    } else if (kind === 'difficulty_up') {
      this.playTone(523.25, 783.99, 0.16, 'triangle', 0.09, 0);
    } else {
      this.playTone(659.25, 440, 0.16, 'triangle', 0.09, 0);
    }
  }
}

export const soundEngine = new SoundEngine();
