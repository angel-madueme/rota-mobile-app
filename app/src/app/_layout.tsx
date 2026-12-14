import { useEffect, useRef } from 'react';
import { Stack, useRouter, usePathname } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { isSpikesEnabled } from '../config/env';
import { ThemeProvider } from '../theme';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../lib/queryClient';
import { useAuthStore } from '../lib/authStore';
import { hydratePendingInvite } from '../lib/pendingInviteStore';
import { RemovedNoticeHost } from '../components/rota/people/RemovedFromTeamDialog';
import { ShiftFormHost } from '../components/rota/scheduling/ShiftFormModal';

// Hold splash screen until bundled fonts and auth state are ready (Rule: design-system.md §4)
SplashScreen.preventAutoHideAsync().catch(() => {
  // Splash screen auto hide already prevented or running in non-native environment
});

export default function RootLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const handledColdStart = useRef(false);

  const status = useAuthStore((s) => s.status);
  const bootstrap = useAuthStore((s) => s.bootstrap);

  // Trigger auth session bootstrap and pending invite hydration on launch
  useEffect(() => {
    bootstrap();
    void hydratePendingInvite();
  }, [bootstrap]);

  // Bundle Plus Jakarta Sans TrueType fonts inside the app
  const [fontsLoaded, fontError] = useFonts({
    'PlusJakartaSans-Regular': require('../../assets/fonts/PlusJakartaSans-Regular.ttf'),
    'PlusJakartaSans-Medium': require('../../assets/fonts/PlusJakartaSans-Medium.ttf'),
    'PlusJakartaSans-SemiBold': require('../../assets/fonts/PlusJakartaSans-SemiBold.ttf'),
    'PlusJakartaSans-Bold': require('../../assets/fonts/PlusJakartaSans-Bold.ttf'),

  });

  // Keep native splash screen visible until bundled fonts are ready (Rule: design-system.md §4)
  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {
        // Ignore failure to hide splash screen
      });
    }
  }, [fontsLoaded, fontError]);

  // React when store flips to signedOut mid-session (e.g. token refresh failure or session termination)
  useEffect(() => {
    if (status === 'loading') return;

    const isPublicRoute =
      pathname === '/login' ||
      pathname === '/signup' ||
      pathname === '/onboarding' ||
      pathname === '/check-email' ||
      pathname === '/verify-email-needed' ||
      pathname === '/magic' ||
      pathname === '/reset' ||
      pathname === '/invite' ||
      pathname === '/showcase' ||
      pathname === '/spike-push' ||
      pathname === '/spike-s3' ||
      pathname === '/+not-found';

    if (status === 'signedOut' && !isPublicRoute && pathname !== '/') {
      router.replace('/login');
    }
  }, [status, pathname, router]);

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

  if (!fontsLoaded && !fontError) {
    return null;
  }

  const showRemovalDialog =
    status === 'signedIn' &&
    (pathname === '/create-team' ||
      pathname === '/start' ||
      pathname === '/invites' ||
      pathname === '/swaps' ||
      pathname === '/home' ||
      pathname.startsWith('/home/'));

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <ShiftFormHost>
            <RemovedNoticeHost showDialog={showRemovalDialog}>
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="index" />
                <Stack.Screen name="onboarding" options={{ headerShown: false }} />
                <Stack.Screen name="start" options={{ headerShown: false }} />
                <Stack.Screen name="invites" options={{ headerShown: false }} />
                <Stack.Screen name="home" />
                <Stack.Screen name="swaps" options={{ headerShown: false }} />
                <Stack.Screen name="create-team" />
                <Stack.Screen name="login" />
                <Stack.Screen name="signup" />
                <Stack.Screen name="check-email" />
                <Stack.Screen name="verify-email-needed" />
                <Stack.Screen name="showcase" />
                <Stack.Screen name="spike-push" options={{ headerShown: false }} />
                <Stack.Screen name="spike-s3" options={{ headerShown: false }} />
                <Stack.Screen name="magic" options={{ headerShown: false }} />
                <Stack.Screen name="reset" options={{ headerShown: false }} />
                <Stack.Screen name="invite" options={{ headerShown: false }} />
                <Stack.Screen name="+not-found" options={{ headerShown: false }} />
              </Stack>
            </RemovedNoticeHost>
          </ShiftFormHost>
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
