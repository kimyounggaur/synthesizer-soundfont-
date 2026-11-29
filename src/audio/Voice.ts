import { AdsrEnvelope } from './adsr';
import { FilterModule } from './FilterModule';
import { LFOModule } from './LFOModule';
import { OscillatorModule, type OscillatorSettings } from './OscillatorModule';
import { getNoiseBuffer } from './sharedResources';
import { VectorMixer } from './VectorMixer';
import { hasPlayableWaveSteps, WaveSequencer } from './WaveSequencer';
import type { LfoState, LfoTarget, SubOscillatorState, SynthEngineState } from '../types/synth';
import { clamp, midiNoteToFrequency, normalizeVelocity } from '../utils/audioMath';

type VoiceEndedCallback = (voice: Voice) => void;

const SILENCE = 0.0001;
const SMOOTHING = 0.02;
const MODULATION_SCALE: Record<LfoTarget, number> = {
  pitch: 1200,
  filterCutoff: 2400,
  ampLevel: 0.85,
  pan: 1,
  oscMix: 1,
  wavePosition: 1,
};

function subSettings(sub: SubOscillatorState): OscillatorSettings {
  return { waveform: sub.waveform, octave: sub.octave, semitone: 0, fine: 0, level: sub.enabled ? sub.level : 0 };
}

export class Voice {
  readonly note: number;

  private readonly velocity: number;
  private readonly oscA: OscillatorModule;
  private readonly oscB: OscillatorModule;
  private readonly subOsc: OscillatorModule;
  private readonly oscAGate: GainNode;
  private readonly noiseGain: GainNode;
  private readonly vectorMixer: VectorMixer;
  private readonly filter: FilterModule;
  private readonly voiceGain: GainNode;
  private readonly lfoAmpGain: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly ampEnvelope: AdsrEnvelope;
  private readonly lfos: [LFOModule | null, LFOModule | null] = [null, null];
  private modVibrato: LFOModule | null = null;
  private sequencer: WaveSequencer | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private releaseTimer: number | null = null;
  private started = false;
  private released = false;
  private finished = false;

  constructor(
    private readonly context: BaseAudioContext,
    note: number,
    velocity: number,
    private state: SynthEngineState,
    private readonly onEnded: VoiceEndedCallback,
  ) {
    this.note = note;
    this.velocity = normalizeVelocity(velocity);

    const pitchBendCents = clamp(state.pitchBend, -1, 1) * 200;
    this.oscA = new OscillatorModule(context, note, state.oscA, pitchBendCents);
    this.oscB = new OscillatorModule(context, note, state.oscB, pitchBendCents);
    this.subOsc = new OscillatorModule(context, note, subSettings(state.subOsc), pitchBendCents);
    this.oscAGate = context.createGain();
    this.noiseGain = context.createGain();
    this.noiseGain.gain.value = state.noise.enabled ? clamp(state.noise.level, 0, 1) : 0;
    this.vectorMixer = new VectorMixer(context, state.vectorMixer.x, state.vectorMixer.y);
    this.filter = new FilterModule(context, state.filter, midiNoteToFrequency(note), clamp(state.modWheel, 0, 1) * 1800);
    this.voiceGain = context.createGain();
    this.lfoAmpGain = context.createGain();
    this.panner = context.createStereoPanner();
    this.ampEnvelope = new AdsrEnvelope(context, this.voiceGain.gain, { floor: SILENCE, decayKind: 'exponential' });

    this.oscA.connect(this.oscAGate);
    this.oscAGate.connect(this.vectorMixer.inputA);
    this.oscB.connect(this.vectorMixer.inputB);
    this.subOsc.connect(this.vectorMixer.inputC);
    this.noiseGain.connect(this.vectorMixer.inputD);
    this.vectorMixer.connect(this.filter.input);
    this.filter.connect(this.voiceGain);
    this.voiceGain.connect(this.lfoAmpGain);
    this.lfoAmpGain.connect(this.panner);
  }

  connect(destination: AudioNode): void {
    this.panner.connect(destination);
  }

  start(when = this.context.currentTime): void {
    if (this.started || this.finished) {
      return;
    }
    this.started = true;
    this.oscA.start(when);
    this.oscB.start(when);
    this.subOsc.start(when);
    if (this.state.noise.enabled) {
      this.startNoise(when);
    }
    this.syncSequencer(when, true);
    this.syncLfos(when);
    const peak = Math.max(SILENCE, this.velocity);
    const env = this.state.ampEnv;
    this.ampEnvelope.trigger({
      attack: env.attack,
      decay: env.decay,
      peak,
      sustain: Math.max(SILENCE, peak * clamp(env.sustain, 0, 1)),
    }, when);
    this.filter.triggerEnvelope(this.state.filterEnv, when);
  }

  noteOff(when = this.context.currentTime): void {
    if (this.released || !this.started) {
      return;
    }
    this.released = true;
    const endAt = this.ampEnvelope.release({ kind: 'exponential', seconds: this.state.ampEnv.release, to: SILENCE }, when);
    this.filter.releaseEnvelope(this.state.filterEnv, when);
    this.stopSources(endAt + 0.05);
    this.releaseTimer = window.setTimeout(() => this.finish(), Math.max(20, (endAt - this.context.currentTime + 0.12) * 1000));
  }

  stopImmediately(): void {
    if (this.finished) {
      return;
    }
    if (this.releaseTimer !== null) {
      window.clearTimeout(this.releaseTimer);
    }
    if (!this.started) {
      this.finish();
      return;
    }
    this.released = true;
    this.ampEnvelope.cut(SILENCE, 0.01);
    this.stopSources(this.context.currentTime + 0.03);
    this.releaseTimer = window.setTimeout(() => this.finish(), 60);
  }

  updateState(next: SynthEngineState): void {
    const prev = this.state;
    this.state = next;
    if (next.oscA !== prev.oscA) {
      this.oscA.update(next.oscA);
    }
    if (next.oscB !== prev.oscB) {
      this.oscB.update(next.oscB);
    }
    if (next.subOsc !== prev.subOsc) {
      this.subOsc.update(subSettings(next.subOsc));
    }
    if (next.noise !== prev.noise) {
      this.updateNoise(prev.noise);
    }
    if (next.vectorMixer !== prev.vectorMixer) {
      this.vectorMixer.setPosition(next.vectorMixer.x, next.vectorMixer.y);
    }
    if (next.filter !== prev.filter) {
      this.filter.setParams(next.filter);
    }
    if (next.pitchBend !== prev.pitchBend) {
      const cents = clamp(next.pitchBend, -1, 1) * 200;
      this.oscA.setPitchMod(cents);
      this.oscB.setPitchMod(cents);
      this.subOsc.setPitchMod(cents);
    }
    if (next.modWheel !== prev.modWheel) {
      this.filter.setWheelCents(clamp(next.modWheel, 0, 1) * 1800);
    }

    if (!this.started || this.released) {
      return;
    }
    const now = this.context.currentTime;
    const existingSequencer = this.sequencer;
    if (next.waveSequencer !== prev.waveSequencer || next.bpm !== prev.bpm || next.oscA !== prev.oscA || next.pitchBend !== prev.pitchBend) {
      this.syncSequencer(now, false);
    }
    if (next.lfo1 !== prev.lfo1 || next.lfo2 !== prev.lfo2 || next.bpm !== prev.bpm || next.modWheel !== prev.modWheel || this.sequencer !== existingSequencer) {
      this.syncLfos(now);
    }
  }

  private syncSequencer(when: number, initial: boolean): void {
    const { waveSequencer, bpm, oscA, pitchBend } = this.state;
    const enabled = hasPlayableWaveSteps(waveSequencer);
    const create = enabled && !this.sequencer;
    if (create) {
      this.sequencer = new WaveSequencer(this.context, this.note);
      this.sequencer.output.connect(this.vectorMixer.inputA);
    }
    if (this.sequencer) {
      this.sequencer.update(waveSequencer, bpm, oscA, clamp(pitchBend, -1, 1) * 200);
      if (create) {
        this.sequencer.start(when);
      }
    }
    const gain = enabled ? 0 : 1;
    if (initial) {
      this.oscAGate.gain.value = gain;
    } else {
      this.oscAGate.gain.setTargetAtTime(gain, when, SMOOTHING);
    }
  }

  private syncLfos(when: number): void {
    const { lfo1, lfo2, bpm, modWheel } = this.state;
    const states = [lfo1, lfo2] as const;
    states.forEach((state, index) => {
      const depth = clamp(state.depth, 0, 1);
      if (depth <= 0 && !this.lfos[index]) {
        return;
      }
      const lfo = this.lfos[index] ?? new LFOModule(this.context);
      this.lfos[index] = lfo;
      const other = states[index === 0 ? 1 : 0];
      const combinedDepth = state.target === other.target ? depth + clamp(other.depth, 0, 1) : depth;
      const amount = MODULATION_SCALE[state.target] * depth / Math.max(1, combinedDepth);
      lfo.update(state, bpm, amount, this.modulationDestinations(state.target), when);
    });

    if (modWheel > 0 || this.modVibrato) {
      this.modVibrato ??= new LFOModule(this.context);
      const vibrato: LfoState = { waveform: 'sine', rate: 5.2, depth: 1, target: 'pitch', sync: 'free', syncValue: '1/4' };
      this.modVibrato.update(vibrato, bpm, clamp(modWheel, 0, 1) * 35, this.modulationDestinations('pitch'), when);
    }
  }

  private modulationDestinations(target: LfoTarget): AudioParam[] {
    switch (target) {
      case 'pitch': {
        const destinations = [this.oscA.pitchMod, this.oscB.pitchMod, this.subOsc.pitchMod];
        if (this.sequencer) {
          destinations.push(this.sequencer.pitchMod);
        }
        return destinations;
      }
      case 'filterCutoff': return [this.filter.cutoffMod];
      case 'ampLevel': return [this.lfoAmpGain.gain];
      case 'pan': return [this.panner.pan];
      case 'oscMix': return [this.vectorMixer.modulationInput('x')];
      case 'wavePosition': return [this.vectorMixer.modulationInput('y')];
    }
  }

  private updateNoise(previous: SynthEngineState['noise']): void {
    const { noise } = this.state;
    const now = this.context.currentTime;
    if (this.noiseSource && (!noise.enabled || noise.kind !== previous.kind)) {
      this.stopNoise(now + 0.05);
    }
    if (!this.noiseSource && noise.enabled && this.started && !this.released) {
      this.startNoise(now);
    }
    this.noiseGain.gain.setTargetAtTime(noise.enabled ? clamp(noise.level, 0, 1) : 0, now, SMOOTHING);
  }

  private startNoise(when: number): void {
    const buffer = getNoiseBuffer(this.context, this.state.noise.kind);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(this.noiseGain);
    source.start(when, Math.random() * buffer.duration);
    this.noiseSource = source;
  }

  private stopNoise(when: number): void {
    const source = this.noiseSource;
    if (source) {
      source.stop(when);
      source.onended = () => source.disconnect();
      this.noiseSource = null;
    }
  }

  private stopSources(when: number): void {
    this.oscA.stop(when);
    this.oscB.stop(when);
    this.subOsc.stop(when);
    this.sequencer?.stop(when);
    this.noiseSource?.stop(when);
  }

  private finish(): void {
    if (this.finished) {
      return;
    }
    this.finished = true;
    this.lfos.forEach((lfo) => lfo?.stop());
    this.modVibrato?.stop();
    this.sequencer?.disconnect();
    this.oscA.disconnect();
    this.oscB.disconnect();
    this.subOsc.disconnect();
    this.oscAGate.disconnect();
    this.noiseSource?.disconnect();
    this.noiseGain.disconnect();
    this.vectorMixer.disconnect();
    this.filter.disconnect();
    this.voiceGain.disconnect();
    this.lfoAmpGain.disconnect();
    this.panner.disconnect();
    this.onEnded(this);
  }
}
