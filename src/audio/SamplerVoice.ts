import type { SampleLayerState, SampleZone } from '../types/soundfont';
import { clamp } from '../utils/audioMath';
import { AdsrEnvelope } from './adsr';

const SILENCE = 0.0001;

export interface SamplerVoiceOptions {
  context: BaseAudioContext;
  note: number;
  velocity: number;
  zone: SampleZone;
  buffer: AudioBuffer;
  sampleLayer: SampleLayerState;
  pitchBend: number;
  modWheel: number;
  onEnded: (voice: SamplerVoice) => void;
}

export class SamplerVoice {
  readonly note: number;

  private readonly context: BaseAudioContext;
  private sampleLayer: SampleLayerState;
  private readonly onEnded: (voice: SamplerVoice) => void;
  private readonly source: AudioBufferSourceNode;
  private readonly sourceGain: GainNode;
  private readonly filter: BiquadFilterNode | null;
  private readonly ampGain: GainNode;
  private readonly envelope: AdsrEnvelope;
  private readonly oneShot: boolean;
  private readonly panner: StereoPannerNode;
  private readonly targetGain: number;
  private readonly basePlaybackRate: number;
  private pitchBend: number;
  private modWheel: number;
  private releaseTimer: number | null = null;
  private ended = false;
  private disposed = false;
  private released = false;
  private started = false;

  constructor(options: SamplerVoiceOptions) {
    this.context = options.context;
    this.note = options.note;
    this.sampleLayer = options.sampleLayer;
    this.onEnded = options.onEnded;
    this.pitchBend = options.pitchBend;
    this.modWheel = options.modWheel;
    this.oneShot = options.sampleLayer.oneShot;

    const velocityGain = Math.max(0.05, Math.min(1, options.velocity));
    this.targetGain = clamp(options.sampleLayer.level, 0, 1.5) * velocityGain * (options.zone.gain ?? 1);

    this.source = options.context.createBufferSource();
    this.sourceGain = options.context.createGain();
    this.filter = options.sampleLayer.filterEnabled ? options.context.createBiquadFilter() : null;
    this.ampGain = options.context.createGain();
    this.envelope = new AdsrEnvelope(this.context, this.ampGain.gain, { floor: SILENCE, decayKind: 'linear' });
    this.panner = options.context.createStereoPanner();

    const semitoneOffset = options.note - options.zone.rootNote;
    this.source.buffer = options.buffer;
    this.source.playbackRate.value = Math.pow(2, semitoneOffset / 12);
    if (options.zone.loop && !options.sampleLayer.oneShot) {
      const { sampleRate, duration } = options.buffer;
      const start = Math.round(clamp(options.zone.loopStart ?? 0, 0, duration) * sampleRate);
      const end = Math.round(clamp(options.zone.loopEnd ?? duration, start / sampleRate, duration) * sampleRate);
      if (end > start) {
        this.source.loop = true;
        this.source.loopStart = start / sampleRate;
        this.source.loopEnd = end / sampleRate;
      }
    }
    this.basePlaybackRate = this.source.playbackRate.value;

    this.source.onended = () => this.finish();
    this.sourceGain.gain.value = 1;
    this.panner.pan.value = clamp(options.zone.pan ?? 0, -1, 1);

    if (this.filter) {
      this.filter.type = 'lowpass';
      this.filter.frequency.value = clamp(options.sampleLayer.filterCutoff, 24, 20000);
      this.filter.Q.value = clamp(options.sampleLayer.filterResonance, 0.1, 24);
      this.source.connect(this.sourceGain);
      this.sourceGain.connect(this.filter);
      this.filter.connect(this.ampGain);
    } else {
      this.source.connect(this.sourceGain);
      this.sourceGain.connect(this.ampGain);
    }

    this.ampGain.connect(this.panner);
    this.applyModulation(true);
  }

  connect(destination: AudioNode): void {
    this.panner.connect(destination);
  }

  start(when = this.context.currentTime): void {
    if (this.started || this.ended) {
      return;
    }

    this.started = true;
    const peak = Math.max(SILENCE, this.targetGain);
    this.envelope.trigger({
      attack: this.sampleLayer.attack,
      decay: this.sampleLayer.decay,
      peak,
      sustain: Math.max(SILENCE, peak * clamp(this.sampleLayer.sustain, 0, 1)),
    }, when);
    this.source.start(when);
  }

  noteOff(when = this.context.currentTime): void {
    if (this.released || this.ended || !this.started || this.oneShot) {
      return;
    }

    this.released = true;
    const release = Math.max(0.001, this.sampleLayer.release);
    const endAt = this.envelope.release({
      kind: 'target',
      seconds: release,
      to: SILENCE,
      timeConstant: Math.max(0.01, release / 3),
    }, when);
    this.stopSource(endAt + 0.05);
    this.releaseTimer = window.setTimeout(() => this.finish(), Math.max(30, (endAt - this.context.currentTime + 0.12) * 1000));
  }

  stopImmediately(): void {
    if (this.ended) {
      return;
    }

    if (this.releaseTimer !== null) {
      window.clearTimeout(this.releaseTimer);
      this.releaseTimer = null;
    }

    const now = this.context.currentTime;
    if (!this.started) {
      this.finish();
      return;
    }
    this.released = true;
    this.envelope.cut(SILENCE, 0.01);
    this.stopSource(now + 0.03);
    this.releaseTimer = window.setTimeout(() => this.finish(), 70);
  }

  updateState(sampleLayer: SampleLayerState, pitchBend: number, modWheel: number): void {
    const previous = this.sampleLayer;
    const previousBend = this.pitchBend;
    const previousMod = this.modWheel;
    this.sampleLayer = sampleLayer;
    this.pitchBend = pitchBend;
    this.modWheel = modWheel;
    this.applyModulation(false, previous, previousBend, previousMod);
  }

  private applyModulation(
    initial: boolean,
    previous = this.sampleLayer,
    previousBend = this.pitchBend,
    previousMod = this.modWheel,
  ): void {
    const now = this.context.currentTime;
    const set = (param: AudioParam, value: number, timeConstant: number) => {
      if (initial) {
        param.value = value;
      } else {
        param.setTargetAtTime(value, now, timeConstant);
      }
    };
    if (initial || this.pitchBend !== previousBend) {
      const bendSemitones = clamp(this.pitchBend, -1, 1) * 2;
      set(this.source.playbackRate, this.basePlaybackRate * 2 ** (bendSemitones / 12), 0.012);
    }

    const modulationChanged = initial || this.modWheel !== previousMod;
    if (modulationChanged) {
      set(this.sourceGain.gain, 1 + clamp(this.modWheel, 0, 1) * 0.1, 0.025);
    }
    if (this.filter) {
      if (modulationChanged || previous.filterCutoff !== this.sampleLayer.filterCutoff) {
        const cutoff = clamp(this.sampleLayer.filterCutoff * 2 ** (clamp(this.modWheel, 0, 1) * 1.25), 24, 20000);
        set(this.filter.frequency, cutoff, 0.025);
      }
      if (modulationChanged || previous.filterResonance !== this.sampleLayer.filterResonance) {
        const q = clamp(this.sampleLayer.filterResonance + this.modWheel * 1.6, 0.1, 24);
        set(this.filter.Q, q, 0.025);
      }
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    if (this.releaseTimer !== null) {
      window.clearTimeout(this.releaseTimer);
      this.releaseTimer = null;
    }

    this.source.onended = null;
    this.disconnectNode(this.source);
    this.disconnectNode(this.sourceGain);
    if (this.filter) {
      this.disconnectNode(this.filter);
    }
    this.disconnectNode(this.ampGain);
    this.disconnectNode(this.panner);
  }

  private stopSource(when: number): void {
    try {
      this.source.stop(when);
    } catch {
      // BufferSource throws if stop was already called or the source never started.
    }
  }

  private finish(): void {
    if (this.ended) {
      return;
    }

    this.ended = true;
    this.dispose();
    this.onEnded(this);
  }

  private disconnectNode(node: AudioNode): void {
    try {
      node.disconnect();
    } catch {
      // Disconnect may throw if the node was already detached.
    }
  }
}
