import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler from '../api/transcribe.js';

function request(authorization?: string, method = 'POST') {
  const req = Object.assign(Readable.from([Buffer.alloc(16)]), {
    method,
    url: '/api/transcribe',
    headers: { authorization, 'content-type': 'audio/wav' },
  });
  const res = {
    setHeader: vi.fn(),
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
    end: vi.fn(),
  };
  return { req, res };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('production transcription access', () => {
  function production() {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('SUPABASE_URL', 'https://studio-test.supabase.co');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'public-key');
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
  }

  it('rejects signed-out and expired requests before accessing the transcription provider', async () => {
    production();
    const fetch = vi.fn().mockResolvedValue(Response.json({}, { status: 401 }));
    vi.stubGlobal('fetch', fetch);
    const guest = request();
    await handler(guest.req, guest.res);
    expect(guest.res.status).toHaveBeenCalledWith(401);
    expect(fetch).not.toHaveBeenCalled();
    const expired = request('Bearer expired');
    await handler(expired.req, expired.res);
    expect(expired.res.status).toHaveBeenCalledWith(401);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('checks the bearer with Supabase and then validates uploaded audio', async () => {
    production();
    const fetch = vi.fn().mockResolvedValue(Response.json({ id: 'studio-user' }));
    vi.stubGlobal('fetch', fetch);
    const { req, res } = request('Bearer active');
    await handler(req, res);
    expect(fetch).toHaveBeenCalledWith(
      new URL('https://studio-test.supabase.co/auth/v1/user'),
      expect.objectContaining({
        headers: { apikey: 'public-key', Authorization: 'Bearer active' },
      }),
    );
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('keeps CORS preflight public and permits Authorization', async () => {
    production();
    const { req, res } = request(undefined, 'OPTIONS');
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(204);
    expect(res.setHeader).toHaveBeenCalledWith(
      'Access-Control-Allow-Headers',
      expect.stringContaining('Authorization'),
    );
  });
});
