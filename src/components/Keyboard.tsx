import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from 'react';
import { getCachedSamplePreset, loadPublicSampleBanks } from '../samples/sampleBankLibrary';
import { useSynthStore } from '../store/synthStore';
import { useUiStore } from '../store/uiStore';
import { isNoteInSampleZone, mergeSampleZoneOverride } from '../utils/sampleZoneUtils';
import { shouldIgnorePerformanceKey } from '../utils/keyboardInput';
import { PitchModWheels } from './PitchModWheels';

interface KeyboardProps {
  onNoteOn: (note: number, velocity: number, input: string) => void;
  onNoteOff: (note: number, input: string) => void;
  resetVersion: number;
}

const chromaticNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const visibleKeyCount = 61;

const computerKeyboardRows = [
  [
    ['Backquote', '`'],
    ['Digit1', '1'],
    ['Digit2', '2'],
    ['Digit3', '3'],
    ['Digit4', '4'],
    ['Digit5', '5'],
    ['Digit6', '6'],
    ['Digit7', '7'],
    ['Digit8', '8'],
    ['Digit9', '9'],
    ['Digit0', '0'],
    ['Minus', '-'],
    ['Equal', '='],
  ],
  [
    ['KeyQ', 'Q'],
    ['KeyW', 'W'],
    ['KeyE', 'E'],
    ['KeyR', 'R'],
    ['KeyT', 'T'],
    ['KeyY', 'Y'],
    ['KeyU', 'U'],
    ['KeyI', 'I'],
    ['KeyO', 'O'],
    ['KeyP', 'P'],
    ['BracketLeft', '['],
    ['BracketRight', ']'],
    ['Backslash', '\\'],
  ],
  [
    ['KeyA', 'A'],
    ['KeyS', 'S'],
    ['KeyD', 'D'],
    ['KeyF', 'F'],
    ['KeyG', 'G'],
    ['KeyH', 'H'],
    ['KeyJ', 'J'],
    ['KeyK', 'K'],
    ['KeyL', 'L'],
    ['Semicolon', ';'],
    ['Quote', "'"],
  ],
  [
    ['KeyZ', 'Z'],
    ['KeyX', 'X'],
    ['KeyC', 'C'],
    ['KeyV', 'V'],
    ['KeyB', 'B'],
    ['KeyN', 'N'],
    ['KeyM', 'M'],
    ['Comma', ','],
    ['Period', '.'],
    ['Slash', '/'],
  ],
  [
    ['NumpadDivide', 'N/'],
    ['NumpadMultiply', 'N*'],
    ['NumpadSubtract', 'N-'],
    ['Numpad7', 'N7'],
    ['Numpad8', 'N8'],
    ['Numpad9', 'N9'],
    ['NumpadAdd', 'N+'],
    ['Numpad4', 'N4'],
    ['Numpad5', 'N5'],
    ['Numpad6', 'N6'],
    ['Numpad1', 'N1'],
    ['Numpad2', 'N2'],
    ['Numpad3', 'N3'],
    ['Numpad0', 'N0'],
  ],
] as const;

const pianoKeys = [
  ['KeyZ', 'Z'], ['KeyS', 'S'], ['KeyX', 'X'], ['KeyD', 'D'], ['KeyC', 'C'],
  ['KeyV', 'V'], ['KeyG', 'G'], ['KeyB', 'B'], ['KeyH', 'H'], ['KeyN', 'N'],
  ['KeyJ', 'J'], ['KeyM', 'M'], ['Comma', ','], ['KeyL', 'L'], ['Period', '.'],
  ['Semicolon', ';'], ['Slash', '/'],
] as const;

const layoutKeys = { piano: pianoKeys, chromatic: computerKeyboardRows.flat().slice(0, visibleKeyCount) };
const computerMaps = {
  piano: new Map<string, number>(pianoKeys.map(([code], offset) => [code, offset])),
  chromatic: new Map<string, number>(layoutKeys.chromatic.map(([code], offset) => [code, offset])),
};

function isBlack(note: number): boolean {
  return [1, 3, 6, 8, 10].includes(note % 12);
}

function noteName(note: number): string {
  const octave = Math.floor(note / 12) - 1;
  return `${chromaticNames[note % 12]}${octave}`;
}

export function Keyboard({ onNoteOn, onNoteOff, resetVersion }: KeyboardProps) {
  const [sampleManifestVersion, setSampleManifestVersion] = useState(0);
  const keyboardOctave = useSynthStore((state) => state.keyboardOctave);
  const keyboardLayout = useSynthStore((state) => state.keyboardLayout);
  const defaultVelocity = useSynthStore((state) => state.defaultVelocity);
  const activeNotes = useSynthStore((state) => state.activeNotes);
  const sampleLayer = useSynthStore((state) => state.sampleLayer);
  const setKeyboardOctave = useSynthStore((state) => state.setKeyboardOctave);
  const setDefaultVelocity = useSynthStore((state) => state.setDefaultVelocity);
  const selectedSampleZoneId = useUiStore((state) => state.selectedSampleZoneId);
  const heldKeys = useRef(new Map<string, number>());
  const pointers = useRef(new Map<number, number | undefined>());
  const accessibleNoteTimers = useRef(new Map<number, number>());
  const keyBed = useRef<HTMLDivElement>(null);
  const scrollViewport = useRef<HTMLDivElement>(null);
  const [focusedOffset, setFocusedOffset] = useState(0);
  const [scrollRange, setScrollRange] = useState({ position: 0, max: 0 });

  const notes = useMemo(() => {
    const base = (keyboardOctave + 1) * 12;
    return Array.from({ length: visibleKeyCount }, (_, index) => base + index);
  }, [keyboardOctave]);

  useEffect(() => {
    if (!sampleLayer.bankId || !sampleLayer.presetId) {
      return undefined;
    }

    let mounted = true;
    loadPublicSampleBanks()
      .then(() => {
        if (mounted) {
          setSampleManifestVersion((version) => version + 1);
        }
      })
      .catch(() => undefined);

    return () => {
      mounted = false;
    };
  }, [sampleLayer.bankId, sampleLayer.presetId]);

  const sampleZones = useMemo(() => {
    const preset = getCachedSamplePreset(sampleLayer.bankId, sampleLayer.presetId);
    if (!preset) {
      return [];
    }

    return preset.zones.map((zone) => mergeSampleZoneOverride(zone, sampleLayer));
  }, [sampleLayer, sampleManifestVersion]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (shouldIgnorePerformanceKey(event) || event.repeat) {
        return;
      }

      const key = event.code;
      if (key === 'PageDown') {
        event.preventDefault();
        setKeyboardOctave(keyboardOctave - 1);
        return;
      }

      if (key === 'PageUp') {
        event.preventDefault();
        setKeyboardOctave(keyboardOctave + 1);
        return;
      }

      const offset = computerMaps[keyboardLayout]?.get(key);
      if (offset === undefined) {
        return;
      }

      event.preventDefault();
      const note = (keyboardOctave + 1) * 12 + offset;
      heldKeys.current.set(key, note);
      onNoteOn(note, defaultVelocity, `key:${key}`);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      const key = event.code;
      const note = heldKeys.current.get(key);
      if (note === undefined) {
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey) event.preventDefault();
      heldKeys.current.delete(key);
      onNoteOff(note, `key:${key}`);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [defaultVelocity, keyboardLayout, keyboardOctave, onNoteOff, onNoteOn, setKeyboardOctave]);

  useEffect(() => {
    const timers = accessibleNoteTimers.current;
    heldKeys.current.clear();
    pointers.current.clear();
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, [resetVersion]);

  const readScroll = () => {
    const viewport = scrollViewport.current;
    if (viewport) setScrollRange({ position: Math.round(viewport.scrollLeft), max: viewport.scrollWidth - viewport.clientWidth });
  };

  useEffect(() => {
    const observer = new ResizeObserver(readScroll);
    if (scrollViewport.current) observer.observe(scrollViewport.current);
    if (keyBed.current) observer.observe(keyBed.current);
    return () => observer.disconnect();
  }, []);

  function changePointerNote(pointerId: number, note: number | undefined) {
    const current = pointers.current.get(pointerId);
    if (current === note) return;

    const input = `pointer:${pointerId}`;
    if (current !== undefined) onNoteOff(current, input);
    pointers.current.set(pointerId, note);
    if (note !== undefined) onNoteOn(note, defaultVelocity, input);
  }

  function movePointer(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;

    const key = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-keyboard-note]');
    const note = key && event.currentTarget.contains(key) ? Number(key.dataset.keyboardNote) : undefined;
    changePointerNote(event.pointerId, note);
  }

  function releasePointer(event: PointerEvent<HTMLDivElement>) {
    changePointerNote(event.pointerId, undefined);
    pointers.current.delete(event.pointerId);
  }

  function handleFocusedKey(event: ReactKeyboardEvent<HTMLButtonElement>, note: number, offset: number) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'Home':
      case 'End': {
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? notes.length - 1 : offset + (event.key === 'ArrowLeft' ? -1 : 1);
        keyBed.current?.querySelector<HTMLButtonElement>(`[data-keyboard-note="${notes[next]}"]`)?.focus();
        break;
      }
      case ' ':
      case 'Enter':
        event.preventDefault();
        if (!event.repeat) onNoteOn(note, defaultVelocity, 'focused-key');
        break;
    }
  }

  function playAccessibleNote(note: number) {
    const timers = accessibleNoteTimers.current;
    window.clearTimeout(timers.get(note));
    onNoteOn(note, defaultVelocity, 'accessible-key');
    timers.set(note, window.setTimeout(() => {
      timers.delete(note);
      onNoteOff(note, 'accessible-key');
    }, 220));
  }

  return (
    <section className="panel keyboard-panel grid gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="panel-title">Keyboard</h2>
        <div className="flex flex-wrap items-center gap-3">
          <button className="soft-button h-9 px-3" onClick={() => setKeyboardOctave(keyboardOctave - 1)}>
            Oct -
          </button>
          <div className="lcd px-3 py-2 font-mono text-sm">OCT {keyboardOctave}</div>
          <button className="soft-button h-9 px-3" onClick={() => setKeyboardOctave(keyboardOctave + 1)}>
            Oct +
          </button>
          <label className="grid w-36 gap-1">
            <span className="control-label">Velocity</span>
            <input
              className="range"
              type="range"
              min={0.05}
              max={1}
              step={0.01}
              value={defaultVelocity}
              onChange={(event) => setDefaultVelocity(Number(event.target.value))}
            />
          </label>
        </div>
      </div>

      <div className="keyboard-navigation">
        <span>{keyboardLayout === 'chromatic' ? 'Chromatic mapping' : 'Piano mapping · Z to /'}</span>
        {scrollRange.max > 1 ? (
          <label>
            <span>Key range</span>
            <input type="range" min={0} max={scrollRange.max} step={1} value={scrollRange.position} onChange={(event) => {
              if (scrollViewport.current) scrollViewport.current.scrollLeft = Number(event.target.value);
            }} />
          </label>
        ) : null}
      </div>
      <div className="keyboard-performance-surface">
        <PitchModWheels />

        <div className="keyboard-scroll" ref={scrollViewport} onScroll={readScroll}>
          <div className="keyboard-bed" ref={keyBed} role="group" aria-label="Piano keys. Use arrow keys to navigate, then Space or Enter to play." onPointerMove={movePointer} onPointerUp={releasePointer} onPointerCancel={releasePointer} onLostPointerCapture={releasePointer}>
            {notes.map((note, offset) => {
              const black = isBlack(note);
              const active = activeNotes[note] !== undefined;
              const velocity = activeNotes[note] ?? 0;
              const keyLabel = layoutKeys[keyboardLayout]?.[offset]?.[1];
              const matchingZones = sampleZones.filter((zone) => isNoteInSampleZone(note, zone));
              const selectedZone = matchingZones.find((zone) => zone.id === selectedSampleZoneId);
              const hasSampleZone = matchingZones.length > 0;
              const selectedSampleZone = Boolean(selectedZone);
              const selectedZoneVelocityReady = selectedZone ? defaultVelocity >= (selectedZone.lowVelocity ?? 0) && defaultVelocity <= (selectedZone.highVelocity ?? 1) : true;
              const zoneLabel = selectedZone?.id ?? matchingZones[0]?.id;
              return (
                <button
                  key={note}
                  type="button"
                  tabIndex={focusedOffset === offset ? 0 : -1}
                  data-keyboard-note={note}
                  className={`keyboard-key ${black ? 'is-black' : 'is-white'} ${active ? 'is-active' : ''} ${hasSampleZone ? 'is-sample-zone' : ''} ${selectedSampleZone ? 'is-selected-sample-zone' : ''} ${selectedSampleZone && !selectedZoneVelocityReady ? 'is-sample-velocity-out' : ''} relative px-1 pb-3 font-mono text-[0.68rem] ${
                    black
                      ? 'bg-slate-950 text-slate-400 shadow-inner'
                      : 'bg-slate-200 text-slate-950'
                  }`}
                  aria-label={`${noteName(note)}${hasSampleZone ? `, sample zone ${zoneLabel}${selectedSampleZone ? `, selected zone${selectedZoneVelocityReady ? '' : ', velocity out of range'}` : ''}` : ''}`}
                  style={{
                    ['--key-velocity' as string]: velocity,
                  }}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    keyBed.current?.setPointerCapture(event.pointerId);
                    changePointerNote(event.pointerId, note);
                  }}
                  onClick={(event) => { if (event.detail === 0) playAccessibleNote(note); }}
                  onFocus={() => setFocusedOffset(offset)}
                  onBlur={() => onNoteOff(note, 'focused-key')}
                  onKeyDown={(event) => handleFocusedKey(event, note, offset)}
                  onKeyUp={(event) => {
                    if (event.key !== ' ' && event.key !== 'Enter') return;
                    event.preventDefault();
                    onNoteOff(note, 'focused-key');
                  }}
                >
                  {hasSampleZone ? <span className="keyboard-zone-overlay" aria-hidden="true" /> : null}
                  <span className="keyboard-shortcut-label">{keyLabel}</span>
                  <span className="keyboard-note-label">{noteName(note)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
