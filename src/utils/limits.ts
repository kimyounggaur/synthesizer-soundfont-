export const LIMITS = {
  masterVolume: { min: 0, max: 1 },
  bpm: { min: 40, max: 240 },
  polyphony: { min: 1, max: 16 },
  keyboardOctave: { min: 1, max: 4 },
  velocity: { min: 0.05, max: 1 },
} as const;

export function limit(value: unknown, range: { min: number; max: number }, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(range.max, Math.max(range.min, value))
    : fallback;
}
