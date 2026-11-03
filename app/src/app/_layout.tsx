import { useEffect, useRef } from 'react';
import { Stack, useRouter, usePathname } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { isSpikesEnabled } from '../config/env';
import { ThemeProvider } from '../theme';
import { useAuthStore } from '../lib/authStore';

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

  // Trigger auth session bootstrap on launch
  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  // Bundle Plus Jakarta Sans and Material Symbols Outlined TrueType fonts inside the app
  const [fontsLoaded, fontError] = useFonts({
    'PlusJakartaSans-Regular': require('../../assets/fonts/PlusJakartaSans-Regular.ttf'),
    'PlusJakartaSans-Medium': require('../../assets/fonts/PlusJakartaSans-Medium.ttf'),
    'PlusJakartaSans-SemiBold': require('../../assets/fonts/PlusJakartaSans-SemiBold.ttf'),
    'PlusJakartaSans-Bold': require('../../assets/fonts/PlusJakartaSans-Bold.ttf'),
    MaterialSymbolsOutlined: require('../../assets/fonts/MaterialSymbolsOutlined.ttf'),
  });

  // Keep native splash screen visible until both fonts are loaded and auth status is resolved (no screen flash)
  useEffect(() => {
    if ((fontsLoaded || fontError) && status !== 'loading') {
      SplashScreen.hideAsync().catch(() => {
        // Ignore failure to hide splash screen
      });
    }
  }, [fontsLoaded, fontError, status]);

  // React when store flips to signedOut mid-session (e.g. token refresh failure or session termination)
  useEffect(() => {
    if (status === 'loading') return;

    const isPublicRoute =
      pathname === '/login' ||
      pathname === '/signup' ||
      pathname === '/check-email' ||
      pathname === '/verify-email-needed' ||
      pathname === '/magic' ||
      pathname === '/reset' ||
      pathname === '/showcase' ||
      pathname === '/spike-push' ||
      pathname === '/spike-s3';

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

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="home" />
          <Stack.Screen name="login" />
          <Stack.Screen name="signup" />
          <Stack.Screen name="check-email" />
          <Stack.Screen name="verify-email-needed" />
          <Stack.Screen name="showcase" />
          <Stack.Screen name="spike-push" options={{ title: 'Spike S2: Push', headerShown: true }} />
          <Stack.Screen name="spike-s3" options={{ title: 'Spike S3: Deep Link', headerShown: true }} />
          <Stack.Screen name="magic" options={{ title: 'Magic Link', headerShown: true }} />
          <Stack.Screen name="reset" options={{ title: 'Password Reset', headerShown: true }} />
        </Stack>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
