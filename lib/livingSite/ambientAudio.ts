/**
 * Lightweight Web Audio API Ambient Site Sound Engine for BuildTrack 3D LivingSite.
 * - Strictly OFF by default (respects browser autoplay policy, zero audio until user clicks 🔊).
 * - Pure Web Audio synthesis (zero external audio asset downloads, tiny CPU & memory footprint).
 * - Automatically adapts to time of day (daytime birds/breeze vs night crickets) and live weather (rain/storm).
 */

export type AmbientDayPeriod = 'morning' | 'midday' | 'evening' | 'night';
export type AmbientWeatherKind = 'clear' | 'partly_cloudy' | 'overcast' | 'rain' | 'storm';

export interface AmbientSoundProfile {
  bedType: 'breeze' | 'rain' | 'storm' | 'night_air';
  bedGain: number;
  filterFreqHz: number;
  filterQ: number;
  enableBirds: boolean;
  enableCrickets: boolean;
  enableThunder: boolean;
}

/**
 * Pure helper mapping 3D scene lighting period + weather into gentle ambient synthesis parameters.
 */
export function resolveAmbientSoundProfile(
  period: AmbientDayPeriod,
  weatherKind: AmbientWeatherKind
): AmbientSoundProfile {
  if (weatherKind === 'storm') {
    return {
      bedType: 'storm',
      bedGain: 0.11,
      filterFreqHz: 920,
      filterQ: 0.55,
      enableBirds: false,
      enableCrickets: false,
      enableThunder: true
    };
  }

  if (weatherKind === 'rain') {
    return {
      bedType: 'rain',
      bedGain: 0.075,
      filterFreqHz: 1350,
      filterQ: 0.7,
      enableBirds: false,
      enableCrickets: false,
      enableThunder: false
    };
  }

  if (period === 'night') {
    return {
      bedType: 'night_air',
      bedGain: 0.018,
      filterFreqHz: 420,
      filterQ: 0.8,
      enableBirds: false,
      enableCrickets: true,
      enableThunder: false
    };
  }

  // Morning / Midday / Evening (dry): soft warm breeze + occasional birds
  return {
    bedType: 'breeze',
    bedGain: 0.022,
    filterFreqHz: 560,
    filterQ: 0.9,
    enableBirds: true,
    enableCrickets: false,
    enableThunder: false
  };
}

export class SiteAmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bedGain: GainNode | null = null;
  private bedFilter: BiquadFilterNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private accentTimer: ReturnType<typeof setInterval> | null = null;
  private enabled = false;
  private currentProfile: AmbientSoundProfile = resolveAmbientSoundProfile('midday', 'clear');

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getProfile(): AmbientSoundProfile {
    return this.currentProfile;
  }

  private ensureContext(): boolean {
    if (this.ctx) return true;
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = 0.0001;
      master.connect(ctx.destination);

      // 2-second looping pink-tinted noise buffer for natural rain / breeze bed
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.08) * 1.4));
      }

      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = this.currentProfile.filterFreqHz;
      filter.Q.value = this.currentProfile.filterQ;

      const bGain = ctx.createGain();
      bGain.gain.value = this.currentProfile.bedGain;

      source.connect(filter);
      filter.connect(bGain);
      bGain.connect(master);
      source.start();

      this.ctx = ctx;
      this.masterGain = master;
      this.bedFilter = filter;
      this.bedGain = bGain;
      this.noiseSource = source;
      return true;
    } catch {
      return false;
    }
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next) {
      if (!this.ensureContext() || !this.ctx || !this.masterGain) return;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(1.0, now + 0.35);
      this.applyProfileToNodes();
      this.startAccentLoop();
    } else {
      this.stopAccentLoop();
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.25);
      }
    }
  }

  public updateMood(period: AmbientDayPeriod, weatherKind: AmbientWeatherKind): void {
    this.currentProfile = resolveAmbientSoundProfile(period, weatherKind);
    if (this.enabled) {
      this.applyProfileToNodes();
    }
  }

  private applyProfileToNodes(): void {
    if (!this.ctx || !this.bedFilter || !this.bedGain) return;
    const now = this.ctx.currentTime;
    this.bedFilter.frequency.setTargetAtTime(this.currentProfile.filterFreqHz, now, 0.25);
    this.bedFilter.Q.setTargetAtTime(this.currentProfile.filterQ, now, 0.25);
    this.bedGain.gain.setTargetAtTime(this.currentProfile.bedGain, now, 0.25);
  }

  private startAccentLoop(): void {
    if (this.accentTimer) return;
    this.accentTimer = setInterval(() => {
      if (!this.enabled || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
      const p = this.currentProfile;
      if (p.enableBirds && Math.random() < 0.55) {
        this.playBirdChirp();
      } else if (p.enableCrickets && Math.random() < 0.65) {
        this.playCricketChirp();
      } else if (p.enableThunder && Math.random() < 0.28) {
        this.playDistantThunder();
      }
    }, 3200);
  }

  private stopAccentLoop(): void {
    if (this.accentTimer) {
      clearInterval(this.accentTimer);
      this.accentTimer = null;
    }
  }

  private playBirdChirp(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const baseFreq = 2200 + Math.random() * 900;

    for (let n = 0; n < 2; n++) {
      const start = now + n * 0.14;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, start);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.28, start + 0.06);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.96, start + 0.11);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.022, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.13);
    }
  }

  private playCricketChirp(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (let pulse = 0; pulse < 3; pulse++) {
      const start = now + pulse * 0.075;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(4150 + (pulse % 2) * 80, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.012, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.055);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.06);
    }
  }

  private playDistantThunder(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(58 + Math.random() * 16, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 1.8);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(140, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.1);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 2.2);
  }

  public dispose(): void {
    this.stopAccentLoop();
    this.enabled = false;
    try {
      this.noiseSource?.stop();
    } catch {
      // Ignore already-stopped source
    }
    try {
      this.ctx?.close();
    } catch {
      // Ignore close error
    }
    this.noiseSource = null;
    this.bedFilter = null;
    this.bedGain = null;
    this.masterGain = null;
    this.ctx = null;
  }
}
