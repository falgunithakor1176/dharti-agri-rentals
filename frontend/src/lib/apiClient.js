import { ApiError, normalizeApiError } from './errors';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

// Access token is kept strictly in memory (never localStorage/sessionStorage).
let accessToken = null;
let refreshPromise = null;
let onSessionLost = null;

export function setAccessToken(token) {
  accessToken = token || null;
}

export function getAccessToken() {
  return accessToken;
}

export function setOnSessionLost(handler) {
  onSessionLost = handler;
}

async function parseJsonSafe(response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function buildUrl(path) {
  return `${API_BASE}${path}`;
}

/**
 * Single-flight refresh mutex:
 * Concurrent 401 responses share ONE `/api/auth/refresh` call so the browser never
 * replays an already-rotated refresh cookie and triggers false-positive reuse revocation.
 */
export async function refreshSessionSingleFlight() {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    let response;
    try {
      response = await fetch(buildUrl('/api/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
        },
      });
    } catch {
      throw new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Unable to reach the server. Please check your connection.',
      });
    }

    const payload = await parseJsonSafe(response);
    if (!response.ok) {
      setAccessToken(null);
      throw normalizeApiError(response, payload);
    }

    setAccessToken(payload.accessToken);
    return payload;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

const SKIP_REFRESH_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
]);

export async function apiRequest(
  path,
  { method = 'GET', body, headers = {}, signal = undefined, _retried = false } = {}
) {
  const requestHeaders = {
    Accept: 'application/json',
    ...headers,
  };

  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
  }
  if (accessToken) {
    requestHeaders.Authorization = `Bearer ${accessToken}`;
  }

  let response;
  try {
    response = await fetch(buildUrl(path), {
      method,
      headers: requestHeaders,
      credentials: 'include',
      signal,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach the server. Check your connection and try again.',
    });
  }

  const payload = await parseJsonSafe(response);

  if (response.status === 401 && !_retried && !SKIP_REFRESH_PATHS.has(path)) {
    try {
      await refreshSessionSingleFlight();
      return apiRequest(path, { method, body, headers, signal, _retried: true });
    } catch (refreshError) {
      setAccessToken(null);
      if (onSessionLost) {
        onSessionLost();
      }
      throw refreshError;
    }
  }

  if (!response.ok) {
    throw normalizeApiError(response, payload);
  }

  return payload;
}

