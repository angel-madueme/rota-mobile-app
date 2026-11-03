/**
 * ROTA — Root Index Route
 * Routes to /home if signed in, or /login if signed out.
 * Displays loading spinner while auth state is initializing.
 */

import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../lib/authStore';
import { useTheme } from '../theme';
import { CircularProgress } from '../components/feedback/CircularProgress';

export default function IndexRoute() {
  const router = useRouter();
  const { theme } = useTheme();
  const status = useAuthStore((s) => s.status);

  useEffect(() => {
    if (status === 'signedIn') {
      router.replace('/home');
    } else if (status === 'signedOut') {
      router.replace('/login');
    }
  }, [status, router]);

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background },
      ]}
    >
      <CircularProgress size={40} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
