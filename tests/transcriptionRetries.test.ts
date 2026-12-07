import { afterEach, describe, expect, it, vi } from 'vitest';
import { transcribeAudio } from '../src/subtitle-tool/api/transcribe';

describe('transcription request retries', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('surfaces an exhausted daily quota after one request', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(Response.json({ error: 'Daily limit reached.' }, { status: 429 }));
    vi.stubGlobal('fetch', fetch);

    await expect(transcribeAudio(new Blob(['audio']))).rejects.toThrow('Daily limit reached.');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('retries a temporary limit when the server supplies a retry delay', async () => {
    vi.useFakeTimers();
    const segment = { id: 'one', index: 1, text: 'Hello', start: 0, end: 1 };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({}, { status: 429, headers: { 'Retry-After': '1' } }))
      .mockResolvedValueOnce(Response.json({ segments: [segment] }));
    vi.stubGlobal('fetch', fetch);

    const result = transcribeAudio(new Blob(['audio']));
    await vi.advanceTimersByTimeAsync(1250);
    await expect(result).resolves.toMatchObject([{ text: 'Hello' }]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});
