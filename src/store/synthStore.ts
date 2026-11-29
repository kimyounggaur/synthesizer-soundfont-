import { create } from 'zustand';
import type { EngineMode, SampleLayerState, SampleZoneOverrideState } from '../types/soundfont';
import type {
  EffectState,
  EnvelopeState,
  FilterState,
  LfoState,
  NoiseState,
  OscillatorState,
  PartMixerPartId,
  PartMixerPartState,
  PartMixerState,
  SubOscillatorState,
  SynthEngineState,
  SynthPreset,
  VectorMixerState,
  WaveSequencerState,
  WaveStep,
} from '../types/synth';
import { limit, LIMITS } from '../utils/limits';
import { sanitizeEngineState } from '../utils/presetSchema';
import { getStoredSession, saveSession, type StorageIssue } from '../utils/presetStorage';
import { createDefaultEngineState } from './defaults';

export { createDefaultEngineState, createDefaultPartMixerState, createDefaultSampleLayerState } from './defaults';

export type KeyboardLayout = 'piano' | 'chromatic';

export function normalizeEngineState(engine: unknown): SynthEngineState {
  return sanitizeEngineState(engine).engine;
}

export interface SynthStore extends SynthEngineState {
  activeNotes: Record<number, number>;
  keyboardOctave: number;
  keyboardLayout: KeyboardLayout;
  sessionStorageIssue: StorageIssue | null;
  defaultVelocity: number;
  setEngineMode: (mode: EngineMode) => void;
  updateOscA: (partial: Partial<OscillatorState>) => void;
  updateOscB: (partial: Partial<OscillatorState>) => void;
  updateSubOsc: (partial: Partial<SubOscillatorState>) => void;
  updateNoise: (partial: Partial<NoiseState>) => void;
  updateFilter: (partial: Partial<FilterState>) => void;
  updateEnvelope: (target: 'ampEnv' | 'filterEnv', partial: Partial<EnvelopeState>) => void;
  updateLFO: (target: 'lfo1' | 'lfo2', partial: Partial<LfoState>) => void;
  updateWaveSequencer: (partial: Partial<WaveSequencerState>) => void;
  updateWaveStep: (index: number, partial: Partial<WaveStep>) => void;
  reorderWaveSteps: (from: number, to: number) => void;
  updateVectorPosition: (partial: Partial<VectorMixerState>) => void;
  updatePartMixer: (partial: Partial<PartMixerState>) => void;
  updatePartMixerPart: (partId: PartMixerPartId, partial: Partial<Omit<PartMixerPartState, 'id'>>) => void;
  updateSampleLayer: (partial: Partial<SampleLayerState>) => void;
  updateSampleZoneOverride: (zoneId: string, partial: Partial<Omit<SampleZoneOverrideState, 'zoneId'>>) => void;
  clearSampleZoneOverride: (zoneId: string) => void;
  clearAllSampleZoneOverrides: () => void;
  selectSamplePreset: (bankId: string, presetId: string) => void;
  addEffect: (effect: EffectState) => void;
  updateEffect: (id: string, partial: Partial<EffectState>) => void;
  removeEffect: (id: string) => void;
  reorderEffects: (from: number, to: number) => void;
  loadPreset: (preset: SynthPreset) => void;
  savePreset: (id: string) => void;
  resetSynth: () => void;
  setMasterVolume: (value: number) => void;
  setBpm: (value: number) => void;
  setPolyphony: (value: number) => void;
  setPitchBend: (value: number) => void;
  setModWheel: (value: number) => void;
  setKeyboardOctave: (value: number) => void;
  setKeyboardLayout: (layout: KeyboardLayout) => void;
  setDefaultVelocity: (value: number) => void;
  setActiveNote: (note: number, velocity: number) => void;
  clearActiveNote: (note: number) => void;
  clearActiveNotes: () => void;
}

const defaultEngine = createDefaultEngineState();
const storedSession = getStoredSession();

function reorder<T>(items: T[], from: number, to: number): T[] {
  const copy = [...items];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

export const useSynthStore = create<SynthStore>((set) => ({
  ...(storedSession.session?.engine ?? defaultEngine),
  activeNotes: {},
  keyboardOctave: storedSession.session?.keyboardOctave ?? 3,
  keyboardLayout: storedSession.session?.keyboardLayout ?? 'piano',
  defaultVelocity: storedSession.session?.defaultVelocity ?? 0.82,
  sessionStorageIssue: storedSession.issue,
  setEngineMode: (mode) => set({ engineMode: mode }),
  updateOscA: (partial) => set((state) => ({ oscA: { ...state.oscA, ...partial } })),
  updateOscB: (partial) => set((state) => ({ oscB: { ...state.oscB, ...partial } })),
  updateSubOsc: (partial) => set((state) => ({ subOsc: { ...state.subOsc, ...partial } })),
  updateNoise: (partial) => set((state) => ({ noise: { ...state.noise, ...partial } })),
  updateFilter: (partial) => set((state) => ({ filter: { ...state.filter, ...partial } })),
  updateEnvelope: (target, partial) => set((state) => ({ [target]: { ...state[target], ...partial } })),
  updateLFO: (target, partial) => set((state) => ({ [target]: { ...state[target], ...partial } })),
  updateWaveSequencer: (partial) => set((state) => ({ waveSequencer: { ...state.waveSequencer, ...partial } })),
  updateWaveStep: (index, partial) =>
    set((state) => ({
      waveSequencer: {
        ...state.waveSequencer,
        steps: state.waveSequencer.steps.map((step, stepIndex) => (stepIndex === index ? { ...step, ...partial } : step)),
      },
    })),
  reorderWaveSteps: (from, to) =>
    set((state) => ({
      waveSequencer: {
        ...state.waveSequencer,
        steps: reorder(state.waveSequencer.steps, from, to),
      },
    })),
  updateVectorPosition: (partial) => set((state) => ({ vectorMixer: { ...state.vectorMixer, ...partial } })),
  updatePartMixer: (partial) =>
    set((state) => ({
      partMixer: {
        ...state.partMixer,
        ...partial,
        parts: partial.parts ?? state.partMixer.parts,
      },
    })),
  updatePartMixerPart: (partId, partial) =>
    set((state) => ({
      partMixer: {
        ...state.partMixer,
        parts: state.partMixer.parts.map((part) => (part.id === partId ? { ...part, ...partial } : part)),
      },
    })),
  updateSampleLayer: (partial) => set((state) => ({ sampleLayer: { ...state.sampleLayer, ...partial } })),
  updateSampleZoneOverride: (zoneId, partial) =>
    set((state) => ({
      sampleLayer: {
        ...state.sampleLayer,
        zoneOverrides: {
          ...state.sampleLayer.zoneOverrides,
          [zoneId]: {
            ...state.sampleLayer.zoneOverrides[zoneId],
            ...partial,
            zoneId,
          },
        },
      },
    })),
  clearSampleZoneOverride: (zoneId) =>
    set((state) => {
      const nextOverrides = { ...state.sampleLayer.zoneOverrides };
      delete nextOverrides[zoneId];
      return {
        sampleLayer: {
          ...state.sampleLayer,
          zoneOverrides: nextOverrides,
        },
      };
    }),
  clearAllSampleZoneOverrides: () =>
    set((state) => ({
      sampleLayer: {
        ...state.sampleLayer,
        zoneOverrides: {},
      },
    })),
  selectSamplePreset: (bankId, presetId) =>
    set((state) => ({
      engineMode: 'sample',
      sampleLayer: {
        ...state.sampleLayer,
        enabled: true,
        bankId,
        presetId,
        zoneOverrides: state.sampleLayer.bankId === bankId && state.sampleLayer.presetId === presetId ? state.sampleLayer.zoneOverrides : {},
      },
      currentPreset: `sample:${bankId}:${presetId}`,
      activeNotes: {},
    })),
  addEffect: (effect) => set((state) => ({ effects: [...state.effects, effect] })),
  updateEffect: (id, partial) =>
    set((state) => ({
      effects: state.effects.map((effect) => (effect.id === id ? { ...effect, ...partial, params: partial.params ?? effect.params } : effect)),
    })),
  removeEffect: (id) => set((state) => ({ effects: state.effects.filter((effect) => effect.id !== id) })),
  reorderEffects: (from, to) => set((state) => ({ effects: reorder(state.effects, from, to) })),
  loadPreset: (preset) => set({ ...normalizeEngineState(preset.engine), currentPreset: preset.id, activeNotes: {} }),
  savePreset: (id) => set({ currentPreset: id }),
  resetSynth: () => set({ ...createDefaultEngineState(), activeNotes: {} }),
  setMasterVolume: (value) => set((state) => ({ masterVolume: limit(value, LIMITS.masterVolume, state.masterVolume) })),
  setBpm: (value) => set((state) => ({ bpm: Math.round(limit(value, LIMITS.bpm, state.bpm)) })),
  setPolyphony: (value) => set((state) => ({ polyphony: Math.round(limit(value, LIMITS.polyphony, state.polyphony)) })),
  setPitchBend: (value) => set({ pitchBend: limit(value, { min: -1, max: 1 }, 0) }),
  setModWheel: (value) => set({ modWheel: limit(value, { min: 0, max: 1 }, 0) }),
  setKeyboardOctave: (value) => set((state) => ({ keyboardOctave: Math.round(limit(value, LIMITS.keyboardOctave, state.keyboardOctave)) })),
  setKeyboardLayout: (layout) => set({ keyboardLayout: layout }),
  setDefaultVelocity: (value) => set((state) => ({ defaultVelocity: limit(value, LIMITS.velocity, state.defaultVelocity) })),
  setActiveNote: (note, velocity) => set((state) => ({ activeNotes: { ...state.activeNotes, [note]: velocity } })),
  clearActiveNote: (note) =>
    set((state) => {
      const next = { ...state.activeNotes };
      delete next[note];
      return { activeNotes: next };
    }),
  clearActiveNotes: () => set({ activeNotes: {} }),
}));

export function selectEngineState(state: SynthStore): SynthEngineState {
  return {
    engineMode: state.engineMode,
    masterVolume: state.masterVolume,
    bpm: state.bpm,
    polyphony: state.polyphony,
    pitchBend: state.pitchBend,
    modWheel: state.modWheel,
    oscA: state.oscA,
    oscB: state.oscB,
    subOsc: state.subOsc,
    noise: state.noise,
    filter: state.filter,
    ampEnv: state.ampEnv,
    filterEnv: state.filterEnv,
    lfo1: state.lfo1,
    lfo2: state.lfo2,
    waveSequencer: state.waveSequencer,
    vectorMixer: state.vectorMixer,
    partMixer: state.partMixer,
    sampleLayer: state.sampleLayer,
    effects: state.effects,
    currentPreset: state.currentPreset,
  };
}

const persistentEngineKeys = (Object.keys(defaultEngine) as Array<keyof SynthEngineState>)
  .filter((key) => key !== 'pitchBend' && key !== 'modWheel');

if (typeof window !== 'undefined') {
  let pendingSave: number | undefined;

  const flushSession = () => {
    if (pendingSave === undefined) return;
    window.clearTimeout(pendingSave);
    pendingSave = undefined;

    const state = useSynthStore.getState();
    const issue = saveSession({
      engine: selectEngineState(state),
      keyboardOctave: state.keyboardOctave,
      keyboardLayout: state.keyboardLayout,
      defaultVelocity: state.defaultVelocity,
    });
    if (state.sessionStorageIssue !== issue) {
      useSynthStore.setState({ sessionStorageIssue: issue });
    }
  };

  useSynthStore.subscribe((state, previous) => {
    const changed = state.keyboardOctave !== previous.keyboardOctave ||
      state.keyboardLayout !== previous.keyboardLayout ||
      state.defaultVelocity !== previous.defaultVelocity ||
      persistentEngineKeys.some((key) => state[key] !== previous[key]);
    if (!changed) return;
    if (pendingSave !== undefined) window.clearTimeout(pendingSave);
    pendingSave = window.setTimeout(flushSession, 250);
  });
  window.addEventListener('pagehide', flushSession);
}
