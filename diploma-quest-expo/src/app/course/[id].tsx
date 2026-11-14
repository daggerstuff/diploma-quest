import { useState } from 'react';

import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';

import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { Meter } from '@/components/meter';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { api } from '@/services/api';
import { useQuest } from '@/state/quest';

export default function CourseScreen() {
  const { model, run } = useQuest();
  const { id } = useLocalSearchParams<{ id: string }>();
  const player = model?.player ?? null;
  const course = model?.curriculum?.find((c) => c.id === id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!course) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safe}>
          <PixelPanel title="UNKNOWN COURSE">
            <ThemedText themeColor="textSecondary">That chapter is not on the map.</ThemedText>
            <PixelButton label="← Back" size="small" onPress={() => router.back()} />
          </PixelPanel>
        </SafeAreaView>
      </ThemedView>
    );
  }

  const practiced = (index: number) =>
    (model?.activities ?? []).some((a) => a.kind === 'module' && a.ref === `${course.id}::${index}`);
  const doneCount = course.modules.filter((_, i) => practiced(i)).length;
  const verified = player?.verified.includes(course.id) ?? false;

  const practice = async (index: number) => {
    setBusy(true);
    setError(null);
    try {
      await run(() => api.practice(course.id, index));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not record practice');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.scroll}>
          <PixelButton label="← Return to World" size="small" onPress={() => router.back()} />

          <PixelPanel title={`${course.code} / ${course.credits} CREDITS`} variant="hero">
            <ThemedText type="title">{course.name}</ThemedText>
            <ThemedText type="small" themeColor={verified ? 'grass' : 'peach'}>
              {verified ? '✓ Course completion evidence manually reviewed' : 'Official completion not yet reviewed'}
            </ThemedText>
            <ThemedText type="small">
              {doneCount} / {course.modules.length} companion modules practiced
            </ThemedText>
            <Meter fraction={course.modules.length ? doneCount / course.modules.length : 0} />
          </PixelPanel>

          {error ? <ThemedText themeColor="rose">{error}</ThemedText> : null}

          {course.modules.length ? (
            course.modules.map((module, index) => {
              const done = practiced(index);
              return (
                <PixelPanel key={index} title={`MODULE ${index + 1}`}>
                  <ThemedText type="pixelSmall">{module.name}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {module.learn}
                  </ThemedText>
                  <ThemedText type="small">
                    <ThemedText type="smallBold">Mastery goal: </ThemedText>
                    {module.mastery}
                  </ThemedText>
                  <PixelButton
                    label={done ? 'Already earned' : 'Mark practiced · +40 XP'}
                    size="small"
                    variant={done ? 'default' : 'mint'}
                    disabled={busy || done}
                    onPress={() => void practice(index)}
                  />
                </PixelPanel>
              );
            })
          ) : (
            <PixelPanel title="PLACEHOLDER">
              <ThemedText themeColor="textSecondary">
                Placeholder elective allocation. Actual selected elective course(s) will be mapped
                from her portal records.
              </ThemedText>
            </PixelPanel>
          )}
        </View>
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
});
