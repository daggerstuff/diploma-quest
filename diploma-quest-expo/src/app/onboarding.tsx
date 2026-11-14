import { useState } from 'react';

import { StyleSheet, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Ellie } from '@/components/ellie';
import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AVATAR_CHOICES, AVATAR_NAMES } from '@/constants/game';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { api } from '@/services/api';
import { useQuest } from '@/state/quest';

export default function OnboardingScreen() {
  const { model, run } = useQuest();
  const player = model?.player ?? null;
  const [picked, setPicked] = useState<string>(player?.avatar ?? '🦊');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (!player) return;
    setBusy(true);
    setError(null);
    try {
      await run(async () => {
        if (picked !== player.avatar) await api.profile(player.name, picked);
        await api.onboardingComplete();
        return { ok: true };
      });
      // BootDispatcher takes over once onboardingComplete flips.
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your introduction');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.top}>
            <Ellie mood="welcome" size={88} />
            <View style={styles.topCopy}>
              <ThemedText type="eyebrow" themeColor="sky">
                CREATE YOUR ADVENTURE
              </ThemedText>
              <ThemedText type="title">Choose your hero</ThemedText>
              <ThemedText themeColor="textSecondary">
                Hi! I&apos;m Ellie. I&apos;ll keep your quest on track. Choose the character you
                want to explore with — Ellie can be your avatar too.
              </ThemedText>
            </View>
          </View>

          <PixelPanel title="YOUR CHARACTER" style={styles.panel}>
            <View style={styles.pickerRow}>
              {AVATAR_CHOICES.map((avatar) => (
                <PixelButton
                  key={avatar}
                  label={`${AVATAR_NAMES[avatar]} ${avatar}`}
                  size="small"
                  variant={picked === avatar ? 'primary' : 'default'}
                  onPress={() => setPicked(avatar)}
                />
              ))}
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              You can change your character later.
            </ThemedText>
            {error ? <ThemedText themeColor="rose">{error}</ThemedText> : null}
            <PixelButton
              label={busy ? 'Getting ready…' : `Continue with ${AVATAR_NAMES[picked] ?? 'this hero'} →`}
              variant="primary"
              disabled={busy || !player}
              onPress={() => void confirm()}
            />
          </PixelPanel>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safe: { flex: 1 },
  scroll: {
    padding: Spacing.four,
    gap: Spacing.three,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  top: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center' },
  topCopy: { flex: 1, gap: Spacing.half },
  panel: { alignSelf: 'stretch' },
  pickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
