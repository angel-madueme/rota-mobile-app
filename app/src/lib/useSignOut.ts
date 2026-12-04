/**
 * ROTA — Shared Sign-Out Hook (Phase 18b)
 * Ensures Settings and Create Team execute the exact same sign-out flow:
 * clearing pending invites, local tokens, query cache, and navigating to /login.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { useAuthStore } from './authStore';

export function useSignOut() {
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const logoutAll = useAuthStore((s) => s.logoutAll);

  const [loggingOut, setLoggingOut] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleLogout = useCallback(async () => {
    if (loggingOut || loggingOutAll) return;
    setLoggingOut(true);
    try {
      await logout();
      router.replace('/login');
    } finally {
      if (mountedRef.current) {
        setLoggingOut(false);
      }
    }
  }, [loggingOut, loggingOutAll, logout, router]);

  const handleLogoutAll = useCallback(async () => {
    if (loggingOut || loggingOutAll) return;
    setLoggingOutAll(true);
    try {
      await logoutAll();
      router.replace('/login');
    } finally {
      if (mountedRef.current) {
        setLoggingOutAll(false);
      }
    }
  }, [loggingOut, loggingOutAll, logoutAll, router]);

  return {
    loggingOut,
    loggingOutAll,
    isSigningOut: loggingOut || loggingOutAll,
    handleLogout,
    handleLogoutAll,
  };
}
