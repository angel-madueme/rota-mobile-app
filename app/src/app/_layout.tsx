import { Stack } from 'expo-router';

export default function RootLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="spike-push" options={{ title: 'Spike S2: Push' }} />
    </Stack>
  );
}
