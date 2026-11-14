import { useEffect, useState } from 'react';

import { StyleSheet, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { Ellie } from '@/components/ellie';
import { PixelButton } from '@/components/pixel-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { api } from '@/services/api';
import { useQuest } from '@/state/quest';
import type { BirthdayStatus } from '@/types/api';

/**
 * The November 16 celebration. Eligibility comes from the server, never the
 * device clock; the copy here mirrors public/birthday.js exactly.
 */
export default function BirthdayScreen() {
  const { model, run } = useQuest();
  const params = useLocalSearchParams<{ preview?: string }>();
  const preview = params.preview === '1';
  const router = useRouter();
  const [previewEvent, setPreviewEvent] = useState<BirthdayStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!preview) return;
    let alive = true;
    api
      .birthdayPreview()
      .then((event) => {
        if (alive && event) setPreviewEvent(event);
      })
      .catch((e: unknown) => {
        if (alive) setNote(e instanceof Error ? e.message : 'Preview unavailable');
      });
    return () => {
      alive = false;
    };
  }, [preview]);

  const event = preview ? previewEvent : model?.birthday;
  const firstReveal = event?.firstReveal === true;

  const dismiss = async () => {
    if (preview || !event?.eventId) {
      router.back();
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      await run(() => api.birthdayDismiss(event.eventId!));
      router.back();
    } catch {
      setBusy(false);
      setNote('Could not save. Reconnect and try again; your progress is safe.');
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="eyebrow" themeColor="sky">
            {preview ? 'GAME MASTER PREVIEW' : 'A SPECIAL CHAPTER'}
          </ThemedText>
          <ThemedText type="pixelSmall" themeColor="gold">
            ✦ · ✧ · ✦
          </ThemedText>
          <Ellie mood="celebrate" size={140} />
          <ThemedText type="title">Happy Birthday, PLAYER_NAME_PLACEHOLDER</ThemedText>
          <ThemedText themeColor="creamDim">
            {firstReveal
              ? 'A little adventure, made just for you. Ellie and your seven worlds are here whenever you want to explore.'
              : 'Another year, another chapter. Ellie is here to celebrate you and every step you take.'}
          </ThemedText>
          <ThemedText themeColor="textSecondary">
            Today is yours. Your next chapter can wait until you&apos;re ready.
          </ThemedText>
          {note ? <ThemedText themeColor="rose">{note}</ThemedText> : null}
          <View style={styles.actions}>
            <PixelButton
              label={preview ? 'Close preview' : 'Continue my adventure'}
              variant="primary"
              disabled={busy}
              onPress={() => void dismiss()}
            />
          </View>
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
    gap: Spacing.three,
    padding: Spacing.four,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  actions: { alignSelf: 'stretch', alignItems: 'center' },
});
