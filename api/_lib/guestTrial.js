import { createHash } from 'node:crypto';
import { pcmWavDuration } from './deepgram.js';

export const GUEST_TRIAL_SECONDS = 30;

// The browser sends 16 kHz mono 16-bit PCM. Requiring that exact shape means a
// forged header cannot pass off a long recording as a short one.
const BYTES_PER_SECOND = 32_000;
const MAX_GUEST_BYTES = 4096 + GUEST_TRIAL_SECONDS * BYTES_PER_SECOND;

const DAY_SECONDS = 86_400;

function limitFrom(value, fallback) {
  const number = Number(value);
  return value !== undefined && value !== '' && Number.isInteger(number) && number >= 0
    ? number
    : fallback;
}

export function guestTrialLimits() {
  return {
    perVisitor: limitFrom(process.env.GUEST_IP_DAILY_LIMIT, 5),
    total: limitFrom(process.env.GUEST_DAILY_LIMIT, 100),
  };
}

// Without a shared store each serverless instance would count separately and the
// cap would leak money, so the trial stays off until one is configured.
export function guestTrialEnabled() {
  const { perVisitor, total } = guestTrialLimits();
  return Boolean(
    perVisitor > 0 &&
      total > 0 &&
      process.env.UPSTASH_REDIS_REST_URL &&
      process.env.UPSTASH_REDIS_REST_TOKEN,
  );
}

export function isGuestClip(buffer, mimeType) {
  if (mimeType !== 'audio/wav' || buffer.length > MAX_GUEST_BYTES) return false;
  const duration = pcmWavDuration(buffer);
  if (
    buffer.toString('ascii', 12, 16) !== 'fmt ' ||
    buffer.readUInt16LE(22) !== 1 ||
    buffer.readUInt32LE(24) !== 16_000 ||
    buffer.readUInt16LE(34) !== 16
  )
    return false;
  if (!duration || duration > GUEST_TRIAL_SECONDS + 0.1) return false;
  return Math.abs((buffer.length - 44) / BYTES_PER_SECOND - duration) < 0.13;
}

// Vercel sets these headers itself, so a visitor cannot choose the value.
export function visitorKey(headers) {
  const forwarded = headers['x-real-ip'] || headers['x-forwarded-for'] || '';
  let address = String(forwarded).split(',')[0].trim().toLowerCase();
  if (!address) return null;
  if (address.includes(':') && !address.includes('.')) {
    // One home or phone usually owns a whole IPv6 /64.
    const [head, tail] = address.split('::');
    const left = head.split(':').filter(Boolean);
    const right = tail === undefined ? [] : tail.split(':').filter(Boolean);
    const zeros = tail === undefined ? [] : Array(Math.max(0, 8 - left.length - right.length)).fill('0');
    address = [...left, ...zeros, ...right]
      .slice(0, 4)
      .map((part) => part.replace(/^0+(?=.)/, ''))
      .join(':');
  }
  return createHash('sha256').update(address).digest('hex').slice(0, 32);
}

/** Counts one guest clip. Returns 'ok', 'visitor' or 'total'. Throws if the store fails. */
export async function claimGuestTrial(headers, count, day = new Date().toISOString().slice(0, 10)) {
  const limits = guestTrialLimits();
  const visitor = visitorKey(headers);
  if (!visitor) throw new Error('Visitor address is missing.');
  const used = await count(`epic:rl:guest:${day}:${visitor}`, DAY_SECONDS);
  if (!Number.isFinite(used)) throw new Error('Guest counter returned an invalid value.');
  if (used > limits.perVisitor) return 'visitor';
  const total = await count(`epic:rl:guest:${day}:total`, DAY_SECONDS);
  if (!Number.isFinite(total)) throw new Error('Guest counter returned an invalid value.');
  return total > limits.total ? 'total' : 'ok';
}
