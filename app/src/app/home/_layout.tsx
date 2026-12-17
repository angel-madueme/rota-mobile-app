/**
 * ROTA - Signed-In Home Tab Container (Phase 20, Decision 0038)
 * Renders Schedule, Team, Activity, and Settings as each feature ships.
 * Enforces empty-membership redirect to /create-team and keeps activeTeamId synced.
 */

import React, { useContext } from 'react';
import { StyleSheet, View } from 'react-native';
import { Tabs, useRouter, type Href } from 'expo-router';
import { NavigationBar } from '../../components/navigation/NavigationBar';
import {
  RemovedNoticeHost,
  RemovedNoticeHostContext,
} from '../../components/rota/people/RemovedFromTeamDialog';
import { Splash } from '../../components/brand/Splash';
import { CircularProgress } from '../../components/feedback/CircularProgress';
import { useTheme } from '../../theme';
import { useAuthStore } from '../../lib/authStore';
import { useTeamRouteSync } from '../../lib/useTeamRouteSync';

export interface HomeTabBarProps {
  state: {
    index: number;
    routes: readonly { key?: string; name: string }[];
  };
  navigation?: {
    navigate: (name: string) => void;
  };
}

export const HOME_TABS = [
  { value: 'schedule', label: 'Schedule', icon: 'calendar' },
  { value: 'team', label: 'Team', icon: 'users' },
  { value: 'activity', label: 'Activity', icon: 'file-text' },
  { value: 'settings', label: 'Settings', icon: 'settings' },
];

export function HomeTabBar({ state, navigation }: HomeTabBarProps): React.ReactElement {
  const router = useRouter();
  const currentRoute = state.routes[state.index]?.name;
  const activeValue = HOME_TABS.find((tab) => tab.value === currentRoute)?.value ?? 'schedule';

  return (
    <NavigationBar
      testID="home-tab-bar"
      items={HOME_TABS}
      value={activeValue}
      onChange={(nextTab) => {
        if (nextTab === currentRoute) return;
        if (navigation) {
          navigation.navigate(nextTab);
        } else {
          const target = `/home/${nextTab}`;
          router.replace(target as Href);
        }
      }}
    />
  );
}

export default function HomeTabsLayout(): React.ReactElement {
  const { meData, isError } = useTeamRouteSync();
  const { theme } = useTheme();
  const needsFirstRunCheck = useAuthStore((s) => s.needsFirstRunCheck);
  const firstRunCheckSource = useAuthStore((s) => s.firstRunCheckSource);
  const hasParentNoticeHost = useContext(RemovedNoticeHostContext);

  // Hold briefly while resolving /me right after cold launch, login, or verification
  // so teamless users move to /start without flashing empty tabs first.
  // Only cold launch keeps the Splash screen; sign-in transitions use a plain neutral spinner.
  if (needsFirstRunCheck && !meData && !isError) {
    return (
      <RemovedNoticeHost showDialog={!hasParentNoticeHost}>
        {firstRunCheckSource === 'cold_start' ? (
          <Splash isWaking={false} testID="home-loading-splash" />
        ) : (
          <View
            testID="home-loading-spinner"
            style={[styles.loadingWrap, { backgroundColor: theme.colors.background }]}
          >
            <CircularProgress size={48} />
          </View>
        )}
      </RemovedNoticeHost>
    );
  }

  return (
    <RemovedNoticeHost showDialog={!hasParentNoticeHost}>
      <Tabs
        screenOptions={{
          headerShown: false,
        }}
        tabBar={(props) => <HomeTabBar state={props.state} />}
      >
        <Tabs.Screen
          name="index"
          options={{
            href: null,
          }}
        />
        <Tabs.Screen
          name="schedule"
          options={{
            title: 'Schedule',
          }}
        />
        <Tabs.Screen
          name="team"
          options={{
            title: 'Team',
          }}
        />
        <Tabs.Screen name="activity" options={{ title: 'Activity' }} />
        <Tabs.Screen
          name="settings"
          options={{
            title: 'Settings',
          }}
        />
      </Tabs>
    </RemovedNoticeHost>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
