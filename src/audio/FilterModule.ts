import type { EnvelopeState, FilterState } from '../types/synth';
import { clamp } from '../utils/audioMath';
import { AdsrEnvelope } from './adsr';

const MIN_CUTOFF = 24;
const MAX_CUTOFF = 18000;
const SMOOTHING = 0.02;
/** 필터 엔벌로프 양(−1~1) 1당 움직이는 폭(Hz) */
const ENVELOPE_RANGE_HZ = 9000;

const centsBetween = (from: number, to: number) => 1200 * Math.log2(to / from);

/**
 * 필터와 그 앞의 드라이브(왜곡) 단계.
 *
 * 컷오프를 움직이는 세 가지를 서로 다른 "차선"에 둔다(B3). 한 차선의 변화가 다른 차선을 지우지 않는다.
 *   1) 노브·키 트래킹으로 정해지는 기본 컷오프 → filter.frequency (Hz)
 *   2) 필터 엔벌로프                         → filter.detune 자동화 (센트)
 *   3) LFO                                   → filter.detune에 연결한 별도 신호 (센트)
 * 브라우저가 최종 컷오프를 frequency × 2^(detune 합 ÷ 1200)으로 계산한다.
 */
export class FilterModule {
  readonly input: GainNode;
  readonly output: GainNode;
  readonly cutoffMod: AudioParam;

  private readonly context: BaseAudioContext;
  private readonly drive: WaveShaperNode;
  private readonly filter: BiquadFilterNode;
  private readonly envelope: AdsrEnvelope;
  private readonly wheelMod: ConstantSourceNode;
  private readonly noteFrequency: number;
  private params: FilterState;
  private baseCutoff: number;
  private wheelCents: number;
  private envelopeActive = false;

  constructor(context: BaseAudioContext, params: FilterState, noteFrequency: number, wheelCents = 0) {
    this.context = context;
    this.params = params;
    this.noteFrequency = noteFrequency;
    this.input = context.createGain();
    this.output = context.createGain();
    this.drive = context.createWaveShaper();
    this.filter = context.createBiquadFilter();
    this.envelope = new AdsrEnvelope(context, this.filter.detune, { floor: 0, decayKind: 'linear' });
    this.cutoffMod = this.filter.detune;
    this.wheelMod = context.createConstantSource();
    this.wheelCents = wheelCents;

    // 첫 값은 즉시 넣는다(B4). 필터의 기본값(350Hz)에서 서서히 열리면 음의 첫머리가 먹먹해진다.
    this.baseCutoff = this.computeBaseCutoff(params);
    this.filter.type = params.type === 'ladder' ? 'lowpass' : params.type;
    this.filter.frequency.value = this.baseCutoff;
    this.filter.Q.value = clamp(params.resonance, 0.1, 24);
    this.drive.oversample = '2x';
    this.drive.curve = makeDriveCurve(driveK(params.drive));

    this.wheelMod.offset.value = wheelCents;
    this.wheelMod.connect(this.filter.detune);
    this.wheelMod.start();

    this.input.connect(this.drive);
    this.drive.connect(this.filter);
    this.filter.connect(this.output);
  }

  /** 노브가 바뀌었을 때. 바뀐 항목만 반영하고, 엔벌로프와 LFO 차선은 건드리지 않는다. */
  setParams(next: FilterState): void {
    const prev = this.params;
    this.params = next;
    const now = this.context.currentTime;

    if (next.type !== prev.type) {
      this.filter.type = next.type === 'ladder' ? 'lowpass' : next.type;
    }
    if (next.cutoff !== prev.cutoff || next.keyTracking !== prev.keyTracking) {
      this.baseCutoff = this.computeBaseCutoff(next);
      this.filter.frequency.setTargetAtTime(this.baseCutoff, now, SMOOTHING);
    }
    if (next.resonance !== prev.resonance) {
      this.filter.Q.setTargetAtTime(clamp(next.resonance, 0.1, 24), now, SMOOTHING);
    }
    if (next.drive !== prev.drive) {
      this.drive.curve = makeDriveCurve(driveK(next.drive));
    }
  }

  /** 필터 엔벌로프를 시작한다. 양이 0이면 아무 일정도 만들지 않는다. */
  triggerEnvelope(envelope: EnvelopeState, when: number): void {
    const amount = this.params.envelopeAmount;
    if (Math.abs(amount) < 0.001) {
      return;
    }
    this.envelopeActive = true;
    const base = this.baseCutoff;
    const peakHz = clamp(base + amount * ENVELOPE_RANGE_HZ, MIN_CUTOFF, MAX_CUTOFF);
    const sustainHz = clamp(base + amount * ENVELOPE_RANGE_HZ * envelope.sustain, MIN_CUTOFF, MAX_CUTOFF);
    this.envelope.trigger(
      {
        attack: envelope.attack,
        decay: envelope.decay,
        peak: centsBetween(base, peakHz),
        sustain: centsBetween(base, sustainHz),
        // 어택은 지금까지와 같이 Hz 기준 직선으로 올라간다(센트로 환산한 곡선).
        attackValue: (progress) => centsBetween(base, base + (peakHz - base) * progress),
      },
      when,
    );
  }

  /** 필터 엔벌로프 릴리즈: 지금 위치에서 기본 컷오프(0센트)까지 내려간다. */
  releaseEnvelope(envelope: EnvelopeState, when: number): void {
    if (!this.envelopeActive) {
      return;
    }
    // 센트 기준 직선 = Hz 기준 지수 곡선(지금까지의 릴리즈 모양과 같다)
    this.envelopeActive = false;
    this.envelope.release({ kind: 'linear', seconds: envelope.release, to: 0 }, when);
  }

  /** The modulation wheel and LFO add to the envelope detune. */
  setWheelCents(cents: number): void {
    if (cents === this.wheelCents) {
      return;
    }
    this.wheelCents = cents;
    this.wheelMod.offset.setTargetAtTime(cents, this.context.currentTime, 0.035);
  }

  connect(destination: AudioNode): void {
    this.output.connect(destination);
  }

  disconnect(): void {
    try {
      this.wheelMod.stop();
    } catch {
      // 이미 정지됨
    }
    this.wheelMod.disconnect();
    this.input.disconnect();
    this.drive.disconnect();
    this.filter.disconnect();
    this.output.disconnect();
  }

  private computeBaseCutoff(params: FilterState): number {
    return clamp(params.cutoff + this.noteFrequency * clamp(params.keyTracking, 0, 1), MIN_CUTOFF, MAX_CUTOFF);
  }
}

/** 드라이브 노브(0~1) 전체 범위가 곡선 세기 k = 0~19에 대응한다. */
const DRIVE_K_MAX = 19;

/** 드라이브 곡선의 세기 k. 0이면 왜곡이 전혀 없다(B6). */
function driveK(drive: number): number {
  return clamp(drive, 0, 1) * DRIVE_K_MAX;
}

const driveCurves = new Map<number, Float32Array<ArrayBuffer>>();

/**
 * 왜곡 곡선 y = (1 + k)·x ÷ (1 + k·|x|).
 * k = 0이면 y = x(직선)이므로 곡선을 쓰지 않고 그대로 통과시킨다(null).
 */
function makeDriveCurve(k: number): Float32Array<ArrayBuffer> | null {
  if (k <= 0) {
    return null;
  }
  const cached = driveCurves.get(k);
  if (cached) {
    return cached;
  }
  const samples = 512;
  const curve = new Float32Array(samples) as Float32Array<ArrayBuffer>;
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  if (driveCurves.size > 256) {
    driveCurves.clear();
  }
  driveCurves.set(k, curve);
  return curve;
}
