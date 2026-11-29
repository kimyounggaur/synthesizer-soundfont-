import { EnvelopePanel } from '../../EnvelopePanel';
import { FilterPanel } from '../../FilterPanel';
import { WorkstationBreadcrumb, WorkstationStatusBar } from '../WorkstationLCDChrome';

export function FilterAmpPage() {
  return (
    <div className="workstation-page-panel">
      <header className="workstation-page-header">
        <div>
          <h2>FILTER / AMP</h2>
          <p>VCF / AMP EG / FILTER EG</p>
        </div>
      </header>

      <WorkstationBreadcrumb items={['SYNTH', 'FILTER / AMP', 'FILTER']} />
      <div className="workstation-mvp-panel-grid">
        <FilterPanel />
        <EnvelopePanel />
      </div>
      <WorkstationStatusBar message="Filter and envelope panels ready" status="READY" />
    </div>
  );
}
