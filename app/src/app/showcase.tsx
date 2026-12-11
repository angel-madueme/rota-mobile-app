/**
 * ROTA — Component Showcase (Sub-Phase 10a-1)
 * Visual verification screen for theme tokens and base components.
 * Gated strictly behind isSpikesEnabled(). Removed prior to production build.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, Linking } from 'react-native';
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
import { clearOnboardingSeen } from '../lib/onboardingStore';

const SHOWCASE_ICONS = [
  'mail',
  'lock',
  'eye',
  'eye-off',
  'plus',
  'clock',
  'refresh',
  'users',
  'trash',
  'x',
  'check-circle',
  'circle',
  'alert-triangle',
  'alert-circle',
  'info',
  'calendar',
  'swap',
  'banknote',
  'unlink',
  'mail-check',
  'arrow-left',
  'moon',
  'sun',
  'log-out',
  'laptop',
  'calendar-x',
  'filter',
] as const;

const ICON_SIZES = [16, 20, 24, 32] as const;

export default function ComponentShowcaseScreen() {
  const router = useRouter();
  const { theme, isDark, mode, setMode } = useTheme();

  // Component local interactive state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
          Buttons (Variants & Sizes)
        </Text>
        <View style={styles.buttonGroup}>
          <Button variant="filled" leadingIcon="add">
            Filled Primary (AX-01)
          </Button>
          <Button variant="tonal" leadingIcon="schedule">
            Tonal
          </Button>
          <Button variant="outlined" leadingIcon="refresh">
            Outlined
          </Button>
          <Button variant="elevated" leadingIcon="group">
            Elevated
          </Button>
          <Button variant="text" leadingIcon="close">
            Text Button
          </Button>
          <Button variant="filled" destructive leadingIcon="delete">
            Destructive
          </Button>
          <Button variant="filled" loading>
            Loading state
          </Button>
        </View>

        <Text
          style={[
            styles.sectionTitle,
            {
              fontFamily: theme.typography.titleMedium.fontFamily,
              fontSize: theme.typography.titleMedium.fontSize,
              color: theme.colors.onBackground,
              marginTop: 16,
            },
          ]}
        >
          Button Sizes
        </Text>
        <View style={styles.row}>
          <Button size="small">Small (36dp)</Button>
          <Button size="medium">Medium (40dp)</Button>
          <Button size="sheet">Sheet (48dp)</Button>
          <Button size="large">Large (56dp)</Button>
        </View>

        <Text
          style={[
            styles.sectionTitle,
            {
              fontFamily: theme.typography.titleMedium.fontFamily,
              fontSize: theme.typography.titleMedium.fontSize,
              color: theme.colors.onBackground,
              marginTop: 16,
            },
          ]}
        >
          Form Height Buttons (56dp Exception, Full-Width)
        </Text>
        <View style={styles.buttonGroup}>
          <Button variant="filled" size="large" fullWidth leadingIcon="add">
            Filled Form Button (56dp)
          </Button>
          <Button variant="tonal" size="large" fullWidth leadingIcon="schedule">
            Tonal Form Button (56dp)
          </Button>
          <Button variant="outlined" size="large" fullWidth leadingIcon="refresh">
            Outlined Form Button (56dp)
          </Button>
          <Button variant="elevated" size="large" fullWidth leadingIcon="group">
            Elevated Form Button (56dp)
          </Button>
          <Button variant="text" size="large" fullWidth leadingIcon="close">
            Text Form Button (56dp)
          </Button>
          <Button variant="filled" size="large" destructive fullWidth leadingIcon="delete">
            Destructive Form Button (56dp)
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
          Text Fields
        </Text>

        <TextField
          label="Email address"
          placeholder="name@company.com"
          value={email}
          onChangeText={setEmail}
          leadingIcon="mail"
          supportingText="We'll send your invite here."
        />

        <TextField
          label="Password"
          placeholder="••••••••"
          type="password"
          value={password}
          onChangeText={setPassword}
          leadingIcon="lock"
          supportingText="At least 10 characters with uppercase, lowercase, number, and symbol."
          maxLength={128}
          showCounter
        />

        <TextField
          label="Field with error (AX-02)"
          placeholder="Error demonstration"
          error="This value is required and must match team rules."
          defaultValue="invalid value"
        />

        <TextField
          label="Shift Notes"
          placeholder="Enter shift handoff notes..."
          multiline
          rows={3}
          maxLength={150}
          leadingIcon="schedule"
        />
      </View>

      {/* Feedback Alerts Section */}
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
          Feedback Alerts
        </Text>

        {showAlert && (
          <Alert
            tone="warning"
            title="Verification Needed"
            action="Resend"
            onAction={() => alert('Resend link triggered')}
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
          <View style={{ height: 12 }} />
          <Button
            size="medium"
            variant="tonal"
            leadingIcon="refresh"
            testID="showcase-replay-onboarding-button"
            onPress={async () => {
              await clearOnboardingSeen();
              router.push('/onboarding');
            }}
          >
            Replay onboarding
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

      {/* Deep link tests (Phase 10c & Decision 0031) */}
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
          Deep Link Tests
        </Text>
        <Text
          style={{
            fontFamily: theme.typography.bodySmall.fontFamily,
            fontSize: theme.typography.bodySmall.fontSize,
            color: theme.colors.onSurfaceVariant,
            marginBottom: 12,
          }}
        >
          These simulate a warm start only. They never contain a real token. Real cold start testing requires a real email link with the app force-stopped.
        </Text>

        <View style={{ gap: 8 }}>
          <Button
            size="medium"
            variant="outlined"
            testID="deep-link-test-login"
            onPress={() => Linking.openURL('rota://login')}
          >
            rota://login
          </Button>

          <Button
            size="medium"
            variant="outlined"
            testID="deep-link-test-reset-no-token"
            onPress={() => Linking.openURL('rota://reset')}
          >
            rota://reset (no token)
          </Button>

          <Button
            size="medium"
            variant="outlined"
            testID="deep-link-test-reset-empty-token"
            onPress={() => Linking.openURL('rota://reset?token=')}
          >
            rota://reset?token=
          </Button>

          <Button
            size="medium"
            variant="outlined"
            testID="deep-link-test-reset-bad-token"
            onPress={() => Linking.openURL('rota://reset?token=badtoken')}
          >
            rota://reset?token=badtoken
          </Button>

          <Button
            size="medium"
            variant="outlined"
            testID="deep-link-test-magic-no-token"
            onPress={() => Linking.openURL('rota://magic')}
          >
            rota://magic (no token)
          </Button>

          <Button
            size="medium"
            variant="outlined"
            testID="deep-link-test-magic-empty-token"
            onPress={() => Linking.openURL('rota://magic?token=')}
          >
            rota://magic?token=
          </Button>

          <Button
            size="medium"
            variant="outlined"
            testID="deep-link-test-magic-bad-token"
            onPress={() => Linking.openURL('rota://magic?token=badtoken')}
          >
            rota://magic?token=badtoken
          </Button>

          <Button
            size="medium"
            variant="outlined"
            testID="deep-link-test-whatever"
            onPress={() => Linking.openURL('rota://whatever')}
          >
            rota://whatever
          </Button>
        </View>

        <View style={{ marginTop: 12 }}>
          <Alert tone="info" title="Rate limit notice">
            rota://reset?token=badtoken and rota://magic?token=badtoken call the server. The reset check route allows 20 requests per hour per IP, and after that the server answers 429 (too many requests) and the app falls back to the form.
          </Alert>
        </View>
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

      {/* Icon Grid Section (Visual Verification of Bounding Boxes at 16, 20, 24, 32dp) */}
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
          Icon Grid
        </Text>
        <Text
          style={[
            styles.body,
            {
              fontFamily: theme.typography.bodyMedium.fontFamily,
              color: theme.colors.onSurfaceVariant,
              marginBottom: 16,
            },
          ]}
        >
          Visual bounding-box verification for all icons at 16, 20, 24, and 32dp with visible 1dp outline boxes.
        </Text>

        {SHOWCASE_ICONS.map((iconName) => (
          <View
            key={iconName}
            style={[
              styles.iconGridRow,
              {
                borderBottomColor: theme.colors.outlineVariant,
              },
            ]}
          >
            <Text
              style={[
                styles.iconGridName,
                {
                  fontFamily: theme.typography.labelMedium.fontFamily,
                  color: theme.colors.onSurface,
                },
              ]}
              numberOfLines={1}
            >
              {iconName}
            </Text>
            <View style={styles.iconSizesContainer}>
              {ICON_SIZES.map((size) => (
                <View key={size} style={styles.iconCell}>
                  <View
                    style={[
                      styles.iconOutlineBox,
                      {
                        width: size + 2,
                        height: size + 2,
                        borderColor: theme.colors.outline,
                      },
                    ]}
                  >
                    <Icon name={iconName} size={size} color={theme.colors.onSurface} />
                  </View>
                  <Text
                    style={[
                      styles.iconSizeLabel,
                      {
                        fontFamily: theme.typography.labelSmall.fontFamily,
                        color: theme.colors.onSurfaceVariant,
                      },
                    ]}
                  >
                    {size}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ))}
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
  iconGridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  iconGridName: {
    width: 110,
    includeFontPadding: false,
  },
  iconSizesContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
  },
  iconCell: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconOutlineBox: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  iconSizeLabel: {
    fontSize: 10,
    marginTop: 2,
    includeFontPadding: false,
  },
});
