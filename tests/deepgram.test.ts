import { describe, expect, it } from 'vitest';
import { buildDeepgramSegments, pcmWavDuration, supportsDeepgram } from '../api/_lib/deepgram.js';

describe('dedicated speech recognition', () => {
  it('preserves word intervals and breaks a caption at a pause', () => {
    const words = [
      { word: 'say', punctuated_word: 'Say', start: 0.12, end: 0.21 },
      { word: 'it', start: 0.21, end: 0.26 },
      { word: 'again', punctuated_word: 'again.', start: 1.11, end: 1.32 },
    ];

    expect(buildDeepgramSegments({ transcript: 'Say it again.', words })).toMatchObject([
      {
        text: 'Say it',
        start: 0.12,
        end: 0.26,
        timingSource: 'speech-recognition',
        words: [
          { word: 'Say', start: 0.12, end: 0.21 },
          { word: 'it', start: 0.21, end: 0.26 },
        ],
      },
      { text: 'again.', start: 1.11, end: 1.32 },
    ]);
  });

  it('Romanizes Telugu without moving words or affecting code-switched English', () => {
    const words = [
      { word: 'ప్రతి', start: 0.12, end: 0.24 },
      { word: 'frame', start: 0.25, end: 0.4 },
      { word: 'లో', start: 0.41, end: 0.49 },
      { word: 'కథ.', start: 0.5, end: 0.7 },
    ];
    expect(buildDeepgramSegments({ transcript: 'ప్రతి frame లో కథ.', words }, true)).toMatchObject([
      {
        text: 'prati frame loo katha.',
        words: [
          { word: 'prati', start: 0.12, end: 0.24 },
          { word: 'frame', start: 0.25, end: 0.4 },
          { word: 'loo', start: 0.41, end: 0.49 },
          { word: 'katha.', start: 0.5, end: 0.7 },
        ],
      },
    ]);
  });

  it('uses the PCM duration to cap a provider timestamp beyond the audio', () => {
    const wav = Buffer.alloc(44 + 32000);
    wav.write('RIFF', 0);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt32LE(32000, 28);
    wav.writeUInt16LE(2, 32);
    wav.write('data', 36);
    wav.writeUInt32LE(32000, 40);
    const duration = pcmWavDuration(wav);
    expect(duration).toBe(1);
    expect(
      buildDeepgramSegments(
        {
          transcript: 'Hello.',
          words: [{ word: 'Hello.', start: 0.2, end: 1.8 }],
        },
        false,
        duration,
      )[0],
    ).toMatchObject({ end: 1, words: [{ end: 1 }] });
  });

  it('keeps words with overlapping or identical provider intervals', () => {
    const result = buildDeepgramSegments({
      transcript: 'one two three four',
      words: [
        { word: 'one', start: 0.1, end: 0.5 },
        { word: 'two', start: 0.3, end: 0.3 },
        { word: 'three', start: 0.3, end: 0.3 },
        { word: 'four', start: 0.6, end: 0.8 },
      ],
    });
    expect(result[0].text).toBe('one two three four');
    const words = result[0].words;
    expect(words[0]).toEqual({ word: 'one', start: 0.1, end: 0.3 });
    expect(words[1].end).toBe(words[2].start);
    expect(words[1].end).toBeGreaterThan(words[1].start);
    expect(words[2].end).toBeGreaterThan(words[2].start);
    expect(words[3]).toEqual({ word: 'four', start: 0.6, end: 0.8 });
  });

  it('routes Romanization of other detected scripts to the existing converter', () => {
    expect(() =>
      buildDeepgramSegments(
        { transcript: 'नमस्ते', words: [{ word: 'नमस्ते', start: 0.2, end: 0.5 }] },
        true,
      ),
    ).toThrow(/different Romanization path/);
  });

  it('distinguishes silence from a transcript missing timing data', () => {
    expect(buildDeepgramSegments({ transcript: '', words: [] })).toEqual([]);
    expect(() => buildDeepgramSegments({ transcript: 'Hello', words: [] })).toThrow(
      'without word timings',
    );
  });

  it('supports timed Telugu Romanization while retaining fallback for other Romanized modes', () => {
    expect(supportsDeepgram('te', false)).toBe(true);
    expect(supportsDeepgram('te', true)).toBe(true);
    expect(supportsDeepgram('hi', true)).toBe(false);
    expect(supportsDeepgram('auto', true)).toBe(true);
    expect(supportsDeepgram('en', true)).toBe(true);
  });
});
