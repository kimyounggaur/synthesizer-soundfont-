import type { LfoState, SynthWaveform, TempoSyncValue } from '../types/synth';
import { clamp } from '../utils/audioMath';

const BEATS_PER_CYCLE: Record<TempoSyncValue, number> = {
  '1/1': 4,
  '1/2': 2,
  '1/4': 1,
  '1/8': 0.5,
  '1/16': 0.25,
  '1/32': 0.125,
};

type CustomLfoWave = 'pulse' | 'wavetable';
const customWaves = new WeakMap<BaseAudioContext, Partial<Record<CustomLfoWave, PeriodicWave>>>();

function getWave(context: BaseAudioContext, waveform: CustomLfoWave): PeriodicWave {
  const waves = customWaves.get(context) ?? {};
  customWaves.set(context, waves);
  if (waves[waveform]) {
    return waves[waveform];
  }

  const real = new Float32Array(32);
  const imag = new Float32Array(32);
  if (waveform === 'wavetable') {
    imag[1] = 0.7;
    imag[3] = 0.3;
  } else {
    const duty = 0.28;
    const phase = 2 * Math.PI * duty;
    real[0] = 2 * duty - 1;
    for (let harmonic = 1; harmonic < real.length; harmonic += 1) {
      const amplitude = 2 / (Math.PI * harmonic);
      real[harmonic] = amplitude * Math.sin(phase * harmonic);
      imag[harmonic] = amplitude * (1 - Math.cos(phase * harmonic));
    }
  }
  const wave = context.createPeriodicWave(real, imag, { disableNormalization: waveform === 'pulse' });
  waves[waveform] = wave;
  return wave;
}

/** A continuous oscillator feeding one or more AudioParams at audio rate. */
export class LFOModule {
  private readonly oscillator: OscillatorNode;
  private readonly amount: GainNode;
  private destinations: readonly AudioParam[] = [];
  private waveform: SynthWaveform | null = null;
  private rate = 0;
  private depth = 0;
  private started = false;

  constructor(private readonly context: BaseAudioContext) {
    this.oscillator = context.createOscillator();
    this.amount = context.createGain();
    this.amount.gain.value = 0;
    this.oscillator.connect(this.amount);
  }

  update(state: LfoState, bpm: number, depth: number, destinations: readonly AudioParam[], when: number): void {
    const rate = state.sync === 'free'
      ? clamp(state.rate, 0.01, 30)
      : 1 / Math.max(0.03, BEATS_PER_CYCLE[state.syncValue] * 60 / bpm);

    if (state.waveform !== this.waveform) {
      if (state.waveform === 'pulse' || state.waveform === 'wavetable') {
        this.oscillator.setPeriodicWave(getWave(this.context, state.waveform));
      } else {
        this.oscillator.type = state.waveform;
      }
      this.waveform = state.waveform;
    }
    if (destinations.length !== this.destinations.length || destinations.some((param, index) => param !== this.destinations[index])) {
      this.amount.disconnect();
      destinations.forEach((destination) => this.amount.connect(destination));
      this.destinations = destinations;
    }
    if (rate !== this.rate) {
      this.setParam(this.oscillator.frequency, rate, when);
      this.rate = rate;
    }
    if (depth !== this.depth) {
      this.setParam(this.amount.gain, depth, when);
      this.depth = depth;
    }
    if (!this.started) {
      this.oscillator.start(when);
      this.started = true;
    }
  }

  stop(): void {
    this.oscillator.stop();
    this.oscillator.disconnect();
    this.amount.disconnect();
  }

  private setParam(param: AudioParam, value: number, when: number): void {
    if (this.started) {
      param.setTargetAtTime(value, when, 0.02);
    } else {
      param.value = value;
    }
  }
}
