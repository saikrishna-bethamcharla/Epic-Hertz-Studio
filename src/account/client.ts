import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const callbackUrl = typeof window === 'undefined' ? null : new URL(window.location.href);
export const hasAuthCallback = Boolean(
  callbackUrl &&
  (callbackUrl.searchParams.has('code') ||
    callbackUrl.searchParams.has('error') ||
    new URLSearchParams(callbackUrl.hash.slice(1)).get('error')),
);

export const supabase =
  url && key
    ? createClient(url, key, {
        auth: { flowType: 'pkce' },
      })
    : null;

export const phoneRecoveryKey = 'ehs.phone-password-recovery';

export const accountProviders = {
  github: import.meta.env.VITE_AUTH_GITHUB === 'true',
  email: import.meta.env.VITE_AUTH_EMAIL === 'true',
  phone: import.meta.env.VITE_AUTH_PHONE === 'true',
};
