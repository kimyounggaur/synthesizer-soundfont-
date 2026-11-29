import type { SynthEngineState } from '../types/synth';

// Version 2 was used by the trial implementation for its filter format.
export const CURRENT_PRESET_VERSION = 3;

function linearGain<T extends { level: number }>(source: T): T {
  return { ...source, level: Number((source.level ** 2).toFixed(6)) };
}

// The original engine applied the source level at both the oscillator and the mixer.
export function migrateLegacyLevels(engine: SynthEngineState): SynthEngineState {
  return {
    ...engine,
    oscA: linearGain(engine.oscA),
    oscB: linearGain(engine.oscB),
    subOsc: linearGain(engine.subOsc),
    noise: linearGain(engine.noise),
  };
}
