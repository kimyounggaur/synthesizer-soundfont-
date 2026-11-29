import { useState } from 'react';
import type { SynthWaveform } from '../types/synth';
import { createDefaultEngineState } from '../store/defaults';
import { useSynthStore } from '../store/synthStore';
import { Knob } from './ui/Knob';
import { LedButton } from './ui/LedButton';
import { MiniDisplay } from './ui/MiniDisplay';
import { SectionPanel } from './ui/SectionPanel';

const waveforms: SynthWaveform[] = ['sine', 'square', 'sawtooth', 'triangle', 'pulse', 'wavetable'];
const defaultSteps = createDefaultEngineState().waveSequencer.steps;

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function WaveSequencerPanel() {
  const [selection, setSelectedStep] = useState(0);
  const waveSequencer = useSynthStore((state) => state.waveSequencer);
  const updateWaveSequencer = useSynthStore((state) => state.updateWaveSequencer);
  const updateWaveStep = useSynthStore((state) => state.updateWaveStep);
  const selectedStep = Math.max(0, Math.min(selection, waveSequencer.steps.length - 1));
  const step = waveSequencer.steps[selectedStep];
  const defaults = defaultSteps[selectedStep] ?? defaultSteps[0];
  const enabledCount = waveSequencer.steps.filter((item) => !item.skip).length;

  if (!step) {
    return null;
  }

  return (
    <SectionPanel
      title="Wave Seq"
      eyebrow="Step oscillator motion"
      accent="cyan"
      className="wave-sequencer-panel"
      actions={
        <LedButton active={waveSequencer.enabled} onClick={() => updateWaveSequencer({ enabled: !waveSequencer.enabled })}>
          Run
        </LedButton>
      }
    >
      <div className="wave-seq-grid">
        <div className="module-block module-block-cyan">
          <MiniDisplay eyebrow="Sequencer" value={waveSequencer.enabled ? 'RUNNING' : 'STANDBY'} detail={`${enabledCount} active steps`} tone="cyan" />
          <div className="wave-step-grid">
            {waveSequencer.steps.map((item, index) => (
              <button
                key={item.id}
                type="button"
                className={`wave-step-button ${selectedStep === index ? 'is-selected' : ''} ${item.skip ? 'is-muted' : ''}`}
                aria-pressed={selectedStep === index}
                aria-label={`Step ${index + 1}, ${item.waveform}${item.skip ? ', skipped' : ''}`}
                onClick={() => setSelectedStep(index)}
              >
                <span>{index + 1}</span>
                <span>{item.waveform.slice(0, 3)}</span>
              </button>
            ))}
          </div>
          <div className="wave-seq-actions">
            <LedButton active={waveSequencer.tempoSync} onClick={() => updateWaveSequencer({ tempoSync: !waveSequencer.tempoSync })}>
              Sync
            </LedButton>
            <LedButton active={step.skip} onClick={() => updateWaveStep(selectedStep, { skip: !step.skip })}>
              Skip
            </LedButton>
            <LedButton active={step.reverse} ariaLabel="Reverse waveform" onClick={() => updateWaveStep(selectedStep, { reverse: !step.reverse })}>
              Rev
            </LedButton>
            <LedButton active={step.repeat} ariaLabel="Repeat this step once" onClick={() => updateWaveStep(selectedStep, { repeat: !step.repeat })}>
              Repeat
            </LedButton>
          </div>
        </div>

        <div className="module-block module-block-violet">
          <MiniDisplay eyebrow={`Step ${selectedStep + 1}`} value={step.waveform.toUpperCase()} detail={`Pitch ${step.pitchOffset} / ${formatPercent(step.level)}`} tone="mint" />
          <label className="compact-control">
            <span className="control-label">Wave</span>
            <select className="mini-select panel-select" value={step.waveform} onChange={(event) => updateWaveStep(selectedStep, { waveform: event.target.value as SynthWaveform })}>
              {waveforms.map((waveform) => (
                <option key={waveform} value={waveform}>
                  {waveform}
                </option>
              ))}
            </select>
          </label>
          <div className="knob-grid knob-grid-four">
            <Knob label="Pitch" min={-24} max={24} step={1} value={step.pitchOffset} defaultValue={defaults.pitchOffset} onChange={(value) => updateWaveStep(selectedStep, { pitchOffset: value })} tone="violet" />
            <Knob label="Level" min={0} max={1} step={0.01} value={step.level} defaultValue={defaults.level} onChange={(value) => updateWaveStep(selectedStep, { level: value })} displayValue={formatPercent(step.level)} tone="cyan" />
            <Knob label="Time" min={40} max={1200} step={10} value={step.duration} defaultValue={defaults.duration} scale="log" onChange={(value) => updateWaveStep(selectedStep, { duration: value })} displayValue={`${Math.round(step.duration)}ms`} tone="mint" />
            <Knob label="Pan" min={-1} max={1} step={0.01} value={step.pan} defaultValue={defaults.pan} onChange={(value) => updateWaveStep(selectedStep, { pan: value })} displayValue={formatPercent(step.pan)} tone="violet" />
            <Knob label="Crossfade" min={0} max={600} step={5} value={step.crossfade} defaultValue={defaults.crossfade} onChange={(value) => updateWaveStep(selectedStep, { crossfade: value })} unit="ms" tone="mint" />
          </div>
        </div>
      </div>
    </SectionPanel>
  );
}
