import type { SampleLayerState } from '../types/soundfont';
import type { PartMixerState, SynthEngineState, WaveStep } from '../types/synth';
import { migrateLegacyLevels } from '../utils/presetMigration';

function createDefaultWaveSteps(): WaveStep[] {
  return Array.from({ length: 16 }, (_, index) => ({
    id: `step-${index + 1}`,
    waveform: index % 3 === 0 ? 'sawtooth' : index % 3 === 1 ? 'pulse' : 'wavetable',
    pitchOffset: index % 2 === 0 ? 0 : 12,
    level: 0.72,
    pan: 0,
    duration: 180,
    crossfade: 40,
    repeat: false,
    skip: false,
    reverse: false,
  }));
}

export function createDefaultSampleLayerState(): SampleLayerState {
  return {
    enabled: false,
    bankId: null,
    presetId: null,
    level: 0.85,
    attack: 0.003,
    decay: 0.2,
    sustain: 1,
    release: 0.6,
    filterEnabled: false,
    filterCutoff: 12000,
    filterResonance: 0.8,
    oneShot: false,
    preload: true,
    zoneOverrides: {},
  };
}

export function createDefaultPartMixerState(): PartMixerState {
  return {
    parts: [
      {
        id: 'synth',
        name: 'Synth',
        enabled: true,
        level: 1,
        pan: 0,
      },
      {
        id: 'sample',
        name: 'Sample',
        enabled: true,
        level: 1,
        pan: 0,
      },
      {
        id: 'drum',
        name: 'Drum',
        enabled: true,
        level: 1,
        pan: 0,
      },
      {
        id: 'fxReturn',
        name: 'FX Return',
        enabled: true,
        level: 1,
        pan: 0,
      },
    ],
  };
}

export function createLegacyEngineDefaults(): SynthEngineState {
  return {
    engineMode: 'synth',
    masterVolume: 0.72,
    bpm: 118,
    polyphony: 8,
    pitchBend: 0,
    modWheel: 0,
    oscA: {
      waveform: 'sawtooth',
      octave: 0,
      semitone: 0,
      fine: 0,
      level: 0.84,
    },
    oscB: {
      waveform: 'pulse',
      octave: 0,
      semitone: 7,
      fine: -6,
      level: 0.62,
    },
    subOsc: {
      enabled: true,
      waveform: 'square',
      octave: -1,
      level: 0.24,
    },
    noise: {
      enabled: false,
      kind: 'white',
      level: 0.08,
    },
    filter: {
      type: 'ladder',
      cutoff: 1800,
      resonance: 4.2,
      drive: 0.18,
      keyTracking: 0.2,
      envelopeAmount: 0.22,
    },
    ampEnv: {
      attack: 0.012,
      decay: 0.18,
      sustain: 0.7,
      release: 0.28,
    },
    filterEnv: {
      attack: 0.018,
      decay: 0.22,
      sustain: 0.42,
      release: 0.2,
    },
    lfo1: {
      waveform: 'triangle',
      rate: 4,
      depth: 0,
      target: 'filterCutoff',
      sync: 'free',
      syncValue: '1/4',
    },
    lfo2: {
      waveform: 'sine',
      rate: 0.3,
      depth: 0,
      target: 'pan',
      sync: 'free',
      syncValue: '1/2',
    },
    waveSequencer: {
      enabled: false,
      tempoSync: true,
      steps: createDefaultWaveSteps(),
      currentStep: 0,
    },
    vectorMixer: {
      x: 0.48,
      y: 0.08,
    },
    partMixer: createDefaultPartMixerState(),
    sampleLayer: createDefaultSampleLayerState(),
    effects: [],
    currentPreset: null,
  };
}

export function createDefaultEngineState(): SynthEngineState {
  return migrateLegacyLevels(createLegacyEngineDefaults());
}
