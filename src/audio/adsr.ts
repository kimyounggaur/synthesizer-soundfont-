/**
 * 엔벌로프(ADSR) 일정과 그 계산.
 *
 * 릴리즈가 급히 꺼지던 문제(B1)의 원인은 "지금 값이 얼마인지"를 브라우저에게 맡긴 데 있었다.
 * 여기서는 어택·디케이 일정을 직접 기억해 두고, 어느 시각의 값이든 식으로 계산한다.
 * 릴리즈를 시작할 때 그 계산값을 기준점으로 고정하므로 브라우저와 관계없이 같은 곡선을 얻는다.
 */

export type RampKind = 'linear' | 'exponential';

export interface AdsrPlan {
  startTime: number;
  attackEnd: number;
  decayEnd: number;
  /** 시작 값 */
  floor: number;
  peak: number;
  sustain: number;
  decayKind: RampKind;
  /** 어택 구간의 값(진행률 0~1 → 값). 없으면 floor에서 peak까지 직선 */
  attackValue?: (progress: number) => number;
}

/** 일정상 time 시각의 값 */
export function adsrValueAt(plan: AdsrPlan, time: number): number {
  if (time <= plan.startTime) {
    return plan.floor;
  }
  if (time < plan.attackEnd) {
    const progress = (time - plan.startTime) / (plan.attackEnd - plan.startTime);
    return plan.attackValue ? plan.attackValue(progress) : plan.floor + (plan.peak - plan.floor) * progress;
  }
  if (time < plan.decayEnd) {
    const progress = (time - plan.attackEnd) / (plan.decayEnd - plan.attackEnd);
    return plan.decayKind === 'exponential' ? plan.peak * (plan.sustain / plan.peak) ** progress : plan.peak + (plan.sustain - plan.peak) * progress;
  }
  return plan.sustain;
}

const MIN_SEGMENT = 0.001;
const CURVE_POINTS = 65;
const TARGET_TAIL_SECONDS = 0.05;

export interface AdsrTrigger {
  attack: number;
  decay: number;
  peak: number;
  sustain: number;
  attackValue?: (progress: number) => number;
}

export type ReleaseShape =
  | { kind: 'linear' | 'exponential'; seconds: number; to: number }
  /** 목표값에 점점 다가가는 곡선(setTargetAtTime). seconds가 지나면 남은 값을 짧게 0으로 내린다 */
  | { kind: 'target'; seconds: number; to: number; timeConstant: number };

export class AdsrEnvelope {
  private plan: AdsrPlan | null = null;
  private releasedValueAt: ((time: number) => number) | null = null;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly param: AudioParam,
    private readonly options: { floor: number; decayKind: RampKind },
  ) {
    param.value = options.floor;
  }

  trigger(shape: AdsrTrigger, when = this.context.currentTime): void {
    const attackEnd = when + Math.max(MIN_SEGMENT, shape.attack);
    const decayEnd = attackEnd + Math.max(MIN_SEGMENT, shape.decay);
    const plan: AdsrPlan = {
      startTime: when,
      attackEnd,
      decayEnd,
      floor: this.options.floor,
      peak: shape.peak,
      sustain: shape.sustain,
      decayKind: this.options.decayKind,
      attackValue: shape.attackValue,
    };
    this.plan = plan;
    this.releasedValueAt = null;

    const p = this.param;
    p.cancelScheduledValues(when);
    p.setValueAtTime(plan.floor, when);
    if (plan.attackValue) {
      this.scheduleCurve(plan, when, attackEnd);
    } else {
      p.linearRampToValueAtTime(plan.peak, attackEnd);
    }
    if (plan.decayKind === 'exponential') {
      p.exponentialRampToValueAtTime(plan.sustain, decayEnd);
    } else {
      p.linearRampToValueAtTime(plan.sustain, decayEnd);
    }
  }

  /**
   * 릴리즈. when 시각의 값을 계산해 기준점으로 고정한 다음 거기서부터 내려간다.
   * when이 지금보다 뒤면(짧은 음의 예약 릴리즈) 지금~when 구간도 계산값으로 다시 그려 둔다.
   * @returns 릴리즈가 끝나는 시각
   */
  release(shape: ReleaseShape, when = this.context.currentTime): number {
    const p = this.param;
    const now = this.context.currentTime;
    const releaseAt = Math.max(when, now);
    const startValue = this.valueAt(releaseAt);
    const heldValueAt = (time: number) => this.plan ? adsrValueAt(this.plan, time) : startValue;

    // 진행 중이거나 앞으로 예정된 변화를 모두 지운다. 지우면 값이 예전 값으로 돌아가므로 바로 아래에서 다시 정해 준다.
    p.cancelScheduledValues(now);
    const anchor = releaseAt;
    if (this.plan && releaseAt - now > MIN_SEGMENT) {
      this.scheduleCurve(this.plan, now, releaseAt);
    }
    p.setValueAtTime(startValue, anchor);

    const seconds = Math.max(MIN_SEGMENT, shape.seconds);
    const end = anchor + seconds;
    if (shape.kind === 'target') {
      p.setTargetAtTime(shape.to, anchor, shape.timeConstant);
      // 이 곡선은 목표값에 끝내 닿지 않는다. 남은 값을 짧게 내려, 재생을 멈출 때 '틱' 소리가 나지 않게 한다.
      const remaining = shape.to + (startValue - shape.to) * Math.exp(-seconds / shape.timeConstant);
      p.setValueAtTime(remaining, end);
      p.linearRampToValueAtTime(shape.to, end + TARGET_TAIL_SECONDS);
      this.releasedValueAt = (time) => {
        if (time < anchor) {
          return heldValueAt(time);
        }
        if (time <= end) {
          return shape.to + (startValue - shape.to) * Math.exp(-Math.max(0, time - anchor) / shape.timeConstant);
        }
        const tailProgress = Math.min(1, (time - end) / TARGET_TAIL_SECONDS);
        return remaining + (shape.to - remaining) * tailProgress;
      };
      return end + TARGET_TAIL_SECONDS;
    }
    if (shape.kind === 'exponential') {
      p.exponentialRampToValueAtTime(shape.to, end);
    } else {
      p.linearRampToValueAtTime(shape.to, end);
    }
    this.releasedValueAt = (time) => {
      if (time < anchor) {
        return heldValueAt(time);
      }
      const progress = Math.min(1, (time - anchor) / seconds);
      return shape.kind === 'exponential'
        ? startValue * (shape.to / startValue) ** progress
        : startValue + (shape.to - startValue) * progress;
    };
    return end;
  }

  /** 즉시 끄기(PANIC, 같은 음 다시 누름): 지금 값에서 짧게 내린다. */
  cut(to: number, timeConstant: number): void {
    const now = this.context.currentTime;
    const startValue = this.valueAt(now);
    this.param.cancelScheduledValues(now);
    this.param.setValueAtTime(startValue, now);
    this.param.setTargetAtTime(to, now, timeConstant);
    this.plan = null;
    this.releasedValueAt = null;
  }

  private valueAt(time: number): number {
    if (this.releasedValueAt) {
      return this.releasedValueAt(time);
    }
    return this.plan ? adsrValueAt(this.plan, time) : this.param.value;
  }

  private scheduleCurve(plan: AdsrPlan, from: number, to: number): void {
    this.param.setValueAtTime(adsrValueAt(plan, from), from);
    for (let i = 1; i < CURVE_POINTS; i += 1) {
      const time = from + ((to - from) * i) / (CURVE_POINTS - 1);
      this.param.linearRampToValueAtTime(adsrValueAt(plan, time), time);
    }
  }
}
