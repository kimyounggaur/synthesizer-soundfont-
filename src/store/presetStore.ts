import { create } from 'zustand';
import type { SynthPreset } from '../types/synth';
import { loadStoredPresets, writeUserPresets, type StorageIssue } from '../utils/presetStorage';

interface PresetStore {
  userPresets: SynthPreset[];
  storageIssue: StorageIssue | null;
  restoredPresets: { repaired: number; dropped: number };
  saveUserPreset: (preset: SynthPreset) => void;
  deleteUserPreset: (id: string) => void;
  renameUserPreset: (id: string, name: string) => void;
  importUserPresets: (presets: SynthPreset[]) => void;
}

const initial = loadStoredPresets();

export const usePresetStore = create<PresetStore>((set, get) => {
  const save = (userPresets: SynthPreset[]) => {
    const storageIssue = writeUserPresets(userPresets);
    set({ userPresets, storageIssue, restoredPresets: { repaired: 0, dropped: 0 } });
  };

  return {
    userPresets: initial.presets,
    storageIssue: initial.issue,
    restoredPresets: { repaired: initial.repaired, dropped: initial.dropped },
    saveUserPreset: (preset) => save([preset, ...get().userPresets.filter((item) => item.id !== preset.id)]),
    deleteUserPreset: (id) => save(get().userPresets.filter((preset) => preset.id !== id)),
    renameUserPreset: (id, name) => save(get().userPresets.map((preset) => preset.id === id ? { ...preset, name } : preset)),
    importUserPresets: (presets) => {
      const incomingIds = new Set(presets.map((preset) => preset.id));
      save([...presets, ...get().userPresets.filter((preset) => !incomingIds.has(preset.id))]);
    },
  };
});
