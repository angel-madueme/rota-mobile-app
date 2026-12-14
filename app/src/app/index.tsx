/**
 * ROTA — Root Index Route & Auth Gate
 * Displays Splash screen for at least 600ms on cold launch while session restore
 * and the onboarding-seen storage read complete.
 * Routing decision:
 *   - Signed in: /home
 *   - Not signed in and onboarding seen: /login
 *   - Not signed in and onboarding not seen: /onboarding
 */

import React, { useEffect, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { useAuthStore } from '../lib/authStore';
import { hasSeenOnboarding } from '../lib/onboardingStore';
import {
  clearPendingInvite,
  hydratePendingInvite,
  isPendingInviteExpired,
  usePendingInviteStore,
} from '../lib/pendingInviteStore';
import { Splash } from '../components/brand/Splash';
import { useMeQuery } from '../lib/teams';

export default function IndexRoute() {
  const router = useRouter();
  const status = useAuthStore((s) => s.status);
  const pendingToken = usePendingInviteStore((s) => s.token);
  const pendingSavedAt = usePendingInviteStore((s) => s.savedAt);
  const [minTimeElapsed, setMinTimeElapsed] = useState(false);
  const [hasSeen, setHasSeen] = useState<boolean | null>(null);
  const [inviteHydrated, setInviteHydrated] = useState(false);

  // TanStack Query for /me when signedIn
  const { data: meData, isLoading: meLoading } = useMeQuery();

  // Hold splash screen for at least 600ms to prevent visual flickering
  useEffect(() => {
    const timer = setTimeout(() => {
      setMinTimeElapsed(true);
    }, 600);
    return () => clearTimeout(timer);
  }, []);

  // Read onboarding flag and hydrate pending invite from SecureStore
  useEffect(() => {
    let mounted = true;
    Promise.all([hasSeenOnboarding(), hydratePendingInvite()]).then(([seen]) => {
      if (mounted) {
        setHasSeen(seen);
        setInviteHydrated(true);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Navigate once minimum time has elapsed, auth bootstrap is settled, and storage flags are read
  useEffect(() => {
    if (!minTimeElapsed || status === 'loading' || hasSeen === null || !inviteHydrated) {
      return;
    }

    if (pendingToken) {
      if (!isPendingInviteExpired(pendingSavedAt)) {
        // Pending invite takes precedence over Create Team, Home, Login, and Onboarding
        router.replace('/invite' as Href);
        return;
      }
      void clearPendingInvite();
    }

    if (status === 'signedIn') {
      if (meData?.memberships && meData.memberships.length === 0) {
        const { firstRunSkippedUserId, user, setNeedsFirstRunCheck } = useAuthStore.getState();
        if (firstRunSkippedUserId && firstRunSkippedUserId === user?.id) {
          setNeedsFirstRunCheck(false);
          router.replace('/home' as Href);
        } else {
          setNeedsFirstRunCheck(false);
          router.replace('/start' as Href);
        }
      } else {
        if (meData?.memberships && meData.memberships.length > 0) {
          useAuthStore.getState().clearFirstRunSkip();
          useAuthStore.getState().setActiveTeamId(meData.memberships[0].teamId);
        }
        router.replace('/home' as Href);
      }
    } else if (hasSeen) {
      router.replace('/login');
    } else {
      router.replace('/onboarding');
    }
  }, [
    minTimeElapsed,
    status,
    hasSeen,
    inviteHydrated,
    pendingToken,
    pendingSavedAt,
    meData,
    router,
  ]);

  return (
    <Splash
      isWaking={status === 'loading' || (status === 'signedIn' && meLoading && !meData)}
      testID="auth-gate-splash"
    />
  );
}
