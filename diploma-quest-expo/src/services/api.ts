import { clearCookie, getCookie, getServerUrl, setCookie, setServerUrl } from './session';
import type {
  AdminStatus,
  AdminUsers,
  ApiUser,
  BootstrapModel,
  ImportedRecord,
  MutationResult,
} from '@/types/api';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export class NetworkError extends Error {
  constructor() {
    super('Cannot reach the server. Check the server URL and your connection.');
    this.name = 'NetworkError';
  }
}

let cachedServerUrl: string | null = null;

export async function currentServerUrl(): Promise<string> {
  cachedServerUrl ??= await getServerUrl();
  return cachedServerUrl;
}

export async function switchServerUrl(raw: string): Promise<string> {
  cachedServerUrl = await setServerUrl(raw);
  return cachedServerUrl;
}

function extractSessionCookie(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const match = /(?:^|,\s*)(?:dq_session=[^;]*)/.exec(headerValue);
  return match ? match[0].split(',').pop()!.trim() : null;
}

export interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  skipCookie?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const base = await currentServerUrl();
  const url = `${base}/api/${path}`;
  const headers: Record<string, string> = {};
  let cookie: string | null = null;
  if (options.method === 'POST') headers['Content-Type'] = 'application/json';
  if (!options.skipCookie) {
    cookie = await getCookie();
    if (cookie) headers.Cookie = cookie;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      credentials: 'include',
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new NetworkError();
  }

  const setCookieHeader =
    response.headers.getSetCookie?.().join(', ') ?? response.headers.get('set-cookie') ?? null;
  const fresh = extractSessionCookie(setCookieHeader);
  if (options.method === 'POST' && (path === 'login' || path === 'setup' || path === 'register')) {
    if (fresh) await setCookie(fresh);
  }
  if (path === 'logout') await clearCookie();

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError('Unexpected server response', response.status);
  }
  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : 'Request failed';
    if (response.status === 401) await clearCookie();
    throw new ApiError(message, response.status);
  }
  return payload as T;
}

export const api = {
  bootstrap: () => request<BootstrapModel>('bootstrap'),

  setup: (username: string, password: string) =>
    request<{ ok: boolean }>('setup', { method: 'POST', body: { username, password } }),

  login: (username: string, password: string) =>
    request<{ ok: boolean }>('login', { method: 'POST', body: { username, password } }),

  register: (username: string, password: string, invite: string, name: string) =>
    request<{ ok: boolean }>('register', {
      method: 'POST',
      body: { username, password, invite, name },
    }),

  logout: () => request<{ ok: boolean }>('logout', { method: 'POST', body: {} }),

  birthday: () => request<BootstrapModel['birthday']>('birthday'),
  birthdayViewed: (eventId: string) =>
    request<BootstrapModel['birthday']>('birthday/viewed', { method: 'POST', body: { eventId } }),
  birthdayDismiss: (eventId: string) =>
    request<BootstrapModel['birthday']>('birthday/dismiss', { method: 'POST', body: { eventId } }),
  birthdayPreview: () => request<BootstrapModel['birthday']>('admin/birthday-preview'),

  onboardingComplete: () => request<{ ok: boolean }>('onboarding/complete', { method: 'POST', body: {} }),

  profile: (name: string, avatar: string) =>
    request<{ ok: boolean }>('profile', { method: 'POST', body: { name, avatar } }),

  focus: () => request<MutationResult>('focus', { method: 'POST', body: {} }),
  practice: (courseId: string, index: number) =>
    request<MutationResult>('practice', { method: 'POST', body: { course_id: courseId, index } }),
  weekly: () => request<MutationResult>('weekly', { method: 'POST', body: {} }),
  redeem: (id: string) => request<MutationResult>('redeem', { method: 'POST', body: { id } }),

  importPreview: (csv: string) =>
    request<{ matched: unknown[]; unknown: string[] }>('import/preview', {
      method: 'POST',
      body: { csv },
    }),
  importStage: (csv: string) =>
    request<{ records: ImportedRecord[]; unknown: string[]; note: string }>('import/stage', {
      method: 'POST',
      body: { csv },
    }),

  evidence: (input: { course_id: string; status: string; grade?: string; source?: string; file?: string }) =>
    request<{ id: string; course: string; state: string; attached: boolean }>('evidence', {
      method: 'POST',
      body: input,
    }),

  adminStatus: () => request<AdminStatus>('admin/status'),
  adminUsers: () => request<AdminUsers>('admin/users'),
  invite: () => request<MutationResult>('invite', { method: 'POST', body: {} }),
  fund: () => request<MutationResult>('fund', { method: 'POST', body: {} }),
  evidenceReview: (id: string, decision: 'accept' | 'reject') =>
    request<MutationResult>('evidence/review', { method: 'POST', body: { id, decision } }),
  milestone: (id: string) => request<MutationResult>('milestone', { method: 'POST', body: { id } }),
  fulfill: (id: string) => request<MutationResult>('fulfill', { method: 'POST', body: { id } }),
};

export type Api = typeof api;

export type { ApiUser };
