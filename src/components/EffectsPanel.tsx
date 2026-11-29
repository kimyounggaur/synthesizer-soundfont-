import { useState } from 'react';
import { effectDefaultParams, effectEngineFallbackParams, effectParamSpecs, effectTypes, isSerialEffect } from '../audio/effectSpecs';
import type { EffectState, EffectType } from '../types/synth';
import { useSynthStore } from '../store/synthStore';
import { createId } from '../utils/audioMath';
import { Knob } from './ui/Knob';
import { LedButton } from './ui/LedButton';
import { MiniDisplay } from './ui/MiniDisplay';
import { SectionPanel } from './ui/SectionPanel';

function defaultAmount(type: EffectType): number {
  return type === 'compressor' ? 0.72 : 0.36;
}

function makeEffect(type: EffectType): EffectState {
  return {
    id: createId(type),
    type,
    enabled: true,
    wet: defaultAmount(type),
    params: { ...effectDefaultParams[type] },
  };
}

export function EffectsPanel() {
  const [selectedType, setSelectedType] = useState<EffectType>('delay');
  const effects = useSynthStore((state) => state.effects);
  const addEffect = useSynthStore((state) => state.addEffect);
  const updateEffect = useSynthStore((state) => state.updateEffect);
  const removeEffect = useSynthStore((state) => state.removeEffect);

  return (
    <SectionPanel title="Effects" eyebrow="Master insert chain" accent="red" className="effects-panel">
      <div className="effects-panel-grid">
        <div className="module-block module-block-amber effects-add-block">
          <MiniDisplay eyebrow="FX rack" value={`${effects.length} SLOTS`} detail={effects.length === 0 ? 'Clean bypass' : effects.map((effect) => effect.type).join(' / ')} tone="amber" />
          <label className="compact-control">
            <span className="control-label">Type</span>
            <select className="mini-select panel-select" value={selectedType} onChange={(event) => setSelectedType(event.target.value as EffectType)}>
              {effectTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <button className="soft-button h-9 px-3" onClick={() => addEffect(makeEffect(selectedType))}>
            Add Effect
          </button>
        </div>

        <div className="effects-rack">
          {effects.map((effect) => (
            <div key={effect.id} className="module-block module-block-violet effect-slot">
              <div className="effect-slot-header">
                <MiniDisplay eyebrow="Insert" value={effect.type.toUpperCase()} detail={`${Math.round(effect.wet * 100)}% ${isSerialEffect(effect.type) ? 'amount' : 'wet'}`} tone="mint" />
                <div className="effect-slot-actions">
                  <LedButton active={effect.enabled} onClick={() => updateEffect(effect.id, { enabled: !effect.enabled })}>
                    On
                  </LedButton>
                  <button className="soft-button h-9 px-3" onClick={() => removeEffect(effect.id)}>
                    Del
                  </button>
                </div>
              </div>
              <div className="knob-grid effect-knob-grid">
                <Knob
                  label={isSerialEffect(effect.type) ? 'Amount' : 'Wet'}
                  min={0}
                  max={1}
                  step={0.01}
                  value={effect.wet}
                  defaultValue={defaultAmount(effect.type)}
                  onChange={(value) => updateEffect(effect.id, { wet: value })}
                  displayValue={`${Math.round(effect.wet * 100)}%`}
                  tone="cyan"
                />
                {Object.entries(effectEngineFallbackParams[effect.type]).map(([name, fallback]) => {
                  const range = effectParamSpecs[name];
                  const value = effect.params[name] ?? fallback;
                  return (
                    <Knob
                      key={name}
                      label={range.label}
                      min={range.min}
                      max={range.max}
                      step={range.step}
                      value={value}
                      defaultValue={effectDefaultParams[effect.type][name]}
                      scale={name === 'frequency' || name === 'time' || name === 'decay' || name === 'rate' ? 'log' : 'linear'}
                      onChange={(next) => updateEffect(effect.id, { params: { ...effect.params, [name]: next } })}
                      displayValue={range.format ? range.format(value) : String(value)}
                      tone="violet"
                    />
                  );
                })}
              </div>
            </div>
          ))}
          {effects.length === 0 ? <div className="effects-empty">No inserts loaded.</div> : null}
        </div>
      </div>
    </SectionPanel>
  );
}
