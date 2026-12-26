import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/transcribe.js';
import { isMostlyTelugu, withDigits } from '../api/_lib/sarvam.js';

const SARVAM = 'https://api.sarvam.ai/speech-to-text';

function wav(seconds: number) {
  const buffer = Buffer.alloc(44 + seconds * 32000);
  buffer.write('RIFF', 0);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt32LE(32000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.write('data', 36);
  buffer.writeUInt32LE(seconds * 32000, 40);
  return buffer;
}

async function transcribe(query: string, { seconds = 5, terms = [] as string[] } = {}) {
  const req = Object.assign(Readable.from([wav(seconds)]), {
    method: 'POST',
    url: `/api/transcribe?${query}`,
    headers: {
      'content-type': 'audio/wav',
      ...(terms.length && { 'x-caption-dictionary': encodeURIComponent(JSON.stringify(terms)) }),
    },
  });
  const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn(), end: vi.fn() };
  await handler(req, res);
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
}

function deepgram(transcript: string, words: object[]) {
  return Response.json({ results: { channels: [{ alternatives: [{ transcript, words }] }] } });
}

/** Routes fetch by provider and records what each one was sent. */
function providers(sarvam: (mode: string) => Response, nova?: () => Response) {
  const calls: { sarvam: FormData[]; deepgram: URL[] } = { sarvam: [], deepgram: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL, init: RequestInit) => {
      if (String(url) === SARVAM) {
        const form = init.body as FormData;
        calls.sarvam.push(form);
        return sarvam(String(form.get('mode')));
      }
      calls.deepgram.push(new URL(url));
      if (!nova) throw new Error('unexpected Deepgram call');
      return nova();
    }),
  );
  vi.stubEnv('SARVAM_API_KEY', 'test-sarvam');
  vi.stubEnv('DEEPGRAM_API_KEY', 'test-deepgram');
  vi.stubEnv('GEMINI_API_KEY', '');
  return calls;
}

const spoken = (...words: [string, number, number][]) => ({
  transcript: words.map(([text]) => text).join(' '),
  words: words.map(([text, start, end]) => ({ text, start, end })),
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Telugu through Sarvam', () => {
  it('returns Telugu script with word timing and passes the dictionary', async () => {
    const calls = providers(() => Response.json(spoken(['ఈ', 0.1, 0.2], ['గుడి.', 0.2, 0.6])));
    const { status, body } = await transcribe('spokenLanguage=te&scriptOutput=native', {
      terms: ['రామప్ప'],
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      model: 'saaras:v4',
      segments: [{ text: 'ఈ గుడి.', start: 0.1, end: 0.6, timingSource: 'speech-recognition' }],
    });
    expect(calls.sarvam).toHaveLength(1);
    const form = calls.sarvam[0];
    expect(form.get('mode')).toBe('transcribe');
    expect(form.get('language_code')).toBe('te-IN');
    expect(form.get('timestamp_granularity')).toBe('word');
    expect(form.get('keyterms')).toBe('["రామప్ప"]');
  });

  it('makes one request for Romanized speech without numbers', async () => {
    const calls = providers(() => Response.json(spoken(['Ee', 0.1, 0.2], ['gudi.', 0.2, 0.6])));
    const { body } = await transcribe('spokenLanguage=te&scriptOutput=romanized');
    expect(body.segments[0].text).toBe('Ee gudi.');
    expect(calls.sarvam.map((form) => form.get('mode'))).toEqual(['translit']);
  });

  const roman = spoken(
    ['Pannendu', 1, 1.3],
    ['vandala', 1.31, 1.6],
    ['padamoodulo', 1.7, 2.4],
    ['raju.', 2.5, 3],
  );

  it('shows a Romanized year as digits', async () => {
    providers((mode) =>
      Response.json(mode === 'translit' ? roman : spoken(['1213లో', 1, 2.41], ['రాజు.', 2.5, 3])),
    );
    const { body } = await transcribe('spokenLanguage=te&scriptOutput=romanized');
    expect(body.segments[0]).toMatchObject({
      text: '1213lo raju.',
      words: [{ word: '1213lo', start: 1, end: 2.4 }, { word: 'raju.' }],
    });
  });

  it('keeps the spelled-out number when the digits request fails', async () => {
    providers((mode) =>
      mode === 'translit' ? Response.json(roman) : new Response('', { status: 429 }),
    );
    const { status, body } = await transcribe('spokenLanguage=te&scriptOutput=romanized');
    expect(status).toBe(200);
    expect(body.segments[0].text).toBe('Pannendu vandala padamoodulo raju.');
  });

  it('falls back to Deepgram Telugu when Sarvam fails', async () => {
    const calls = providers(
      () => new Response('', { status: 402 }),
      () => deepgram('గుడి', [{ word: 'గుడి', start: 0.1, end: 0.4 }]),
    );
    const { status, body } = await transcribe('spokenLanguage=te&scriptOutput=native');
    expect(status).toBe(200);
    expect(body).toMatchObject({ model: 'nova-3', segments: [{ text: 'గుడి' }] });
    expect(calls.deepgram[0].searchParams.get('language')).toBe('te');
  });

  it('skips Sarvam for audio over its 30 second limit', async () => {
    const calls = providers(
      () => Response.json({}),
      () => deepgram('గుడి', [{ word: 'గుడి', start: 0.1, end: 0.4 }]),
    );
    await transcribe('spokenLanguage=te&scriptOutput=native', { seconds: 31 });
    expect(calls.sarvam).toHaveLength(0);
    expect(calls.deepgram).toHaveLength(1);
  });

  it('uses Sarvam when Telugu is detected, and never for other languages', async () => {
    const telugu = providers(
      () => Response.json(spoken(['Ee', 0.1, 0.2], ['gudi.', 0.2, 0.6])),
      () =>
        deepgram('ఈ గుడి', [
          { word: 'ఈ', start: 0.1, end: 0.2 },
          { word: 'గుడి', start: 0.2, end: 0.6 },
        ]),
    );
    expect((await transcribe('spokenLanguage=auto')).body.model).toBe('saaras:v4');
    expect(telugu.sarvam).toHaveLength(1);

    const english = providers(
      () => Response.json({}),
      () =>
        deepgram('hello there', [
          { word: 'hello', start: 0.1, end: 0.2 },
          { word: 'there', start: 0.2, end: 0.6 },
        ]),
    );
    expect((await transcribe('spokenLanguage=auto')).body.model).toBe('nova-3');
    expect((await transcribe('spokenLanguage=hi&scriptOutput=native')).body.model).toBe('nova-3');
    expect(english.sarvam).toHaveLength(0);
    expect(english.deepgram[1].searchParams.get('language')).toBe('multi');
  });
});

describe('digits in Romanized captions', () => {
  it('leaves single digits and mismatched words alone', () => {
    const roman = [
      { word: 'rendu', start: 1, end: 1.4 },
      { word: 'gudi', start: 2, end: 2.4 },
    ];
    expect(
      withDigits(roman, [
        { word: '2', start: 1, end: 1.4 },
        { word: '40', start: 2, end: 2.4 },
      ]),
    ).toEqual(roman);
  });

  it('recognizes Telugu inside code-switched speech', () => {
    expect(isMostlyTelugu('ఈ frame లో కథ బాగుంది')).toBe(true);
    expect(isMostlyTelugu('this is a గుడి')).toBe(false);
    expect(isMostlyTelugu('')).toBe(false);
  });
});
