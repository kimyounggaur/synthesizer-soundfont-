import { useId, useRef } from 'react';
import type { CSSProperties } from 'react';

interface KnobProps {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
  defaultValue?: number;
  scale?: 'linear' | 'log';
  unit?: string;
  displayValue?: string;
  tone?: 'cyan' | 'mint' | 'amber' | 'violet';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function decimals(step: number): number {
  return String(step).split('.')[1]?.length ?? 0;
}

export function Knob({ label, min, max, step, value, onChange, defaultValue, scale = 'linear', unit = '', displayValue, tone = 'cyan' }: KnobProps) {
  const labelId = useId();
  const logarithmic = scale === 'log' && min > 0 && max > min;
  const ratio = logarithmic ? max / min : 1;
  const position = logarithmic
    ? Math.log(clamp(value, min, max) / min) / Math.log(ratio)
    : (clamp(value, min, max) - min) / (max - min || 1);
  const startRef = useRef({ y: 0, position });
  const formatted = displayValue ?? `${value >= 100 ? Math.round(value) : value.toFixed(decimals(step))}${unit}`;
  const style = {
    '--knob-angle': `${-135 + position * 270}deg`,
    '--knob-fill': `${position * 75}%`,
  } as CSSProperties;

  const updateValue = (next: number) => {
    const snapped = Number((min + Math.round((next - min) / step) * step).toFixed(decimals(step)));
    onChange(clamp(snapped, min, max));
  };

  const updatePosition = (next: number) => {
    const bounded = clamp(next, 0, 1);
    updateValue(logarithmic ? min * ratio ** bounded : min + bounded * (max - min));
  };

  return (
    <div className={`knob-control knob-${tone}`} style={style}>
      <span className="knob-label" id={labelId}>{label}</span>
      <div
        className="knob-dial"
        role="slider"
        tabIndex={0}
        aria-labelledby={labelId}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={formatted}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          startRef.current = { y: event.clientY, position };
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const delta = (startRef.current.y - event.clientY) / 130;
          updatePosition(startRef.current.position + delta * (event.shiftKey ? 0.18 : 1));
        }}
        onDoubleClick={() => {
          if (defaultValue !== undefined) onChange(clamp(defaultValue, min, max));
        }}
        onKeyDown={(event) => {
          switch (event.key) {
            case 'ArrowUp':
            case 'ArrowRight':
              updateValue(value + step);
              break;
            case 'ArrowDown':
            case 'ArrowLeft':
              updateValue(value - step);
              break;
            case 'PageUp':
              updatePosition(position + 0.1);
              break;
            case 'PageDown':
              updatePosition(position - 0.1);
              break;
            case 'Home':
              onChange(min);
              break;
            case 'End':
              onChange(max);
              break;
            default:
              return;
          }
          event.preventDefault();
        }}
      >
        <div className="knob-face">
          <span className="knob-indicator" />
        </div>
      </div>
      <div className="knob-value" aria-hidden="true">{formatted}</div>
    </div>
  );
}
