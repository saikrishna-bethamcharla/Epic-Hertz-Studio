import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/transcribe.js';
import { isGuestClip, visitorKey } from '../api/_lib/guestTrial.js';
import { trimWavStart } from '../src/subtitle-tool/utils/splitAudio';

function wav(seconds: number, { sampleRate = 16_000, byteRate = 32_000 } = {}) {
  const size = Math.round(seconds * 32_000);
  const out = Buffer.alloc(44 + size);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + size, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(byteRate, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(size, 40);
  return out;
}

async function call(body: Buffer, headers: Record<string, string> = {}, method = 'POST') {
  const req = Object.assign(Readable.from([body]), {
    method,
    url: '/api/transcribe?spokenLanguage=ml',
    headers: {
      'content-type': 'audio/wav',
      'x-guest-trial': '1',
      'x-real-ip': '203.0.113.7',
      ...headers,
    },
  });
  const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn(), end: vi.fn() };
  await handler(req, res);
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0]?.[0] };
}

const providerCalled = (fetch: ReturnType<typeof vi.fn>) =>
  fetch.mock.calls.some(([url]) => !String(url).includes('redis.test'));

describe('signed-out free trial', () => {
  let counts: Map<string, number>;
  let fetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('DEEPGRAM_API_KEY', '');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token');
    vi.stubEnv('GUEST_IP_DAILY_LIMIT', '2');
    vi.stubEnv('GUEST_DAILY_LIMIT', '3');
    counts = new Map();
    fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (String(url).includes('redis.test')) {
        const key = JSON.parse(String(init?.body))[0][1];
        counts.set(key, (counts.get(key) ?? 0) + 1);
        return Response.json([{ result: counts.get(key) }]);
      }
      const text = JSON.stringify([{ start_time: 0, end_time: 1, text: 'Namaskaram' }]);
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
    });
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('captions a short clip without an account', async () => {
    const result = await call(wav(30));
    expect(result.status).toBe(200);
    expect(result.body.segments[0].text).toBe('Namaskaram');
  });

  it('refuses long audio before counting or calling a provider', async () => {
    expect((await call(wav(31))).status).toBe(413);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('stops one visitor at the daily limit without spending the site total', async () => {
    await call(wav(5));
    await call(wav(5));
    fetch.mockClear();
    expect((await call(wav(5))).status).toBe(429);
    expect(providerCalled(fetch)).toBe(false);
    expect([...counts].find(([key]) => key.endsWith(':total'))?.[1]).toBe(2);
  });

  it('stops all visitors at the site total', async () => {
    for (const n of [1, 2, 3]) await call(wav(5), { 'x-real-ip': `203.0.113.${n}` });
    fetch.mockClear();
    expect((await call(wav(5), { 'x-real-ip': '203.0.113.4' })).status).toBe(429);
    expect(providerCalled(fetch)).toBe(false);
  });

  it('fails closed when the counter is down or missing', async () => {
    fetch.mockRejectedValue(new Error('down'));
    expect((await call(wav(5))).status).toBe(401);
    expect(providerCalled(fetch)).toBe(false);
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    expect((await call(wav(5))).status).toBe(401);
  });

  it('reports availability to the landing page', async () => {
    expect((await call(Buffer.alloc(0), {}, 'GET')).body).toEqual({ guestTrialSeconds: 30 });
    vi.stubEnv('GUEST_DAILY_LIMIT', '0');
    expect((await call(Buffer.alloc(0), {}, 'GET')).body).toEqual({ guestTrialSeconds: 0 });
  });

  it('rejects headers that disguise the length', () => {
    expect(isGuestClip(wav(20), 'audio/wav')).toBe(true);
    expect(isGuestClip(wav(20, { sampleRate: 4000 }), 'audio/wav')).toBe(false);
    expect(isGuestClip(wav(20, { byteRate: 320_000 }), 'audio/wav')).toBe(false);
    expect(isGuestClip(wav(20), 'audio/mp3')).toBe(false);
  });

  it('groups an IPv6 network and never stores the address', () => {
    const key = (ip: string) => visitorKey({ 'x-real-ip': ip });
    expect(key('2001:db8:1:2::1')).toBe(key('2001:0db8:1:2:aaaa::9'));
    expect(key('2001:db8:1:2::1')).not.toBe(key('2001:db8:1:3::1'));
    expect(key('203.0.113.7')).not.toContain('203');
  });

  it('trims a long recording to something the server accepts', async () => {
    const chunk = await trimWavStart(new Blob([wav(75)]), 30);
    expect(chunk.durationSec).toBeGreaterThan(27.9);
    expect(chunk.durationSec).toBeLessThanOrEqual(30);
    expect(isGuestClip(Buffer.from(await chunk.blob.arrayBuffer()), 'audio/wav')).toBe(true);
  });
});
