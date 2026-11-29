import type { SynthEngineState, SynthPreset, SynthPresetCategory } from '../types/synth';
import { createId } from './audioMath';
import { LIMITS, limit } from './limits';
import { CURRENT_PRESET_VERSION } from './presetMigration';
import { isRecord, isSupportedVersion, PRESET_NAME_LIMIT, sanitizeEngineState, sanitizePreset } from './presetSchema';

const PRESETS_KEY = 'wave-vector-hybrid-synth:user-presets';
const SESSION_KEY = 'wave-vector-hybrid-synth:last-session';

export type StorageIssue = 'unavailable' | 'quota' | 'invalid';

export interface PresetImport {
  presets: SynthPreset[];
  repaired: number;
  dropped: number;
}

export interface SynthSession {
  engine: SynthEngineState;
  keyboardOctave: number;
  keyboardLayout: 'piano' | 'chromatic';
  defaultVelocity: number;
}

function readStoredValue(key: string): { value?: unknown; issue: StorageIssue | null } {
  if (typeof window === 'undefined') return { issue: null };
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    return { issue: 'unavailable' };
  }

  if (raw === null) return { issue: null };
  try {
    return { value: JSON.parse(raw) as unknown, issue: null };
  } catch {
    return { issue: 'invalid' };
  }
}

function writeStoredValue(key: string, value: unknown): StorageIssue | null {
  if (typeof window === 'undefined') return null;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return null;
  } catch (error) {
    const name = isRecord(error) ? error.name : undefined;
    return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' ? 'quota' : 'unavailable';
  }
}

function normalizeList(values: unknown[]): PresetImport {
  const presets: SynthPreset[] = [];
  const seen = new Set<string>();
  let repaired = 0;
  let dropped = 0;
  for (const value of values) {
    const result = sanitizePreset(value);
    if (!result || seen.has(result.preset.id)) {
      dropped += 1;
      continue;
    }
    seen.add(result.preset.id);
    presets.push(result.preset);
    if (result.repaired) repaired += 1;
  }
  return { presets, repaired, dropped };
}

export function loadStoredPresets(): PresetImport & { issue: StorageIssue | null } {
  const { value, issue } = readStoredValue(PRESETS_KEY);
  if (!Array.isArray(value)) {
    return { presets: [], repaired: 0, dropped: 0, issue: issue ?? (value === undefined ? null : 'invalid') };
  }
  return { ...normalizeList(value), issue };
}

export function writeUserPresets(presets: SynthPreset[]): StorageIssue | null {
  return writeStoredValue(PRESETS_KEY, presets);
}

export function createUserPreset(name: string, engine: SynthEngineState, category: SynthPresetCategory = 'Experimental'): SynthPreset {
  const { engine: normalized } = sanitizeEngineState(engine);
  return {
    version: CURRENT_PRESET_VERSION,
    id: createId('user-preset'),
    name: name.trim().slice(0, PRESET_NAME_LIMIT) || 'Untitled Preset',
    category,
    author: 'User',
    createdAt: new Date().toISOString(),
    engine: { ...normalized, currentPreset: null },
  };
}

export function exportPresets(presets: SynthPreset[]): string {
  return JSON.stringify(presets, null, 2);
}

export function importPresets(json: string): PresetImport {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error('Choose a valid preset JSON file or paste its contents.');
  }
  const result = normalizeList(Array.isArray(value) ? value : [value]);
  if (!result.presets.length) {
    throw new Error('No readable presets found. Each preset needs an engine and a supported format version.');
  }
  return result;
}

export function getStoredSession(): { session?: SynthSession; issue: StorageIssue | null } {
  const { value, issue } = readStoredValue(SESSION_KEY);
  if (value === undefined) return { issue };
  if (!isRecord(value) || !isRecord(value.engine) || !isSupportedVersion(value.version)) {
    return { issue: 'invalid' };
  }
  const { engine } = sanitizeEngineState(value.engine, value.version !== CURRENT_PRESET_VERSION);
  return {
    session: {
      engine: { ...engine, pitchBend: 0, modWheel: 0 },
      keyboardOctave: Math.round(limit(value.keyboardOctave, LIMITS.keyboardOctave, 3)),
      keyboardLayout: value.keyboardLayout === 'chromatic' ? 'chromatic' : 'piano',
      defaultVelocity: limit(value.defaultVelocity, LIMITS.velocity, 0.82),
    },
    issue: null,
  };
}

export function saveSession(session: SynthSession): StorageIssue | null {
  return writeStoredValue(SESSION_KEY, {
    ...session,
    version: CURRENT_PRESET_VERSION,
    engine: { ...session.engine, pitchBend: 0, modWheel: 0 },
  });
}

export function storageIssueMessage(issue: StorageIssue): string {
  switch (issue) {
    case 'quota': return 'Browser storage is full. Recent changes are available until you close or reload this page.';
    case 'unavailable': return 'Browser storage is unavailable. Changes here may be lost when this page closes.';
    case 'invalid': return 'Some saved data could not be read.';
  }
}
