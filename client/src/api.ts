export const API_ORIGIN = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') || '';
const API_BASE = `${API_ORIGIN}/api`;

export function getStoredToken(): string | null {
  return localStorage.getItem('doseping_token');
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem('doseping_token', token);
  else localStorage.removeItem('doseping_token');
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const missingBackend =
      res.status === 405 && !API_ORIGIN && !window.location.hostname.includes('localhost');
    const err = new Error(
      missingBackend
        ? 'Backend server is not connected yet. Deploy server/ on Render and set VITE_API_URL in Vercel.'
        : data.error || `Request failed (${res.status})`
    ) as Error & {
      status?: number;
      data?: Record<string, unknown>;
    };
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data as T;
}
