import { afterEach, describe, expect, it, vi } from 'vitest';
import { transcribeAudio } from '../src/subtitle-tool/api/transcribe';
import type { AudioChunk } from '../src/subtitle-tool/utils/splitAudio';

const chunks: AudioChunk[] = ['first', 'second', 'third'].map((name, i) => ({
  blob: new Blob([name]),
  offsetSec: i * 3,
  durationSec: 3,
}));

vi.mock('../src/subtitle-tool/utils/splitAudio', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/subtitle-tool/utils/splitAudio')>();
  return { ...original, splitWavForUpload: vi.fn(async () => chunks) };
});

afterEach(() => vi.unstubAllGlobals());

describe('transcription progress recovery', () => {
  it('resends only the failed or pending chunks when the same audio is retried', async () => {
    let rejectSecond = true;
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init: RequestInit) => {
        const chunk = await (init.body as Blob).text();
        calls.push(chunk);
        if (chunk === 'second' && rejectSecond) {
          return Response.json({ error: 'Could not process this chunk.' }, { status: 400 });
        }
        return Response.json({ segments: [{ id: chunk, text: chunk, start: 0, end: 1 }] });
      }),
    );
    const audio = new Blob(['audio']);
    await expect(transcribeAudio(audio)).rejects.toThrow('Could not process this chunk.');
    const succeeded = calls.filter((name) => name !== 'second');
    rejectSecond = false;
    const result = await transcribeAudio(audio);
    expect(result.map(({ text, start }) => [text, start])).toEqual([
      ['first', 0],
      ['second', 3],
      ['third', 6],
    ]);
    for (const name of succeeded) expect(calls.filter((item) => item === name)).toHaveLength(1);
    expect(calls.filter((item) => item === 'second')).toHaveLength(2);
  });

  it('does not send any audio if the request is already paused', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(
      transcribeAudio(new Blob(['audio']), { signal: AbortSignal.abort() }),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});
