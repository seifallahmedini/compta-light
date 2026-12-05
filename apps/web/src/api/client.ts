export interface Problem {
  status: number;
  title?: string;
  code?: string;
  errors?: { path: string; message: string }[];
  details?: unknown;
}

export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.title ?? `Erreur ${problem.status}`);
    this.name = 'ApiError';
  }
  get status() {
    return this.problem.status;
  }
}

export const UNAUTHORIZED_EVENT = 'compta:unauthorized';

const BASE = '/api';

/** JSON fetch against the API. Throws ApiError on non-2xx; signals a 401 so the app can go to login. */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? 'GET',
    credentials: 'include',
    // FormData sets its own multipart content type (file uploads).
    headers:
      init.body === undefined || init.body instanceof FormData
        ? {}
        : { 'content-type': 'application/json' },
    body:
      init.body === undefined
        ? undefined
        : init.body instanceof FormData
          ? init.body
          : JSON.stringify(init.body),
  });
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const problem = { status: res.status, ...(data as object) } as Problem;
    if (res.status === 401 && path !== '/auth/login') {
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
    }
    throw new ApiError(problem);
  }
  return data as T;
}
