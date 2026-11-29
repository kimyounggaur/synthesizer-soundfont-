import { LFOPanel } from '../../LFOPanel';
import { WorkstationBreadcrumb, WorkstationStatusBar } from '../WorkstationLCDChrome';

export function ModulationPage() {
  return (
    <div className="workstation-page-panel">
      <header className="workstation-page-header">
        <div>
          <h2>MODULATION</h2>
          <p>LFO / ROUTING / SYNC</p>
        </div>
      </header>

      <WorkstationBreadcrumb items={['SYNTH', 'MODULATION', 'LFO MATRIX']} />
      <LFOPanel />
      <WorkstationStatusBar message="LFO panel ready" status="READY" />
    </div>
  );
}
