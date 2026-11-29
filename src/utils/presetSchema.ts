import { effectEngineFallbackParams, effectParamSpecs, effectTypes } from '../audio/effectSpecs';
import { createDefaultEngineState, createLegacyEngineDefaults } from '../store/defaults';
import type { SampleLayerState, SampleZoneOverrideState } from '../types/soundfont';
import type {
  EffectState, EnvelopeState, LfoState, OscillatorState, PartMixerState, SynthEngineState,
  SynthPreset, SynthPresetCategory, WaveStep,
} from '../types/synth';
import { createId } from './audioMath';
import { limit, LIMITS } from './limits';
import { CURRENT_PRESET_VERSION, migrateLegacyLevels } from './presetMigration';

export const PRESET_CATEGORIES = [
  'Bass', 'Lead', 'Pad', 'Pluck', 'Keys', 'Piano', 'E-Piano', 'Organ', 'Strings', 'Choir',
  'Brass', 'Woodwind', 'Guitar', 'Bell', 'Mallet', 'Drum', 'Sequence', 'Ambient', 'FX', 'Experimental',
] as const satisfies readonly SynthPresetCategory[];
export const PRESET_NAME_LIMIT = 60;

const WAVEFORMS = ['sine', 'square', 'sawtooth', 'triangle', 'pulse', 'wavetable'] as const;
const LFO_TARGETS = ['pitch', 'filterCutoff', 'ampLevel', 'pan', 'oscMix', 'wavePosition'] as const;
const SYNC_VALUES = ['1/1', '1/2', '1/4', '1/8', '1/16', '1/32'] as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSupportedVersion(value: unknown): boolean {
  return value === undefined || value === 1 || value === 2 || value === CURRENT_PRESET_VERSION;
}

class Repair {
  changed = false;

  private check<T>(input: unknown, output: T): T {
    if (output !== input) this.changed = true;
    return output;
  }

  number(input: unknown, min: number, max: number, fallback: number, integer = false): number {
    const safe = limit(input, { min, max }, fallback);
    return this.check(input, integer ? Math.round(safe) : safe);
  }

  optionalNumber(input: unknown, min: number, max: number, integer = false): number | undefined {
    if (input === undefined) return undefined;
    if (typeof input !== 'number' || !Number.isFinite(input)) return this.check(input, undefined);
    return this.number(input, min, max, min, integer);
  }

  boolean(input: unknown, fallback: boolean): boolean {
    return typeof input === 'boolean' ? input : this.check(input, fallback);
  }

  choice<T extends string>(input: unknown, choices: readonly T[], fallback: T): T {
    const match = choices.find((value) => value === input);
    return match ?? this.check(input, fallback);
  }

  string(input: unknown, fallback: string, maxLength = 160): string {
    const clean = typeof input === 'string' ? input.trim().slice(0, maxLength) : '';
    return this.check(input, clean || fallback);
  }

  id(input: unknown): string | null {
    if (input === null) return null;
    return typeof input === 'string' && input.trim() ? input : this.check(input, null);
  }

  record(input: unknown): Record<string, unknown> {
    return isRecord(input) ? input : this.check(input, {});
  }
}

function oscillator(repair: Repair, input: unknown, defaults: OscillatorState): OscillatorState {
  const value = repair.record(input);
  return {
    waveform: repair.choice(value.waveform, WAVEFORMS, defaults.waveform),
    octave: repair.number(value.octave, -2, 2, defaults.octave, true),
    semitone: repair.number(value.semitone, -12, 12, defaults.semitone, true),
    fine: repair.number(value.fine, -50, 50, defaults.fine),
    level: repair.number(value.level, 0, 1, defaults.level),
  };
}

function envelope(repair: Repair, input: unknown, defaults: EnvelopeState, maxRelease = 4): EnvelopeState {
  const value = repair.record(input);
  return {
    attack: repair.number(value.attack, 0.001, 4, defaults.attack),
    decay: repair.number(value.decay, 0.001, 4, defaults.decay),
    sustain: repair.number(value.sustain, 0, 1, defaults.sustain),
    release: repair.number(value.release, 0.001, maxRelease, defaults.release),
  };
}

function lfo(repair: Repair, input: unknown, defaults: LfoState): LfoState {
  const value = repair.record(input);
  return {
    waveform: repair.choice(value.waveform, WAVEFORMS, defaults.waveform),
    rate: repair.number(value.rate, 0.01, 30, defaults.rate),
    depth: repair.number(value.depth, 0, 1, defaults.depth),
    target: repair.choice(value.target, LFO_TARGETS, defaults.target),
    sync: repair.choice(value.sync, ['free', 'tempo'], defaults.sync),
    syncValue: repair.choice(value.syncValue, SYNC_VALUES, defaults.syncValue),
  };
}

function uniqueId(repair: Repair, input: unknown, fallback: string, used: Set<string>): string {
  let id = repair.string(input, fallback);
  for (let suffix = 2; used.has(id); suffix += 1) {
    repair.changed = true;
    id = `${fallback}-${suffix}`;
  }
  used.add(id);
  return id;
}

function waveSteps(repair: Repair, input: unknown, defaults: WaveStep[]): WaveStep[] {
  const maxSteps = 32;
  if (!Array.isArray(input) || input.length === 0) {
    repair.changed = true;
    return defaults;
  }
  if (input.length > maxSteps) repair.changed = true;
  const used = new Set<string>();
  return input.slice(0, maxSteps).map((step, index) => {
    const value = repair.record(step);
    const fallback = defaults[index % defaults.length];
    return {
      id: uniqueId(repair, value.id, `step-${index + 1}`, used),
      waveform: repair.choice(value.waveform, WAVEFORMS, fallback.waveform),
      pitchOffset: repair.number(value.pitchOffset, -24, 24, fallback.pitchOffset, true),
      level: repair.number(value.level, 0, 1, fallback.level),
      pan: repair.number(value.pan, -1, 1, fallback.pan),
      duration: repair.number(value.duration, 40, 1200, fallback.duration),
      crossfade: repair.number(value.crossfade, 0, 1200, fallback.crossfade),
      repeat: repair.boolean(value.repeat, fallback.repeat),
      skip: repair.boolean(value.skip, fallback.skip),
      reverse: repair.boolean(value.reverse, fallback.reverse),
    };
  });
}

function partMixer(repair: Repair, input: unknown, defaults: PartMixerState): PartMixerState {
  const value = repair.record(input);
  const parts = Array.isArray(value.parts) ? value.parts : [];
  return {
    parts: defaults.parts.map((fallback) => {
      const part = repair.record(parts.find((item) => isRecord(item) && item.id === fallback.id));
      return {
        id: fallback.id,
        name: repair.string(part.name, fallback.name),
        enabled: repair.boolean(part.enabled, fallback.enabled),
        level: repair.number(part.level, 0, 1.5, fallback.level),
        pan: repair.number(part.pan, -1, 1, fallback.pan),
      };
    }),
  };
}

function zoneOverrides(repair: Repair, input: unknown): Record<string, SampleZoneOverrideState> {
  const zonePairs = Object.entries(repair.record(input));
  const zones: Array<[string, SampleZoneOverrideState]> = [];
  for (const [zoneId, value] of zonePairs) {
    if (!zoneId || zoneId === '__proto__' || zoneId === 'constructor' || zoneId === 'prototype' || !isRecord(value)) {
      repair.changed = true;
      continue;
    }
    const lowNote = repair.optionalNumber(value.lowNote, 0, 127, true);
    const highNote = repair.optionalNumber(value.highNote, lowNote ?? 0, 127, true);
    const lowVelocity = repair.optionalNumber(value.lowVelocity, 0, 1);
    const loopStart = repair.optionalNumber(value.loopStart, 0, 120);
    zones.push([zoneId, {
      zoneId,
      rootNote: repair.optionalNumber(value.rootNote, lowNote ?? 0, highNote ?? 127, true),
      lowNote,
      highNote,
      lowVelocity,
      highVelocity: repair.optionalNumber(value.highVelocity, lowVelocity ?? 0, 1),
      loop: value.loop === undefined || typeof value.loop === 'boolean' ? value.loop : repair.boolean(value.loop, false),
      loopStart,
      loopEnd: repair.optionalNumber(value.loopEnd, loopStart ?? 0, 120),
      gain: repair.optionalNumber(value.gain, 0, 2),
      pan: repair.optionalNumber(value.pan, -1, 1),
    }]);
  }
  return Object.fromEntries(zones);
}

function sampleLayer(repair: Repair, input: unknown, defaults: SampleLayerState): SampleLayerState {
  const value = repair.record(input);
  return {
    ...envelope(repair, value, defaults, 6),
    enabled: repair.boolean(value.enabled, defaults.enabled),
    bankId: repair.id(value.bankId),
    presetId: repair.id(value.presetId),
    level: repair.number(value.level, 0, 1.5, defaults.level),
    filterEnabled: repair.boolean(value.filterEnabled, defaults.filterEnabled),
    filterCutoff: repair.number(value.filterCutoff, 24, 20000, defaults.filterCutoff),
    filterResonance: repair.number(value.filterResonance, 0.1, 24, defaults.filterResonance),
    oneShot: repair.boolean(value.oneShot, defaults.oneShot),
    preload: repair.boolean(value.preload, defaults.preload),
    zoneOverrides: zoneOverrides(repair, value.zoneOverrides),
  };
}

function effects(repair: Repair, input: unknown): EffectState[] {
  if (!Array.isArray(input)) {
    repair.changed = true;
    return [];
  }
  const used = new Set<string>();
  const result: EffectState[] = [];
  for (const item of input) {
    const type = isRecord(item) ? effectTypes.find((value) => value === item.type) : undefined;
    if (!isRecord(item) || !type) {
      repair.changed = true;
      continue;
    }
    const source = repair.record(item.params);
    const params = Object.fromEntries(Object.entries(effectEngineFallbackParams[type]).map(([name, fallback]) => {
      const { min, max } = effectParamSpecs[name];
      // Older factory recipes omitted values that already had a DSP default.
      const value = source[name] === undefined ? fallback : repair.number(source[name], min, max, fallback);
      return [name, value];
    }));
    result.push({
      id: uniqueId(repair, item.id, `${type}-${result.length + 1}`, used),
      type,
      enabled: repair.boolean(item.enabled, true),
      wet: repair.number(item.wet, 0, 1, 0.36),
      params,
    });
  }
  return result;
}

export function sanitizeEngineState(input: unknown, legacy = false): { engine: SynthEngineState; repaired: boolean } {
  const repair = new Repair();
  const defaults = legacy ? createLegacyEngineDefaults() : createDefaultEngineState();
  const value = repair.record(input);
  const sub = repair.record(value.subOsc);
  const noise = repair.record(value.noise);
  const filter = repair.record(value.filter);
  const sequence = repair.record(value.waveSequencer);
  const vector = repair.record(value.vectorMixer);
  const steps = waveSteps(repair, sequence.steps, defaults.waveSequencer.steps);

  const engine: SynthEngineState = {
    engineMode: repair.choice(value.engineMode, ['synth', 'sample', 'hybrid'], defaults.engineMode),
    masterVolume: repair.number(value.masterVolume, LIMITS.masterVolume.min, LIMITS.masterVolume.max, defaults.masterVolume),
    bpm: repair.number(value.bpm, LIMITS.bpm.min, LIMITS.bpm.max, defaults.bpm, true),
    polyphony: repair.number(value.polyphony, LIMITS.polyphony.min, LIMITS.polyphony.max, defaults.polyphony, true),
    pitchBend: value.pitchBend === undefined ? defaults.pitchBend : repair.number(value.pitchBend, -1, 1, defaults.pitchBend),
    modWheel: value.modWheel === undefined ? defaults.modWheel : repair.number(value.modWheel, 0, 1, defaults.modWheel),
    oscA: oscillator(repair, value.oscA, defaults.oscA),
    oscB: oscillator(repair, value.oscB, defaults.oscB),
    subOsc: {
      enabled: repair.boolean(sub.enabled, defaults.subOsc.enabled),
      waveform: repair.choice(sub.waveform, WAVEFORMS, defaults.subOsc.waveform),
      octave: repair.number(sub.octave, -3, 0, defaults.subOsc.octave, true),
      level: repair.number(sub.level, 0, 1, defaults.subOsc.level),
    },
    noise: {
      enabled: repair.boolean(noise.enabled, defaults.noise.enabled),
      kind: repair.choice(noise.kind, ['white', 'pink'], defaults.noise.kind),
      level: repair.number(noise.level, 0, 1, defaults.noise.level),
    },
    filter: {
      type: repair.choice(filter.type, ['lowpass', 'highpass', 'bandpass', 'notch', 'ladder'], defaults.filter.type),
      cutoff: repair.number(filter.cutoff, 24, 18000, defaults.filter.cutoff),
      resonance: repair.number(filter.resonance, 0.1, 24, defaults.filter.resonance),
      drive: repair.number(filter.drive, 0, 1, defaults.filter.drive),
      keyTracking: repair.number(filter.keyTracking, 0, 1, defaults.filter.keyTracking),
      envelopeAmount: repair.number(filter.envelopeAmount, -1, 1, defaults.filter.envelopeAmount),
    },
    ampEnv: envelope(repair, value.ampEnv, defaults.ampEnv),
    filterEnv: envelope(repair, value.filterEnv, defaults.filterEnv),
    lfo1: lfo(repair, value.lfo1, defaults.lfo1),
    lfo2: lfo(repair, value.lfo2, defaults.lfo2),
    waveSequencer: {
      enabled: repair.boolean(sequence.enabled, defaults.waveSequencer.enabled),
      tempoSync: repair.boolean(sequence.tempoSync, defaults.waveSequencer.tempoSync),
      steps,
      currentStep: repair.number(sequence.currentStep, 0, steps.length - 1, defaults.waveSequencer.currentStep, true),
    },
    vectorMixer: {
      x: repair.number(vector.x, 0, 1, defaults.vectorMixer.x),
      y: repair.number(vector.y, 0, 1, defaults.vectorMixer.y),
    },
    partMixer: partMixer(repair, value.partMixer, defaults.partMixer),
    sampleLayer: sampleLayer(repair, value.sampleLayer, defaults.sampleLayer),
    effects: effects(repair, value.effects),
    currentPreset: repair.id(value.currentPreset),
  };

  return { engine: legacy ? migrateLegacyLevels(engine) : engine, repaired: repair.changed };
}

export function sanitizePreset(input: unknown): { preset: SynthPreset; repaired: boolean } | null {
  if (!isRecord(input) || !isRecord(input.engine) || !isSupportedVersion(input.version)) return null;
  const repair = new Repair();
  const { engine, repaired } = sanitizeEngineState(input.engine, input.version !== CURRENT_PRESET_VERSION);

  return {
    preset: {
      version: CURRENT_PRESET_VERSION,
      id: repair.string(input.id, createId('user-preset')),
      name: repair.string(input.name, 'Untitled Preset', PRESET_NAME_LIMIT),
      category: repair.choice(input.category, PRESET_CATEGORIES, 'Experimental'),
      author: repair.string(input.author, 'User'),
      createdAt: repair.string(input.createdAt, new Date().toISOString()),
      engine: { ...engine, currentPreset: null },
    },
    repaired: repaired || repair.changed,
  };
}
