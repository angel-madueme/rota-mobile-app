export const activityQueryKeys = {
  teamAll: (teamId: string) => ['teams', teamId, 'activity'] as const,
};
