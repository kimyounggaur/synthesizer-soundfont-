import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { factoryPresets, presetCategoryOrder } from '../../../presets/factoryPresets';
import { sampleFactoryPresets } from '../../../presets/sampleFactoryPresets';
import { usePresetStore } from '../../../store/presetStore';
import { selectEngineState, useSynthStore } from '../../../store/synthStore';
import { useUiStore } from '../../../store/uiStore';
import type { ProgramBankId, ProgramCategoryFilter } from '../../../store/uiStore';
import type { SynthPreset, SynthPresetCategory } from '../../../types/synth';
import { PRESET_NAME_LIMIT } from '../../../utils/presetSchema';
import { createUserPreset, exportPresets, importPresets, storageIssueMessage } from '../../../utils/presetStorage';
import './ProgramPage.css';
import { MiniDisplay } from '../../ui/MiniDisplay';
import { PresetArtwork } from '../../PresetArtwork';
import { WorkstationBreadcrumb, WorkstationStatusBar } from '../WorkstationLCDChrome';

interface ProgramBank {
  id: ProgramBankId;
  label: string;
  name: string;
  detail: string;
  presets: SynthPreset[];
}

type PresetDialog = { action: 'save'; category: SynthPresetCategory } | { action: 'rename' | 'delete'; preset: SynthPreset };

const dialogTitles = { save: 'Save Preset', rename: 'Rename Preset', delete: 'Delete Preset' };

function PresetActionDialog({ dialog, onClose, onSubmit }: {
  dialog: PresetDialog;
  onClose: () => void;
  onSubmit: (name: string, category: SynthPresetCategory) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(dialog.action === 'save' ? '' : dialog.preset.name);
  const [category, setCategory] = useState(dialog.action === 'save' ? dialog.category : dialog.preset.category);
  const deleting = dialog.action === 'delete';

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const closeDialog = () => {
    ref.current?.close();
    onClose();
  };

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deleting && !name.trim()) return;
    ref.current?.close();
    onSubmit(name.trim(), category);
  }

  return (
    <dialog ref={ref} className="preset-action-dialog" aria-labelledby="preset-dialog-title" onCancel={(event) => {
      event.preventDefault();
      closeDialog();
    }}>
      <form onSubmit={handleSubmit}>
        <h2 id="preset-dialog-title">{dialogTitles[dialog.action]}</h2>
        {deleting ? (
          <p>Delete “{name}” from Bank C?</p>
        ) : (
          <label>
            Preset Name
            <input className="mini-input" autoFocus value={name} maxLength={PRESET_NAME_LIMIT} onChange={(event) => setName(event.target.value)} required />
          </label>
        )}
        {dialog.action === 'save' && (
          <label>
            Category
            <select className="mini-select" value={category} onChange={(event) => setCategory(event.target.value as SynthPresetCategory)}>
              {presetCategoryOrder.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        )}
        <div className="preset-dialog-buttons">
          <button className="soft-button" type="button" autoFocus={deleting} onClick={closeDialog}>Cancel</button>
          <button className="soft-button" type="submit" disabled={!deleting && !name.trim()}>
            {dialogTitles[dialog.action]}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function programNumber(index: number): string {
  return String(index + 1).padStart(3, '0');
}

function bankTitle(bank: ProgramBank): string {
  return `BANK ${bank.id}: ${bank.name}`;
}

function sampleZoneEditCount(preset: SynthPreset | null): number {
  return Object.keys(preset?.engine.sampleLayer.zoneOverrides ?? {}).length;
}

function sampleRefLabel(preset: SynthPreset | null): string {
  const sampleLayer = preset?.engine.sampleLayer;
  if (!sampleLayer?.bankId || !sampleLayer.presetId) {
    return 'None';
  }

  return `${sampleLayer.bankId} / ${sampleLayer.presetId}`;
}

function engineModeLabel(preset: SynthPreset | null): string {
  return preset?.engine.engineMode.toUpperCase() ?? 'NONE';
}

export function ProgramPage() {
  const [query, setQuery] = useState('');
  const [importText, setImportText] = useState('');
  const [programStatusMessage, setProgramStatusMessage] = useState<string | null>(null);
  const [dialog, setDialog] = useState<PresetDialog | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const selectedBankId = useUiStore((state) => state.programBankId);
  const categoryFilter = useUiStore((state) => state.programCategory);
  const setSelectedBankId = useUiStore((state) => state.setProgramBankId);
  const setSelectedCategory = useUiStore((state) => state.setProgramCategory);
  const currentPreset = useSynthStore((state) => state.currentPreset);
  const engineMode = useSynthStore((state) => state.engineMode);
  const sampleLayer = useSynthStore((state) => state.sampleLayer);
  const loadPreset = useSynthStore((state) => state.loadPreset);
  const savePresetMarker = useSynthStore((state) => state.savePreset);
  const userPresets = usePresetStore((state) => state.userPresets);
  const storageIssue = usePresetStore((state) => state.storageIssue);
  const sessionStorageIssue = useSynthStore((state) => state.sessionStorageIssue);
  const restoredPresets = usePresetStore((state) => state.restoredPresets);
  const saveUserPreset = usePresetStore((state) => state.saveUserPreset);
  const deleteUserPreset = usePresetStore((state) => state.deleteUserPreset);
  const renameUserPreset = usePresetStore((state) => state.renameUserPreset);
  const importUserPresets = usePresetStore((state) => state.importUserPresets);

  const banks = useMemo<ProgramBank[]>(
    () => [
      {
        id: 'A',
        label: 'BANK A',
        name: 'SYNTH',
        detail: 'Factory synth programs',
        presets: factoryPresets,
      },
      {
        id: 'B',
        label: 'BANK B',
        name: 'SAMPLE',
        detail: 'Factory sample programs',
        presets: sampleFactoryPresets,
      },
      {
        id: 'C',
        label: 'BANK C',
        name: 'USER',
        detail: 'Saved user programs',
        presets: userPresets,
      },
    ],
    [userPresets],
  );

  const selectedBank = banks.find((bank) => bank.id === selectedBankId) ?? banks[0];
  const categoryCounts = useMemo(() => {
    const counts = new Map<ProgramCategoryFilter, number>([['All', selectedBank.presets.length]]);
    for (const preset of selectedBank.presets) counts.set(preset.category, (counts.get(preset.category) ?? 0) + 1);
    return counts;
  }, [selectedBank.presets]);
  const programCategories: ProgramCategoryFilter[] = ['All', ...presetCategoryOrder.filter((category) => categoryCounts.has(category))];
  const selectedCategory = categoryCounts.has(categoryFilter) ? categoryFilter : 'All';
  const visiblePrograms = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return selectedBank.presets.filter((preset) => {
      const matchesCategory = selectedCategory === 'All' || preset.category === selectedCategory;
      const matchesQuery = !normalizedQuery || `${preset.name} ${preset.category} ${preset.author}`.toLowerCase().includes(normalizedQuery);
      return matchesCategory && matchesQuery;
    });
  }, [selectedBank.presets, selectedCategory, query]);
  const activeProgram = visiblePrograms.find((preset) => preset.id === currentPreset) ?? visiblePrograms[0] ?? selectedBank.presets[0] ?? null;
  const activeProgramIndex = activeProgram ? visiblePrograms.findIndex((preset) => preset.id === activeProgram.id) : -1;
  const activeProgramNumber = activeProgramIndex >= 0 ? programNumber(activeProgramIndex) : '000';
  const activeZoneEditCount = sampleZoneEditCount(activeProgram);
  const saveZoneEditCount = Object.keys(sampleLayer.zoneOverrides).length;
  const saveReadiness = !sampleLayer.bankId || !sampleLayer.presetId ? 'NO SAMPLE PRESET' : saveZoneEditCount > 0 ? 'READY TO SAVE' : 'NO ZONE EDITS';

  const handleLoadProgram = (preset: SynthPreset) => {
    loadPreset(preset);
    const loadedZoneEditCount = sampleZoneEditCount(preset);
    setProgramStatusMessage(loadedZoneEditCount > 0 ? `${loadedZoneEditCount} zone edits restored from preset.` : `${preset.name} loaded.`);
  };

  const handlePresetAction = (name: string, category: SynthPresetCategory) => {
    if (!dialog) return;
    if (dialog.action === 'save') {
      const engine = selectEngineState(useSynthStore.getState());
      const preset = createUserPreset(name, engine, category);
      saveUserPreset(preset);
      savePresetMarker(preset.id);
      setSelectedBankId('C');
      setSelectedCategory('All');
      setQuery('');
      setProgramStatusMessage(`Saved ${preset.name} with ${sampleZoneEditCount(preset)} zone edits.`);
    } else if (dialog.action === 'rename') {
      renameUserPreset(dialog.preset.id, name);
      setProgramStatusMessage(`Renamed preset to ${name}.`);
    } else {
      deleteUserPreset(dialog.preset.id);
      if (currentPreset === dialog.preset.id) useSynthStore.setState({ currentPreset: null });
      setProgramStatusMessage(`Deleted ${dialog.preset.name}.`);
    }
    setDialog(null);
  };

  const handleExport = () => {
    const blob = new Blob([exportPresets(userPresets)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'synthesizer-presets.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setProgramStatusMessage(`Exported ${userPresets.length} presets.`);
  };

  const handleImport = (json: string) => {
    try {
      const { presets, repaired, dropped } = importPresets(json);
      importUserPresets(presets);
      setImportText('');
      setSelectedBankId('C');
      setSelectedCategory('All');
      setQuery('');
      const changes = [repaired > 0 && `${repaired} repaired`, dropped > 0 && `${dropped} skipped`].filter(Boolean);
      setProgramStatusMessage(`Imported ${presets.length} presets${changes.length ? ` (${changes.join(', ')})` : ''}.`);
    } catch (error) {
      setProgramStatusMessage(error instanceof Error ? error.message : 'Preset import failed.');
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      handleImport(await file.text());
    } catch {
      setProgramStatusMessage('The preset file could not be read.');
    }
  };

  const activeStorageIssue = storageIssue ?? sessionStorageIssue;

  return (
    <div className="workstation-page workstation-lcd-page program-page">
      <header className="workstation-page-header">
        <div className="touch-lcd-title">
          <span>Set List</span>
          <h2>Program Set List</h2>
          <p>{activeProgram ? `${activeProgramNumber} ${activeProgram.name}` : `${bankTitle(selectedBank)} / ${visiblePrograms.length} programs`}</p>
        </div>
      </header>

      <WorkstationBreadcrumb items={['SET LIST', selectedBank.label, selectedCategory === 'All' ? 'All' : selectedCategory, activeProgram?.name ?? 'No Program']} />

      <div className="program-page-layout">
        <aside className="workstation-side-buttons program-bank-buttons" aria-label="Program banks">
          {banks.map((bank) => (
            <button key={bank.id} type="button" className={selectedBankId === bank.id ? 'workstation-side-button is-active' : 'workstation-side-button'} onClick={() => setSelectedBankId(bank.id)}>
              <span>
                {bank.label}: {bank.name}
              </span>
              <strong>{bank.presets.length}</strong>
            </button>
          ))}

          <div className="program-category-grid" aria-label="Program categories">
            {programCategories.map((category) => {
              const count = categoryCounts.get(category) ?? 0;
              return (
                <button key={category} type="button" className={selectedCategory === category ? 'workstation-side-button is-active' : 'workstation-side-button'} onClick={() => setSelectedCategory(category)}>
                  <span>{category === 'All' ? 'All Categories' : category}</span>
                  <strong>{count}</strong>
                </button>
              );
            })}
          </div>
        </aside>

        <section className="workstation-lcd-frame program-list-frame">
          <div className="workstation-lcd-bezel">
            <div className="workstation-lcd-screen program-lcd-screen">
              <div className="program-setlist-topbar">
                <strong>Set List</strong>
                <input className="program-setlist-search" value={query} aria-label="Search programs" placeholder="Search programs" onChange={(event) => setQuery(event.target.value)} />
                <span>{engineMode.toUpperCase()}</span>
                <span>Ready</span>
              </div>

              <div className="program-current-strip">
                <span className="program-current-number">{activeProgramNumber}</span>
                <div>
                  <strong>{activeProgram?.name ?? 'No Program'}</strong>
                  <em>{activeProgram ? `${activeProgram.category} / ${activeProgram.author}` : `${bankTitle(selectedBank)} / ${visiblePrograms.length} programs`}</em>
                </div>
              </div>

              <div className="program-list" aria-label="Program list">
                {visiblePrograms.map((preset, index) => {
                  const active = preset.id === currentPreset;
                  return (
                    <div key={preset.id} className={active ? 'program-row is-active' : 'program-row'}>
                      <button type="button" className="program-row-load" onClick={() => handleLoadProgram(preset)}>
                        <span className="program-number">{programNumber(index)}</span>
                        <span className="program-name">{preset.name}</span>
                        <span className="program-category">{preset.category}</span>
                      </button>
                      {selectedBank.id === 'C' && (
                        <div className="preset-row-actions">
                          <button type="button" aria-label={`Rename ${preset.name}`} onClick={() => setDialog({ action: 'rename', preset })}>Rename</button>
                          <button type="button" aria-label={`Delete ${preset.name}`} onClick={() => setDialog({ action: 'delete', preset })}>Delete</button>
                        </div>
                      )}
                    </div>
                  );
                })}
                {visiblePrograms.length === 0 ? <div className="effects-empty workstation-effects-empty">No programs in this category.</div> : null}
              </div>
            </div>
          </div>
        </section>

        <details className="workstation-parameter-rack program-page-rack" open>
          <summary>Program Details</summary>
          <section className="module-block module-block-cyan workstation-card">
            <MiniDisplay eyebrow="Selected Program" value={activeProgram?.name.toUpperCase() ?? 'EMPTY'} detail={activeProgram ? `${activeProgram.category} / ${activeProgram.author}` : 'Choose a bank'} tone="cyan" />
            {activeProgram ? (
              <PresetArtwork preset={activeProgram} engine={activeProgram.engine} size="thumb" />
            ) : null}
            <button type="button" className="soft-button program-load-button" disabled={!activeProgram} onClick={() => activeProgram && handleLoadProgram(activeProgram)}>
              Load Program
            </button>
          </section>

          <section className="module-block module-block-mint workstation-card">
            <MiniDisplay eyebrow="Program Tools" value={saveReadiness} detail={`${saveZoneEditCount} active zone edits`} tone="mint" />
            <div className="program-tool-grid">
              <button type="button" className="soft-button program-load-button" onClick={() => setDialog({
                action: 'save',
                category: banks.flatMap((bank) => bank.presets).find((preset) => preset.id === currentPreset)?.category ?? 'Experimental',
              })}>Save Preset</button>
              <button type="button" className="soft-button program-load-button" disabled={!userPresets.length} onClick={handleExport}>Export Presets</button>
              <button type="button" className="soft-button program-load-button" onClick={() => fileInput.current?.click()}>Import File</button>
              <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void handleImportFile(file);
              }} />
            </div>
            <details className="preset-import-text">
              <summary>Paste preset JSON</summary>
              <textarea className="mini-input program-import-textarea" value={importText} aria-label="Preset JSON" placeholder="Paste exported preset JSON" onChange={(event) => setImportText(event.target.value)} />
              <button type="button" className="soft-button" disabled={!importText.trim()} onClick={() => handleImport(importText)}>Import JSON</button>
            </details>
          </section>

          <section className="module-block module-block-amber workstation-card">
            <MiniDisplay eyebrow="Bank Info" value={bankTitle(selectedBank)} detail={selectedBank.detail} tone="amber" />
            <div className="program-bank-stats">
              <span>Total</span>
              <strong>{selectedBank.presets.length}</strong>
              <span>Visible</span>
              <strong>{visiblePrograms.length}</strong>
              <span>Category</span>
              <strong>{selectedCategory}</strong>
              <span>Mode</span>
              <strong>{engineModeLabel(activeProgram)}</strong>
              <span>Sample</span>
              <strong>{sampleRefLabel(activeProgram)}</strong>
              <span>Zone Edits</span>
              <strong>{activeZoneEditCount}</strong>
            </div>
          </section>
        </details>
      </div>

      <div className="preset-feedback" role="status">
        {activeStorageIssue && <p>{storageIssueMessage(activeStorageIssue)}</p>}
        {selectedBank.id === 'C' && (restoredPresets.repaired > 0 || restoredPresets.dropped > 0) && (
          <p>Restored presets: {restoredPresets.repaired} repaired, {restoredPresets.dropped} skipped.</p>
        )}
        {programStatusMessage && <p>{programStatusMessage}</p>}
      </div>
      <WorkstationStatusBar message={activeProgram ? `${bankTitle(selectedBank)} / ${activeProgram.name} / ${activeZoneEditCount} zone edits` : bankTitle(selectedBank)} status="READY" />
      {dialog && <PresetActionDialog dialog={dialog} onClose={() => setDialog(null)} onSubmit={handlePresetAction} />}
    </div>
  );
}
