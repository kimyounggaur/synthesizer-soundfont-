import { create } from 'zustand';
import type { SynthPresetCategory } from '../types/synth';

export type WorkstationPageId = 'program' | 'sample' | 'synth' | 'filterAmp' | 'modulation' | 'waveVector' | 'effects' | 'global';
export type ProgramBankId = 'A' | 'B' | 'C';
export type ProgramCategoryFilter = SynthPresetCategory | 'All';

interface UiStore {
  activeWorkstationPage: WorkstationPageId;
  programBankId: ProgramBankId;
  programCategory: ProgramCategoryFilter;
  selectedSampleZoneId: string | null;
  setActiveWorkstationPage: (page: WorkstationPageId) => void;
  setProgramBankId: (bankId: ProgramBankId) => void;
  setProgramCategory: (category: ProgramCategoryFilter) => void;
  setSelectedSampleZoneId: (zoneId: string | null) => void;
}

export const useUiStore = create<UiStore>((set) => ({
  activeWorkstationPage: 'program',
  programBankId: 'A',
  programCategory: 'All',
  selectedSampleZoneId: null,
  setActiveWorkstationPage: (page) => set({ activeWorkstationPage: page }),
  setProgramBankId: (bankId) => set((state) => state.programBankId === bankId ? state : { programBankId: bankId, programCategory: 'All' }),
  setProgramCategory: (category) => set({ programCategory: category }),
  setSelectedSampleZoneId: (zoneId) => set({ selectedSampleZoneId: zoneId }),
}));
