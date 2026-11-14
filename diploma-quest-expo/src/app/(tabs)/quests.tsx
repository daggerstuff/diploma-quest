import { useState } from 'react';

import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { Ellie } from '@/components/ellie';
import { Meter } from '@/components/meter';
import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { TabShell } from '@/components/tab-shell';
import { ThemedText } from '@/components/themed-text';
import { api } from '@/services/api';
import { useQuest } from '@/state/quest';

export default function QuestsScreen() {
  const { model, run } = useQuest();
  const player = model?.player ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prize, setPrize] = useState<string | null>(null);

  if (!player) {
    return (
      <TabShell title="Quest Board" eyebrow="TODAY'S ADVENTURE">
        <PixelPanel title="NOT YET">
          <ThemedText themeColor="textSecondary">A player must register first.</ThemedText>
        </PixelPanel>
      </TabShell>
    );
  }

  const today = model?.today ?? '';
  const week = model?.week ?? '';
  const studiedToday = (model?.activities ?? []).filter(
    (a) => a.kind === 'focus' && a.ref.startsWith(today),
  ).length;
  const studyDays = new Set(
    (model?.activities ?? [])
      .filter((a) => a.kind === 'focus' && a.week === week)
      .map((a) => a.ref.split('#')[0]),
  );
  const dayCount = studyDays.size;

  const recordFocus = async () => {
    setBusy(true);
    setError(null);
    try {
      await run(() => api.focus());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not record your session');
    } finally {
      setBusy(false);
    }
  };

  const openVault = async () => {
    setBusy(true);
    setError(null);
    setPrize(null);
    try {
      const result = await run(() => api.weekly());
      if (result?.prize) setPrize(result.prize);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the vault');
    } finally {
      setBusy(false);
    }
  };

  return (
    <TabShell title="Quest Board" eyebrow="TODAY'S ADVENTURE">
      <View style={styles.welcome}>
        <Ellie mood="encourage" size={64} />
        <ThemedText type="small" themeColor="textSecondary">
          A little progress today is enough. Choose a real lesson from your school portal, then
          record your session here.
        </ThemedText>
      </View>

      <PixelPanel title="TODAY'S QUEST" variant="hero">
        <ThemedText type="pixelSmall">One 25-minute focus session</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Recall what you know, learn something new, practice, then correct what you missed.
        </ThemedText>
        <View style={styles.row}>
          <PixelButton
            label={busy ? 'Recording…' : "I've completed my study session"}
            variant="primary"
            size="small"
            disabled={busy || studiedToday >= 2}
            onPress={() => void recordFocus()}
          />
          <ThemedText type="small" themeColor="textSecondary">
            {studiedToday}/2 rewarded sessions today
          </ThemedText>
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          Only mark this after you actually study. Study time is self-reported.
        </ThemedText>
      </PixelPanel>

      <PixelPanel title="THIS WEEK">
        <ThemedText type="pixelSmall">{dayCount} of 4 study days</ThemedText>
        <Meter fraction={dayCount / 4} />
        <ThemedText type="small" themeColor="textSecondary">
          A mystery reward unlocks after four separate study days.
        </ThemedText>
        {prize ? (
          <ThemedText type="small" themeColor="grass">
            Mystery Vault: {prize}
          </ThemedText>
        ) : null}
        {error ? <ThemedText themeColor="rose">{error}</ThemedText> : null}
        <PixelButton
          label="Open weekly vault"
          size="small"
          disabled={busy || dayCount < 4}
          onPress={() => void openVault()}
        />
      </PixelPanel>

      <PixelPanel title="WHEN YOU'RE READY">
        <ThemedText type="small" themeColor="textSecondary">
          Pick a companion module without changing anything in your school portal.
        </ThemedText>
        <PixelButton label="See the Adventure Map" size="small" onPress={() => router.push('/(tabs)/worlds')} />
      </PixelPanel>
    </TabShell>
  );
}

const styles = StyleSheet.create({
  welcome: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
});
