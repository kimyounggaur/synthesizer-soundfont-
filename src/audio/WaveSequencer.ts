import type { OscillatorState, SynthWaveform, WaveSequencerState, WaveStep } from '../types/synth';
import { clamp, midiNoteToFrequency, semitoneRatio } from '../utils/audioMath';
import { getPeriodicWave } from './sharedResources';

const lookahead = 0.12;
const schedulerIntervalMs = 25;

type Schedule = () => void;

interface Scheduler {
  callbacks: Set<Schedule>;
  interval: number;
}

const schedulers = new WeakMap<BaseAudioContext, Scheduler>();
const reversedWaves = new WeakMap<BaseAudioContext, Map<SynthWaveform, PeriodicWave>>();

function addToScheduler(context: BaseAudioContext, callback: Schedule): void {
  const scheduler = schedulers.get(context);
  if (scheduler) {
    scheduler.callbacks.add(callback);
    return;
  }

  const callbacks = new Set([callback]);
  const interval = window.setInterval(() => callbacks.forEach((schedule) => schedule()), schedulerIntervalMs);
  schedulers.set(context, { callbacks, interval });
}

function removeFromScheduler(context: BaseAudioContext, callback: Schedule): void {
  const scheduler = schedulers.get(context);
  if (scheduler?.callbacks.delete(callback) && scheduler.callbacks.size === 0) {
    window.clearInterval(scheduler.interval);
    schedulers.delete(context);
  }
}

export function hasPlayableWaveSteps(state: WaveSequencerState): boolean {
  return state.enabled && state.steps.some((step) => !step.skip);
}

function offlineDuration(context: BaseAudioContext): number | undefined {
  if ('length' in context) {
    return (context as OfflineAudioContext).length / context.sampleRate;
  }
  return undefined;
}

function reverseWave(context: BaseAudioContext, waveform: SynthWaveform): PeriodicWave {
  let waves = reversedWaves.get(context);
  if (!waves) {
    waves = new Map();
    reversedWaves.set(context, waves);
  }

  const cached = waves.get(waveform);
  if (cached) {
    return cached;
  }

  const harmonics = waveform === 'pulse' ? 48 : waveform === 'wavetable' ? 32 : 128;
  const real = new Float32Array(harmonics);
  const imag = new Float32Array(harmonics);
  for (let n = 1; n < harmonics; n += 1) {
    // Reversing a periodic signal preserves its cosine coefficients and negates its sine coefficients.
    switch (waveform) {
      case 'sine':
        imag[n] = n === 1 ? -1 : 0;
        break;
      case 'triangle':
        imag[n] = (-8 * Math.sin(n * Math.PI / 2)) / (n * Math.PI) ** 2;
        break;
      case 'square':
        imag[n] = (-2 * (1 - (-1) ** n)) / (n * Math.PI);
        break;
      case 'sawtooth':
        imag[n] = (2 * (-1) ** n) / (n * Math.PI);
        break;
      case 'pulse':
        imag[n] = (-2 * Math.sin(n * Math.PI * 0.28)) / (n * Math.PI);
        break;
      case 'wavetable':
        imag[n] = -(Math.sin(n * 0.61) * 0.55 + Math.sin(n * 1.17) * 0.25) / n;
        real[n] = (Math.cos(n * 0.37) * 0.18) / n;
        break;
    }
  }

  const wave = context.createPeriodicWave(real, imag);
  waves.set(waveform, wave);
  return wave;
}

interface SequenceSettings {
  state: WaveSequencerState;
  bpm: number;
  oscA: OscillatorState;
}

interface ScheduledStep {
  oscillator: OscillatorNode;
  gain: GainNode;
  panner: StereoPannerNode;
  startAt: number;
  stopAt: number;
}

export class WaveSequencer {
  readonly output: GainNode;
  readonly pitchMod: AudioParam;

  private readonly pitchSource: ConstantSourceNode;
  private readonly scheduledSteps = new Set<ScheduledStep>();
  private settings: SequenceSettings | null = null;
  private startedAt: number | null = null;
  private endsAt = Infinity;
  private nextAt = Infinity;
  private nextIndex = 0;
  private repeating = false;
  private fadeIn = 0;

  constructor(private readonly context: BaseAudioContext, private readonly note: number) {
    this.output = context.createGain();
    this.output.gain.value = 0;
    this.pitchSource = context.createConstantSource();
    this.pitchMod = this.pitchSource.offset;
    this.pitchMod.value = 0;
  }

  update(state: WaveSequencerState, bpm: number, oscA: OscillatorState, pitchBendCents: number): void {
    const wasActive = this.settings !== null && hasPlayableWaveSteps(this.settings.state);
    const active = hasPlayableWaveSteps(state);
    this.settings = { state, bpm, oscA };
    const now = this.context.currentTime;
    if (this.startedAt === null) {
      this.pitchMod.value = pitchBendCents;
      return;
    }

    this.pitchMod.setTargetAtTime(pitchBendCents, now, 0.01);
    if (wasActive === active || this.endsAt <= now) {
      return;
    }

    if (active) {
      this.startSequence(Math.max(now, this.startedAt));
    } else {
      this.nextAt = Infinity;
      removeFromScheduler(this.context, this.schedule);
      this.output.gain.cancelScheduledValues(now);
      this.output.gain.setTargetAtTime(0, now, 0.005);
      this.truncateSteps(now + 0.025);
    }
  }

  start(when = this.context.currentTime): void {
    if (this.startedAt !== null) {
      return;
    }

    this.startedAt = when;
    this.pitchSource.start(when);
    if (this.settings && hasPlayableWaveSteps(this.settings.state)) {
      this.startSequence(when);
    }
  }

  stop(when = this.context.currentTime): void {
    this.endsAt = Math.min(when, this.endsAt);
    this.truncateSteps(this.endsAt);
    if (this.endsAt <= this.nextAt) {
      removeFromScheduler(this.context, this.schedule);
    }
  }

  disconnect(): void {
    removeFromScheduler(this.context, this.schedule);
    this.scheduledSteps.forEach((step) => {
      step.oscillator.stop(this.context.currentTime);
      this.disposeStep(step);
    });
    if (this.startedAt !== null) {
      this.pitchSource.stop();
    }
    this.pitchSource.disconnect();
    this.output.disconnect();
  }

  private startSequence(when: number): void {
    this.nextAt = when;
    this.nextIndex = Math.max(0, Math.trunc(this.settings?.state.currentStep ?? 0));
    this.repeating = false;
    this.fadeIn = 0;
    this.output.gain.cancelScheduledValues(when);
    this.output.gain.setTargetAtTime(1, when, 0.005);
    if (offlineDuration(this.context) === undefined) {
      addToScheduler(this.context, this.schedule);
    }
    this.schedule();
  }

  private readonly schedule = (): void => {
    const settings = this.settings;
    if (!settings) {
      return;
    }

    const now = this.context.currentTime;
    const horizon = Math.min(this.endsAt, offlineDuration(this.context) ?? now + lookahead);
    this.nextAt = Math.max(now, this.nextAt);
    while (this.nextAt < horizon) {
      const index = this.findStep(settings.state.steps, this.nextIndex);
      if (index === -1) {
        removeFromScheduler(this.context, this.schedule);
        return;
      }

      const step = settings.state.steps[index];
      const repeating = step.repeat && !(this.repeating && index === this.nextIndex);
      this.nextIndex = repeating ? index : index + 1;
      this.repeating = repeating;
      const next = settings.state.steps[this.findStep(settings.state.steps, this.nextIndex)];
      const duration = this.stepDuration(step, settings);
      const fadeIn = Math.min(this.fadeIn, duration / 2);
      const fadeOut = clamp(step.crossfade / 1000, 0, Math.min(duration, this.stepDuration(next, settings)) / 2);
      this.scheduleStep(step, settings.oscA, this.nextAt, duration, fadeIn, fadeOut);
      this.nextAt += duration;
      this.fadeIn = fadeOut;
    }

    if (this.nextAt >= this.endsAt) {
      removeFromScheduler(this.context, this.schedule);
    }
  };

  private findStep(steps: WaveStep[], from: number): number {
    for (let offset = 0; offset < steps.length; offset += 1) {
      const index = (from + offset) % steps.length;
      if (!steps[index].skip) {
        return index;
      }
    }
    return -1;
  }

  private stepDuration(step: WaveStep, settings: SequenceSettings): number {
    const seconds = settings.state.tempoSync ? (60 / settings.bpm) * (step.duration / 240) : step.duration / 1000;
    return clamp(seconds, 0.04, 1.2);
  }

  private scheduleStep(step: WaveStep, oscA: OscillatorState, when: number, duration: number, fadeIn: number, fadeOut: number): void {
    const oscillator = this.context.createOscillator();
    const waveform = step.waveform;
    if (step.reverse) {
      oscillator.setPeriodicWave(reverseWave(this.context, waveform));
    } else if (waveform === 'pulse' || waveform === 'wavetable') {
      oscillator.setPeriodicWave(getPeriodicWave(this.context, waveform));
    } else {
      oscillator.type = waveform;
    }

    oscillator.frequency.value = midiNoteToFrequency(this.note) * semitoneRatio(oscA.octave * 12 + oscA.semitone + step.pitchOffset);
    oscillator.detune.value = oscA.fine;
    this.pitchSource.connect(oscillator.detune);

    const gain = this.context.createGain();
    const panner = this.context.createStereoPanner();
    const level = clamp(oscA.level, 0, 1) * clamp(step.level, 0, 1);
    gain.gain.setValueAtTime(fadeIn > 0 ? 0 : level, when);
    if (fadeIn > 0) {
      gain.gain.linearRampToValueAtTime(level, when + fadeIn);
    }
    if (fadeOut > 0) {
      gain.gain.setValueAtTime(level, when + duration);
      gain.gain.linearRampToValueAtTime(0, when + duration + fadeOut);
    }
    panner.pan.value = clamp(step.pan, -1, 1);
    oscillator.connect(gain);
    gain.connect(panner);
    panner.connect(this.output);

    const stopAt = Math.min(this.endsAt, when + duration + fadeOut);
    const scheduled = { oscillator, gain, panner, startAt: when, stopAt };
    this.scheduledSteps.add(scheduled);
    oscillator.onended = () => this.disposeStep(scheduled);
    oscillator.start(when);
    oscillator.stop(stopAt);
  }

  private truncateSteps(when: number): void {
    this.scheduledSteps.forEach((step) => {
      if (step.stopAt > when) {
        step.oscillator.stop(when);
        step.stopAt = when;
      }
      if (step.startAt >= when) {
        this.disposeStep(step);
      }
    });
  }

  private disposeStep(step: ScheduledStep): void {
    this.scheduledSteps.delete(step);
    step.oscillator.onended = null;
    this.pitchSource.disconnect(step.oscillator.detune);
    step.oscillator.disconnect();
    step.gain.disconnect();
    step.panner.disconnect();
  }
}
