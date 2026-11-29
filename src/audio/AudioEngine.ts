import { Voice } from './Voice';
import type { MeterSnapshot, PartMixerPartId, PartMixerPartState, SynthEngineState } from '../types/synth';
import type { SampleLayerState, SamplePresetDefinition, SampleZone } from '../types/soundfont';
import { clamp, dbToGain } from '../utils/audioMath';
import { EffectsChain } from './EffectsChain';
import { SamplerVoice } from './SamplerVoice';
import { SampleBankManager } from './SampleBankManager';

type WindowWithWebkitAudio = Window & typeof globalThis & {
  webkitAudioContext?: typeof AudioContext;
};

type ActiveVoice = Voice | SamplerVoice;

function isRealtimeContext(context: BaseAudioContext): context is AudioContext {
  return !('startRendering' in context);
}

function isSynthVoice(voice: ActiveVoice): voice is Voice {
  return voice instanceof Voice;
}

const SYNTH_VOICE_KEYS = [
  'oscA', 'oscB', 'subOsc', 'noise', 'filter', 'ampEnv', 'filterEnv',
  'lfo1', 'lfo2', 'waveSequencer', 'vectorMixer', 'bpm', 'pitchBend', 'modWheel',
] as const satisfies readonly (keyof SynthEngineState)[];

const SAFETY_KNEE = 0.8;
const SAFETY_CEILING = 0.97;
const SAFETY_INPUT_SCALE = 4;

function makeSafetyCurve(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(4097);
  const span = SAFETY_CEILING - SAFETY_KNEE;
  for (let index = 0; index < curve.length; index += 1) {
    const sample = (2 * index / (curve.length - 1) - 1) * SAFETY_INPUT_SCALE;
    const magnitude = Math.abs(sample);
    const shaped = magnitude <= SAFETY_KNEE
      ? magnitude
      : SAFETY_KNEE + span * Math.tanh((magnitude - SAFETY_KNEE) / span);
    curve[index] = Math.sign(sample) * shaped;
  }
  return curve;
}

interface PendingNote {
  note: number;
  velocity: number;
}

interface PreparedSample {
  zone: SampleZone;
  buffer: AudioBuffer;
  destination: AudioNode;
}

export class AudioEngine {
  private readonly context: BaseAudioContext;
  private readonly masterGain: GainNode;
  private readonly synthPartGain: GainNode;
  private readonly synthPartPanner: StereoPannerNode;
  private readonly samplePartGain: GainNode;
  private readonly samplePartPanner: StereoPannerNode;
  private readonly drumPartGain: GainNode;
  private readonly drumPartPanner: StereoPannerNode;
  private readonly fxReturnGain: GainNode;
  private readonly fxReturnPanner: StereoPannerNode;
  private readonly outputHeadroom: GainNode;
  private readonly analysers: [AnalyserNode, AnalyserNode];
  private readonly voices = new Map<number, ActiveVoice[]>();
  private readonly pendingNotes = new Map<number, PendingNote>();
  private state: SynthEngineState;
  private maxPolyphony: number;
  private readonly analyserBuffer: Float32Array<ArrayBuffer>;
  private effectsChain: EffectsChain | null = null;
  private readonly sampleBankManager: SampleBankManager;
  private preloadedSampleKey: string | null = null;

  constructor(initialState: SynthEngineState, options: { context?: BaseAudioContext } = {}) {
    if (options.context) {
      this.context = options.context;
    } else {
      const AudioContextCtor = window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
      if (!AudioContextCtor) {
        throw new Error('Web Audio API is not supported in this browser.');
      }
      this.context = new AudioContextCtor();
    }

    this.masterGain = this.context.createGain();
    this.synthPartGain = this.context.createGain();
    this.synthPartPanner = this.context.createStereoPanner();
    this.samplePartGain = this.context.createGain();
    this.samplePartPanner = this.context.createStereoPanner();
    this.drumPartGain = this.context.createGain();
    this.drumPartPanner = this.context.createStereoPanner();
    this.fxReturnGain = this.context.createGain();
    this.fxReturnPanner = this.context.createStereoPanner();
    this.outputHeadroom = this.context.createGain();
    this.analysers = [this.context.createAnalyser(), this.context.createAnalyser()];
    this.sampleBankManager = new SampleBankManager(this.context);
    this.state = initialState;
    this.maxPolyphony = initialState.polyphony;

    this.masterGain.gain.value = initialState.masterVolume;
    this.outputHeadroom.gain.value = dbToGain(-6);
    const limiter = this.context.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 6;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.15;
    const clipInput = this.context.createGain();
    clipInput.gain.value = 1 / SAFETY_INPUT_SCALE;
    const safetyClipper = this.context.createWaveShaper();
    safetyClipper.curve = makeSafetyCurve();
    this.outputHeadroom.connect(limiter);
    limiter.connect(clipInput);
    clipInput.connect(safetyClipper);
    safetyClipper.connect(this.context.destination);

    // The peak window spans the UI's sampling interval so short percussion peaks remain visible.
    const splitter = this.context.createChannelSplitter(2);
    safetyClipper.connect(splitter);
    const size = Math.min(32768, 2 ** Math.ceil(Math.log2(this.context.sampleRate * 0.16)));
    this.analysers.forEach((analyser, channel) => {
      analyser.fftSize = size;
      splitter.connect(analyser, channel);
    });
    this.analyserBuffer = new Float32Array(size);

    this.synthPartGain.connect(this.synthPartPanner);
    this.synthPartPanner.connect(this.masterGain);
    this.samplePartGain.connect(this.samplePartPanner);
    this.samplePartPanner.connect(this.masterGain);
    this.drumPartGain.connect(this.drumPartPanner);
    this.drumPartPanner.connect(this.masterGain);
    this.connectEffectsChain(new EffectsChain(this.context, initialState.effects));
    this.applyPartMixer(initialState);
    this.preloadSamples(initialState);
  }

  async resume(): Promise<void> {
    if (isRealtimeContext(this.context) && this.context.state !== 'running' && this.context.state !== 'closed') {
      await this.context.resume();
    }
  }

  setState(state: SynthEngineState): void {
    const previous = this.state;
    this.state = state;
    this.maxPolyphony = state.polyphony;
    if (state.masterVolume !== previous.masterVolume) {
      this.setMasterVolume(state.masterVolume);
    }
    if (state.partMixer !== previous.partMixer) {
      this.applyPartMixer(state, previous);
    }
    if (state.effects !== previous.effects) {
      this.effectsChain?.update(state.effects);
    }

    const synthChanged = SYNTH_VOICE_KEYS.some((key) => state[key] !== previous[key]);
    const samplesChanged = state.sampleLayer !== previous.sampleLayer
      || state.pitchBend !== previous.pitchBend || state.modWheel !== previous.modWheel;
    if (synthChanged || samplesChanged) {
      this.voices.forEach((voices) => voices.forEach((voice) => {
        if (isSynthVoice(voice)) {
          if (synthChanged) {
            voice.updateState(state);
          }
        } else if (samplesChanged) {
          voice.updateState(state.sampleLayer, state.pitchBend, state.modWheel);
        }
      }));
    }
    if (state.sampleLayer !== previous.sampleLayer) {
      this.preloadSamples(state);
    }
  }

  private preloadSamples(state: SynthEngineState): void {
    const { enabled, preload, bankId, presetId } = state.sampleLayer;
    const sampleKey = enabled && preload && bankId && presetId ? `${bankId}:${presetId}` : null;
    if (sampleKey === this.preloadedSampleKey) {
      return;
    }
    this.preloadedSampleKey = sampleKey;
    if (sampleKey && bankId && presetId) {
      void this.sampleBankManager.preloadPreset(bankId, presetId).catch((error: unknown) => {
        if (this.preloadedSampleKey === sampleKey) {
          this.preloadedSampleKey = null;
        }
        console.warn('[AudioEngine] Sample preload failed.', error);
      });
    }
  }

  async noteOn(note: number, velocity = 1): Promise<void> {
    if (!Number.isInteger(note) || note < 0 || note > 127 || this.context.state === 'closed') {
      return;
    }
    const request = { note, velocity: clamp(velocity, 0, 1) };
    this.pendingNotes.set(note, request);
    try {
      await this.resume();
      if (this.pendingNotes.get(note) !== request) {
        return;
      }

      this.voices.get(note)?.forEach((voice) => voice.stopImmediately());
      this.voices.delete(note);
      const mode = this.state.engineMode;
      if (mode !== 'sample') {
        this.startSynthVoice(note, request.velocity);
      }
      if (mode !== 'synth') {
        const layer = this.state.sampleLayer;
        const prepared = await this.prepareSample(request, layer);
        const current = this.state.sampleLayer;
        if (prepared && this.pendingNotes.get(note) === request
          && this.state.engineMode === mode && current.enabled
          && current.bankId === layer.bankId && current.presetId === layer.presetId) {
          this.startSampleVoice(request, prepared, current);
        }
      }
    } catch (error) {
      if (this.pendingNotes.get(note) === request) {
        console.warn('[AudioEngine] Unable to start a note.', error);
      }
    } finally {
      if (this.pendingNotes.get(note) === request) {
        this.pendingNotes.delete(note);
      }
    }
  }

  noteOff(note: number): void {
    this.pendingNotes.delete(note);
    this.voices.get(note)?.forEach((voice) => voice.noteOff());
  }

  setMasterVolume(value: number): void {
    this.masterGain.gain.setTargetAtTime(clamp(value, 0, 1), this.context.currentTime, 0.02);
  }

  panic(): void {
    this.pendingNotes.clear();
    this.voices.forEach((voices) => voices.forEach((voice) => voice.stopImmediately()));
    this.voices.clear();
  }

  connectEffectsChain(chain: EffectsChain | null): void {
    this.effectsChain?.disconnect();
    this.effectsChain = chain;
    this.masterGain.disconnect();
    this.disconnectNode(this.fxReturnGain);
    this.disconnectNode(this.fxReturnPanner);

    if (chain) {
      this.masterGain.connect(chain.input);
      chain.connect(this.fxReturnGain);
      this.fxReturnGain.connect(this.fxReturnPanner);
      this.fxReturnPanner.connect(this.outputHeadroom);
    } else {
      this.masterGain.connect(this.outputHeadroom);
    }
  }

  getAnalyserData(): MeterSnapshot {
    const recentSamples = Math.round(this.context.sampleRate * 0.025);
    const rmsStart = this.analyserBuffer.length - recentSamples;
    let rms = 0;
    let peak = 0;
    for (const analyser of this.analysers) {
      analyser.getFloatTimeDomainData(this.analyserBuffer);
      let sum = 0;
      this.analyserBuffer.forEach((sample, index) => {
        peak = Math.max(peak, Math.abs(sample));
        if (index >= rmsStart) {
          sum += sample * sample;
        }
      });
      rms = Math.max(rms, Math.sqrt(sum / recentSamples));
    }

    return {
      peak: clamp(peak, 0, 1),
      rms: clamp(rms, 0, 1),
      clipping: peak >= SAFETY_CEILING - 0.002,
      audioState: this.context.state,
      activeVoices: this.voiceCount(),
    };
  }

  close(): void {
    this.panic();
    this.effectsChain?.disconnect();
    this.sampleBankManager.clearCache();
    if (isRealtimeContext(this.context) && this.context.state !== 'closed') {
      void this.context.close();
    }
  }

  private trimPolyphony(): void {
    while (this.voices.size >= Math.max(1, this.maxPolyphony)) {
      const oldest = this.voices.keys().next().value as number | undefined;
      if (oldest === undefined) {
        return;
      }
      this.pendingNotes.delete(oldest);
      const voices = this.voices.get(oldest);
      voices?.forEach((voice) => voice.stopImmediately());
      this.voices.delete(oldest);
    }
  }

  private startSynthVoice(note: number, velocity: number): void {
    this.trimPolyphony();
    const voice = new Voice(this.context, note, velocity, this.state, (endedVoice) => this.removeVoice(endedVoice));
    voice.connect(this.synthPartGain);
    this.voices.set(note, [voice]);
    voice.start();
  }

  private async prepareSample(request: PendingNote, layer: SampleLayerState): Promise<PreparedSample | null> {
    const { bankId, presetId } = layer;
    if (!layer.enabled || !bankId || !presetId) {
      return null;
    }

    await this.sampleBankManager.loadBank(bankId);
    if (this.pendingNotes.get(request.note) !== request) {
      return null;
    }
    const preset = this.sampleBankManager.getPreset(bankId, presetId);
    if (!preset) {
      return null;
    }

    const presetWithOverrides = this.applySampleZoneOverrides(preset, layer);
    const zone = this.sampleBankManager.findZone(presetWithOverrides, request.note, request.velocity);
    if (!zone) {
      return null;
    }

    const buffer = await this.sampleBankManager.getBufferForZone(bankId, zone);
    return {
      zone,
      buffer,
      destination: preset.category === 'Drum' ? this.drumPartGain : this.samplePartGain,
    };
  }

  private startSampleVoice(request: PendingNote, sample: PreparedSample, layer: SampleLayerState): void {
    const voices = this.voices.get(request.note);
    if (!voices) {
      this.trimPolyphony();
    }
    const voice = new SamplerVoice({
      context: this.context,
      note: request.note,
      velocity: request.velocity,
      zone: sample.zone,
      buffer: sample.buffer,
      sampleLayer: layer,
      pitchBend: this.state.pitchBend,
      modWheel: this.state.modWheel,
      onEnded: (endedVoice) => this.removeVoice(endedVoice),
    });
    voice.connect(sample.destination);
    this.voices.set(request.note, [...(voices ?? []), voice]);
    voice.start();
  }

  private removeVoice(voice: ActiveVoice): void {
    const voices = this.voices.get(voice.note);
    if (!voices) {
      return;
    }

    const remainingVoices = voices.filter((activeVoice) => activeVoice !== voice);
    if (remainingVoices.length === 0) {
      this.voices.delete(voice.note);
      return;
    }

    this.voices.set(voice.note, remainingVoices);
  }

  private voiceCount(): number {
    return Array.from(this.voices.values()).reduce((sum, voices) => sum + voices.length, 0);
  }

  private applyPartMixer(state: SynthEngineState, previous?: SynthEngineState): void {
    const now = this.context.currentTime;
    this.applyPartControls('synth', this.synthPartGain, this.synthPartPanner, state, now, previous);
    this.applyPartControls('sample', this.samplePartGain, this.samplePartPanner, state, now, previous);
    this.applyPartControls('drum', this.drumPartGain, this.drumPartPanner, state, now, previous);
    this.applyPartControls('fxReturn', this.fxReturnGain, this.fxReturnPanner, state, now, previous);
  }

  private applyPartControls(
    partId: PartMixerPartId,
    gain: GainNode,
    panner: StereoPannerNode,
    state: SynthEngineState,
    when: number,
    previous?: SynthEngineState,
  ): void {
    const part = this.findPart(state, partId);
    const level = part?.enabled === false ? 0 : clamp(part?.level ?? 1, 0, 1.5);
    const pan = clamp(part?.pan ?? 0, -1, 1);
    if (previous) {
      const oldPart = this.findPart(previous, partId);
      if (oldPart?.enabled !== part?.enabled || oldPart?.level !== part?.level) {
        gain.gain.setTargetAtTime(level, when, 0.02);
      }
      if (oldPart?.pan !== part?.pan) {
        panner.pan.setTargetAtTime(pan, when, 0.02);
      }
    } else {
      gain.gain.value = level;
      panner.pan.value = pan;
    }
  }

  private findPart(state: SynthEngineState, partId: PartMixerPartId): PartMixerPartState | undefined {
    return state.partMixer.parts.find((part) => part.id === partId);
  }

  private applySampleZoneOverrides(preset: SamplePresetDefinition, sampleLayer: SampleLayerState): SamplePresetDefinition {
    return {
      ...preset,
      zones: preset.zones.map((zone) => this.applySampleZoneOverride(zone, sampleLayer)),
    };
  }

  private applySampleZoneOverride(zone: SampleZone, sampleLayer: SampleLayerState): SampleZone {
    const override = sampleLayer.zoneOverrides?.[zone.id];
    if (!override) {
      return zone;
    }

    return {
      ...zone,
      rootNote: override.rootNote ?? zone.rootNote,
      lowNote: override.lowNote ?? zone.lowNote,
      highNote: override.highNote ?? zone.highNote,
      lowVelocity: override.lowVelocity ?? zone.lowVelocity,
      highVelocity: override.highVelocity ?? zone.highVelocity,
      loop: override.loop ?? zone.loop,
      loopStart: override.loopStart ?? zone.loopStart,
      loopEnd: override.loopEnd ?? zone.loopEnd,
      gain: override.gain ?? zone.gain,
      pan: override.pan ?? zone.pan,
    };
  }

  private disconnectNode(node: AudioNode): void {
    try {
      node.disconnect();
    } catch {
      // AudioNode.disconnect can throw when the node has no active connection.
    }
  }
}
