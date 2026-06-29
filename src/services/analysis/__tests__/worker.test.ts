import { describe, it, expect, vi } from 'vitest';
import {
  runAnalysis,
  type RunAnalysisOptions,
} from '../worker';
import { keyToCamelot } from '../camelot';

/**
 * `runAnalysis` is the testable core extracted from the Web Worker entry.
 * The unit tests inject every dependency (`fetchBytes`, `decode`, `extract`)
 * so the suite never:
 *   - Touches the filesystem.
 *   - Loads the essentia.js WASM binary.
 *   - Calls `OfflineAudioContext` (jsdom does not implement it).
 */

// Minimal AudioBuffer-shaped stub — jsdom has no AudioBuffer, but the
// production `toMono` only reads `numberOfChannels` + `getChannelData`, so a
// plain object satisfies it.
function makeFakeAudioBuffer(channels: Float32Array[]): AudioBuffer {
  return {
    length: channels[0]?.length ?? 0,
    duration: 0,
    sampleRate: 44100,
    numberOfChannels: channels.length,
    getChannelData: (channel: number) => channels[channel] ?? new Float32Array(0),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

describe('worker.runAnalysis', () => {
  it('runs fetch → decode → extract in order and maps to a Camelot code', async () => {
    const order: string[] = [];

    const fetchBytes: RunAnalysisOptions['fetchBytes'] = async () => {
      order.push('fetch');
      return new ArrayBuffer(8);
    };

    const decode: RunAnalysisOptions['decode'] = async () => {
      order.push('decode');
      return makeFakeAudioBuffer([new Float32Array([0, 0.1, -0.2, 0.3])]);
    };

    const extract: RunAnalysisOptions['extract'] = (_samples, sampleRate) => {
      order.push(`extract(${sampleRate})`);
      return { bpm: 128.04, key: 'A', scale: 'minor', confidence: 0.71 };
    };

    const result = await runAnalysis('/music/track.flac', {
      fetchBytes,
      decode,
      extract,
    });

    expect(order).toEqual(['fetch', 'decode', 'extract(44100)']);
    expect(result.trackPath).toBe('/music/track.flac');
    expect(result.bpm).toBe(128);   // rounded to 1 decimal (128.04 → 128.0)
    expect(result.key).toBe('A');
    expect(result.scale).toBe('minor');
    expect(result.camelot).toBe(keyToCamelot('A', 'minor'));
    expect(result.camelot).toBe('8A');
    expect(result.keyConfidence).toBeCloseTo(0.71);
  });

  it('rounds the BPM to one decimal place', async () => {
    const result = await runAnalysis('/x.flac', {
      fetchBytes: async () => new ArrayBuffer(0),
      decode: async () => makeFakeAudioBuffer([new Float32Array(1)]),
      extract: () => ({ bpm: 120.4567, key: 'C', scale: 'major', confidence: 0 }),
    });
    expect(result.bpm).toBe(120.5);
  });

  it('propagates fetch failures with the original message', async () => {
    await expect(
      runAnalysis('/missing.flac', {
        fetchBytes: async () => {
          throw new Error('HTTP 404');
        },
        decode: vi.fn(),
        extract: vi.fn(),
      }),
    ).rejects.toThrow('HTTP 404');
  });

  it('propagates decode failures (so the queue can record + skip the track)', async () => {
    await expect(
      runAnalysis('/broken.flac', {
        fetchBytes: async () => new ArrayBuffer(0),
        decode: async () => {
          throw new Error('decode failed: malformed FLAC stream');
        },
        extract: vi.fn(),
      }),
    ).rejects.toThrow(/malformed FLAC stream/);
  });

  it('uses the keyToCamelot mapper for both major and minor extracts', async () => {
    const samples = new Float32Array(1);
    const minor = await runAnalysis('/a.flac', {
      fetchBytes: async () => new ArrayBuffer(0),
      decode: async () => makeFakeAudioBuffer([samples]),
      extract: () => ({ bpm: 120, key: 'G', scale: 'minor', confidence: 0.9 }),
    });
    expect(minor.camelot).toBe('6A');

    const major = await runAnalysis('/b.flac', {
      fetchBytes: async () => new ArrayBuffer(0),
      decode: async () => makeFakeAudioBuffer([samples]),
      extract: () => ({ bpm: 122, key: 'G', scale: 'major', confidence: 0.9 }),
    });
    expect(major.camelot).toBe('9B');
  });
});
