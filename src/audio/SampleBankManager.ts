import { getCachedSamplePreset, loadSampleBankManifest } from '../samples/sampleBankLibrary';
import { generatedSamplePrefix, reportSampleFallback, resolveSampleUrl } from '../samples/sampleSources';
import type { SampleBankManifest, SamplePresetDefinition, SampleZone } from '../types/soundfont';
import { clamp, midiNoteToFrequency } from '../utils/audioMath';

function seededRandom(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = Math.imul(1664525, state) + 1013904223;
    return ((state >>> 0) / 4294967295) * 2 - 1;
  };
}

function seedFromString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

interface LoadedSample {
  buffer: AudioBuffer;
  generated: boolean;
}

export class SampleBankManager {
  private readonly bufferCache = new Map<string, Promise<LoadedSample>>();
  private readonly loopCache = new Map<string, { source: AudioBuffer; start: number; end: number; buffer: AudioBuffer }>();

  constructor(private readonly context: BaseAudioContext) {}

  loadBank(bankId: string): Promise<SampleBankManifest> {
    return loadSampleBankManifest(bankId);
  }

  getPreset(bankId: string | null, presetId: string | null): SamplePresetDefinition | null {
    return getCachedSamplePreset(bankId, presetId);
  }

  findZone(preset: SamplePresetDefinition, note: number, velocity: number): SampleZone | null {
    const normalizedVelocity = clamp(velocity, 0, 1);
    const matchingZones = preset.zones.filter((zone) => {
      const lowVelocity = zone.lowVelocity ?? 0;
      const highVelocity = zone.highVelocity ?? 1;
      return note >= zone.lowNote && note <= zone.highNote && normalizedVelocity >= lowVelocity && normalizedVelocity <= highVelocity;
    });

    const candidates = matchingZones.length > 0 ? matchingZones : preset.zones;
    return (
      candidates
        .slice()
        .sort((a, b) => Math.abs(note - a.rootNote) - Math.abs(note - b.rootNote) || (b.highNote - b.lowNote) - (a.highNote - a.lowNote))[0] ?? null
    );
  }

  async getBufferForZone(bankId: string, zone: SampleZone): Promise<AudioBuffer> {
    const sampleUrl = resolveSampleUrl(bankId, zone.url);
    const cacheKey = `${bankId}:${zone.id}:${sampleUrl}`;
    let pending = this.bufferCache.get(cacheKey);
    if (!pending) {
      pending = this.loadSample(sampleUrl, zone).catch((error: unknown) => {
        this.bufferCache.delete(cacheKey);
        throw error;
      });
      this.bufferCache.set(cacheKey, pending);
    }

    const { buffer, generated } = await pending;
    if (!generated || !zone.loop) return buffer;

    const start = Math.round(clamp(zone.loopStart ?? 0, 0, buffer.duration) * buffer.sampleRate);
    const end = Math.round(clamp(zone.loopEnd ?? buffer.duration, start / buffer.sampleRate, buffer.duration) * buffer.sampleRate);
    const cached = this.loopCache.get(cacheKey);
    if (cached?.source === buffer && cached.start === start && cached.end === end) return cached.buffer;

    const smoothed = this.smoothGeneratedLoop(buffer, start, end);
    this.loopCache.set(cacheKey, { source: buffer, start, end, buffer: smoothed });
    return smoothed;
  }

  async preloadPreset(bankId: string, presetId: string): Promise<void> {
    await this.loadBank(bankId);
    const preset = this.getPreset(bankId, presetId);
    if (!preset) {
      return;
    }

    await Promise.all(preset.zones.map((zone) => this.getBufferForZone(bankId, zone)));
  }

  clearCache(): void {
    this.bufferCache.clear();
    this.loopCache.clear();
  }

  private async loadSample(sampleUrl: string, zone: SampleZone): Promise<LoadedSample> {
    if (sampleUrl.startsWith(generatedSamplePrefix)) {
      const buffer = sampleUrl.startsWith(`${generatedSamplePrefix}demo-lite/`)
        ? this.createFallbackBuffer(zone)
        : this.createGeneratedBuffer(sampleUrl);
      return { buffer, generated: true };
    }

    try {
      const buffer = await this.fetchAudioBuffer(sampleUrl);
      reportSampleFallback(sampleUrl, false);
      return { buffer, generated: false };
    } catch {
      reportSampleFallback(sampleUrl, true);
      return { buffer: this.createFallbackBuffer(zone), generated: true };
    }
  }

  private smoothGeneratedLoop(source: AudioBuffer, start: number, end: number): AudioBuffer {
    const fadeLength = Math.min(Math.round(source.sampleRate * 0.02), Math.floor((end - start) / 4));
    if (fadeLength < 2 || start >= source.length - 1) return source;

    const buffer = this.context.createBuffer(source.numberOfChannels, source.length, source.sampleRate);
    for (let channel = 0; channel < source.numberOfChannels; channel += 1) {
      const original = source.getChannelData(channel);
      const samples = buffer.getChannelData(channel);
      samples.set(original);

      // Approach the original lead-in so the final sample meets the loop's first sample.
      const endCorrection = original[start] - original[end - 1];
      for (let offset = 0; offset < fadeLength; offset += 1) {
        const index = end - fadeLength + offset;
        const progress = offset / (fadeLength - 1);
        const blend = (1 - Math.cos(Math.PI * progress)) / 2;
        const leadIn = start - fadeLength + offset;
        const continuation = start < fadeLength
          ? samples[index] + endCorrection
          : original[leadIn];
        samples[index] = clamp(samples[index] + (continuation - samples[index]) * blend, -1, 1);
      }
    }
    return buffer;
  }

  private async fetchAudioBuffer(sampleUrl: string): Promise<AudioBuffer> {
    const response = await fetch(sampleUrl);
    if (!response.ok) {
      throw new Error(`Sample failed to load: ${sampleUrl}`);
    }

    const bytes = await response.arrayBuffer();
    return this.context.decodeAudioData(bytes.slice(0));
  }

  private createFallbackBuffer(zone: SampleZone): AudioBuffer {
    const sampleRate = this.context.sampleRate;
    const seconds = 1.5;
    const buffer = this.context.createBuffer(1, Math.ceil(sampleRate * seconds), sampleRate);
    const channel = buffer.getChannelData(0);
    const baseFrequency = midiNoteToFrequency(zone.rootNote);
    const id = `${zone.id}:${zone.url}`.toLowerCase();
    const random = seededRandom(seedFromString(id));
    const peakGain = 0.25;

    for (let index = 0; index < channel.length; index += 1) {
      const time = index / sampleRate;
      const sine = Math.sin(Math.PI * 2 * baseFrequency * time);
      const trianglePhase = (baseFrequency * time) % 1;
      const triangle = 1 - 4 * Math.abs(trianglePhase - 0.5);
      let envelope = 1;

      if (id.includes('piano')) {
        envelope = Math.exp(-time * 2.2);
      } else if (id.includes('string')) {
        envelope = Math.min(1, time / 0.22) * (0.92 + Math.sin(Math.PI * 2 * 0.33 * time) * 0.035);
      } else {
        envelope = Math.exp(-time * 1.25);
      }

      const sample = (sine * 0.82 + triangle * 0.18 + random() * 0.008) * envelope * peakGain;
      channel[index] = clamp(sample, -1, 1);
    }

    return buffer;
  }

  private createGeneratedBuffer(url: string): AudioBuffer {
    const id = url.slice(generatedSamplePrefix.length);
    const lowerId = id.toLowerCase();
    const sampleRate = this.context.sampleRate;
    const seconds =
      lowerId.includes('crash') || lowerId.includes('ride') || lowerId.includes('splash')
        ? 1.8
        : lowerId.includes('open-hat') || lowerId.includes('shaker') || lowerId.includes('tambourine')
          ? 1.0
          : lowerId.includes('drum') || lowerId.includes('hit') || lowerId.includes('fx')
            ? 1.15
            : lowerId.includes('organ') || lowerId.includes('bass')
              ? 1.8
              : 2.6;
    const buffer = this.context.createBuffer(1, Math.ceil(sampleRate * seconds), sampleRate);
    const channel = buffer.getChannelData(0);
    const random = seededRandom(seedFromString(id));
    const baseFrequency = lowerId.includes('c5') ? 523.251 : lowerId.includes('c3') ? 130.813 : lowerId.includes('c2') ? 65.406 : 261.626;

    for (let index = 0; index < channel.length; index += 1) {
      const time = index / sampleRate;
      const attack = 1 - Math.exp(-time * 180);
      let sample = 0;

      if (lowerId.includes('drum') || lowerId.includes('hit')) {
        if (lowerId.includes('kick')) {
          const sweep = 42 + Math.exp(-time * 22) * 120;
          const body = Math.sin(Math.PI * 2 * sweep * time) * Math.exp(-time * 7.6);
          const click = random() * Math.exp(-time * 95);
          sample = body * 0.86 + click * 0.12;
        } else if (lowerId.includes('snare')) {
          const body = Math.sin(Math.PI * 2 * 186 * time) * Math.exp(-time * 10);
          const noise = random() * Math.exp(-time * 17);
          sample = body * 0.34 + noise * 0.42;
        } else if (lowerId.includes('clap')) {
          const burst =
            Math.exp(-Math.abs(time - 0.016) * 95) +
            Math.exp(-Math.abs(time - 0.034) * 82) +
            Math.exp(-Math.abs(time - 0.058) * 64);
          sample = random() * burst * 0.36 + random() * Math.exp(-time * 14) * 0.18;
        } else if (lowerId.includes('hat') || lowerId.includes('shaker') || lowerId.includes('tambourine')) {
          const decay = lowerId.includes('open') || lowerId.includes('shaker') || lowerId.includes('tambourine') ? 5.8 : 34;
          const metallic = Math.sin(Math.PI * 2 * 7210 * time) * 0.12 + Math.sin(Math.PI * 2 * 9320 * time) * 0.08;
          sample = (random() * 0.62 + metallic) * Math.exp(-time * decay);
        } else if (lowerId.includes('crash') || lowerId.includes('ride') || lowerId.includes('splash')) {
          const decay = lowerId.includes('ride') ? 2.5 : lowerId.includes('splash') ? 4.2 : 2.1;
          const shimmer =
            Math.sin(Math.PI * 2 * 2410 * time) * 0.12 +
            Math.sin(Math.PI * 2 * 4210 * time) * 0.1 +
            Math.sin(Math.PI * 2 * 6990 * time) * 0.08;
          sample = (random() * 0.42 + shimmer) * Math.exp(-time * decay);
        } else if (lowerId.includes('tom') || lowerId.includes('conga')) {
          const base = lowerId.includes('low') ? 116 : lowerId.includes('mid') ? 154 : 218;
          const sweep = base + Math.exp(-time * 9) * 38;
          const slap = random() * Math.exp(-time * 38) * 0.16;
          sample = Math.sin(Math.PI * 2 * sweep * time) * Math.exp(-time * 5.6) * 0.7 + slap;
        } else if (lowerId.includes('rim')) {
          sample = (Math.sin(Math.PI * 2 * 1710 * time) * 0.32 + random() * 0.18) * Math.exp(-time * 28);
        } else if (lowerId.includes('cowbell')) {
          sample = (Math.sin(Math.PI * 2 * 540 * time) * 0.34 + Math.sin(Math.PI * 2 * 845 * time) * 0.26) * Math.exp(-time * 8.4);
        } else {
          const sweep = baseFrequency * (1 + Math.exp(-time * 18) * (lowerId.includes('drop') ? 7 : 3));
          const envelope = Math.exp(-time * (lowerId.includes('clave') ? 18 : 8.5));
          sample = Math.sin(Math.PI * 2 * sweep * time) * 0.64 * envelope + random() * 0.22 * Math.exp(-time * 18);
        }
      } else if (lowerId.includes('fx')) {
        const sweepDirection = lowerId.includes('riser') || lowerId.includes('sweep') ? time / seconds : 1 - time / seconds;
        const sweep = baseFrequency * (0.5 + sweepDirection * 5.5);
        const envelope = Math.sin(Math.PI * Math.min(1, time / seconds));
        sample = Math.sin(Math.PI * 2 * sweep * time) * 0.28 * envelope + random() * 0.18 * envelope;
      } else if (lowerId.includes('pad') || lowerId.includes('ambient') || lowerId.includes('strings') || lowerId.includes('choir')) {
        const slowAttack = Math.min(1, time / 0.45);
        const shimmer = Math.sin(Math.PI * 2 * baseFrequency * 1.997 * time) * 0.22 + Math.sin(Math.PI * 2 * baseFrequency * 3.01 * time) * 0.08;
        sample =
          Math.sin(Math.PI * 2 * baseFrequency * time) * 0.44 +
          Math.sin(Math.PI * 2 * baseFrequency * 0.5 * time) * 0.2 +
          shimmer +
          random() * 0.018;
        sample *= slowAttack * (0.78 + Math.sin(Math.PI * 2 * 0.22 * time) * 0.05);
      } else if (lowerId.includes('brass') || lowerId.includes('wind')) {
        const attackCurve = Math.min(1, time / (lowerId.includes('brass') ? 0.12 : 0.18));
        sample =
          Math.sin(Math.PI * 2 * baseFrequency * time) * 0.5 +
          Math.sin(Math.PI * 2 * baseFrequency * 2 * time) * 0.22 +
          Math.sin(Math.PI * 2 * baseFrequency * 3 * time) * 0.08 +
          random() * (lowerId.includes('wind') ? 0.025 : 0.01);
        sample *= attackCurve * 0.74;
      } else if (lowerId.includes('bass')) {
        const attackCurve = Math.min(1, time / 0.04);
        sample =
          Math.sin(Math.PI * 2 * baseFrequency * time) * 0.7 +
          Math.sin(Math.PI * 2 * baseFrequency * 2 * time) * 0.18 +
          Math.sin(Math.PI * 2 * baseFrequency * 3 * time) * 0.06 +
          random() * 0.006;
        sample *= attackCurve * (0.92 + Math.sin(Math.PI * 2 * 0.4 * time) * 0.025);
      } else if (lowerId.includes('guitar') || lowerId.includes('pluck') || lowerId.includes('mallet')) {
        const envelope = attack * Math.exp(-time * (lowerId.includes('mallet') ? 2.35 : 3.1));
        sample =
          Math.sin(Math.PI * 2 * baseFrequency * time) * 0.45 +
          Math.sin(Math.PI * 2 * baseFrequency * 2.01 * time) * 0.28 +
          Math.sin(Math.PI * 2 * baseFrequency * 3.02 * time) * 0.12 +
          random() * 0.012;
        sample *= envelope;
      } else if (lowerId.includes('organ')) {
        const steady = Math.min(1, time / 0.08);
        sample =
          Math.sin(Math.PI * 2 * baseFrequency * time) * 0.56 +
          Math.sin(Math.PI * 2 * baseFrequency * 2 * time) * 0.26 +
          Math.sin(Math.PI * 2 * baseFrequency * 3 * time) * 0.13;
        sample *= steady * 0.72;
      } else if (lowerId.includes('ep') || lowerId.includes('bell')) {
        const envelope = attack * Math.exp(-time * 1.85);
        sample =
          Math.sin(Math.PI * 2 * baseFrequency * time) * 0.42 +
          Math.sin(Math.PI * 2 * baseFrequency * 2.01 * time) * 0.34 +
          Math.sin(Math.PI * 2 * baseFrequency * 3.98 * time) * 0.18;
        sample *= envelope;
      } else {
        const envelope = attack * Math.exp(-time * 1.45);
        sample =
          Math.sin(Math.PI * 2 * baseFrequency * time) * 0.58 +
          Math.sin(Math.PI * 2 * baseFrequency * 2 * time) * 0.2 +
          Math.sin(Math.PI * 2 * baseFrequency * 3 * time) * 0.08 +
          random() * 0.015;
        sample *= envelope;
      }

      channel[index] = clamp(sample, -1, 1);
    }

    return buffer;
  }
}
