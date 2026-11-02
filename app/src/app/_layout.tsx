import { useEffect, useRef } from 'react';
import { Stack, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { isSpikesEnabled } from '../config/env';
import { ThemeProvider } from '../theme';

// Hold splash screen until bundled fonts are ready (Rule: design-system.md §4)
SplashScreen.preventAutoHideAsync().catch(() => {
  // Splash screen auto hide already prevented or running in non-native environment
});

export default function RootLayout() {
  const router = useRouter();
  const handledColdStart = useRef(false);

  // Bundle Plus Jakarta Sans and Material Symbols Outlined TrueType fonts inside the app
  const [fontsLoaded, fontError] = useFonts({
    'PlusJakartaSans-Regular': require('../../assets/fonts/PlusJakartaSans-Regular.ttf'),
    'PlusJakartaSans-Medium': require('../../assets/fonts/PlusJakartaSans-Medium.ttf'),
    'PlusJakartaSans-SemiBold': require('../../assets/fonts/PlusJakartaSans-SemiBold.ttf'),
    'PlusJakartaSans-Bold': require('../../assets/fonts/PlusJakartaSans-Bold.ttf'),
    MaterialSymbolsOutlined: require('../../assets/fonts/MaterialSymbolsOutlined.ttf'),
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {
        // Ignore failure to hide splash screen
      });
    }
  }, [fontsLoaded, fontError]);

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
        <Stack>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="showcase" options={{ headerShown: false }} />
          <Stack.Screen name="spike-push" options={{ title: 'Spike S2: Push' }} />
          <Stack.Screen name="spike-s3" options={{ title: 'Spike S3: Deep Link' }} />
          <Stack.Screen name="login" options={{ title: 'Login' }} />
          <Stack.Screen name="magic" options={{ title: 'Magic Link' }} />
          <Stack.Screen name="reset" options={{ title: 'Password Reset' }} />
        </Stack>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
