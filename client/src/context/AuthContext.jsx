// Session owner: restores the token, exposes login/register/logout and isAdmin.
import { useCallback, useEffect, useMemo, useState } from 'react';
import * as authApi from '../api/auth.js';
import { getToken, setToken } from '../api/client.js';
import { AuthContext } from './authContext.js';

export function AuthProvider({ children }) {
  const [session, setSession] = useState({ user: null, organization: null, token: getToken() });
  // Only a stored token needs a restore request, so the app does not flash a spinner.
  const [loading, setLoading] = useState(Boolean(getToken()));

  const clearSession = useCallback(() => {
    setToken(null);
    setSession({ user: null, organization: null, token: null });
  }, []);

  const applySession = useCallback(({ token, user, organization = null }) => {
    setToken(token);
    setSession({ token, user, organization });
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function restore() {
      if (!getToken()) {
        setLoading(false);
        return;
      }
      try {
        const profile = await authApi.me();
        if (!cancelled) {
          setSession({
            token: getToken(),
            user: profile.user,
            organization: profile.organization,
          });
        }
      } catch {
        // An expired or revoked token lands here; the interceptor already removed it.
        if (!cancelled) clearSession();
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    restore();
    return () => {
      cancelled = true;
    };
  }, [clearSession]);

  // The axios interceptor cannot navigate, so it announces the event instead.
  useEffect(() => {
    const handleUnauthorized = () => clearSession();
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, [clearSession]);

  const login = useCallback(
    async (email, password) => {
      const data = await authApi.login({ email, password });
      // /auth/login returns no organization. The next /auth/me restores it, and the
      // layout only shows the name, so no extra request is needed here.
      applySession({ token: data.token, user: data.user, organization: null });
      return data;
    },
    [applySession],
  );

  const register = useCallback(
    async (payload) => {
      const data = await authApi.register(payload);
      applySession({
        token: data.token,
        user: data.user,
        organization: data.organization,
      });
      return data;
    },
    [applySession],
  );

  const logout = useCallback(() => clearSession(), [clearSession]);

  const value = useMemo(
    () => ({
      user: session.user,
      organization: session.organization,
      token: session.token,
      loading,
      isAdmin: session.user?.role === 'admin',
      login,
      register,
      logout,
    }),
    [session, loading, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
