import { ActivityIndicator, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link, router } from 'expo-router';

import { Ellie } from '@/components/ellie';
import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useQuest } from '@/state/quest';

export default function BootScreen() {
  const { status, model, bootError, refresh } = useQuest();

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Ellie mood="welcome" size={120} />
          <ThemedText type="eyebrow" themeColor="sky">
            DIPLOMA QUEST
          </ThemedText>
          <ThemedText type="title">A little progress.{'\n'}A big adventure.</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.copy}>
            Your personal companion to finishing your high school diploma. Track your effort,
            build momentum, and earn optional rewards.
          </ThemedText>

          {status === 'booting' || (status === 'ready' && !model && !bootError) ? (
            <ActivityIndicator color="#ffd46c" />
          ) : null}

          {bootError ? (
            <PixelPanel title="CONNECTION" style={styles.panel}>
              <ThemedText themeColor="rose">{bootError}</ThemedText>
              <PixelButton label="Try again" variant="primary" onPress={() => void refresh()} />
              <Link href="/configure" asChild>
                <PixelButton label="Server settings" />
              </Link>
            </PixelPanel>
          ) : null}

          {model && !model.authenticated ? (
            <PixelButton
              label="Sign in"
              variant="primary"
              onPress={() => router.replace('/auth')}
              style={styles.panel}
            />
          ) : null}

          <PixelButton label="Server settings" onPress={() => router.push('/configure')} style={styles.panel} />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safe: { flex: 1 },
  scroll: {
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  copy: { textAlign: 'center' },
  panel: { alignSelf: 'stretch' },
});
