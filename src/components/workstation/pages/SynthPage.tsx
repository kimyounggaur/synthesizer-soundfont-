import { OscillatorPanel } from '../../OscillatorPanel';
import { WorkstationBreadcrumb, WorkstationStatusBar } from '../WorkstationLCDChrome';

export function SynthPage() {
  return (
    <div className="workstation-page-panel">
      <header className="workstation-page-header">
        <div>
          <h2>SYNTH EDIT</h2>
          <p>OSC / MIX / SOURCE</p>
        </div>
      </header>

      <WorkstationBreadcrumb items={['SYNTH', 'OSCILLATOR EDIT', 'OSC BASIC']} />
      <OscillatorPanel />
      <WorkstationStatusBar message="Oscillator edit ready" status="READY" />
    </div>
  );
}
