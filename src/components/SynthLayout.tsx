import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioEngine } from '../audio/AudioEngine';
import type { MeterSnapshot } from '../types/synth';
import { selectEngineState, useSynthStore } from '../store/synthStore';
import { useUiStore } from '../store/uiStore';
import { ErrorBoundary } from './ErrorBoundary';
import { Keyboard } from './Keyboard';
import { MidiPanel } from './MidiPanel';
import { WorkstationLcd } from './workstation/WorkstationLcd';
import { WorkstationParameterRack } from './workstation/WorkstationParameterRack';
import { WorkstationShell } from './workstation/WorkstationShell';
import { WorkstationSliderRack } from './workstation/WorkstationSliderRack';
import { WorkstationTabs } from './workstation/WorkstationTabs';
import { WorkstationTopBar } from './workstation/WorkstationTopBar';
import { EffectsPage } from './workstation/pages/EffectsPage';
import { FilterAmpPage } from './workstation/pages/FilterAmpPage';
import { GlobalPage } from './workstation/pages/GlobalPage';
import { ModulationPage } from './workstation/pages/ModulationPage';
import { ProgramPage } from './workstation/pages/ProgramPage';
import { SamplePage } from './workstation/pages/SamplePage';
import { SynthPage } from './workstation/pages/SynthPage';
import { WaveVectorPage } from './workstation/pages/WaveVectorPage';

const silentMeter: MeterSnapshot = { peak: 0, rms: 0, clipping: false, audioState: 'unavailable', activeVoices: 0 };
const transientInputs = new Set(['drum-pad', 'test-tone', 'audition']);

export function SynthLayout() {
  const engineRef = useRef<AudioEngine | null>(null);
  const testToneTimerRef = useRef<number | null>(null);
  const auditionTimerRef = useRef<number | null>(null);
  const auditionNoteRef = useRef<number | null>(null);
  const noteInputs = useRef(new Map<number, Set<string>>());
  const latchedNotes = useRef(new Set<number>());
  const holdEnabled = useRef(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [hold, setHold] = useState(false);
  const [performanceReset, setPerformanceReset] = useState(0);
  const activeWorkstationPage = useUiStore((state) => state.activeWorkstationPage);
  const setActiveNote = useSynthStore((state) => state.setActiveNote);
  const clearActiveNote = useSynthStore((state) => state.clearActiveNote);
  const clearActiveNotes = useSynthStore((state) => state.clearActiveNotes);

  useEffect(() => {
    try {
      let engineState = selectEngineState(useSynthStore.getState());
      const engine = new AudioEngine(engineState);
      engineRef.current = engine;
      const unsubscribe = useSynthStore.subscribe((state) => {
        const next = selectEngineState(state);
        if ((Object.keys(next) as (keyof typeof next)[]).some((key) => next[key] !== engineState[key])) {
          engineState = next;
          engine.setState(next);
        }
      });

      return () => {
        unsubscribe();
        if (testToneTimerRef.current !== null) {
          window.clearTimeout(testToneTimerRef.current);
          testToneTimerRef.current = null;
        }
        if (auditionTimerRef.current !== null) {
          window.clearTimeout(auditionTimerRef.current);
          auditionTimerRef.current = null;
        }
        if (auditionNoteRef.current !== null) {
          engine.noteOff(auditionNoteRef.current);
          auditionNoteRef.current = null;
        }
        engine.close();
        engineRef.current = null;
      };
    } catch (error) {
      setEngineError(error instanceof Error ? error.message : 'Audio engine failed to start.');
      return undefined;
    }
  }, []);

  const readMeter = useCallback(() => engineRef.current?.getAnalyserData() ?? silentMeter, []);

  const handleNoteOn = useCallback(
    (note: number, velocity: number, input: string) => {
      if (document.hidden) return;

      const inputs = noteInputs.current.get(note) ?? new Set<string>();
      inputs.add(input);
      noteInputs.current.set(note, inputs);
      if (!transientInputs.has(input)) latchedNotes.current.delete(note);
      setActiveNote(note, velocity);
      void engineRef.current?.noteOn(note, velocity);
    },
    [setActiveNote],
  );

  const handleNoteOff = useCallback(
    (note: number, input: string) => {
      const inputs = noteInputs.current.get(note);
      if (!inputs?.delete(input)) return;

      if (holdEnabled.current && !transientInputs.has(input)) latchedNotes.current.add(note);
      if (inputs.size > 0) return;

      noteInputs.current.delete(note);
      if (latchedNotes.current.has(note)) return;

      clearActiveNote(note);
      engineRef.current?.noteOff(note);
    },
    [clearActiveNote],
  );

  const handleToggleHold = useCallback(() => {
    holdEnabled.current = !holdEnabled.current;
    setHold(holdEnabled.current);
    if (holdEnabled.current) return;

    for (const note of latchedNotes.current) {
      if (!noteInputs.current.has(note)) {
        clearActiveNote(note);
        engineRef.current?.noteOff(note);
      }
    }
    latchedNotes.current.clear();
  }, [clearActiveNote]);

  const playDrum = useCallback((note: number, velocity: number) => handleNoteOn(note, velocity, 'drum-pad'), [handleNoteOn]);
  const stopDrum = useCallback((note: number) => handleNoteOff(note, 'drum-pad'), [handleNoteOff]);
  const playMidi = useCallback((note: number, velocity: number) => handleNoteOn(note, velocity, 'midi'), [handleNoteOn]);
  const stopMidi = useCallback((note: number) => handleNoteOff(note, 'midi'), [handleNoteOff]);

  const handlePanic = useCallback(() => {
    if (testToneTimerRef.current !== null) {
      window.clearTimeout(testToneTimerRef.current);
      testToneTimerRef.current = null;
    }
    if (auditionTimerRef.current !== null) {
      window.clearTimeout(auditionTimerRef.current);
      auditionTimerRef.current = null;
    }
    holdEnabled.current = false;
    setHold(false);
    noteInputs.current.clear();
    latchedNotes.current.clear();
    engineRef.current?.panic();
    clearActiveNotes();
    auditionNoteRef.current = null;
    setPerformanceReset((reset) => reset + 1);
  }, [clearActiveNotes]);

  const handleReset = () => {
    handlePanic();
    useSynthStore.getState().resetSynth();
  };

  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) handlePanic();
    };
    window.addEventListener('blur', handlePanic);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('blur', handlePanic);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [handlePanic]);

  const handleTestTone = useCallback(() => {
    const note = 72;
    const velocity = 0.82;

    if (testToneTimerRef.current !== null) {
      window.clearTimeout(testToneTimerRef.current);
    }

    handleNoteOn(note, velocity, 'test-tone');

    testToneTimerRef.current = window.setTimeout(() => {
      handleNoteOff(note, 'test-tone');
      testToneTimerRef.current = null;
    }, 650);
  }, [handleNoteOff, handleNoteOn]);

  const handleAuditionNote = useCallback(
    (note: number, velocity: number, durationMs = 720) => {
      if (auditionTimerRef.current !== null) {
        window.clearTimeout(auditionTimerRef.current);
        auditionTimerRef.current = null;
      }

      if (auditionNoteRef.current !== null) {
        handleNoteOff(auditionNoteRef.current, 'audition');
      }

      auditionNoteRef.current = note;
      handleNoteOn(note, velocity, 'audition');

      auditionTimerRef.current = window.setTimeout(() => {
        handleNoteOff(note, 'audition');
        auditionTimerRef.current = null;
        auditionNoteRef.current = null;
      }, durationMs);
    },
    [handleNoteOff, handleNoteOn],
  );

  const renderPage = () => {
    if (activeWorkstationPage === 'program') {
      return <ProgramPage />;
    }
    if (activeWorkstationPage === 'sample') {
      return <SamplePage onAuditionNote={handleAuditionNote} />;
    }
    if (activeWorkstationPage === 'synth') {
      return <SynthPage />;
    }
    if (activeWorkstationPage === 'filterAmp') {
      return <FilterAmpPage />;
    }
    if (activeWorkstationPage === 'modulation') {
      return <ModulationPage />;
    }
    if (activeWorkstationPage === 'waveVector') {
      return <WaveVectorPage />;
    }
    if (activeWorkstationPage === 'effects') {
      return <EffectsPage />;
    }
    return <GlobalPage onReset={handleReset} />;
  };

  return (
    <WorkstationShell
      topBar={<WorkstationTopBar onPanic={handlePanic} onTestTone={handleTestTone} onNoteOn={playDrum} onNoteOff={stopDrum} readMeter={readMeter} hold={hold} onToggleHold={handleToggleHold} performanceReset={performanceReset} />}
      tabs={<WorkstationTabs />}
      lcd={<WorkstationLcd activePageId={activeWorkstationPage}>
        <ErrorBoundary key={activeWorkstationPage} fallback={(retry) => (
          <div className="panel grid gap-3 p-4" role="alert" lang="ko">
            <p>이 편집 화면을 열지 못했습니다.</p>
            <button className="soft-button w-fit px-3 py-2" type="button" onClick={retry}>다시 열기</button>
          </div>
        )}>
          {renderPage()}
        </ErrorBoundary>
      </WorkstationLcd>}
      parameterRack={<WorkstationParameterRack />}
      sliderRack={<WorkstationSliderRack />}
      keyboard={<Keyboard onNoteOn={handleNoteOn} onNoteOff={handleNoteOff} resetVersion={performanceReset} />}
      midiPanel={<MidiPanel onNoteOn={playMidi} onNoteOff={stopMidi} resetVersion={performanceReset} />}
      engineError={engineError}
    />
  );
}
