import { clamp } from '../utils/audioMath';

export interface VectorLevels {
  a: number;
  b: number;
  c: number;
  d: number;
}

const POSITION_SMOOTHING = 0.015;
const POSITION_CURVE = new Float32Array([0, 1]);

interface ModulatedAxis {
  source: ConstantSourceNode;
  one: ConstantSourceNode;
  negative: GainNode;
  direct: WaveShaperNode;
  inverse: GainNode;
}

/**
 * 네 소스를 패드 위치(x, y)에 따라 섞는다. 모서리: A(왼쪽 위) B(오른쪽 위) SUB(왼쪽 아래) NOISE(오른쪽 아래).
 * 이 믹서는 "위치에 따른 비율"만 정한다. 소스 각각의 레벨은 소스 쪽에서 한 번만 적용한다(B5).
 */
export class VectorMixer {
  readonly inputA: GainNode;
  readonly inputB: GainNode;
  readonly inputC: GainNode;
  readonly inputD: GainNode;
  readonly output: GainNode;

  private readonly context: BaseAudioContext;
  private x: number;
  private y: number;
  private modulation: { x: ModulatedAxis; y: ModulatedAxis; weights: GainNode[] } | null = null;

  constructor(context: BaseAudioContext, x: number, y: number) {
    this.context = context;
    this.x = clamp(x, 0, 1);
    this.y = clamp(y, 0, 1);
    this.inputA = context.createGain();
    this.inputB = context.createGain();
    this.inputC = context.createGain();
    this.inputD = context.createGain();
    this.output = context.createGain();

    // 첫 값은 즉시 넣는다(B4). GainNode의 기본값은 1이라, 서서히 따라가게 하면 처음 몇 ms 동안 네 소스가 모두 최대로 샌다.
    const weights = VectorMixer.calculateWeights(this.x, this.y);
    this.inputA.gain.value = weights.a;
    this.inputB.gain.value = weights.b;
    this.inputC.gain.value = weights.c;
    this.inputD.gain.value = weights.d;

    this.inputA.connect(this.output);
    this.inputB.connect(this.output);
    this.inputC.connect(this.output);
    this.inputD.connect(this.output);
  }

  setPosition(x: number, y: number): void {
    const nextX = clamp(x, 0, 1);
    const nextY = clamp(y, 0, 1);
    if (nextX === this.x && nextY === this.y) {
      return;
    }
    this.x = nextX;
    this.y = nextY;
    const now = this.context.currentTime;
    if (this.modulation) {
      this.modulation.x.source.offset.setTargetAtTime(2 * nextX - 1, now, POSITION_SMOOTHING);
      this.modulation.y.source.offset.setTargetAtTime(2 * nextY - 1, now, POSITION_SMOOTHING);
      return;
    }
    const weights = VectorMixer.calculateWeights(nextX, nextY);
    this.inputA.gain.setTargetAtTime(weights.a, now, POSITION_SMOOTHING);
    this.inputB.gain.setTargetAtTime(weights.b, now, POSITION_SMOOTHING);
    this.inputC.gain.setTargetAtTime(weights.c, now, POSITION_SMOOTHING);
    this.inputD.gain.setTargetAtTime(weights.d, now, POSITION_SMOOTHING);
  }

  modulationInput(axis: 'x' | 'y'): AudioParam {
    if (!this.modulation) {
      const x = this.createAxis(this.x);
      const y = this.createAxis(this.y);
      // Multiply the two axis signals to get each of the four bilinear weights.
      const weights = [
        this.modulateWeight(x.inverse, y.inverse, this.inputA.gain),
        this.modulateWeight(x.direct, y.inverse, this.inputB.gain),
        this.modulateWeight(x.inverse, y.direct, this.inputC.gain),
        this.modulateWeight(x.direct, y.direct, this.inputD.gain),
      ];
      this.modulation = { x, y, weights };
    }
    return this.modulation[axis].source.offset;
  }

  private createAxis(position: number): ModulatedAxis {
    const source = this.context.createConstantSource();
    source.offset.value = position * 2 - 1;
    const direct = this.context.createWaveShaper();
    direct.curve = POSITION_CURVE;
    const negative = this.context.createGain();
    negative.gain.value = -1;
    direct.connect(negative);
    const inverse = this.context.createGain();
    const one = this.context.createConstantSource();
    one.offset.value = 1;
    one.connect(inverse);
    negative.connect(inverse);
    one.start();
    source.connect(direct);
    source.start();
    return { source, one, negative, direct, inverse };
  }

  private modulateWeight(x: AudioNode, y: AudioNode, param: AudioParam): GainNode {
    const weight = this.context.createGain();
    weight.gain.value = 0;
    x.connect(weight);
    y.connect(weight.gain);
    param.cancelScheduledValues(this.context.currentTime);
    param.setValueAtTime(0, this.context.currentTime);
    weight.connect(param);
    return weight;
  }

  connect(destination: AudioNode): void {
    this.output.connect(destination);
  }

  disconnect(): void {
    if (this.modulation) {
      for (const axis of [this.modulation.x, this.modulation.y]) {
        axis.source.stop();
        axis.one.stop();
        axis.source.disconnect();
        axis.one.disconnect();
        axis.direct.disconnect();
        axis.negative.disconnect();
        axis.inverse.disconnect();
      }
      this.modulation.weights.forEach((weight) => weight.disconnect());
    }
    this.output.disconnect();
    this.inputA.disconnect();
    this.inputB.disconnect();
    this.inputC.disconnect();
    this.inputD.disconnect();
  }

  static calculateWeights(x: number, y: number): VectorLevels {
    const safeX = clamp(x, 0, 1);
    const safeY = clamp(y, 0, 1);
    return {
      a: (1 - safeX) * (1 - safeY),
      b: safeX * (1 - safeY),
      c: (1 - safeX) * safeY,
      d: safeX * safeY,
    };
  }
}
