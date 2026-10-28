import React from 'react';
import { StyleSheet, Text, View, ScrollView } from 'react-native';
import { useLocalSearchParams, usePathname, Link } from 'expo-router';

interface DiagnosticScreenProps {
  routeName?: string;
}

/**
 * Temporary diagnostic screen for deep link and auth route verification.
 * Replaced in Phase 10 by full mobile UI screens.
 *
 * Security:
 * - Never displays, logs, or stores any character of the token.
 * - Only reveals whether a token was present and its integer length.
 * - Makes zero API calls.
 */
export function DiagnosticScreen({ routeName }: DiagnosticScreenProps) {
  const pathname = usePathname();
  const { token } = useLocalSearchParams<{ token?: string }>();

  const rawToken = Array.isArray(token) ? token[0] : token;
  const isPresent = Boolean(rawToken && rawToken.trim().length > 0);
  const tokenLength = isPresent ? rawToken!.trim().length : 0;
  const effectiveRoute = routeName || pathname || 'diagnostic';

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.badgeContainer}>
        <Text style={styles.badgeText}>
          Temporary diagnostic screen. Replaced in Phase 10.
        </Text>
      </View>

      <Text style={styles.title}>Route Diagnostic</Text>
      <Text style={styles.subtitle}>
        {`Verifies custom scheme deep linking into /${effectiveRoute}.`}
      </Text>

      <View style={styles.card}>
        <Text style={styles.label}>Target Route</Text>
        <Text style={styles.value}>{`/${effectiveRoute}`}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Token Present</Text>
        <Text style={[styles.value, isPresent ? styles.presentText : styles.missingText]}>
          {isPresent ? 'Yes' : 'No'}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Token Length</Text>
        <Text style={styles.value}>{`${tokenLength} characters`}</Text>
      </View>

      <View style={styles.securityNoteCard}>
        <Text style={styles.securityNoteTitle}>Security Guarantee</Text>
        <Text style={styles.securityNoteText}>
          Token characters are never displayed, logged to console, stored on device, or transmitted over the network on this diagnostic screen.
        </Text>
      </View>

      <View style={styles.navigationContainer}>
        <Link href="/" style={styles.homeLink}>
          Back to Home
        </Link>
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
  badgeContainer: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 20,
  },
  badgeText: {
    color: '#92400E',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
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
    fontSize: 16,
    color: '#1E293B',
    fontWeight: '600',
  },
  presentText: {
    color: '#0D9488',
  },
  missingText: {
    color: '#64748B',
  },
  securityNoteCard: {
    marginTop: 10,
    padding: 14,
    backgroundColor: '#EFF6FF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  securityNoteTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E40AF',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  securityNoteText: {
    fontSize: 12,
    color: '#1E40AF',
    lineHeight: 18,
  },
  navigationContainer: {
    marginTop: 24,
    alignItems: 'center',
  },
  homeLink: {
    fontSize: 15,
    color: '#0066CC',
    fontWeight: '600',
  },
});
