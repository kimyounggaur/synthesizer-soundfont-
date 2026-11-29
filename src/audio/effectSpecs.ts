import type { EffectType } from '../types/synth';

export interface EffectParamSpec {
  min: number;
  max: number;
  step: number;
  label: string;
  format?: (value: number) => string;
}

export const effectParamSpecs: Record<string, EffectParamSpec> = {
  time: { min: 0.002, max: 1.2, step: 0.001, label: 'Time', format: (value) => `${Math.round(value * 1000)}ms` },
  feedback: { min: 0, max: 0.86, step: 0.01, label: 'Feed', format: (value) => `${Math.round(value * 100)}%` },
  decay: { min: 0.2, max: 5, step: 0.01, label: 'Decay', format: (value) => `${value.toFixed(1)}s` },
  drive: { min: 0, max: 1, step: 0.01, label: 'Drive', format: (value) => `${Math.round(value * 100)}%` },
  frequency: { min: 60, max: 8000, step: 1, label: 'Freq', format: (value) => (value >= 1000 ? `${(value / 1000).toFixed(1)}k` : `${Math.round(value)}`) },
  q: { min: 0.1, max: 16, step: 0.1, label: 'Q' },
  gain: { min: -12, max: 12, step: 0.1, label: 'Gain', format: (value) => `${value.toFixed(1)}dB` },
  threshold: { min: -60, max: 0, step: 1, label: 'Thresh', format: (value) => `${Math.round(value)}dB` },
  ratio: { min: 1, max: 20, step: 0.1, label: 'Ratio' },
  rate: { min: 0.01, max: 12, step: 0.01, label: 'Rate', format: (value) => `${value.toFixed(2)}Hz` },
  depth: { min: 0, max: 1, step: 0.01, label: 'Depth', format: (value) => `${Math.round(value * 100)}%` },
};

export const effectDefaultParams: Record<EffectType, Record<string, number>> = {
  chorus: { time: 0.026, feedback: 0.18, rate: 0.65, depth: 0.55 },
  phaser: { frequency: 720, q: 5, rate: 0.4, depth: 0.65 },
  flanger: { time: 0.012, feedback: 0.52, rate: 0.3, depth: 0.75 },
  delay: { time: 0.28, feedback: 0.32 },
  reverb: { decay: 1.7 },
  distortion: { drive: 0.44 },
  compressor: { threshold: -22, ratio: 4 },
  eq: { frequency: 1200, q: 1.2, gain: 4 },
  bitcrusher: { drive: 0.32 },
  autoPan: { rate: 0.45, depth: 0.7 },
};

// Preserve historical values when a saved preset omits a parameter.
export const effectEngineFallbackParams: Record<EffectType, Record<string, number>> = {
  chorus: { ...effectDefaultParams.chorus, feedback: 0.28 },
  phaser: { ...effectDefaultParams.phaser, frequency: 900, q: 4 },
  flanger: { ...effectDefaultParams.flanger, feedback: 0.28 },
  delay: { time: 0.28, feedback: 0.28 },
  reverb: { decay: 1.6 },
  distortion: { drive: 0.45 },
  compressor: { threshold: -22, ratio: 4 },
  eq: { frequency: 900, q: 4, gain: 0 },
  bitcrusher: { drive: 0.45 },
  autoPan: { rate: 0.45, depth: 0.65 },
};

export const effectTypes: EffectType[] = ['delay', 'reverb', 'distortion', 'chorus', 'flanger', 'phaser', 'compressor', 'eq', 'bitcrusher', 'autoPan'];

export function isSerialEffect(type: EffectType): boolean {
  return type === 'compressor' || type === 'eq' || type === 'distortion';
}
