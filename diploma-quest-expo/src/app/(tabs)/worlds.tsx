import { useState } from 'react';

import { StyleSheet } from 'react-native';
import { router } from 'expo-router';

import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { TabShell } from '@/components/tab-shell';
import { ThemedText } from '@/components/themed-text';
import { WORLD_GROUPS } from '@/constants/game';
import { useQuest } from '@/state/quest';

export default function WorldsScreen() {
  const { model } = useQuest();
  const player = model?.player ?? null;
  const [openWorld, setOpenWorld] = useState<number | null>(null);

  if (!player) {
    return (
      <TabShell title="Chapter Map" eyebrow="EXPLORE YOUR WORLDS">
        <PixelPanel title="NOT YET">
          <ThemedText themeColor="textSecondary">A player must register first.</ThemedText>
        </PixelPanel>
      </TabShell>
    );
  }

  if (openWorld !== null) {
    const group = WORLD_GROUPS[openWorld];
    const courses = model?.curriculum?.filter(
      (c) => group.codes.includes(c.id) || group.codes.includes(c.code),
    );
    return (
      <TabShell title={group.name} eyebrow={`WORLD ${openWorld + 1} OF 7`} onBack={() => setOpenWorld(null)}>
        <PixelPanel title={group.subtitle.toUpperCase()} variant="hero">
          <ThemedText type="small" themeColor="textSecondary">
            {courses?.length ?? 0} course entries
          </ThemedText>
        </PixelPanel>
        {courses?.map((course) => {
          const verified = player.verified.includes(course.id);
          return (
            <PixelPanel key={course.id} title={course.code} variant={verified ? 'hero' : 'plain'}>
              <ThemedText type="pixelSmall">{course.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {course.credits} credits · {course.modules.length} companion modules
              </ThemedText>
              <ThemedText type="small" themeColor={verified ? 'grass' : 'peach'}>
                {verified ? '✓ Evidence reviewed' : 'Not academically verified'}
              </ThemedText>
              <PixelButton
                label="Enter chapter →"
                size="small"
                variant="primary"
                onPress={() => router.push(`/course/${course.id}`)}
              />
            </PixelPanel>
          );
        })}
      </TabShell>
    );
  }

  return (
    <TabShell title="Your Seven Worlds" eyebrow="EXPLORE YOUR WORLDS">
      <ThemedText type="small" themeColor="textSecondary">
        Explore companion courses by subject. These are game regions, not live school grades.
      </ThemedText>
      {WORLD_GROUPS.map((group, index) => {
        const courses = model?.curriculum?.filter(
          (c) => group.codes.includes(c.id) || group.codes.includes(c.code),
        );
        const done = courses?.filter((c) => player.verified.includes(c.id)).length ?? 0;
        const total = courses?.length ?? 0;
        return (
          <PixelButton
            key={group.name}
            label={`${group.name} · ${group.subtitle} (${done}/${total} reviewed)`}
            onPress={() => setOpenWorld(index)}
            style={styles.worldButton}
          />
        );
      })}
      <ThemedText type="small" themeColor="textSecondary">
        Some elective allocations remain placeholders until actual USCI school records are
        available. Reviewed entries are manually inspected evidence, not independently
        authenticated grades.
      </ThemedText>
    </TabShell>
  );
}

const styles = StyleSheet.create({
  worldButton: { alignSelf: 'stretch' },
});
