import { StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { isSpikesEnabled } from '../config/env';

export default function HomeScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Rota</Text>
      {isSpikesEnabled() && (
        <>
          <Link href={'/showcase' as any} style={styles.link}>
            Component showcase (10a-1)
          </Link>
          <Link href="/spike-push" style={styles.link}>
            Push spike
          </Link>
          <Link href="/spike-s3" style={styles.link}>
            Deep link spike (S3)
          </Link>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  link: {
    marginTop: 16,
    fontSize: 16,
    color: '#0066CC',
  },
});
