import * as SecureStore from 'expo-secure-store';

export const DEFAULT_SERVER_URL = 'https://quest.pixelthis.app/';

const SERVER_KEY = 'dq_server_url';
const COOKIE_KEY = 'dq_session_cookie';

export async function getServerUrl(): Promise<string> {
  const stored = await SecureStore.getItemAsync(SERVER_KEY);
  return normalizeServerUrl(stored ?? DEFAULT_SERVER_URL);
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_SERVER_URL;
  const isHttp = /^http:\/\//.test(trimmed);
  if (isHttp) {
    // Dev builds may target a local server through the emulator loopback.
    // Production stays HTTPS-only, matching the project's device rules.
    const host = /^https?:\/\/([^/:?#]+)/.exec(trimmed)?.[1] ?? '';
    const loopback = ['localhost', '127.0.0.1', '10.0.2.2'].includes(host);
    if (!(__DEV__ && loopback)) throw new Error('Server URL must use HTTPS');
  }
  return trimmed;
}

export async function setServerUrl(raw: string): Promise<string> {
  const normalized = normalizeServerUrl(raw);
  await SecureStore.setItemAsync(SERVER_KEY, normalized);
  // A different server means the old session cookie is meaningless there.
  await clearCookie();
  return normalized;
}

export async function getCookie(): Promise<string | null> {
  return SecureStore.getItemAsync(COOKIE_KEY);
}

export async function setCookie(value: string): Promise<void> {
  await SecureStore.setItemAsync(COOKIE_KEY, value);
}

export async function clearCookie(): Promise<void> {
  await SecureStore.deleteItemAsync(COOKIE_KEY);
}
