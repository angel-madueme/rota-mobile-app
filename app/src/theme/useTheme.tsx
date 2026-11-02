/**
 * ROTA — useTheme Hook & Context
 * Provides access to the active design system theme (light / dark).
 * Follows system preference by default, with optional explicit mode override.
 * Automatically synchronizes Android root window background with theme background.
 */

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import * as SystemUI from 'expo-system-ui';
import { Theme, lightTheme, darkTheme } from './theme';

export type ThemeMode = 'light' | 'dark' | 'system';

interface ThemeContextValue {
  theme: Theme;
  isDark: boolean;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: React.ReactNode;
  initialMode?: ThemeMode;
}

export function ThemeProvider({ children, initialMode = 'system' }: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [mode, setMode] = useState<ThemeMode>(initialMode);

  const isDark = useMemo(() => {
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    return systemScheme === 'dark';
  }, [mode, systemScheme]);

  const theme = useMemo(() => (isDark ? darkTheme : lightTheme), [isDark]);

  useEffect(() => {
    // Keep root window background in sync with theme so navigation bar area matches theme
    SystemUI.setBackgroundColorAsync(theme.colors.background).catch(() => {
      // Ignore errors in non-native or testing environments
    });
  }, [theme.colors.background]);

  const value = useMemo(
    () => ({
      theme,
      isDark,
      mode,
      setMode,
    }),
    [theme, isDark, mode]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  const systemScheme = useColorScheme();

  if (context) {
    return context;
  }

  // Fallback when outside ThemeProvider
  const isDark = systemScheme === 'dark';
  return {
    theme: isDark ? darkTheme : lightTheme,
    isDark,
    mode: 'system',
    setMode: () => {
      // No-op outside provider
    },
  };
}
