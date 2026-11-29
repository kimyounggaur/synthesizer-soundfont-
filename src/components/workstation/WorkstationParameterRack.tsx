import { createDefaultEngineState } from '../../store/defaults';
import { useSynthStore } from '../../store/synthStore';
import { Knob } from '../ui/Knob';

const defaults = createDefaultEngineState();

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function formatCutoff(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)} kHz` : `${Math.round(value)} Hz`;
}

function formatTime(value: number): string {
  return value >= 1 ? `${value.toFixed(2)} s` : `${Math.round(value * 1000)} ms`;
}

export function WorkstationParameterRack() {
  const filter = useSynthStore((state) => state.filter);
  const ampEnv = useSynthStore((state) => state.ampEnv);
  const lfo1 = useSynthStore((state) => state.lfo1);
  const updateFilter = useSynthStore((state) => state.updateFilter);
  const updateEnvelope = useSynthStore((state) => state.updateEnvelope);
  const updateLFO = useSynthStore((state) => state.updateLFO);

  return (
    <aside className="workstation-parameter-rack workstation-system-rack nautilus-parameter-rack" aria-label="Quick controls">
      <div className="nautilus-rack-header"><span>Quick Controls</span></div>
      <div className="nautilus-rack-knob-grid">
        <Knob label="Cutoff" min={24} max={18000} step={1} value={filter.cutoff} defaultValue={defaults.filter.cutoff} scale="log" onChange={(cutoff) => updateFilter({ cutoff })} displayValue={formatCutoff(filter.cutoff)} tone="amber" />
        <Knob label="Resonance" min={0.1} max={24} step={0.1} value={filter.resonance} defaultValue={defaults.filter.resonance} onChange={(resonance) => updateFilter({ resonance })} tone="amber" />
        <Knob label="Attack" min={0.001} max={4} step={0.001} value={ampEnv.attack} defaultValue={defaults.ampEnv.attack} scale="log" onChange={(attack) => updateEnvelope('ampEnv', { attack })} displayValue={formatTime(ampEnv.attack)} />
        <Knob label="Release" min={0.001} max={4} step={0.001} value={ampEnv.release} defaultValue={defaults.ampEnv.release} scale="log" onChange={(release) => updateEnvelope('ampEnv', { release })} displayValue={formatTime(ampEnv.release)} />
        <Knob label="LFO Rate" min={0.01} max={30} step={0.01} value={lfo1.rate} defaultValue={defaults.lfo1.rate} scale="log" onChange={(rate) => updateLFO('lfo1', { rate })} unit=" Hz" tone="violet" />
        <Knob label="LFO Depth" min={0} max={1} step={0.01} value={lfo1.depth} defaultValue={defaults.lfo1.depth} onChange={(depth) => updateLFO('lfo1', { depth })} displayValue={formatPercent(lfo1.depth)} tone="violet" />
      </div>
    </aside>
  );
}
