import type { NoiseKind } from '../types/synth';
import { clamp } from '../utils/audioMath';

/**
 * 한 번 만들어 모든 음이 함께 쓰는 자원(B11).
 * 노이즈 버퍼와 파형표는 내용이 음마다 달라질 이유가 없으므로 컨텍스트마다 하나씩만 만든다.
 */
interface Shared {
  noise: Partial<Record<NoiseKind, AudioBuffer>>;
  waves: Partial<Record<'pulse' | 'wavetable', PeriodicWave>>;
}

const cache = new WeakMap<BaseAudioContext, Shared>();

function shared(context: BaseAudioContext): Shared {
  let entry = cache.get(context);
  if (!entry) {
    entry = { noise: {}, waves: {} };
    cache.set(context, entry);
  }
  return entry;
}

const NOISE_SECONDS = 2;

export function getNoiseBuffer(context: BaseAudioContext, kind: NoiseKind): AudioBuffer {
  const entry = shared(context);
  const existing = entry.noise[kind];
  if (existing) {
    return existing;
  }

  const buffer = context.createBuffer(1, Math.round(context.sampleRate * NOISE_SECONDS), context.sampleRate);
  const channel = buffer.getChannelData(0);
  let pinkB0 = 0;
  let pinkB1 = 0;
  let pinkB2 = 0;
  for (let i = 0; i < channel.length; i += 1) {
    const white = Math.random() * 2 - 1;
    if (kind === 'pink') {
      pinkB0 = 0.99765 * pinkB0 + white * 0.099046;
      pinkB1 = 0.963 * pinkB1 + white * 0.2965164;
      pinkB2 = 0.57 * pinkB2 + white * 1.0526913;
      channel[i] = clamp((pinkB0 + pinkB1 + pinkB2 + white * 0.1848) * 0.16, -1, 1);
    } else {
      channel[i] = white * 0.45;
    }
  }
  entry.noise[kind] = buffer;
  return buffer;
}

export function getPeriodicWave(context: BaseAudioContext, kind: 'pulse' | 'wavetable'): PeriodicWave {
  const entry = shared(context);
  const existing = entry.waves[kind];
  if (existing) {
    return existing;
  }

  const harmonics = kind === 'pulse' ? 48 : 32;
  const real = new Float32Array(harmonics);
  const imag = new Float32Array(harmonics);
  for (let n = 1; n < harmonics; n += 1) {
    if (kind === 'pulse') {
      imag[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.28);
    } else {
      const tilt = 1 / n;
      imag[n] = tilt * (Math.sin(n * 0.61) * 0.55 + Math.sin(n * 1.17) * 0.25);
      real[n] = tilt * Math.cos(n * 0.37) * 0.18;
    }
  }
  const wave = context.createPeriodicWave(real, imag, { disableNormalization: false });
  entry.waves[kind] = wave;
  return wave;
}
