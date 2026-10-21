import React, { useEffect, useState, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Platform,
} from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import Constants from 'expo-constants';

// Configure foreground presentation behavior per Expo SDK 58 documentation
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

interface NotificationLog {
  id: string;
  type: 'foreground' | 'tap';
  title?: string | null;
  body?: string | null;
  data?: Record<string, unknown>;
  timestamp: string;
}

export default function SpikePushScreen() {
  const [token, setToken] = useState<string>('');
  const [permissionStatus, setPermissionStatus] = useState<string>('checking...');
  const [projectId, setProjectId] = useState<string | undefined>(undefined);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [logs, setLogs] = useState<NotificationLog[]>([]);

  const notificationListener = useRef<Notifications.EventSubscription | null>(null);
  const responseListener = useRef<Notifications.EventSubscription | null>(null);

  useEffect(() => {
    async function setupPush() {
      try {
        // 1. Android Notification Channels setup
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'Default',
            importance: AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#208AEF',
          });

          await Notifications.setNotificationChannelAsync('SHIFT_CHANGES', {
            name: 'Shift Changes',
            importance: AndroidImportance.HIGH,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#208AEF',
          });

          await Notifications.setNotificationChannelAsync('SWAPS', {
            name: 'Swap Requests',
            importance: AndroidImportance.HIGH,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#208AEF',
          });

          await Notifications.setNotificationChannelAsync('BILLING', {
            name: 'Billing Alerts',
            importance: AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#BA1A1A',
          });
        }

        // 2. Request Notification Permissions
        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;
        if (existingStatus !== 'granted') {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }
        setPermissionStatus(finalStatus);

        if (finalStatus !== 'granted') {
          setErrorMsg('Notification permission was denied. Enable notifications in phone settings.');
          return;
        }

        // 3. Obtain Project ID from Expo Constants
        const resolvedProjectId =
          Constants?.expoConfig?.extra?.eas?.projectId ??
          Constants?.easConfig?.projectId;
        setProjectId(resolvedProjectId);

        // 4. Fetch Expo Push Token
        const tokenResult = await Notifications.getExpoPushTokenAsync(
          resolvedProjectId ? { projectId: resolvedProjectId } : undefined
        );

        if (tokenResult?.data) {
          setToken(tokenResult.data);
          // Security rule: Never log the push token in full to console
          console.log(`[Spike S2] Expo push token retrieved: ${tokenResult.data.slice(0, 12)}...`);
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        setErrorMsg(`Token retrieval error: ${message}`);
      }
    }

    setupPush();

    // 5. Check for cold-start notification tap
    Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) {
        const content = response.notification.request.content;
        setLogs((prev) => [
          {
            id: 'cold-start-' + Date.now(),
            type: 'tap',
            title: content.title,
            body: content.body,
            data: content.data as Record<string, unknown>,
            timestamp: new Date().toLocaleTimeString(),
          },
          ...prev,
        ]);
      }
    });

    // 6. Listen for incoming notifications while app is in foreground
    notificationListener.current = Notifications.addNotificationReceivedListener((notification) => {
      const content = notification.request.content;
      setLogs((prev) => [
        {
          id: 'fg-' + Date.now(),
          type: 'foreground',
          title: content.title,
          body: content.body,
          data: content.data as Record<string, unknown>,
          timestamp: new Date().toLocaleTimeString(),
        },
        ...prev,
      ]);
    });

    // 7. Listen for user tapping a notification (background / foreground)
    responseListener.current = Notifications.addNotificationResponseReceivedListener((response) => {
      const content = response.notification.request.content;
      setLogs((prev) => [
        {
          id: 'tap-' + Date.now(),
          type: 'tap',
          title: content.title,
          body: content.body,
          data: content.data as Record<string, unknown>,
          timestamp: new Date().toLocaleTimeString(),
        },
        ...prev,
      ]);
    });

    return () => {
      if (notificationListener.current) {
        notificationListener.current.remove();
      }
      if (responseListener.current) {
        responseListener.current.remove();
      }
    };
  }, []);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.header}>SPIKE S2: Push Notifications</Text>
      <Text style={styles.subtitle}>EAS Development Build Proof (Android)</Text>

      {/* Permission Status */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Status</Text>
        <Text style={styles.infoText}>
          Permission: <Text style={styles.boldText}>{permissionStatus}</Text>
        </Text>
        <Text style={styles.infoText}>
          EAS Project ID: <Text style={styles.boldText}>{projectId ?? 'Not set in app.json'}</Text>
        </Text>
        {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
      </View>

      {/* Push Token Card */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Expo Push Token</Text>
        <Text style={styles.helperText}>
          Tap and hold below to copy token for the server test script:
        </Text>
        <TextInput
          style={styles.tokenInput}
          value={token || 'Retrieving token...'}
          editable={false}
          selectTextOnFocus={true}
          multiline={true}
        />
        {token ? (
          <Text style={styles.successNote}>
            ✔ Token available. Select text to copy and pass to spike:s2:send.
          </Text>
        ) : null}
      </View>

      {/* Received Notifications Log */}
      <View style={styles.card}>
        <View style={styles.logHeader}>
          <Text style={styles.cardTitle}>Received Notifications ({logs.length})</Text>
          {logs.length > 0 ? (
            <TouchableOpacity onPress={() => setLogs([])}>
              <Text style={styles.clearLink}>Clear</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {logs.length === 0 ? (
          <Text style={styles.emptyText}>
            No notifications received yet. Send a push with spike:s2:send or Expo Notifications Tool.
          </Text>
        ) : (
          logs.map((log) => (
            <View key={log.id} style={styles.logItem}>
              <View style={styles.logMeta}>
                <Text style={log.type === 'tap' ? styles.tapBadge : styles.fgBadge}>
                  {log.type === 'tap' ? '👆 TAPPED' : '📩 FOREGROUND'}
                </Text>
                <Text style={styles.timeText}>{log.timestamp}</Text>
              </View>
              <Text style={styles.logTitle}>{log.title ?? '(No title)'}</Text>
              <Text style={styles.logBody}>{log.body ?? '(No body)'}</Text>
              {log.data ? (
                <Text style={styles.logData}>
                  Payload: {JSON.stringify(log.data, null, 2)}
                </Text>
              ) : null}
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

// Plain React Native styling defaults used per N-15 (design system tokens not yet ported to /app)
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F9FC',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  header: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#0F172A',
    marginTop: 8,
  },
  subtitle: {
    fontSize: 14,
    color: '#475569',
    marginBottom: 16,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 8,
  },
  infoText: {
    fontSize: 14,
    color: '#334155',
    marginBottom: 4,
  },
  boldText: {
    fontWeight: '600',
  },
  helperText: {
    fontSize: 12,
    color: '#64748B',
    marginBottom: 8,
  },
  tokenInput: {
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 10,
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: '#0F172A',
    minHeight: 50,
  },
  successNote: {
    marginTop: 8,
    fontSize: 12,
    color: '#15803D',
    fontWeight: '500',
  },
  errorText: {
    marginTop: 8,
    fontSize: 13,
    color: '#DC2626',
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  clearLink: {
    fontSize: 12,
    color: '#2563EB',
    fontWeight: '600',
  },
  emptyText: {
    fontSize: 13,
    color: '#94A3B8',
    fontStyle: 'italic',
    marginTop: 4,
  },
  logItem: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
    marginTop: 10,
  },
  logMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  fgBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0369A1',
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  tapBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  timeText: {
    fontSize: 11,
    color: '#94A3B8',
  },
  logTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  logBody: {
    fontSize: 13,
    color: '#334155',
    marginTop: 2,
  },
  logData: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    backgroundColor: '#F8FAFC',
    padding: 6,
    borderRadius: 4,
    marginTop: 4,
    color: '#475569',
  },
});
