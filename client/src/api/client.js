// Axios wrapper: one base URL, one token header and one error shape for the whole app.
import axios from 'axios';

export const TOKEN_KEY = 'vaultsearch.token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

// Asset URLs come back as /api/assets/...; the axios baseURL already ends with /api.
export function apiPath(url) {
  return String(url ?? '').replace(/^\/api(?=\/)/, '');
}

// Every failure the UI sees has this shape, even a network failure.
export class ApiError extends Error {
  constructor({ code, message, details, status }) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
    this.status = status;
  }
}

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  const token = getToken();
  // The server decides what the token means; the client only attaches it.
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    // An aborted request is expected while typing; it is not a failure to show.
    if (axios.isCancel(error)) return Promise.reject(error);

    const body = error.response?.data?.error;

    const normalized = new ApiError({
      code: body?.code ?? (error.response ? 'INTERNAL_ERROR' : 'NETWORK_ERROR'),
      message:
        body?.message ?? (error.response ? 'Something went wrong.' : 'Cannot reach the server.'),
      details: body?.details,
      status: error.response?.status ?? 0,
    });

    // A 401 while a token existed means the session died. Login failures have no
    // stored token, so they stay on the form and show the server message.
    if (normalized.status === 401 && getToken()) {
      setToken(null);
      window.dispatchEvent(new Event('auth:unauthorized'));
    }

    return Promise.reject(normalized);
  },
);
