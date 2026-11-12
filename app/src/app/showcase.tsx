/**
 * ROTA — Component Showcase (Sub-Phase 10a-1)
 * Visual verification screen for theme tokens and base components.
 * Gated strictly behind isSpikesEnabled(). Removed prior to production build.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { isSpikesEnabled } from '../config/env';
import { useTheme } from '../theme';
import { Screen } from '../components/layout/Screen';
import { Icon } from '../components/core/Icon';
import { Button } from '../components/actions/Button';
import { TextField } from '../components/inputs/TextField';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { Alert } from '../components/feedback/Alert';
import { EmptyState } from '../components/feedback/EmptyState';
import { CircularProgress } from '../components/feedback/CircularProgress';
import * as SecureStore from 'expo-secure-store';

export default function ComponentShowcaseScreen() {
  const router = useRouter();
  const { theme, isDark, mode, setMode } = useTheme();

  // Component local interactive state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [hasError, setHasError] = useState(false);
  const [showAlert, setShowAlert] = useState(true);
  const [secureStoreResult, setSecureStoreResult] = useState<string | null>(null);
  const [secureStoreTesting, setSecureStoreTesting] = useState(false);

  const runSecureStoreTest = async () => {
    setSecureStoreTesting(true);
    setSecureStoreResult(null);
    try {
      const testKey = '__spike_native_test__';
      const testVal = 'spike_test_value_' + Date.now();
      await SecureStore.setItemAsync(testKey, testVal);
      const readVal = await SecureStore.getItemAsync(testKey);
      await SecureStore.deleteItemAsync(testKey);
      const postDeleteVal = await SecureStore.getItemAsync(testKey);
      if (readVal === testVal && postDeleteVal === null) {
        setSecureStoreResult('pass');
      } else {
        setSecureStoreResult(`fail (mismatch: read=${readVal}, afterDelete=${postDeleteVal})`);
      }
    } catch (err) {
      setSecureStoreResult(`fail (${err instanceof Error ? err.message : String(err)})`);
    } finally {
      setSecureStoreTesting(false);
    }
  };

  if (!isSpikesEnabled()) {
    return null;
  }

  const toggleThemeMode = () => {
    if (mode === 'light') {
      setMode('dark');
    } else if (mode === 'dark') {
      setMode('system');
    } else {
      setMode('light');
    }
  };

  return (
    <Screen
      topAppBar={
        <TopAppBar
          title="Component Showcase"
          subtitle={`Theme: ${mode} (${isDark ? 'Dark' : 'Light'})`}
          onNav={() => router.back()}
          actions={[
            {
              icon: isDark ? 'light_mode' : 'dark_mode',
              label: 'Toggle theme',
              onPress: toggleThemeMode,
            },
          ]}
        />
      }
      scrollable
      baseBottomPadding={40}
      contentContainerStyle={[
        styles.content,
        { padding: theme.spacing.screenPadding },
      ]}
    >
      {/* Theme mode switcher banner */}
      <View style={styles.section}>
        <Text
          style={[
            styles.sectionTitle,
            {
              fontFamily: theme.typography.titleLarge.fontFamily,
              fontSize: theme.typography.titleLarge.fontSize,
              color: theme.colors.onBackground,
            },
          ]}
        >
          Theme Mode
        </Text>
        <View style={styles.row}>
          <Button
            variant={mode === 'light' ? 'filled' : 'outlined'}
            size="small"
            onPress={() => setMode('light')}
          >
            Light
          </Button>
          <Button
            variant={mode === 'dark' ? 'filled' : 'outlined'}
            size="small"
            onPress={() => setMode('dark')}
          >
            Dark
          </Button>
          <Button
            variant={mode === 'system' ? 'filled' : 'outlined'}
            size="small"
            onPress={() => setMode('system')}
          >
            System ({isDark ? 'Dark' : 'Light'})
          </Button>
        </View>
      </View>

      {/* Brand and Exceptions Callout */}
      <View style={styles.section}>
        <Alert
          tone="info"
          title="Design System & Exceptions Active"
        >
          Preserves AX-01 (filled cyan button with white text), AX-02 (resting outline-variant borders with visible labels), and 56dp form button height exception.
        </Alert>
      </View>

      {/* Buttons Section (Standard M3 Variants) */}
      <View style={styles.section}>
        <Text
          style={[
            styles.sectionTitle,
            {
              fontFamily: theme.typography.titleLarge.fontFamily,
              fontSize: theme.typography.titleLarge.fontSize,
              color: theme.colors.onBackground,
            },
          ]}
        >
          Buttons (Standard 40dp Variants)
        </Text>

        <View style={styles.buttonGroup}>
          <Button variant="filled" leadingIcon="add">
            Filled Primary (AX-01)
          </Button>

          <Button variant="tonal" leadingIcon="schedule">
            Tonal Button
          </Button>

          <Button variant="outlined" leadingIcon="refresh">
            Outlined Button
          </Button>

          <Button variant="elevated" leadingIcon="group">
            Elevated Button
          </Button>

          <Button variant="text" leadingIcon="close">
            Text Button
          </Button>

          <Button variant="filled" destructive leadingIcon="delete">
            Destructive Action
          </Button>

          <Button variant="filled" loading>
            Loading State
          </Button>

          <Button variant="filled" disabled>
            Disabled Button
          </Button>
        </View>
      </View>

      {/* Large Form Buttons Section (56dp Exception) */}
      <View style={styles.section}>
        <Text
          style={[
            styles.sectionTitle,
            {
              fontFamily: theme.typography.titleLarge.fontFamily,
              fontSize: theme.typography.titleLarge.fontSize,
              color: theme.colors.onBackground,
            },
          ]}
        >
          Form Buttons (56dp Large Exception)
        </Text>
        <Text
          style={[
            styles.body,
            {
              fontFamily: theme.typography.bodySmall.fontFamily,
              fontSize: theme.typography.bodySmall.fontSize,
              color: theme.colors.onSurfaceVariant,
              marginBottom: 12,
            },
          ]}
        >
          Matches textfieldHeight (56dp) with identical outer box height across all variants.
        </Text>

        <View style={styles.buttonGroup}>
          <Button variant="filled" size="large" fullWidth leadingIcon="add">
            Filled Large (56dp)
          </Button>

          <Button variant="tonal" size="large" fullWidth leadingIcon="schedule">
            Tonal Large (56dp)
          </Button>

          <Button variant="outlined" size="large" fullWidth leadingIcon="refresh">
            Outlined Large (56dp)
          </Button>

          <Button variant="elevated" size="large" fullWidth leadingIcon="group">
            Elevated Large (56dp)
          </Button>

          <Button variant="text" size="large" fullWidth leadingIcon="close">
            Text Large (56dp)
          </Button>

          <Button variant="filled" size="large" destructive fullWidth leadingIcon="delete">
            Destructive Large (56dp)
          </Button>
        </View>
      </View>

      {/* TextFields Section */}
      <View style={styles.section}>
        <Text
          style={[
            styles.sectionTitle,
            {
              fontFamily: theme.typography.titleLarge.fontFamily,
              fontSize: theme.typography.titleLarge.fontSize,
              color: theme.colors.onBackground,
            },
          ]}
        >
          Text Fields (AX-02 Compliant)
        </Text>

        <TextField
          label="Email address"
          placeholder="name@company.com"
          value={email}
          onChangeText={setEmail}
          leadingIcon="mail"
          keyboardType="email-address"
          autoCapitalize="none"
          supportingText="We will send your verification link here"
        />

        <TextField
          label="Password (min 10 characters)"
          placeholder="Enter secure password"
          value={password}
          onChangeText={setPassword}
          leadingIcon="lock"
          type="password"
          supportingText="At least 10 characters"
          error={hasError ? 'Password must be at least 10 characters' : undefined}
        />

        <Button
          variant="outlined"
          size="small"
          onPress={() => setHasError((prev) => !prev)}
        >
          Toggle Password Error State
        </Button>

        <TextField
          label="Read-only team time zone"
          value="Europe/London"
          leadingIcon="schedule"
          readOnly
          supportingText="Configured by team owner"
        />
      </View>

      {/* Alerts Section */}
      <View style={styles.section}>
        <Text
          style={[
            styles.sectionTitle,
            {
              fontFamily: theme.typography.titleLarge.fontFamily,
              fontSize: theme.typography.titleLarge.fontSize,
              color: theme.colors.onBackground,
            },
          ]}
        >
          Alerts & Feedback
        </Text>

        {showAlert && (
          <Alert
            tone="warning"
            title="Email Verification Needed"
            onClose={() => setShowAlert(false)}
          >
            Please verify your email address to access your team rota.
          </Alert>
        )}

        <Alert tone="success" title="Schedule Published">
          All team members have been notified of their upcoming shifts.
        </Alert>

        <Alert tone="error" title="Shift Overlap Detected">
          Angel is already assigned to a shift during this window (09:00–17:00).
        </Alert>

        <Alert tone="info" title="Offline Mode Active">
          Viewing cached rota data. Changes will sync when reconnected.
        </Alert>
      </View>

      {/* Empty States Section */}
      <View style={styles.section}>
        <Text
          style={[
            styles.sectionTitle,
            {
              fontFamily: theme.typography.titleLarge.fontFamily,
              fontSize: theme.typography.titleLarge.fontSize,
              color: theme.colors.onBackground,
            },
          ]}
        >
          Empty States
        </Text>

        <EmptyState
          icon="event_busy"
          title="No shifts this week"
          tone="neutral"
          actions={
            <Button leadingIcon="add">
              Add shift
            </Button>
          }
        >
          {"Add a shift or copy last week's rota to get started."}
        </EmptyState>

        <EmptyState
          icon="mark_email_read"
          title="Check your email"
          tone="primary"
          compact
          actions={
            <Button variant="outlined" leadingIcon="refresh">
              Resend link
            </Button>
          }
        >
          We sent a verification link to your inbox.
        </EmptyState>

        <EmptyState
          icon="link_off"
          title="This link is no longer valid"
          tone="error"
          compact
          actions={
            <Button leadingIcon="mail">
              Send a new link
            </Button>
          }
        >
          This link is no longer valid.
        </EmptyState>
      </View>

      {/* Secure store native module verification (10b-1 Step 0b) */}
      <View style={styles.section}>
        <Text
          style={[
            styles.sectionTitle,
            {
              fontFamily: theme.typography.titleLarge.fontFamily,
              fontSize: theme.typography.titleLarge.fontSize,
              color: theme.colors.onBackground,
            },
          ]}
        >
          Secure Store Native Test
        </Text>
        <View style={styles.row}>
          <Button
            size="medium"
            loading={secureStoreTesting}
            leadingIcon="lock"
            onPress={runSecureStoreTest}
          >
            Secure store test
          </Button>
        </View>
        {secureStoreResult && (
          <View style={{ marginTop: 12 }}>
            <Alert
              tone={secureStoreResult === 'pass' ? 'success' : 'error'}
              title={`Secure store test: ${secureStoreResult}`}
            >
              {secureStoreResult === 'pass'
                ? 'expo-secure-store successfully wrote, read, and deleted an item in Android Keystore.'
                : `Error during secure store native execution: ${secureStoreResult}`}
            </Alert>
          </View>
        )}
      </View>

      {/* Progress & Icons */}
      <View style={styles.section}>
        <Text
          style={[
            styles.sectionTitle,
            {
              fontFamily: theme.typography.titleLarge.fontFamily,
              fontSize: theme.typography.titleLarge.fontSize,
              color: theme.colors.onBackground,
            },
          ]}
        >
          Circular Progress & Icons
        </Text>

        <View style={styles.row}>
          <CircularProgress size={24} />
          <CircularProgress size={40} />
          <CircularProgress size={48} color={theme.colors.secondary} />
        </View>

        <View style={[styles.row, { marginTop: 16 }]}>
          <Icon name="calendar_month" size={24} />
          <Icon name="schedule" size={24} />
          <Icon name="swap_horiz" size={24} />
          <Icon name="group" size={24} />
          <Icon name="payments" size={24} />
          <Icon name="check_circle" size={24} color={theme.colors.success} />
          <Icon name="warning" size={24} color={theme.colors.warning} />
          <Icon name="error" size={24} color={theme.colors.error} />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: 40,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontWeight: '600',
    marginBottom: 12,
    includeFontPadding: false,
  },
  body: {
    includeFontPadding: false,
  },
  buttonGroup: {
    gap: 12,
    alignItems: 'flex-start',
  },
  row: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
});
