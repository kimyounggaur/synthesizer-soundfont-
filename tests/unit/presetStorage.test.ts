import { afterEach, describe, expect, it, vi } from 'vitest';
import { factoryPresets } from '../../src/presets/factoryPresets';
import { createDefaultEngineState } from '../../src/store/defaults';
import { useSynthStore } from '../../src/store/synthStore';
import { CURRENT_PRESET_VERSION } from '../../src/utils/presetMigration';
import {
  createUserPreset,
  exportPresets,
  getStoredSession,
  importPresets,
  loadStoredPresets,
  saveSession,
  writeUserPresets,
} from '../../src/utils/presetStorage';

function useMemoryStorage() {
  const data = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    },
  });
  return data;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('preset import', () => {
  it('repairs malformed values and restores valid SoundFont mixer and zone edits', () => {
    const source = JSON.parse(`{
      "id": "legacy-test",
      "name": "Legacy sound",
      "author": "A different musician",
      "category": "Strings",
      "engine": {
        "engineMode": "hybrid",
        "oscA": {"waveform":"invalid","level":0.5},
        "filter": {"cutoff":"invalid","resonance":2000},
        "waves": [],
        "partMixer": {"parts":[null,{"id":"sample","name":"Layer","pan":-0.4,"level":0.8}]},
        "sampleLayer": {"bankId":"gen-keys","presetId":"studio-grand-generated","zoneOverrides":{
          "__proto__":{"pan":1},
          "zone-1":{"lowNote":25,"highNote":48,"rootNote":34,"gain":0.72,"pan":0.4}
        }},
        "effects": [{"id":"echo","type":"delay","params":{"time":0.22,"feedback":42}},{"type":"unknown"}]
      }
    }`);
    const result = importPresets(JSON.stringify([source, null]));
    expect(result).toMatchObject({ repaired: 1, dropped: 1 });
    const [preset] = result.presets;
    expect(preset).toMatchObject({
      version: CURRENT_PRESET_VERSION,
      author: 'A different musician',
      engine: {
        engineMode: 'hybrid',
        oscA: { waveform: 'sawtooth', level: 0.25 },
        filter: { cutoff: 1800, resonance: 24 },
        sampleLayer: { bankId: 'gen-keys', presetId: 'studio-grand-generated' },
        effects: [{ type: 'delay', params: { time: 0.22, feedback: 0.86 } }],
      },
    });
    expect(preset.engine.waveSequencer.steps).toHaveLength(16);
    expect(preset.engine.partMixer.parts.find((part) => part.id === 'sample')).toMatchObject({ pan: -0.4, level: 0.8 });
    expect(preset.engine.sampleLayer.zoneOverrides).toEqual({
      'zone-1': { zoneId: 'zone-1', lowNote: 25, highNote: 48, rootNote: 34, gain: 0.72, pan: 0.4 },
    });
  });

  it('round-trips current gain values and upgrades the trial format once', () => {
    const fresh = createDefaultEngineState();
    fresh.oscA.level = 0.5;
    const current = createUserPreset('Half', fresh, 'Piano');
    const currentRoundTrip = importPresets(exportPresets([current]));
    expect(currentRoundTrip).toEqual({ presets: [current], repaired: 0, dropped: 0 });

    const trial = { ...current, version: 2 };
    const migrated = importPresets(JSON.stringify(trial));
    expect(migrated.presets[0].engine.oscA.level).toBe(0.25);
    expect(importPresets(exportPresets(migrated.presets)).presets[0].engine.oscA.level).toBe(0.25);
  });

  it('keeps built-in preset identities and rejects an unreadable file', () => {
    expect(factoryPresets.find((preset) => preset.id === 'factory-prophet-round-bass')).toMatchObject({
      version: CURRENT_PRESET_VERSION,
      name: 'Vintage Round Bass',
    });
    expect(factoryPresets.find((preset) => preset.id === 'balanced-solina-air-strings')?.name).toBe('Air String Ensemble');
    expect(() => importPresets('not JSON')).toThrow('valid preset JSON');
    expect(() => importPresets(JSON.stringify({ engine: {}, version: 999 }))).toThrow('supported format version');
  });
});

describe('browser persistence', () => {
  it('survives blocked reads and failed saves', () => {
    vi.stubGlobal('window', {
      get localStorage() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
    expect(loadStoredPresets()).toMatchObject({ presets: [], issue: 'unavailable' });
    expect(getStoredSession()).toEqual({ issue: 'unavailable' });
    expect(writeUserPresets([])).toBe('unavailable');

    vi.stubGlobal('window', { localStorage: { setItem() { throw new DOMException('Full', 'QuotaExceededError'); } } });
    expect(writeUserPresets([])).toBe('quota');
  });

  it('restores the last sound and computer keyboard without reusing performance controls', () => {
    const data = useMemoryStorage();
    data.set('wave-vector-hybrid-synth:user-presets', '{broken');
    expect(loadStoredPresets()).toMatchObject({ presets: [], issue: 'invalid' });

    const engine = createDefaultEngineState();
    engine.pitchBend = 0.5;
    engine.modWheel = 0.6;
    engine.oscB.level = 0.43;
    expect(saveSession({ engine, keyboardOctave: 10, keyboardLayout: 'chromatic', defaultVelocity: 0.45 })).toBeNull();
    expect(getStoredSession()).toMatchObject({
      session: {
        engine: { pitchBend: 0, modWheel: 0, oscB: { level: 0.43 } },
        keyboardOctave: 4,
        keyboardLayout: 'chromatic',
        defaultVelocity: 0.45,
      },
      issue: null,
    });
  });
});

it('clamps performance values at the store boundary', () => {
  const store = useSynthStore.getState();
  store.setBpm(99999);
  store.setPolyphony(0);
  store.setKeyboardOctave(6);
  store.setDefaultVelocity(NaN);
  expect(useSynthStore.getState()).toMatchObject({ bpm: 240, polyphony: 1, keyboardOctave: 4, defaultVelocity: 0.82 });
});
