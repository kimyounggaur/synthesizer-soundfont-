import { useSynthStore, type KeyboardLayout } from '../../../store/synthStore';
import { storageIssueMessage } from '../../../utils/presetStorage';
import { WorkstationBreadcrumb } from '../WorkstationLCDChrome';

export function GlobalPage({ onReset }: { onReset: () => void }) {
  const keyboardLayout = useSynthStore((state) => state.keyboardLayout);
  const setKeyboardLayout = useSynthStore((state) => state.setKeyboardLayout);
  const storageIssue = useSynthStore((state) => state.sessionStorageIssue);

  return (
    <div className="workstation-page-panel">
      <header className="workstation-page-header">
        <h2>Global Settings</h2>
      </header>
      <WorkstationBreadcrumb items={['SYSTEM', 'GLOBAL SETTINGS']} />
      <div className="workstation-placeholder-actions">
        <label>
          Computer Keyboard
          <select className="mini-select panel-select" value={keyboardLayout} onChange={(event) => setKeyboardLayout(event.target.value as KeyboardLayout)}>
            <option value="piano">Piano</option>
            <option value="chromatic">Chromatic</option>
          </select>
        </label>
        <button className="soft-button global-hardware-button" type="button" onClick={onReset}>Reset Synth</button>
      </div>
      {storageIssue && <p role="status">{storageIssueMessage(storageIssue)}</p>}
    </div>
  );
}
