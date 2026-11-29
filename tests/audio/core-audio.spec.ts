import { expect, test } from '@playwright/test';
import type { SynthEngineState } from '../../src/types/synth';

test.beforeEach(async ({ page }) => {
  await page.goto('tests/audio/harness.html');
});

test('long synth release continues from its sustain level', async ({ page }) => {
  const drop = await page.evaluate(async () => {
    const { Voice } = await import(new URL('../../src/audio/Voice.ts', location.href).href);
    const { createDefaultEngineState } = await import(new URL('../../src/store/defaults.ts', location.href).href);
    const rate = 48000;
    const context = new OfflineAudioContext(2, 2 * rate, rate);
    const state: SynthEngineState = createDefaultEngineState();
    state.oscA = { waveform: 'sine', octave: 0, semitone: 0, fine: 0, level: 1 };
    state.vectorMixer = { x: 0, y: 0 };
    state.filter = { ...state.filter, drive: 0, envelopeAmount: 0, cutoff: 18000 };
    state.ampEnv = { attack: 0.01, decay: 0.1, sustain: 0.8, release: 3 };
    const voice = new Voice(context, 69, 1, state, () => {});
    voice.connect(context.destination);
    voice.start();
    void context.suspend(1).then(() => {
      voice.noteOff();
      return context.resume();
    });
    const samples = (await context.startRendering()).getChannelData(0);
    const rms = (start: number, end: number) => {
      const slice = samples.subarray(start * rate, end * rate);
      return Math.sqrt(slice.reduce((sum, value) => sum + value ** 2, 0) / slice.length);
    };
    return 20 * Math.log10(rms(1.09, 1.11) / rms(0.98, 1));
  });

  expect(drop).toBeGreaterThan(-4);
  expect(drop).toBeLessThan(-1.5);
});

test('a sample released mid-attack fades from its current level', async ({ page }) => {
  const levels = await page.evaluate(async () => {
    const { SamplerVoice } = await import(new URL('../../src/audio/SamplerVoice.ts', location.href).href);
    const { createDefaultSampleLayerState } = await import(new URL('../../src/store/defaults.ts', location.href).href);
    const rate = 48000;
    const context = new OfflineAudioContext(2, rate, rate);
    const waveform = context.createBuffer(1, rate, rate);
    waveform.getChannelData(0).fill(0.5);
    const voice = new SamplerVoice({
      context,
      note: 69,
      velocity: 1,
      zone: { id: 'test', rootNote: 69, lowNote: 0, highNote: 127, url: '' },
      buffer: waveform,
      sampleLayer: { ...createDefaultSampleLayerState(), attack: 0.3, release: 0.5 },
      pitchBend: 0,
      modWheel: 0,
      onEnded: () => {},
    });
    voice.connect(context.destination);
    voice.start();
    void context.suspend(0.15).then(() => {
      voice.noteOff();
      return context.resume();
    });
    const samples = (await context.startRendering()).getChannelData(0);
    return {
      before: samples[Math.round(0.148 * rate)],
      after: samples[Math.round(0.158 * rate)],
      tail: samples[Math.round(0.3 * rate)],
    };
  });

  expect(levels.before).toBeGreaterThan(0.1);
  expect(levels.after / levels.before).toBeGreaterThan(0.8);
  expect(levels.tail / levels.before).toBeLessThan(0.6);
});

test('oscillator starts at the requested pitch and uses linear level', async ({ page }) => {
  const { frequency, gainRatio, oddHarmonics } = await page.evaluate(async () => {
    const { Voice } = await import(new URL('../../src/audio/Voice.ts', location.href).href);
    const { createDefaultEngineState } = await import(new URL('../../src/store/defaults.ts', location.href).href);
    const rate = 48000;
    const render = async (level: number) => {
      const context = new OfflineAudioContext(2, rate / 2, rate);
      const state: SynthEngineState = createDefaultEngineState();
      state.oscA = { waveform: 'sine', octave: 0, semitone: 0, fine: 0, level };
      state.vectorMixer = { x: 0, y: 0 };
      state.filter = { type: 'ladder', cutoff: 18000, resonance: 0.7, keyTracking: 0, envelopeAmount: 0, drive: 0 };
      state.ampEnv = { attack: 0.001, decay: 0.001, sustain: 1, release: 2 };
      const voice = new Voice(context, 36, 1, state, () => {});
      voice.connect(context.destination);
      voice.start();
      return (await context.startRendering()).getChannelData(0);
    };
    const full = await render(1);
    const half = await render(0.5);
    const crossings: number[] = [];
    for (let index = 200; index < 2600; index += 1) {
      if (full[index - 1] <= 0 && full[index] > 0) {
        crossings.push(index);
      }
    }
    const rms = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length);
    const frequency = rate * (crossings.length - 1) / (crossings.at(-1)! - crossings[0]);
    const periodFrames = rate / frequency;
    const harmonics = [1, 3, 5].map((harmonic) => {
      let real = 0;
      let imaginary = 0;
      const length = Math.round(periodFrames * 20);
      for (let index = 0; index < length; index += 1) {
        const phase = index * Math.PI * 2 * harmonic / periodFrames;
        real += full[index + 4800] * Math.cos(phase);
        imaginary += full[index + 4800] * Math.sin(phase);
      }
      return Math.hypot(real, imaginary);
    });
    return { frequency, gainRatio: rms(half) / rms(full), oddHarmonics: (harmonics[1] + harmonics[2]) / harmonics[0] };
  });

  expect(frequency).toBeCloseTo(65.4, 0);
  expect(gainRatio).toBeCloseTo(0.5, 2);
  expect(oddHarmonics).toBeLessThan(0.02);
});

test('a fast native LFO combines with filter envelope and unrelated updates', async ({ page }) => {
  const { difference, modulationRatio } = await page.evaluate(async () => {
    const { Voice } = await import(new URL('../../src/audio/Voice.ts', location.href).href);
    const { createDefaultEngineState } = await import(new URL('../../src/store/defaults.ts', location.href).href);
    const rate = 48000;
    const render = async (update: boolean) => {
      const context = new OfflineAudioContext(2, rate, rate);
      const state: SynthEngineState = createDefaultEngineState();
      state.oscA = { waveform: 'sine', octave: 0, semitone: 0, fine: 0, level: 0.5 };
      state.vectorMixer = { x: 0, y: 0 };
      state.filter = { type: 'lowpass', cutoff: 100, resonance: 0.7, keyTracking: 0, envelopeAmount: 0.8, drive: 0 };
      state.filterEnv = { attack: 0.01, decay: 0.01, sustain: 1, release: 2 };
      state.ampEnv = { attack: 0.001, decay: 0.001, sustain: 1, release: 2 };
      state.lfo1 = { waveform: 'sine', rate: 30, depth: 0.75, target: 'ampLevel', sync: 'free', syncValue: '1/4' };
      const voice = new Voice(context, 69, 1, state, () => {});
      voice.connect(context.destination);
      voice.start();
      if (update) {
        void context.suspend(0.3).then(() => {
          voice.updateState({ ...state, masterVolume: 0.1, filter: { ...state.filter } });
          return context.resume();
        });
      }
      return (await context.startRendering()).getChannelData(0);
    };
    const original = await render(false);
    const updated = await render(true);
    const powerAt = (when: number) => original.subarray(Math.round((when - 0.002) * rate), Math.round((when + 0.002) * rate))
      .reduce((sum, value) => sum + value ** 2, 0);
    return {
      difference: Math.max(...original.subarray(16000, 22000).map((value, index) => Math.abs(value - updated[index + 16000]))),
      modulationRatio: powerAt(0.40833) / powerAt(0.425),
    };
  });

  expect(difference).toBeLessThan(0.001);
  expect(modulationRatio).toBeGreaterThan(5);
});

test('output stays below full scale when a loud chord hits the limiter', async ({ page }) => {
  const peak = await page.evaluate(async () => {
    const { AudioEngine } = await import(new URL('../../src/audio/AudioEngine.ts', location.href).href);
    const { createDefaultEngineState } = await import(new URL('../../src/store/defaults.ts', location.href).href);
    const rate = 48000;
    const context = new OfflineAudioContext(2, rate, rate);
    const state: SynthEngineState = createDefaultEngineState();
    state.oscA = { waveform: 'square', octave: 0, semitone: 0, fine: 0, level: 1 };
    state.vectorMixer = { x: 0, y: 0 };
    state.filter = { ...state.filter, cutoff: 18000, drive: 1, envelopeAmount: 0 };
    state.ampEnv = { attack: 0.001, decay: 0.001, sustain: 1, release: 2 };
    state.masterVolume = 1;
    state.effects = [];
    const engine = new AudioEngine(state, { context });
    await Promise.all([36, 40, 43, 47, 48, 52, 55, 59].map((note) => engine.noteOn(note)));
    const buffer = await context.startRendering();
    return buffer.getChannelData(0).reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
  });

  expect(peak).toBeGreaterThan(0.25);
  expect(peak).toBeLessThanOrEqual(0.971);
});

test('released notes cannot start after a deferred resume or sample download', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { AudioEngine } = await import(new URL('../../src/audio/AudioEngine.ts', location.href).href);
    const { SampleBankManager } = await import(new URL('../../src/audio/SampleBankManager.ts', location.href).href);
    const { createDefaultEngineState } = await import(new URL('../../src/store/defaults.ts', location.href).href);
    const rate = 48000;
    const context = new OfflineAudioContext(2, rate, rate);
    const synth = new AudioEngine(createDefaultEngineState(), { context });
    let resumed: () => void = () => {};
    synth.resume = () => new Promise<void>((resolve) => { resumed = resolve; });
    const pending = synth.noteOn(69);
    synth.noteOff(69);
    resumed();
    await pending;

    const otherContext = new OfflineAudioContext(2, rate, rate);
    const state: SynthEngineState = createDefaultEngineState();
    state.engineMode = 'sample';
    state.sampleLayer = { ...state.sampleLayer, enabled: true, bankId: 'test', presetId: 'test', preload: false };
    const sample = new AudioEngine(state, { context: otherContext });
    const zone = { id: 'test', rootNote: 69, lowNote: 0, highNote: 127, url: 'generated://test' };
    const preset = { id: 'test', name: 'Test', category: 'Piano', zones: [zone] };
    SampleBankManager.prototype.loadBank = async () => ({ id: 'test', presets: [preset] });
    SampleBankManager.prototype.getPreset = () => preset;

    let bufferStarted: () => void = () => {};
    let finishBuffer: (buffer: AudioBuffer) => void = () => {};
    const downloading = new Promise<void>((resolve) => { bufferStarted = resolve; });
    SampleBankManager.prototype.getBufferForZone = () => {
      bufferStarted();
      return new Promise<AudioBuffer>((resolve) => { finishBuffer = resolve; });
    };
    const samplePending = sample.noteOn(69);
    await downloading;
    sample.noteOff(69);
    const buffer = otherContext.createBuffer(1, rate, rate);
    buffer.getChannelData(0).fill(0.5);
    finishBuffer(buffer);
    await samplePending;
    return {
      active: synth.getAnalyserData().activeVoices + sample.getAnalyserData().activeVoices,
      peak: (await otherContext.startRendering()).getChannelData(0).reduce((max, value) => Math.max(max, Math.abs(value)), 0),
    };
  });

  expect(result).toEqual({ active: 0, peak: 0 });
});
