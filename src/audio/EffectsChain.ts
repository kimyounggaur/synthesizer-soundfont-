import type { EffectState, EffectType } from '../types/synth';
import { clamp } from '../utils/audioMath';
import { effectEngineFallbackParams, effectParamSpecs, isSerialEffect } from './effectSpecs';

const parameterSmoothing = 0.02;

type EffectReader = (name: string) => number;
type SetAudioParameter = (parameter: AudioParam, value: number) => void;

interface Processor {
  input: AudioNode;
  output: AudioNode;
  nodes: AudioNode[];
  oscillators?: OscillatorNode[];
  update(read: EffectReader, set: SetAudioParameter, amount: number): void;
}

class EffectUnit {
  readonly input: GainNode;
  readonly output: GainNode;

  private readonly processor: Processor;
  private readonly dry: GainNode | null;
  private readonly wet: GainNode | null;
  private readonly lastValues = new Map<AudioParam, number>();

  constructor(private readonly context: BaseAudioContext, readonly type: EffectType, effect: EffectState) {
    this.input = context.createGain();
    this.output = context.createGain();
    this.processor = createProcessor(context, type);
    this.input.connect(this.processor.input);

    if (isSerialEffect(type)) {
      this.dry = null;
      this.wet = null;
      this.processor.output.connect(this.output);
    } else {
      this.dry = context.createGain();
      this.wet = context.createGain();
      this.input.connect(this.dry);
      this.dry.connect(this.output);
      this.processor.output.connect(this.wet);
      this.wet.connect(this.output);
    }

    this.update(effect, true);
    this.processor.oscillators?.forEach((oscillator) => oscillator.start());
  }

  update(effect: EffectState, initial = false): void {
    const set: SetAudioParameter = (parameter, value) => {
      if (this.lastValues.get(parameter) === value) return;
      this.lastValues.set(parameter, value);
      if (initial) {
        parameter.value = value;
      } else {
        parameter.setTargetAtTime(value, this.context.currentTime, parameterSmoothing);
      }
    };

    const defaults = effectEngineFallbackParams[this.type];
    const read: EffectReader = (name) => {
      const supplied = effect.params[name];
      const range = effectParamSpecs[name];
      return clamp(Number.isFinite(supplied) ? supplied : defaults[name], range.min, range.max);
    };
    const amount = clamp(effect.wet, 0, 1);
    if (this.wet && this.dry) {
      set(this.wet.gain, amount);
      set(this.dry.gain, 1 - amount);
    }
    this.processor.update(read, set, amount);
  }

  dispose(): void {
    this.processor.oscillators?.forEach((oscillator) => oscillator.stop());
    this.input.disconnect();
    this.output.disconnect();
    this.dry?.disconnect();
    this.wet?.disconnect();
    this.processor.nodes.forEach((node) => node.disconnect());
  }
}

function modulate(context: BaseAudioContext, parameters: AudioParam[]) {
  const oscillator = context.createOscillator();
  const depth = context.createGain();
  oscillator.connect(depth);
  parameters.forEach((parameter) => depth.connect(parameter));
  return { oscillator, depth };
}

function createDelay(context: BaseAudioContext, type: EffectType): Processor {
  const delay = context.createDelay(2);
  const feedback = context.createGain();
  delay.connect(feedback);
  feedback.connect(delay);
  const modulation = type === 'delay' ? null : modulate(context, [delay.delayTime]);
  const nodes = [delay, feedback];
  return {
    input: delay,
    output: delay,
    nodes: modulation ? [...nodes, modulation.oscillator, modulation.depth] : nodes,
    oscillators: modulation ? [modulation.oscillator] : undefined,
    update(read, set) {
      const time = read('time');
      set(delay.delayTime, time);
      set(feedback.gain, read('feedback'));
      if (modulation) {
        const maxDepth = Math.min(time * 0.6, type === 'chorus' ? 0.014 : 0.01);
        set(modulation.oscillator.frequency, read('rate'));
        set(modulation.depth.gain, read('depth') * maxDepth);
      }
    },
  };
}

function createShaper(context: BaseAudioContext, type: EffectType): Processor {
  const shaper = context.createWaveShaper();
  shaper.oversample = type === 'bitcrusher' ? 'none' : '2x';
  let previousDrive = Number.NaN;
  let previousAmount = Number.NaN;
  return {
    input: shaper,
    output: shaper,
    nodes: [shaper],
    update(read, _set, amount) {
      const drive = read('drive');
      const shapeAmount = type === 'bitcrusher' ? 1 : amount;
      if (drive === previousDrive && shapeAmount === previousAmount) return;
      previousDrive = drive;
      previousAmount = shapeAmount;

      const curve = new Float32Array(1025);
      const strength = drive * 40;
      const steps = strength + 1;
      for (let index = 0; index < curve.length; index += 1) {
        const input = index * 2 / (curve.length - 1) - 1;
        const shaped = type === 'bitcrusher'
          ? Math.round(input * steps) / steps
          : ((1 + strength) * input) / (1 + strength * Math.abs(input));
        curve[index] = input + (shaped - input) * shapeAmount;
      }
      shaper.curve = curve;
    },
  };
}

function createReverb(context: BaseAudioContext): Processor {
  const convolver = context.createConvolver();
  let previousDecay = Number.NaN;
  return {
    input: convolver,
    output: convolver,
    nodes: [convolver],
    update(read) {
      const decay = read('decay');
      if (decay === previousDecay) return;
      previousDecay = decay;

      const length = Math.floor(context.sampleRate * decay);
      const impulse = context.createBuffer(2, length, context.sampleRate);
      for (let channel = 0; channel < impulse.numberOfChannels; channel += 1) {
        const samples = impulse.getChannelData(channel);
        for (let index = 0; index < length; index += 1) {
          samples[index] = (Math.random() * 2 - 1) * (1 - index / length) ** 2;
        }
      }
      convolver.buffer = impulse;
    },
  };
}

function createPhaser(context: BaseAudioContext): Processor {
  const filters = Array.from({ length: 4 }, () => {
    const filter = context.createBiquadFilter();
    filter.type = 'allpass';
    return filter;
  });
  for (let index = 1; index < filters.length; index += 1) {
    filters[index - 1].connect(filters[index]);
  }
  const { oscillator, depth } = modulate(context, filters.map((filter) => filter.detune));
  return {
    input: filters[0],
    output: filters[filters.length - 1],
    nodes: [...filters, oscillator, depth],
    oscillators: [oscillator],
    update(read, set) {
      const frequency = read('frequency');
      const q = read('q');
      filters.forEach((filter, index) => {
        set(filter.frequency, frequency * (0.7 + index * 0.2));
        set(filter.Q, q);
      });
      set(oscillator.frequency, read('rate'));
      set(depth.gain, read('depth') * 1800);
    },
  };
}

function createEq(context: BaseAudioContext): Processor {
  const filter = context.createBiquadFilter();
  filter.type = 'peaking';
  return {
    input: filter,
    output: filter,
    nodes: [filter],
    update(read, set, amount) {
      set(filter.frequency, read('frequency'));
      set(filter.Q, read('q'));
      set(filter.gain, read('gain') * amount);
    },
  };
}

function createCompressor(context: BaseAudioContext): Processor {
  const compressor = context.createDynamicsCompressor();
  return {
    input: compressor,
    output: compressor,
    nodes: [compressor],
    update(read, set, amount) {
      set(compressor.threshold, read('threshold'));
      set(compressor.ratio, 1 + (read('ratio') - 1) * amount);
    },
  };
}

function createAutoPan(context: BaseAudioContext): Processor {
  const panner = context.createStereoPanner();
  const { oscillator, depth } = modulate(context, [panner.pan]);
  return {
    input: panner,
    output: panner,
    nodes: [panner, oscillator, depth],
    oscillators: [oscillator],
    update(read, set) {
      set(oscillator.frequency, read('rate'));
      set(depth.gain, read('depth'));
    },
  };
}

function createProcessor(context: BaseAudioContext, type: EffectType): Processor {
  switch (type) {
    case 'distortion':
    case 'bitcrusher':
      return createShaper(context, type);
    case 'reverb':
      return createReverb(context);
    case 'phaser':
      return createPhaser(context);
    case 'eq':
      return createEq(context);
    case 'compressor':
      return createCompressor(context);
    case 'autoPan':
      return createAutoPan(context);
    default:
      return createDelay(context, type);
  }
}

export class EffectsChain {
  readonly input: GainNode;
  readonly output: GainNode;

  private effects: EffectState[] | null = null;
  private readonly units = new Map<string, EffectUnit>();
  private order: EffectUnit[] | null = null;

  constructor(private readonly context: BaseAudioContext, effects: EffectState[] = []) {
    this.input = context.createGain();
    this.output = context.createGain();
    this.update(effects);
  }

  update(effects: EffectState[]): void {
    if (effects === this.effects) return;
    const previous = this.effects;
    this.effects = effects;

    const active = new Set<string>();
    const nextOrder: EffectUnit[] = [];
    for (const effect of effects) {
      if (!effect.enabled || active.has(effect.id)) continue;
      active.add(effect.id);

      let unit = this.units.get(effect.id);
      if (unit?.type === effect.type) {
        if (previous?.find((item) => item.id === effect.id) !== effect) unit.update(effect);
      } else {
        unit?.dispose();
        unit = new EffectUnit(this.context, effect.type, effect);
        this.units.set(effect.id, unit);
      }
      nextOrder.push(unit);
    }

    for (const [id, unit] of this.units) {
      if (!active.has(id)) {
        unit.dispose();
        this.units.delete(id);
      }
    }

    // Keep the internal state of existing delay and reverb nodes across edits.
    if (nextOrder.length !== this.order?.length || nextOrder.some((unit, index) => unit !== this.order?.[index])) {
      this.rewire(nextOrder);
    }
  }

  connect(destination: AudioNode): void {
    this.output.connect(destination);
  }

  disconnect(): void {
    this.input.disconnect();
    this.output.disconnect();
    this.units.forEach((unit) => unit.dispose());
    this.units.clear();
    this.order = null;
    this.effects = null;
  }

  private rewire(order: EffectUnit[]): void {
    this.input.disconnect();
    this.order?.forEach((unit) => unit.output.disconnect());

    let cursor: AudioNode = this.input;
    for (const unit of order) {
      cursor.connect(unit.input);
      cursor = unit.output;
    }
    cursor.connect(this.output);
    this.order = order;
  }
}
