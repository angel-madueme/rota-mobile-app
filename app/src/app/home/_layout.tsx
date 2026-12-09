/**
 * ROTA - Signed-In Home Tab Container (Phase 20, Decision 0038)
 * Renders Schedule, Activity, Team, and Settings as each feature ships.
 * Enforces empty-membership redirect to /create-team and keeps activeTeamId synced.
 */

import React, { useContext } from 'react';
import { Tabs, useRouter, type Href } from 'expo-router';
import { NavigationBar } from '../../components/navigation/NavigationBar';
import {
  RemovedNoticeHost,
  RemovedNoticeHostContext,
} from '../../components/rota/people/RemovedFromTeamDialog';
import { Splash } from '../../components/brand/Splash';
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
  { value: 'activity', label: 'Activity', icon: 'file-text' },
  { value: 'team', label: 'Team', icon: 'users' },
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
  const { hasNoTeams } = useTeamRouteSync();
  const hasParentNoticeHost = useContext(RemovedNoticeHostContext);

  if (hasNoTeams) {
    return (
      <RemovedNoticeHost showDialog={!hasParentNoticeHost}>
        <Splash isWaking={false} testID="home-loading-splash" />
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
          name="activity" options={{ title: 'Activity' }} />
        <Tabs.Screen
          name="team"
          options={{
            title: 'Team',
          }}
        />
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
