import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../../theme';
import { Avatar } from '../../containment/Avatar';
import { describeActivity, type ActivityEvent } from '../../../lib/activityText';
import { formatActivityOccurredAt } from '../../../lib/shiftTime';

export function ActivityRow({ event, rosterEmails, timeZone }: {
  event: ActivityEvent;
  rosterEmails?: ReadonlyMap<string, string>;
  timeZone: string;
}): React.ReactElement {
  const { theme } = useTheme();
  const { sentence, actor } = describeActivity(event, rosterEmails, timeZone);
  const time = formatActivityOccurredAt(event.occurredAt, timeZone);
  return (
    <View testID={`activity-row-${event.id}`} accessible
      accessibilityLabel={`${sentence} ${time}`}
      style={{ flexDirection: 'row', alignItems: 'flex-start',
        gap: theme.spacing.space12, paddingVertical: theme.spacing.space16 }}>
      <Avatar name={actor} />
      <View style={{ flex: 1, gap: theme.spacing.space4 }}>
        <Text numberOfLines={3} style={{
          ...theme.typography.bodyLarge, color: theme.colors.onSurface,
        }}>{sentence}</Text>
        <Text style={{ ...theme.typography.bodySmall, color: theme.colors.onSurfaceVariant }}>
          {time}
        </Text>
      </View>
    </View>
  );
}
