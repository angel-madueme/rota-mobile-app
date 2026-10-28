import { useEffect, useRef } from 'react';
import { Stack, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { isSpikesEnabled } from '../config/env';

export default function RootLayout() {
  const router = useRouter();
  const handledColdStart = useRef(false);

  useEffect(() => {
    // When the flag is on, make a push tapped from a closed app land on the spike-push screen so the tap is visible.
    // Real push routing replaces this later in Phase 10 / Milestone 4 (PRD FR-PUSH-04).
    // Do nothing when the flag is off.
    if (!isSpikesEnabled()) {
      return;
    }

    if (handledColdStart.current) {
      return;
    }

    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response && !handledColdStart.current) {
          handledColdStart.current = true;
          router.push('/spike-push');
        }
      })
      .catch(() => {
        // Ignore notification retrieval error
      });
  }, [router]);

  return (
    <Stack>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="spike-push" options={{ title: 'Spike S2: Push' }} />
      <Stack.Screen name="spike-s3" options={{ title: 'Spike S3: Deep Link' }} />
      <Stack.Screen name="login" options={{ title: 'Login' }} />
      <Stack.Screen name="magic" options={{ title: 'Magic Link' }} />
      <Stack.Screen name="reset" options={{ title: 'Password Reset' }} />
    </Stack>
  );
}
