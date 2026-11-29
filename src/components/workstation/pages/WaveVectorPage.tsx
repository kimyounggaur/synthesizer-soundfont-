import { VectorMixerPanel } from '../../VectorMixerPanel';
import { WaveSequencerPanel } from '../../WaveSequencerPanel';
import { WorkstationBreadcrumb, WorkstationStatusBar } from '../WorkstationLCDChrome';

export function WaveVectorPage() {
  return (
    <div className="workstation-page-panel">
      <header className="workstation-page-header">
        <div>
          <h2>WAVE / VECTOR</h2>
          <p>VECTOR / WAVE SEQ / STEP</p>
        </div>
      </header>

      <WorkstationBreadcrumb items={['SYNTH', 'WAVE / VECTOR', 'VECTOR']} />
      <div className="workstation-mvp-panel-grid">
        <VectorMixerPanel />
        <WaveSequencerPanel />
      </div>
      <WorkstationStatusBar message="Wave and vector pages ready" status="READY" />
    </div>
  );
}
