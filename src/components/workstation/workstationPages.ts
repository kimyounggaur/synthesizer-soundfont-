import type { WorkstationPageId } from '../../store/uiStore';

export interface WorkstationPageDefinition {
  id: WorkstationPageId;
  label: string;
}

export const workstationPages: WorkstationPageDefinition[] = [
  { id: 'program', label: 'Program' },
  { id: 'sample', label: 'Sample' },
  { id: 'synth', label: 'Oscillators' },
  { id: 'filterAmp', label: 'Filter / Amp' },
  { id: 'modulation', label: 'Modulation' },
  { id: 'waveVector', label: 'Wave / Vector' },
  { id: 'effects', label: 'Effects' },
  { id: 'global', label: 'Global' },
];

export function workstationPageTabId(pageId: WorkstationPageId): string {
  return `workstation-tab-${pageId}`;
}
