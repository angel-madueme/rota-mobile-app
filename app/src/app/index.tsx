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
import { useRouter } from 'expo-router';
import { useAuthStore } from '../lib/authStore';
import { hasSeenOnboarding } from '../lib/onboardingStore';
import { Splash } from '../components/brand/Splash';

export default function IndexRoute() {
  const router = useRouter();
  const status = useAuthStore((s) => s.status);
  const [minTimeElapsed, setMinTimeElapsed] = useState(false);
  const [hasSeen, setHasSeen] = useState<boolean | null>(null);

  // Hold splash screen for at least 600ms to prevent visual flickering
  useEffect(() => {
    const timer = setTimeout(() => {
      setMinTimeElapsed(true);
    }, 600);
    return () => clearTimeout(timer);
  }, []);

  // Read onboarding flag from SecureStore
  useEffect(() => {
    let mounted = true;
    hasSeenOnboarding().then((seen) => {
      if (mounted) {
        setHasSeen(seen);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Navigate once minimum time has elapsed, auth bootstrap is settled, and flag is read
  useEffect(() => {
    if (!minTimeElapsed || status === 'loading' || hasSeen === null) {
      return;
    }

    if (status === 'signedIn') {
      router.replace('/home');
    } else if (hasSeen) {
      router.replace('/login');
    } else {
      router.replace('/onboarding');
    }
  }, [minTimeElapsed, status, hasSeen, router]);

  return <Splash isWaking={status === 'loading'} testID="auth-gate-splash" />;
}
