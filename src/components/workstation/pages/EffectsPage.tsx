import { EffectsPanel } from '../../EffectsPanel';
import { WorkstationBreadcrumb, WorkstationStatusBar } from '../WorkstationLCDChrome';

export function EffectsPage() {
  return (
    <div className="workstation-page-panel">
      <header className="workstation-page-header">
        <div>
          <h2>EFFECTS</h2>
          <p>IFX / MFX / CHAIN</p>
        </div>
      </header>

      <WorkstationBreadcrumb items={['SYNTH', 'EFFECTS', 'INSERT FX']} />
      <EffectsPanel />
      <WorkstationStatusBar message="Effects page ready" status="READY" />
    </div>
  );
}
