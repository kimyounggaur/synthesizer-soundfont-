import { useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { factoryPresets } from '../../presets/factoryPresets';
import { sampleFactoryPresets } from '../../presets/sampleFactoryPresets';
import { getCachedSamplePreset } from '../../samples/sampleBankLibrary';
import { usePresetStore } from '../../store/presetStore';
import { useSynthStore } from '../../store/synthStore';
import { useUiStore } from '../../store/uiStore';
import type { ProgramBankId } from '../../store/uiStore';
import type { EngineMode } from '../../types/soundfont';
import type { MeterSnapshot, SynthPreset } from '../../types/synth';
import { LIMITS } from '../../utils/limits';
import { DrumPadPanel } from '../DrumPadPanel';
import { LiveOutputMeter } from '../OutputMeter';
import { NumberField } from '../ui/NumberField';
import { useCompactLayout } from './WorkstationShell';

const engineModes: EngineMode[] = ['synth', 'sample', 'hybrid'];

interface WorkstationTopBarProps {
  onPanic: () => void;
  onTestTone: () => void;
  onNoteOn: (note: number, velocity: number) => void;
  onNoteOff: (note: number) => void;
  readMeter: () => MeterSnapshot;
  hold: boolean;
  onToggleHold: () => void;
  performanceReset: number;
}

interface TopBarProgramBank {
  id: ProgramBankId;
  name: string;
  presets: SynthPreset[];
}

function moveSetListFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (!(event.target instanceof HTMLButtonElement)) return;
  const buttons = [...event.currentTarget.querySelectorAll('button')];
  const index = buttons.indexOf(event.target);
  const columns = getComputedStyle(event.currentTarget).gridTemplateColumns.split(' ').length;
  const positions: Record<string, number | undefined> = {
    ArrowLeft: index - 1,
    ArrowRight: index + 1,
    ArrowUp: index - columns,
    ArrowDown: index + columns,
    Home: 0,
    End: buttons.length - 1,
  };
  const next = positions[event.key];
  if (next === undefined) return;
  event.preventDefault();
  buttons[Math.max(0, Math.min(next, buttons.length - 1))]?.focus();
}

export function WorkstationTopBar({ onPanic, onTestTone, onNoteOn, onNoteOff, readMeter, hold, onToggleHold, performanceReset }: WorkstationTopBarProps) {
  const compact = useCompactLayout();
  const [systemExpanded, setSystemExpanded] = useState(false);
  const [focusedProgram, setFocusedProgram] = useState<string | null>(null);
  const masterVolume = useSynthStore((state) => state.masterVolume);
  const bpm = useSynthStore((state) => state.bpm);
  const polyphony = useSynthStore((state) => state.polyphony);
  const currentPreset = useSynthStore((state) => state.currentPreset);
  const engineMode = useSynthStore((state) => state.engineMode);
  const sampleLayer = useSynthStore((state) => state.sampleLayer);
  const userPresets = usePresetStore((state) => state.userPresets);
  const programBankId = useUiStore((state) => state.programBankId);
  const programCategory = useUiStore((state) => state.programCategory);
  const setProgramBankId = useUiStore((state) => state.setProgramBankId);
  const setMasterVolume = useSynthStore((state) => state.setMasterVolume);
  const setBpm = useSynthStore((state) => state.setBpm);
  const setPolyphony = useSynthStore((state) => state.setPolyphony);
  const setEngineMode = useSynthStore((state) => state.setEngineMode);
  const loadPreset = useSynthStore((state) => state.loadPreset);

  const programBanks = useMemo<TopBarProgramBank[]>(() => [
    { id: 'A', name: 'Synth', presets: factoryPresets },
    { id: 'B', name: 'Sample', presets: sampleFactoryPresets },
    { id: 'C', name: 'User', presets: userPresets },
  ], [userPresets]);
  const selectedPreset = useMemo(
    () => programBanks.flatMap((bank) => bank.presets).find((preset) => preset.id === currentPreset),
    [currentPreset, programBanks],
  );
  const selectedProgramBank = programBanks.find((bank) => bank.id === programBankId) ?? programBanks[0];
  const setListPrograms = useMemo(
    () => selectedProgramBank.presets.filter((preset) => programCategory === 'All' || preset.category === programCategory),
    [programCategory, selectedProgramBank.presets],
  );
  const currentProgramIndex = setListPrograms.findIndex((preset) => preset.id === currentPreset);
  const selectedSamplePreset = getCachedSamplePreset(sampleLayer.bankId, sampleLayer.presetId);
  const focusableProgram = setListPrograms.find((preset) => preset.id === focusedProgram) ?? setListPrograms[currentProgramIndex] ?? setListPrograms[0];
  const sampleStatus = engineMode === 'sample'
    ? !sampleLayer.enabled ? 'Sample layer off' : !sampleLayer.presetId ? 'Select a sample preset' : null
    : null;

  return (
    <header className="command-panel workstation-topbar nautilus-inspired-top">
      {compact && (
        <button
          type="button"
          className="soft-button workstation-system-toggle"
          aria-controls="workstation-system-controls"
          aria-expanded={systemExpanded}
          onClick={() => setSystemExpanded((open) => !open)}
        >
          {systemExpanded ? 'Hide System Controls' : 'System Controls'}
        </button>
      )}
      <section id="workstation-system-controls" className="nautilus-right-controls" aria-label="System controls" hidden={compact && !systemExpanded}>
        <div className="nautilus-brand-readout">
          <div className="brand-mark" aria-hidden="true">VV</div>
          <h1 className="brand-name">Vector Sample Workstation</h1>
        </div>

        <div className="nautilus-system-strip">
          <label>
            <span>BPM</span>
            <NumberField className="mini-input panel-input" {...LIMITS.bpm} value={bpm} onCommit={setBpm} />
          </label>
          <label>
            <span>Voices</span>
            <NumberField className="mini-input panel-input" {...LIMITS.polyphony} value={polyphony} onCommit={setPolyphony} />
          </label>
          <button type="button" className="performance-button" aria-pressed={hold} onClick={onToggleHold}>Hold</button>
          <button type="button" className="nautilus-panic-button" aria-label="Panic: stop all notes and clear active voices" onClick={onPanic}>Panic</button>
        </div>

        <nav className="workstation-engine-mode-strip" aria-label="Engine mode">
          {engineModes.map((mode) => (
            <button key={mode} type="button" className="engine-mode-button" aria-pressed={engineMode === mode} onClick={() => setEngineMode(mode)}>{mode}</button>
          ))}
        </nav>

        <div className="nautilus-meter-wrap">
          <LiveOutputMeter readMeter={readMeter} onTestTone={onTestTone} />
        </div>
      </section>

      <section className="nautilus-touchview" aria-label="Set list">
        <div className="nautilus-touchview-top">
          <span>Presets</span>
          <select className="nautilus-bank-select" aria-label="Set list bank" value={programBankId} onChange={(event) => setProgramBankId(event.target.value as ProgramBankId)}>
            {programBanks.map((bank) => <option key={bank.id} value={bank.id}>{bank.name}</option>)}
          </select>
        </div>
        <div className="nautilus-current-program">
          <div>
            <h2>{selectedPreset?.name ?? selectedSamplePreset?.name ?? 'Init Program'}</h2>
            {sampleStatus && <p role="status">{sampleStatus}</p>}
          </div>
        </div>
        <select
          className="nautilus-mobile-programs"
          aria-label="Play a preset"
          value={setListPrograms[currentProgramIndex]?.id ?? ''}
          onChange={(event) => {
            const preset = setListPrograms.find((item) => item.id === event.target.value);
            if (preset) loadPreset(preset);
          }}
        >
          <option value="" disabled>{setListPrograms.length ? 'Choose a preset' : 'No presets in this bank'}</option>
          {setListPrograms.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
        </select>
        <div className="nautilus-setlist-grid" role="group" aria-label="Set list slots" onKeyDown={moveSetListFocus}>
          {setListPrograms.map((preset) => (
            <button key={preset.id} type="button" tabIndex={focusableProgram?.id === preset.id ? 0 : -1} className={preset.id === currentPreset ? 'nautilus-setlist-slot is-active' : 'nautilus-setlist-slot'} aria-pressed={preset.id === currentPreset} onFocus={() => setFocusedProgram(preset.id)} onClick={() => loadPreset(preset)} title={preset.name}>
              <strong>{preset.name}</strong>
              <em>{preset.category}</em>
            </button>
          ))}
          {setListPrograms.length === 0 && <div className="nautilus-setlist-empty">No presets in this bank/category</div>}
        </div>
      </section>

      <section className="nautilus-left-controls" aria-label="Drums and volume">
        <label className="nautilus-master-fader">
          <span>Master Volume</span>
          <input type="range" {...LIMITS.masterVolume} step={0.01} value={masterVolume} onChange={(event) => setMasterVolume(Number(event.target.value))} />
          <strong>{Math.round(masterVolume * 100)}%</strong>
        </label>
        <DrumPadPanel onNoteOn={onNoteOn} onNoteOff={onNoteOff} resetVersion={performanceReset} />
      </section>
    </header>
  );
}
