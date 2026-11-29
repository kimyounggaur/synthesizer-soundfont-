import { expect, test } from '@playwright/test';
import type { WaveStep } from '../../src/types/synth';

test('wave steps schedule repeat, skip, pan, crossfade, reversal and stop on the audio clock', async ({ page }) => {
  await page.goto('./');
  const results = await page.evaluate(async (sourceUrl) => {
    const { WaveSequencer } = await import(`${sourceUrl}audio/WaveSequencer.ts`) as typeof import('../../src/audio/WaveSequencer');
    const { Voice } = await import(`${sourceUrl}audio/Voice.ts`) as typeof import('../../src/audio/Voice');
    const { createDefaultEngineState } = await import(`${sourceUrl}store/defaults.ts`) as typeof import('../../src/store/defaults');
    const sampleRate = 48_000;
    const oscA = { waveform: 'sine', octave: 0, semitone: 0, fine: 0, level: 1 } as const;
    const step = (id: string, settings: Partial<WaveStep>): WaveStep => ({
      id, waveform: 'sine', pitchOffset: 0, level: 1, pan: 0, duration: 100,
      crossfade: 0, repeat: false, skip: false, reverse: false, ...settings,
    });

    async function render(steps: WaveStep[], stopAt?: number) {
      const context = new OfflineAudioContext(2, sampleRate * 0.55, sampleRate);
      const seq = new WaveSequencer(context, 69);
      seq.output.connect(context.destination);
      seq.update({ enabled: true, tempoSync: false, currentStep: 0, steps }, 120, oscA, 0);
      seq.start(0);
      if (stopAt !== undefined) seq.stop(stopAt);
      const audio = await context.startRendering();
      return [audio.getChannelData(0), audio.getChannelData(1)];
    }

    async function renderVoice(steps: WaveStep[]) {
      const context = new OfflineAudioContext(2, sampleRate * 0.3, sampleRate);
      const state = createDefaultEngineState();
      const voice = new Voice(context, 69, 1, {
        ...state,
        oscA,
        vectorMixer: { x: 0, y: 0 },
        filter: { ...state.filter, type: 'lowpass', cutoff: 18000, resonance: 0.1, envelopeAmount: 0, drive: 0 },
        ampEnv: { attack: 0.001, decay: 0.001, sustain: 1, release: 0.01 },
        lfo1: { ...state.lfo1, depth: 0 },
        lfo2: { ...state.lfo2, depth: 0 },
        waveSequencer: { enabled: true, tempoSync: false, currentStep: 0, steps },
      }, () => {});
      voice.connect(context.destination);
      voice.start(0);
      const audio = await context.startRendering();
      return [audio.getChannelData(0), audio.getChannelData(1)];
    }

    function rms(samples: Float32Array, from: number, to: number): number {
      const segment = samples.slice(sampleRate * from, sampleRate * to);
      return Math.sqrt(segment.reduce((sum, sample) => sum + sample * sample, 0) / segment.length);
    }

    const [repeatedLeft, repeatedRight] = await render([
      step('left', { pan: -1, repeat: true }),
      step('skipped', { skip: true }),
      step('right', { pan: 1 }),
    ]);
    const [fadeLeft, fadeRight] = await render([
      step('left', { pan: -1, crossfade: 40 }),
      step('right', { pan: 1 }),
    ]);
    const [forward] = await render([step('forward', { pan: -1 })]);
    const [reversed] = await render([step('reversed', { pan: -1, reverse: true })]);
    const residual = forward.map((sample, index) => sample + reversed[index]);
    const [truncated] = await render([step('left', { pan: -1, repeat: true })], 0.16);
    const [voiceLeft, voiceRight] = await renderVoice([step('left', { pan: -1 }), step('right', { pan: 1 })]);

    return {
      repeated: [rms(repeatedLeft, 0.12, 0.19), rms(repeatedRight, 0.12, 0.19)],
      advanced: [rms(repeatedLeft, 0.22, 0.29), rms(repeatedRight, 0.22, 0.29)],
      beforeFade: rms(fadeRight, 0.07, 0.095),
      duringFade: [rms(fadeLeft, 0.113, 0.127), rms(fadeRight, 0.113, 0.127)],
      afterFade: [rms(fadeLeft, 0.15, 0.195), rms(fadeRight, 0.15, 0.195)],
      reverseResidual: rms(residual, 0.03, 0.08),
      beforeStop: rms(truncated, 0.12, 0.15),
      afterStop: rms(truncated, 0.165, 0.5),
      firstVoiceStep: [rms(voiceLeft, 0.03, 0.08), rms(voiceRight, 0.03, 0.08)],
      secondVoiceStep: [rms(voiceLeft, 0.13, 0.18), rms(voiceRight, 0.13, 0.18)],
    };
  }, new URL('src/', page.url()).pathname);

  expect(results.repeated[0]).toBeGreaterThan(0.6);
  expect(results.repeated[1]).toBeLessThan(0.001);
  expect(results.advanced[0]).toBeLessThan(0.001);
  expect(results.advanced[1]).toBeGreaterThan(0.6);
  expect(results.beforeFade).toBeLessThan(0.001);
  expect(results.duringFade[0]).toBeGreaterThan(0.2);
  expect(results.duringFade[1]).toBeGreaterThan(0.2);
  expect(results.afterFade[0]).toBeLessThan(0.001);
  expect(results.afterFade[1]).toBeGreaterThan(0.6);
  expect(results.reverseResidual).toBeLessThan(0.002);
  expect(results.beforeStop).toBeGreaterThan(0.6);
  expect(results.afterStop).toBeLessThan(0.001);
  expect(results.firstVoiceStep[0]).toBeGreaterThan(0.4);
  expect(results.firstVoiceStep[1]).toBeLessThan(0.001);
  expect(results.secondVoiceStep[0]).toBeLessThan(0.001);
  expect(results.secondVoiceStep[1]).toBeGreaterThan(0.4);
});
