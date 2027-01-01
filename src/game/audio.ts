import type { RaceBiome } from './types';
import { RaceMusicPlayer, getTrackForRace, type RaceMusicTrack } from './raceMusic';
export { getTrackForRace, RACE_MUSIC_TRACKS, type RaceMusicTrack } from './raceMusic';

export interface BreathSynthParams {
  breathsPerMin: number;
  cycleSeconds: number;
  intensity: number; // 0..0.38
  inhaleRatio: number; // fraction of cycle spent inhaling
}

export interface RaceAmbienceFrame {
  energy: number; // 0..100
  effort: number; // 0..100
  speedKmh: number;
  gradePct?: number; // live terrain slope % (+ climbs accelerate breathing)
  windStrength: number; // ~0.6..2.1
  rainWeight: number; // 0..1
  biome: RaceBiome;
  progress?: number; // 0..1 race progress for dynamic music intensity
}

/**
 * Pure physiological breathing calculator:
 * Calm, steady breathing when energy is high (~20-26 bpm) that progressively speeds up
 * and intensifies into heavy trail panting (~50-68 bpm) as stamina drops, effort surges,
 * or the runner grinds up a steep wall (+12%..+25%).
 */
export function computeBreathParams(
  energy: number,
  effort: number,
  speedKmh: number,
  gradePct = 0,
): BreathSynthParams {
  const e = Math.max(0, Math.min(100, energy));
  const eff = Math.max(0, Math.min(100, effort));
  const fatigue = 1 - e / 100; // 0 (fresh) -> 1 (exhausted)
  const effortFactor = eff / 100;
  const motionFactor = Math.max(0, Math.min(1, speedKmh / 14));
  const climbFactor = Math.max(0, Math.min(1.2, (gradePct - 6) / 14)); // kicks in above +6%, peaks on steep walls

  // Calm ~20 bpm when fresh & flat -> up to ~68 bpm when grinding a steep wall or exhausted
  const breathsPerMin = Math.max(
    18,
    Math.min(
      68,
      18 + motionFactor * 7 + effortFactor * 11 + climbFactor * 14 + Math.pow(fatigue, 1.15) * 30,
    ),
  );
  const cycleSeconds = 60 / breathsPerMin;

  // Volume remains subtle when fresh and becomes clearly audible on steep climbs or low stamina
  const intensity = Math.max(
    0.035,
    Math.min(0.36, 0.04 + effortFactor * 0.07 + climbFactor * 0.09 + Math.pow(fatigue, 1.25) * 0.24),
  );
  const inhaleRatio = Math.max(0.36, 0.44 - fatigue * 0.04 - climbFactor * 0.03); // sharper inhale when panting
  return { breathsPerMin, cycleSeconds, intensity, inhaleRatio };
}

/**
 * Pure gravel/surface footstep synthesis parameters keyed by terrain & wetness.
 */
export function computeFootstepAcousticProfile(
  terrain: string,
  speedKmh = 11.5,
  isWet = false,
): {
  thudFreqHz: number;
  gravelBandHz: number;
  gravelQ: number;
  gravelGain: number;
  thudGain: number;
  durationSec: number;
  splashGain: number;
} {
  const speedNorm = Math.max(0.45, Math.min(1.4, speedKmh / 12.0));
  let thudFreqHz = 96;
  let gravelBandHz = 1850;
  let gravelQ = 1.5;
  let gravelGain = 0.055;
  let thudGain = 0.042;
  let durationSec = 0.075;

  if (terrain === 'roche' || terrain === 'montee' || terrain === 'descente') {
    // Crisp trail gravel & scree crunch
    thudFreqHz = 128;
    gravelBandHz = 2350;
    gravelQ = 1.75;
    gravelGain = 0.082;
    thudGain = 0.046;
    durationSec = 0.088;
  } else if (terrain === 'route') {
    thudFreqHz = 116;
    gravelBandHz = 1550;
    gravelQ = 1.4;
    gravelGain = 0.04;
    thudGain = 0.054;
    durationSec = 0.062;
  } else if (terrain === 'neige') {
    thudFreqHz = 74;
    gravelBandHz = 2900;
    gravelQ = 2.1;
    gravelGain = 0.062;
    thudGain = 0.032;
    durationSec = 0.092;
  } else {
    // Forest dirt, pine needles & soft meadow gravel
    thudFreqHz = 92;
    gravelBandHz = 1620;
    gravelQ = 1.35;
    gravelGain = 0.064;
    thudGain = 0.04;
    durationSec = 0.08;
  }

  return {
    thudFreqHz,
    gravelBandHz,
    gravelQ,
    gravelGain: gravelGain * speedNorm,
    thudGain: thudGain * speedNorm,
    durationSec,
    splashGain: isWet ? 0.058 * speedNorm : 0,
  };
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  // Shared reusable procedural noise buffers (created once per AudioContext, zero per-step GC)
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;

  // Continuous procedural wind-in-trees graph
  private ambienceActive = false;
  private windSource: AudioBufferSourceNode | null = null;
  private windLowFilter: BiquadFilterNode | null = null;
  private windTreeFilter: BiquadFilterNode | null = null;
  private windMasterGain: GainNode | null = null;
  private windTreeGain: GainNode | null = null;
  private windLfo: OscillatorNode | null = null;
  private windLfoGain: GainNode | null = null;

  // Procedural runner breathing scheduler state
  private breathPhase = 0;
  private breathInhaled = false;
  private breathExhaled = false;

  // Per-race procedural soundtrack player
  private musicPlayer = new RaceMusicPlayer();
  private activeRaceId: string | null = null;

  setMuted(m: boolean) {
    this.muted = m;
    if (m) {
      this.stopRaceAmbience();
      this.musicPlayer.stop();
    } else if (this.activeRaceId && this.musicPlayer.isEnabled()) {
      const ctx = this.ensureContext();
      if (ctx) {
        this.musicPlayer.start(ctx, this.activeRaceId, this.whiteNoiseBuf);
      }
    }
  }

  startRaceMusic(raceId: string) {
    this.activeRaceId = raceId;
    if (this.muted || !this.musicPlayer.isEnabled()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.musicPlayer.start(ctx, raceId, this.whiteNoiseBuf);
  }

  stopRaceMusic(clearRaceId = true) {
    if (clearRaceId) {
      this.activeRaceId = null;
    }
    this.musicPlayer.stop();
  }

  setMusicEnabled(enabled: boolean) {
    this.musicPlayer.setEnabled(enabled);
    if (enabled && !this.muted && this.activeRaceId) {
      const ctx = this.ensureContext();
      if (ctx) {
        this.musicPlayer.start(ctx, this.activeRaceId, this.whiteNoiseBuf);
      }
    }
  }

  isMusicEnabled(): boolean {
    return this.musicPlayer.isEnabled();
  }

  getActiveTrack(): RaceMusicTrack | null {
    return this.activeRaceId ? getTrackForRace(this.activeRaceId) : this.musicPlayer.getActiveTrack();
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.ensureNoiseBuffers(this.ctx);
      return this.ctx;
    } catch {
      return null;
    }
  }

  private ensureNoiseBuffers(ctx: AudioContext) {
    if (!this.whiteNoiseBuf) {
      const len = Math.floor(ctx.sampleRate * 1.6);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.whiteNoiseBuf = buf;
    }
    if (!this.pinkNoiseBuf) {
      // Seamless 3-second pink/warm noise buffer for wind-in-trees and human breathing
      const len = Math.floor(ctx.sampleRate * 3.0);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
        b6 = white * 0.115926;
      }
      // Crossfade loop seam so looping wind never clicks
      const fade = Math.min(2048, Math.floor(len * 0.05));
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        const tailIdx = len - fade + i;
        data[tailIdx] = data[tailIdx] * (1 - t) + data[i] * t;
      }
      this.pinkNoiseBuf = buf;
    }
  }

  /**
   * Starts the lightweight procedural wind-in-trees ambient loop during active racing.
   */
  startRaceAmbience() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.pinkNoiseBuf) return;
    if (this.ambienceActive && this.windSource) return;

    this.stopRaceAmbience();

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuf;
    src.loop = true;

    // Layer 1: Low atmospheric valley breeze
    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = 'lowpass';
    lowFilter.frequency.setValueAtTime(260, now);
    lowFilter.Q.setValueAtTime(1.1, now);

    // Layer 2: Rustling wind through pine needles & foliage
    const treeFilter = ctx.createBiquadFilter();
    treeFilter.type = 'bandpass';
    treeFilter.frequency.setValueAtTime(860, now);
    treeFilter.Q.setValueAtTime(2.4, now);

    const treeGain = ctx.createGain();
    treeGain.gain.setValueAtTime(0.42, now);

    // Slow organic LFO modulating tree rustle frequency like natural gusts
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.18, now);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(220, now);
    lfo.connect(lfoGain);
    lfoGain.connect(treeFilter.frequency);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(0.055, now + 0.6);

    src.connect(lowFilter);
    lowFilter.connect(master);

    src.connect(treeFilter);
    treeFilter.connect(treeGain);
    treeGain.connect(master);

    master.connect(ctx.destination);

    src.start(now);
    lfo.start(now);

    this.windSource = src;
    this.windLowFilter = lowFilter;
    this.windTreeFilter = treeFilter;
    this.windTreeGain = treeGain;
    this.windMasterGain = master;
    this.windLfo = lfo;
    this.windLfoGain = lfoGain;
    this.ambienceActive = true;
    this.breathPhase = 0;
    this.breathInhaled = false;
    this.breathExhaled = false;
  }

  /**
   * Stops and disconnects the continuous ambient wind loop cleanly (on Pause, Finish, Mute, or Exit).
   */
  stopRaceAmbience() {
    this.ambienceActive = false;
    if (this.windSource) {
      try {
        this.windSource.stop();
        this.windSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.windSource = null;
    }
    if (this.windLfo) {
      try {
        this.windLfo.stop();
        this.windLfo.disconnect();
      } catch {
        // Ignore
      }
      this.windLfo = null;
    }
    this.windLowFilter?.disconnect();
    this.windTreeFilter?.disconnect();
    this.windTreeGain?.disconnect();
    this.windLfoGain?.disconnect();
    this.windMasterGain?.disconnect();
    this.windLowFilter = null;
    this.windTreeFilter = null;
    this.windTreeGain = null;
    this.windLfoGain = null;
    this.windMasterGain = null;
  }

  /**
   * Advances procedural wind-in-trees modulation and runner breathing rhythm each frame.
   */
  updateRaceAmbience(dt: number, frame: RaceAmbienceFrame) {
    if (this.muted) {
      if (this.ambienceActive) this.stopRaceAmbience();
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    if (!this.ambienceActive) {
      this.startRaceAmbience();
    }
    if (this.activeRaceId && this.musicPlayer.isEnabled()) {
      this.musicPlayer.start(ctx, this.activeRaceId, this.whiteNoiseBuf);
      const effortNorm = Math.max(0, Math.min(1, frame.effort / 100));
      const lateKick = frame.progress !== undefined && frame.progress > 0.82 ? 0.25 : 0;
      this.musicPlayer.setIntensity(Math.min(1, 0.25 + effortNorm * 0.55 + lateKick));
    }

    const now = ctx.currentTime;
    // 1. Modulate wind-in-trees filter & loudness smoothly from live weather wind strength
    if (this.windMasterGain && this.windLowFilter && this.windTreeFilter && this.windTreeGain) {
      const windNorm = Math.max(0.2, Math.min(2.2, frame.windStrength));
      const rainBoost = frame.rainWeight * 0.045;
      const targetGain = Math.min(0.16, 0.032 + windNorm * 0.042 + rainBoost);
      const lowCutoff = 200 + windNorm * 165 + frame.rainWeight * 140;
      const treeBand = (frame.biome === 'forest' ? 920 : 760) + windNorm * 240 + frame.rainWeight * 320;
      const treeMix = (frame.biome === 'forest' ? 0.62 : 0.44) + frame.rainWeight * 0.35;

      this.windMasterGain.gain.setTargetAtTime(targetGain, now, 0.2);
      this.windLowFilter.frequency.setTargetAtTime(lowCutoff, now, 0.2);
      this.windTreeFilter.frequency.setTargetAtTime(treeBand, now, 0.22);
      this.windTreeGain.gain.setTargetAtTime(treeMix, now, 0.2);
    }

    // 2. Schedule procedural runner breathing (inhale -> exhale) whose tempo accelerates as stamina drops or climbing walls
    const breath = computeBreathParams(frame.energy, frame.effort, frame.speedKmh, frame.gradePct ?? 0);
    this.breathPhase += dt / Math.max(0.45, breath.cycleSeconds);

    if (!this.breathInhaled && this.breathPhase >= 0.02) {
      this.breathInhaled = true;
      this.playBreathHalfCycle(ctx, true, breath.cycleSeconds * breath.inhaleRatio, breath.intensity);
    }
    if (!this.breathExhaled && this.breathPhase >= breath.inhaleRatio + 0.05) {
      this.breathExhaled = true;
      this.playBreathHalfCycle(
        ctx,
        false,
        breath.cycleSeconds * Math.max(0.28, 0.9 - breath.inhaleRatio),
        breath.intensity * 1.15,
      );
    }
    if (this.breathPhase >= 1.0) {
      this.breathPhase -= 1.0;
      this.breathInhaled = false;
      this.breathExhaled = false;
    }
  }

  private playBreathHalfCycle(
    ctx: AudioContext,
    isInhale: boolean,
    durationSec: number,
    intensity: number,
  ) {
    if (!this.pinkNoiseBuf) return;
    const dur = Math.max(0.16, Math.min(1.1, durationSec));
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuf;
    const maxOffset = Math.max(0, this.pinkNoiseBuf.duration - dur - 0.05);
    const offset = Math.random() * maxOffset;

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    // Inhale is slightly brighter/narrower; exhale is warmer/deeper
    formant.frequency.setValueAtTime(isInhale ? 680 : 480, now);
    formant.frequency.exponentialRampToValueAtTime(isInhale ? 560 : 340, now + dur);
    formant.Q.setValueAtTime(isInhale ? 2.6 : 2.1, now);

    const gain = ctx.createGain();
    const peak = Math.max(0.004, intensity * 0.22);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + dur * (isInhale ? 0.36 : 0.24));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(formant);
    formant.connect(gain);
    gain.connect(ctx.destination);
    src.start(now, offset, dur + 0.02);
  }

  /**
   * Procedural gravel & trail footstep synchronized with the runner's stride cadence:
   * combines shoe sole heel-thud + bandpass-filtered gravel crunch (+ wet splash when raining/in mud).
   */
  playFootstep(terrain: string, speedKmh = 11.5, isWet = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const profile = computeFootstepAcousticProfile(terrain, speedKmh, isWet);
    const jitter = 0.9 + Math.random() * 0.2;

    // 1. Heel-strike impact thud
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(profile.thudFreqHz * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.048);
    oscGain.gain.setValueAtTime(profile.thudGain, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);
    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);

    // 2. Crisp gravel / dirt particle crunch from shared white-noise buffer
    if (this.whiteNoiseBuf) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.whiteNoiseBuf;
      const offset = Math.random() * Math.max(0, this.whiteNoiseBuf.duration - 0.14);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(profile.gravelBandHz * jitter, now);
      bp.frequency.exponentialRampToValueAtTime(profile.gravelBandHz * 0.72, now + profile.durationSec);
      bp.Q.setValueAtTime(profile.gravelQ, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0005, now);
      // Slight double-grain gravel micro-envelope (heel bite + toe push-off)
      nGain.gain.linearRampToValueAtTime(profile.gravelGain, now + 0.014);
      nGain.gain.linearRampToValueAtTime(profile.gravelGain * 0.55, now + 0.036);
      nGain.gain.linearRampToValueAtTime(profile.gravelGain * 0.8, now + 0.048);
      nGain.gain.exponentialRampToValueAtTime(0.0005, now + profile.durationSec);

      noiseSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(ctx.destination);
      noiseSrc.start(now, offset, profile.durationSec + 0.01);

      // 3. Optional wet splash swish on rainy / muddy / river crossings
      if (profile.splashGain > 0.001) {
        const splashSrc = ctx.createBufferSource();
        splashSrc.buffer = this.whiteNoiseBuf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(2400 * jitter, now);
        const sGain = ctx.createGain();
        sGain.gain.setValueAtTime(0.0005, now);
        sGain.gain.linearRampToValueAtTime(profile.splashGain, now + 0.015);
        sGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.09);
        splashSrc.connect(hp);
        hp.connect(sGain);
        sGain.connect(ctx.destination);
        splashSrc.start(now, (offset + 0.3) % Math.max(0.2, this.whiteNoiseBuf.duration - 0.12), 0.095);
      }
    }
  }

  playBump() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.14);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playHydration() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [330, 440, 587];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.055);
      gain.gain.setValueAtTime(0.055, now + i * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.17);
    });
  }

  playBoost(isGel: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isGel ? 392 : 330, now);
    osc.frequency.exponentialRampToValueAtTime(isGel ? 880 : 620, now + 0.22);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  playClick() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playFinish(topTen: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = topTen ? [523, 659, 784, 1046] : [392, 440, 523];
    chord.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.08);
      gain.gain.setValueAtTime(0.075, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.6);
    });
  }

  /**
   * Crisp race countdown beep played at 5, 4, 3, 2, 1 seconds before GO!
   * Pitch and urgency rise cleanly as the start approaches.
   */
  playCountdownBeep(secondsLeft: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const isUrgent = secondsLeft <= 2;
    const freq = isUrgent ? 660 : secondsLeft <= 3 ? 587 : 523;
    const dur = isUrgent ? 0.19 : 0.15;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isUrgent ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0005, now);
    gain.gain.linearRampToValueAtTime(isUrgent ? 0.13 : 0.095, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  /**
   * Race start GO! signal: crisp starter-pistol noise crack + low punch + bright high-pitched GO horn.
   */
  playStartPistol() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Sharp starter pistol burst (bandpassed white noise + punchy low thump)
    if (this.whiteNoiseBuf) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1650, now);
      bp.Q.setValueAtTime(0.75, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.26, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      noiseSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(ctx.destination);
      noiseSrc.start(now, 0, 0.26);
    }

    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(180, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    tGain.gain.setValueAtTime(0.18, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    thump.connect(tGain);
    tGain.connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.18);

    // 2. Bright high-pitched start signal (1046 Hz C6) cutting cleanly over the crowd
    const horn = ctx.createOscillator();
    const hGain = ctx.createGain();
    horn.type = 'triangle';
    horn.frequency.setValueAtTime(1046, now + 0.015);
    horn.frequency.exponentialRampToValueAtTime(1174, now + 0.09);
    hGain.gain.setValueAtTime(0.001, now + 0.015);
    hGain.gain.linearRampToValueAtTime(0.15, now + 0.035);
    hGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.42);
    horn.connect(hGain);
    hGain.connect(ctx.destination);
    horn.start(now + 0.015);
    horn.stop(now + 0.45);
  }
}

export const soundEngine = new SoundEngine();
