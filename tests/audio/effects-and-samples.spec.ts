import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('tests/audio/harness.html');
});

test('preserves a delay tail and reverb instance when effect settings are edited', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const moduleUrl = '../../src/audio/EffectsChain.ts';
    const { EffectsChain } = await import(moduleUrl) as typeof import('../../src/audio/EffectsChain');
    const context = new OfflineAudioContext(1, 24000, 48000);
    const createConvolver = context.createConvolver.bind(context);
    let convolverCount = 0;
    context.createConvolver = () => {
      convolverCount += 1;
      return createConvolver();
    };

    const delay = { id: 'delay', type: 'delay' as const, enabled: true, wet: 1, params: { time: 0.1, feedback: 0.5 } };
    const reverb = { id: 'reverb', type: 'reverb' as const, enabled: true, wet: 0, params: { decay: 0.5 } };
    const chain = new EffectsChain(context, [delay, reverb]);
    chain.connect(context.destination);
    const impulse = context.createBuffer(1, 1, context.sampleRate);
    impulse.getChannelData(0)[0] = 1;
    const source = context.createBufferSource();
    source.buffer = impulse;
    source.connect(chain.input);
    source.start(0.01);

    const suspended = context.suspend(0.15);
    const render = context.startRendering();
    await suspended;
    chain.update([{ ...delay, wet: 0.75 }, { ...reverb }]);
    await context.resume();
    const samples = (await render).getChannelData(0);
    const peak = (start: number, end: number) => Math.max(...samples.slice(start * context.sampleRate, end * context.sampleRate).map(Math.abs));
    return { convolverCount, first: peak(0.1, 0.12), second: peak(0.2, 0.22), third: peak(0.3, 0.32) };
  });

  expect(result.convolverCount).toBe(1);
  expect(result.first).toBeGreaterThan(0.98);
  expect(result.second).toBeGreaterThan(0.35);
  expect(result.third).toBeGreaterThan(0.16);
});

test('modulates chorus, flanger and phaser and stops removed effect oscillators', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const moduleUrl = '../../src/audio/EffectsChain.ts';
    const { EffectsChain } = await import(moduleUrl) as typeof import('../../src/audio/EffectsChain');
    async function render(type: 'chorus' | 'flanger' | 'phaser', depth: number) {
      const context = new OfflineAudioContext(1, 96000, 48000);
      const chain = new EffectsChain(context, [{ id: 'fx', type, enabled: true, wet: 0.5, params: { rate: 1.2, depth } }]);
      const source = context.createOscillator();
      source.frequency.value = 430;
      source.connect(chain.input);
      chain.connect(context.destination);
      source.start();
      return (await context.startRendering()).getChannelData(0);
    }
    const differences = await Promise.all((['chorus', 'flanger', 'phaser'] as const).map(async (type) => {
      const [still, moving] = await Promise.all([render(type, 0), render(type, 0.7)]);
      let difference = 0;
      for (let index = 4800; index < still.length; index += 1) {
        difference += (still[index] - moving[index]) ** 2;
      }
      return Math.sqrt(difference / (still.length - 4800));
    }));

    const context = new OfflineAudioContext(1, 4800, 48000);
    const createOscillator = context.createOscillator.bind(context);
    let created = 0;
    let stopped = 0;
    context.createOscillator = () => {
      created += 1;
      const oscillator = createOscillator();
      const stop = oscillator.stop.bind(oscillator);
      oscillator.stop = (when) => { stopped += 1; stop(when); };
      return oscillator;
    };
    const autoPan = { id: 'replaceable', type: 'autoPan' as const, enabled: true, wet: 0.5, params: { rate: 1, depth: 0.7 } };
    const chain = new EffectsChain(context, [autoPan]);
    chain.update([{ ...autoPan, wet: 0.7 }]);
    chain.update([{ ...autoPan, type: 'flanger', params: {} }]);
    chain.update([]);
    return { differences, created, stopped };
  });

  for (const difference of result.differences) expect(difference).toBeGreaterThan(0.03);
  expect(result.created).toBe(2);
  expect(result.stopped).toBe(2);
});

test('routes partial compression through the insert without an undelayed dry copy', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const moduleUrl = '../../src/audio/EffectsChain.ts';
    const { EffectsChain } = await import(moduleUrl) as typeof import('../../src/audio/EffectsChain');
    const context = new OfflineAudioContext(1, 4800, 48000);
    const chain = new EffectsChain(context, [{ id: 'comp', type: 'compressor', enabled: true, wet: 0.5, params: { ratio: 4, threshold: -20 } }]);
    chain.connect(context.destination);
    const impulse = context.createBuffer(1, 1, context.sampleRate);
    impulse.getChannelData(0)[0] = 1;
    const source = context.createBufferSource();
    source.buffer = impulse;
    source.connect(chain.input);
    const frame = 480;
    source.start(frame / context.sampleRate);
    const samples = (await context.startRendering()).getChannelData(0);
    return { immediate: Math.abs(samples[frame]), delayed: Math.max(...samples.slice(frame + 1).map(Math.abs)) };
  });

  expect(result.immediate).toBeLessThan(0.001);
  expect(result.delayed).toBeGreaterThan(0.15);
});

test('smooths generated string loops and reports undecodable sample files', async ({ page }) => {
  await page.route('**/test-missing-sample.wav', (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: 'Invalid WAV data' }));
  const result = await page.evaluate(async () => {
    const managerUrl = '../../src/audio/SampleBankManager.ts';
    const sourcesUrl = '../../src/samples/sampleSources.ts';
    const { SampleBankManager } = await import(managerUrl) as typeof import('../../src/audio/SampleBankManager');
    const { usesFallbackSample } = await import(sourcesUrl) as typeof import('../../src/samples/sampleSources');
    const context = new OfflineAudioContext(1, 48000, 48000);
    const manager = new SampleBankManager(context);
    const bank = await manager.loadBank('demo-lite');
    const preset = bank.presets.find((item) => item.id === 'warm-strings-lite')!;
    const zone = preset.zones[1];
    const buffer = await manager.getBufferForZone(bank.id, zone);
    const unlooped = await manager.getBufferForZone(bank.id, { ...zone, loop: false });
    const start = Math.round((zone.loopStart ?? 0) * context.sampleRate);
    const end = Math.round((zone.loopEnd ?? 0) * context.sampleRate);
    const samples = buffer.getChannelData(0);
    const unloopedSamples = unlooped.getChannelData(0);
    const badZone = { ...zone, url: 'test-missing-sample.wav' };

    const fallbackBuffer = await manager.getBufferForZone(bank.id, badZone);
    return {
      url: zone.url,
      unloopedJump: Math.abs(unloopedSamples[end - 1] - unloopedSamples[start]),
      smoothedJump: Math.abs(samples[end - 1] - samples[start]),
      leadInJump: Math.abs(unloopedSamples[start - 1] - unloopedSamples[start]),
      cached: buffer === await manager.getBufferForZone(bank.id, zone),
      hasFallback: usesFallbackSample(bank.id, { ...preset, zones: [badZone] }),
      fallbackLength: fallbackBuffer.length,
    };
  });

  expect(result.url).toContain('generated://');
  expect(result.unloopedJump).toBeGreaterThan(0.02);
  expect(result.smoothedJump).toBeCloseTo(result.leadInJump, 5);
  expect(result.smoothedJump).toBeLessThan(0.015);
  expect(result.cached).toBe(true);
  expect(result.hasFallback).toBe(true);
  expect(result.fallbackLength).toBeGreaterThan(0);
});
