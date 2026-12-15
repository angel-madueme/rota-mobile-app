/**
 * ROTA - Teamless Tab Empty State (Decision 0054)
 * Shown on Schedule, Team, and Activity tabs when the signed-in user has skipped first-run
 * or lost all team memberships while inside /home.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useTheme } from '../../../theme';
import { Button } from '../../actions/Button';
import { EmptyState } from '../../feedback/EmptyState';

export type TeamlessTabSource = 'schedule' | 'team' | 'activity';

export interface TeamlessEmptyStateProps {
  fromTab: TeamlessTabSource;
  testID?: string;
}

const TEAMLESS_COPY: Record<TeamlessTabSource, { title: string; body: string }> = {
  team: {
    title: 'No team yet',
    body: 'Create a team or join one with an invite.',
  },
  schedule: {
    title: 'No schedule yet',
    body: 'Once you have a team, your shifts will show up here.',
  },
  activity: {
    title: 'No activity yet',
    body: 'Once you have a team, updates will show up here.',
  },
};

export function TeamlessEmptyState({
  fromTab,
  testID = `${fromTab}-teamless-empty-state`,
}: TeamlessEmptyStateProps): React.ReactElement {
  const router = useRouter();
  const { theme } = useTheme();
  const copy = TEAMLESS_COPY[fromTab];

  return (
    <View
      testID={`${fromTab}-teamless-wrapper`}
      style={[styles.container, { paddingHorizontal: theme.spacing.screenPadding }]}
    >
      <EmptyState
        testID={testID}
        icon="users"
        title={copy.title}
        style={styles.emptyState}
        actions={
          <View style={[styles.actions, { gap: theme.spacing.space12 }]}>
            <Button
              testID={`${fromTab}-teamless-create-button`}
              variant="filled"
              size="large"
              fullWidth
              onPress={() => router.push(`/create-team?from=${fromTab}` as Href)}
            >
              Create a team
            </Button>
            <Button
              testID={`${fromTab}-teamless-join-button`}
              variant="outlined"
              size="large"
              fullWidth
              onPress={() => router.push(`/invites?from=${fromTab}` as Href)}
            >
              Join a team
            </Button>
          </View>
        }
      >
        {copy.body}
      </EmptyState>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
  },
  emptyState: {
    paddingHorizontal: 0,
  },
  actions: {
    width: '100%',
  },
});
