import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { setAccessToken, setOnSessionLost } from '@/lib/apiClient';
import {
  changePasswordRequest,
  demoLoginRequest,
  loginRequest,
  logoutRequest,
  refreshRequest,
} from './authApi';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  // Holds the in-flight or settled bootstrap promise so React 19 StrictMode
  // double-mounts share ONE /api/auth/refresh call AND always settle loading state.
  const bootstrapPromiseRef = useRef(null);

  const clearAuthState = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setOnSessionLost(clearAuthState);
    return () => setOnSessionLost(null);
  }, [clearAuthState]);

  useEffect(() => {
    let active = true;

    if (!bootstrapPromiseRef.current) {
      bootstrapPromiseRef.current = refreshRequest()
        .then((data) => ({ ok: true, user: data?.user || null }))
        .catch(() => ({ ok: false, user: null }));
    }

    bootstrapPromiseRef.current
      .then((result) => {
        if (!active) return;
        if (result.ok && result.user) {
          setUser(result.user);
        } else {
          clearAuthState();
        }
      })
      .finally(() => {
        if (active) {
          setIsBootstrapping(false);
        }
      });

    return () => {
      active = false;
    };
  }, [clearAuthState]);

  const login = useCallback(
    async ({ phone, password }) => {
      const data = await loginRequest({
        phone,
        password,
        deviceLabel: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 80) : undefined,
      });
      queryClient.clear();
      setAccessToken(data.accessToken);
      setUser(data.user);
      return data.user;
    },
    [queryClient]
  );

  const demoLogin = useCallback(
    async (roleCode) => {
      const data = await demoLoginRequest({
        roleCode,
        deviceLabel: typeof navigator !== 'undefined' ? `Demo ${roleCode} · ${navigator.userAgent.slice(0, 48)}` : undefined,
      });
      queryClient.clear();
      setAccessToken(data.accessToken);
      setUser(data.user);
      return data.user;
    },
    [queryClient]
  );

  const changePassword = useCallback(
    async (payload) => {
      const data = await changePasswordRequest(payload);
      queryClient.clear();
      setAccessToken(data.accessToken);
      setUser(data.user);
      return data.user;
    },
    [queryClient]
  );

  const logout = useCallback(async () => {
    try {
      await logoutRequest();
    } finally {
      clearAuthState();
    }
  }, [clearAuthState]);

  const permissionSet = useMemo(() => new Set(user?.permissions || []), [user]);
  const roleSet = useMemo(() => new Set(user?.roles || []), [user]);

  const hasPermission = useCallback((code) => permissionSet.has(code), [permissionSet]);
  const hasAnyPermission = useCallback(
    (...codes) => codes.some((code) => permissionSet.has(code)),
    [permissionSet]
  );
  const hasRole = useCallback((code) => roleSet.has(code), [roleSet]);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isBootstrapping,
      login,
      demoLogin,
      changePassword,
      logout,
      hasPermission,
      hasAnyPermission,
      hasRole,
    }),
    [user, isBootstrapping, login, demoLogin, changePassword, logout, hasPermission, hasAnyPermission, hasRole]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}
