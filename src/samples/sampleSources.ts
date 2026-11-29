import type { SamplePresetDefinition } from '../types/soundfont';

export const generatedSamplePrefix = 'generated://';

const fallbackSamples = new Set<string>();
const listeners = new Set<() => void>();

export function resolveSampleUrl(bankId: string, url: string): string {
  if (url.startsWith(generatedSamplePrefix) || url.startsWith('data:') || /^https?:\/\//i.test(url)) return url;
  return `${import.meta.env.BASE_URL}soundfonts/${bankId}/${url}`;
}

export function usesFallbackSample(bankId: string | null, preset: SamplePresetDefinition | null): boolean {
  return Boolean(bankId && preset?.zones.some((zone) => fallbackSamples.has(resolveSampleUrl(bankId, zone.url))));
}

export function reportSampleFallback(url: string, fallback: boolean): void {
  if (fallbackSamples.has(url) === fallback) return;
  if (fallback) {
    fallbackSamples.add(url);
  } else {
    fallbackSamples.delete(url);
  }
  listeners.forEach((listener) => listener());
}

export function subscribeToSampleSources(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
