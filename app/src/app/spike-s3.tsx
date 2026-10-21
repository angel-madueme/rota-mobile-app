import React from 'react';
import { StyleSheet, Text, View, ScrollView } from 'react-native';
import { useLocalSearchParams, usePathname } from 'expo-router';
import * as Linking from 'expo-linking';

export default function SpikeS3Screen() {
  const incomingUrl = Linking.useURL();
  const pathname = usePathname();
  const { token } = useLocalSearchParams<{ token?: string }>();

  const rawToken = Array.isArray(token) ? token[0] : token;
  const isPresent = Boolean(rawToken && rawToken.trim().length > 0);
  const tokenFirst4 = isPresent ? rawToken!.trim().slice(0, 4) : '';

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Spike S3: Deep Link Test</Text>
      <Text style={styles.subtitle}>
        Verifies opening via rota:// custom scheme from HTTPS landing page.
      </Text>

      <View style={styles.card}>
        <Text style={styles.label}>Route Path</Text>
        <Text style={styles.value}>{pathname || '/spike-s3'}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Incoming URL</Text>
        <Text style={styles.value} numberOfLines={4} ellipsizeMode="middle">
          {incomingUrl || 'None (screen opened directly or internal navigation)'}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Token Status</Text>
        {isPresent ? (
          <View>
            <Text style={[styles.value, styles.statusPresent]}>present</Text>
            <Text style={styles.tokenPrefix}>First 4 characters: {tokenFirst4}</Text>
          </View>
        ) : (
          <Text style={[styles.value, styles.statusMissing]}>missing</Text>
        )}
      </View>

      <View style={styles.infoCard}>
        <Text style={styles.infoText}>
          Security Note: The full token is never displayed or logged in plain text.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 24,
    backgroundColor: '#F8FAFC',
    flexGrow: 1,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#0F172A',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    color: '#64748B',
    marginBottom: 20,
    lineHeight: 20,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  value: {
    fontSize: 15,
    color: '#1E293B',
    fontWeight: '500',
  },
  statusPresent: {
    color: '#0D9488',
    fontWeight: 'bold',
  },
  statusMissing: {
    color: '#DC2626',
    fontWeight: 'bold',
  },
  tokenPrefix: {
    fontSize: 13,
    color: '#475569',
    marginTop: 4,
  },
  infoCard: {
    marginTop: 10,
    padding: 14,
    backgroundColor: '#EFF6FF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  infoText: {
    fontSize: 12,
    color: '#1E40AF',
    lineHeight: 18,
  },
});
