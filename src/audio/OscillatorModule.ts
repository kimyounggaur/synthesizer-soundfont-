import type { SynthWaveform } from '../types/synth';
import { clamp, midiNoteToFrequency, semitoneRatio } from '../utils/audioMath';
import { getPeriodicWave } from './sharedResources';

export interface OscillatorSettings {
  waveform: SynthWaveform;
  octave: number;
  semitone: number;
  fine: number;
  /** Linear source gain (0–1). */
  level: number;
}

const PITCH_SMOOTHING = 0.01;
const LEVEL_SMOOTHING = 0.012;

export class OscillatorModule {
  readonly output: GainNode;
  readonly pitchMod: AudioParam;
  private readonly context: BaseAudioContext;
  private readonly oscillator: OscillatorNode;
  private readonly note: number;
  private settings: OscillatorSettings;
  private pitchModCents = 0;
  private started = false;

  constructor(context: BaseAudioContext, note: number, settings: OscillatorSettings, pitchBendCents = 0) {
    this.context = context;
    this.note = note;
    this.settings = settings;
    this.oscillator = context.createOscillator();
    this.pitchMod = this.oscillator.detune;
    this.pitchModCents = pitchBendCents;
    this.output = context.createGain();

    // 첫 값은 "즉시" 넣는다(B4). 서서히 따라가게 하면 모든 음이 440Hz에서 미끄러져 올라오거나 내려온다.
    this.applyWaveform(settings.waveform);
    this.oscillator.frequency.value = this.baseFrequency(settings);
    this.oscillator.detune.value = settings.fine + pitchBendCents;
    this.output.gain.value = clamp(settings.level, 0, 1);
    this.oscillator.connect(this.output);
  }

  connect(destination: AudioNode): void {
    this.output.connect(destination);
  }

  start(when = this.context.currentTime): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.oscillator.start(when);
  }

  stop(when = this.context.currentTime): void {
    if (!this.started) {
      return;
    }
    try {
      this.oscillator.stop(when);
    } catch {
      // 이미 정지가 예약되어 있으면 브라우저가 예외를 낸다.
    }
  }

  /** 바뀐 항목만 부드럽게 반영한다. */
  update(next: OscillatorSettings): void {
    const prev = this.settings;
    this.settings = next;
    const now = this.context.currentTime;
    if (next.waveform !== prev.waveform) {
      this.applyWaveform(next.waveform);
    }
    if (next.octave !== prev.octave || next.semitone !== prev.semitone) {
      this.oscillator.frequency.setTargetAtTime(this.baseFrequency(next), now, PITCH_SMOOTHING);
    }
    if (next.fine !== prev.fine) {
      this.oscillator.detune.setTargetAtTime(next.fine + this.pitchModCents, now, PITCH_SMOOTHING);
    }
    if (next.level !== prev.level) {
      this.output.gain.setTargetAtTime(clamp(next.level, 0, 1), now, LEVEL_SMOOTHING);
    }
  }

  /** LFO가 흔드는 음높이(센트). 노브의 Fine 값에 더해진다. */
  setPitchMod(cents: number): void {
    const limited = clamp(cents, -2400, 2400);
    if (limited === this.pitchModCents) {
      return;
    }
    this.pitchModCents = limited;
    this.oscillator.detune.setTargetAtTime(this.settings.fine + limited, this.context.currentTime, PITCH_SMOOTHING);
  }

  disconnect(): void {
    this.output.disconnect();
    this.oscillator.disconnect();
  }

  private baseFrequency(settings: OscillatorSettings): number {
    return midiNoteToFrequency(this.note) * semitoneRatio(settings.octave * 12 + settings.semitone);
  }

  private applyWaveform(waveform: SynthWaveform): void {
    if (waveform === 'pulse' || waveform === 'wavetable') {
      this.oscillator.setPeriodicWave(getPeriodicWave(this.context, waveform));
      return;
    }
    this.oscillator.type = waveform;
  }
}
