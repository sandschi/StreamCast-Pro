import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// The self-hosted gateway sometimes stalls for a few seconds and then answers 504 after its own 10 s limit. A hung
// auth request (token refresh, user lookup) then blocks everything behind it for the full 10 s, and supabase-js
// retries it up to three times inside its 30 s window, which showed up as a 30-60 s spinner. Giving auth requests
// a shorter limit turns each stall into a quick, retryable failure: supabase-js treats an aborted request like a
// 5xx (AuthRetryableFetchError), retries with its own backoff, keeps the stored session and never signs the user
// out because of it. Only /auth/v1/ requests are limited; data requests keep their normal behaviour.
const AUTH_TIMEOUT_MS = 6000;

function fetchWithAuthTimeout(input, init = {}) {
    const url = typeof input === 'string' ? input : input?.url;
    if (!url || !url.includes('/auth/v1/') || typeof AbortController === 'undefined') return fetch(input, init);

    const controller = new AbortController();
    // The timer is deliberately not cleared when the response headers arrive: supabase-js reads the body afterwards,
    // and a body that stalls must hit the same deadline. Aborting a request that has already finished is a no-op.
    setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS);
    // Keep a caller-supplied abort (e.g. a navigation) working alongside the timeout.
    const callerSignal = init.signal;
    if (callerSignal) {
        if (callerSignal.aborted) controller.abort();
        else callerSignal.addEventListener('abort', () => controller.abort(), { once: true });
    }
    return fetch(input, { ...init, signal: controller.signal });
}

// Only initialize if config is available, to prevent build-time errors when
// env vars aren't set.
export const supabase = supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, { global: { fetch: fetchWithAuthTimeout } })
    : null;
