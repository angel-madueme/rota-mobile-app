/**
 * ROTA — Onboarding Screen (/onboarding)
 * 3-screen design-led onboarding carousel introducing shift creation, notifications, and offline sync.
 *
 * Visual hierarchy:
 * 1. Top row: Segmented progress indicator on left (3 animated segments) + Skip text button on right (Pages 1 & 2).
 * 2. Headline: Exactly two lines (single shared onboardingTitle token, 30dp bold), left-aligned.
 * 3. Body text: 2-3 lines of muted copy.
 * 4. Illustration: Swappable mock component anchored to the bottom and cropped by screen edge.
 * 5. Pinned bottom buttons: CTA 48dp button (Next / Create account) + secondary login button on page 3.
 *
 * Hardware back:
 * - Pages 2 & 3: scrolls to previous page.
 * - Page 1: leaves app (default behavior).
 */

import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  useWindowDimensions,
  Dimensions,
  NativeSyntheticEvent,
  NativeScrollEvent,
  BackHandler,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useTheme } from '../theme';
import { Button } from '../components/actions/Button';
import { SegmentedProgress } from '../components/onboarding/SegmentedProgress';
import { ScheduleIllustration } from '../components/onboarding/illustrations/ScheduleIllustration';
import { NotifyIllustration } from '../components/onboarding/illustrations/NotifyIllustration';
import { OfflineIllustration } from '../components/onboarding/illustrations/OfflineIllustration';
import { setOnboardingSeen } from '../lib/onboardingStore';

export interface OnboardingPageData {
  id: string;
  title: string;
  body: string;
  Illustration: React.ComponentType;
}

export const ONBOARDING_PAGES: OnboardingPageData[] = [
  {
    id: 'schedule',
    title: 'Build the week\nin minutes.',
    body: 'Create shifts, assign your team and publish the schedule in one place.',
    Illustration: ScheduleIllustration,
  },
  {
    id: 'notify',
    title: 'Everyone knows\ntheir shift.',
    body: 'Staff get a notification the moment a shift is added or changed.',
    Illustration: NotifyIllustration,
  },
  {
    id: 'offline',
    title: 'Built for patchy\nnetworks.',
    body: 'Your shifts stay available offline and sync as soon as you reconnect.',
    Illustration: OfflineIllustration,
  },
];

export default function OnboardingScreen(): React.ReactElement {
  const router = useRouter();
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const windowDims = useWindowDimensions();
  const width = windowDims?.width || Dimensions.get('window').width || 360;

  const [currentIndex, setCurrentIndex] = useState(0);
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);

  // Background tints per page
  const pageTints = [
    theme.colors.primaryContainer,
    theme.colors.secondaryContainer,
    theme.colors.tertiaryContainer,
  ];

  const contentColors = [
    theme.colors.onPrimaryContainer,
    theme.colors.onSecondaryContainer,
    theme.colors.onTertiaryContainer,
  ];

  // Hardware back button navigation
  useEffect(() => {
    const onBackPress = () => {
      if (currentIndex > 0) {
        scrollRef.current?.scrollTo({
          x: (currentIndex - 1) * width,
          animated: true,
        });
        return true;
      }
      return false; // Page 1 leaves the app
    };

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      onBackPress
    );
    return () => subscription.remove();
  }, [currentIndex, width]);

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetX = event.nativeEvent.contentOffset.x;
    const index = Math.round(offsetX / width);
    if (index >= 0 && index < ONBOARDING_PAGES.length && index !== currentIndex) {
      setCurrentIndex(index);
    }
  };

  const handleNext = () => {
    if (currentIndex < ONBOARDING_PAGES.length - 1) {
      scrollRef.current?.scrollTo({
        x: (currentIndex + 1) * width,
        animated: true,
      });
    }
  };

  const handleSkip = useCallback(async () => {
    await setOnboardingSeen();
    router.replace('/login');
  }, [router]);

  const handleCreateAccount = useCallback(async () => {
    await setOnboardingSeen();
    router.replace('/signup');
  }, [router]);

  const handleLogin = useCallback(async () => {
    await setOnboardingSeen();
    router.replace('/login');
  }, [router]);

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: pageTints[currentIndex] },
      ]}
      testID="onboarding-screen"
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Screen reader live announcement */}
      <View
        accessibilityLiveRegion="polite"
        accessibilityLabel={`Page ${currentIndex + 1} of 3`}
        style={styles.srOnly}
      />

      {/* Horizontally paged carousel */}
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleScroll}
        scrollEventThrottle={16}
        style={styles.scrollView}
        testID="onboarding-scroll-view"
      >
        {ONBOARDING_PAGES.map((page, index) => {
          const PageIllustration = page.Illustration;
          const tint = pageTints[index];
          const textPrimary = contentColors[index];

          return (
            <View
              key={page.id}
              testID={`onboarding-page-${index + 1}`}
              style={[
                styles.page,
                {
                  width,
                  backgroundColor: tint,
                  paddingTop: insets.top,
                  paddingBottom: insets.bottom,
                },
              ]}
            >
              {/* Top Navigation Row: Progress (left) + Skip (right) */}
              <View style={styles.topRow}>
                <SegmentedProgress
                  totalSegments={3}
                  currentIndex={currentIndex}
                  activeColor={textPrimary}
                  testID={`segmented-progress-page-${index + 1}`}
                />

                {index < 2 ? (
                  <Pressable
                    testID={`onboarding-skip-button-${index + 1}`}
                    accessibilityRole="button"
                    accessibilityLabel="Skip onboarding"
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={styles.skipButton}
                    onPress={handleSkip}
                  >
                    <Text
                      style={[
                        styles.skipText,
                        {
                          color: textPrimary,
                          fontFamily: theme.typography.labelLarge.fontFamily,
                        },
                      ]}
                    >
                      Skip
                    </Text>
                  </Pressable>
                ) : (
                  <View style={styles.skipPlaceholder} />
                )}
              </View>

              {/* Header section: Headline + Body */}
              <View style={styles.headerSection}>
                <Text
                  testID={`onboarding-title-${index + 1}`}
                  style={[
                    styles.title,
                    {
                      color: textPrimary,
                      fontFamily: theme.typography.onboardingTitle.fontFamily,
                      fontSize: theme.typography.onboardingTitle.fontSize,
                      lineHeight: theme.typography.onboardingTitle.lineHeight,
                      letterSpacing: theme.typography.onboardingTitle.letterSpacing,
                    },
                  ]}
                >
                  {page.title}
                </Text>

                <Text
                  testID={`onboarding-body-${index + 1}`}
                  style={[
                    styles.body,
                    {
                      color: textPrimary,
                      opacity: 0.82,
                      fontFamily: theme.typography.bodyLarge.fontFamily,
                      fontSize: theme.typography.bodyLarge.fontSize,
                      lineHeight: theme.typography.bodyLarge.lineHeight,
                    },
                  ]}
                >
                  {page.body}
                </Text>
              </View>

              {/* Illustration Area: fills between text and bottom buttons */}
              <View style={styles.illustrationContainer}>
                <PageIllustration />
              </View>

              {/* Bottom Actions */}
              <View style={styles.bottomSection}>
                {index < 2 ? (
                  <Button
                    variant="filled"
                    fullWidth
                    testID={`onboarding-next-button-${index + 1}`}
                    style={{ height: theme.components.buttonHeightCta }}
                    onPress={handleNext}
                  >
                    Next
                  </Button>
                ) : (
                  <View style={styles.page3Buttons}>
                    <Button
                      variant="filled"
                      fullWidth
                      testID="onboarding-create-account-button"
                      style={{ height: theme.components.buttonHeightCta }}
                      onPress={handleCreateAccount}
                    >
                      Create an account
                    </Button>

                    <Button
                      variant="text"
                      fullWidth
                      testID="onboarding-login-button"
                      style={{ height: theme.components.buttonHeightCta, marginTop: 8 }}
                      onPress={handleLogin}
                    >
                      Already have an account? Log in
                    </Button>
                  </View>
                )}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  srOnly: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
  scrollView: {
    flex: 1,
  },
  page: {
    flex: 1,
    paddingHorizontal: 24,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 48,
    marginTop: 8,
  },
  skipButton: {
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  skipPlaceholder: {
    height: 48,
    width: 48,
  },
  skipText: {
    fontSize: 14,
    fontWeight: '600',
  },
  headerSection: {
    marginTop: 16,
  },
  title: {
    fontWeight: '700',
  },
  body: {
    marginTop: 12,
  },
  illustrationContainer: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
    overflow: 'hidden',
    marginVertical: 12,
  },
  bottomSection: {
    paddingBottom: 16,
    width: '100%',
  },
  page3Buttons: {
    width: '100%',
  },
});
