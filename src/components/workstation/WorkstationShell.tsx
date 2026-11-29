import { useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

interface WorkstationShellProps {
  topBar: ReactNode;
  tabs: ReactNode;
  lcd: ReactNode;
  parameterRack: ReactNode;
  sliderRack: ReactNode;
  keyboard: ReactNode;
  midiPanel: ReactNode;
  engineError?: string | null;
}

const compactQuery = '(max-width: 900px)';

function subscribeToCompactLayout(onChange: () => void) {
  const media = window.matchMedia(compactQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function isCompactLayout() {
  return window.matchMedia(compactQuery).matches;
}

export function useCompactLayout() {
  return useSyncExternalStore(subscribeToCompactLayout, isCompactLayout);
}

export function WorkstationShell({ topBar, tabs, lcd, parameterRack, sliderRack, keyboard, midiPanel, engineError }: WorkstationShellProps) {
  const compact = useCompactLayout();
  const [editExpanded, setEditExpanded] = useState(false);

  return (
    <main className="synth-workbench workstation-page min-h-screen p-2 text-slate-100 md:p-3">
      <div className="hardware-shell workstation-shell touch-workstation-shell">
        <div className="workstation-console">
          {topBar}
          {engineError ? (
            <div className="panel border-amber-400/40 p-4 text-sm text-amber-100" role="alert">{engineError}</div>
          ) : (
            <>
              <div className="workstation-keybed-frame">{keyboard}</div>
              {compact && (
                <button
                  type="button"
                  className="soft-button workstation-edit-toggle"
                  aria-expanded={editExpanded}
                  aria-controls="workstation-edit-area workstation-midi-area"
                  onClick={() => setEditExpanded((open) => !open)}
                >
                  {editExpanded ? 'Hide Sound Editor' : 'Open Sound Editor'}
                </button>
              )}
              <section id="workstation-edit-area" className="workstation-edit-area" aria-label="Workstation edit area" hidden={compact && !editExpanded}>
                <div className="workstation-main-deck workstation-workspace-grid">
                  <div className="workstation-left-stack">
                    {tabs}
                    {parameterRack}
                  </div>
                  {lcd}
                  {sliderRack}
                </div>
              </section>
            </>
          )}
        </div>
        {!engineError && (
          <div id="workstation-midi-area" className="workstation-lower-panel-frame" hidden={compact && !editExpanded}>{midiPanel}</div>
        )}
      </div>
    </main>
  );
}
