import { StyleSheet, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { Ellie } from '@/components/ellie';
import { Meter } from '@/components/meter';
import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { level, xpStep } from '@/constants/game';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useQuest } from '@/state/quest';

export default function HomeScreen() {
  const { model } = useQuest();
  const player = model?.player ?? null;
  const isMaster = model?.user?.role === 'master';
  const birthdayEligible = model?.birthday?.eligible === true;
  const canCelebrate = birthdayEligible && model?.onboardingComplete && !isMaster;

  const recent = (model?.activities ?? []).slice(0, 3);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.header}>
            <Ellie mood="welcome" size={72} />
            <View style={styles.headerCopy}>
              <ThemedText type="eyebrow" themeColor="sky">
                YOUR ADVENTURE
              </ThemedText>
              <ThemedText type="title">Command Center</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {player
                  ? `${player.name} · Level ${level(player.xp)} · Hero in Training`
                  : 'Awaiting an adventurer'}
              </ThemedText>
            </View>
          </View>

          {canCelebrate ? (
            <PixelButton
              label="Your birthday celebration"
              variant="primary"
              onPress={() => router.push('/birthday')}
            />
          ) : null}

          {!player && !isMaster ? (
            <PixelPanel title="NOT YET">
              <ThemedText themeColor="textSecondary">A player must register first.</ThemedText>
            </PixelPanel>
          ) : null}

          {player ? (
            <>
              <PixelPanel title="YOUR PROGRESS">
                <ThemedText type="pixelSmall" themeColor="gold">
                  Lv.{level(player.xp)} Hero in Training
                </ThemedText>
                <Meter fraction={xpStep(player.xp) / 300} />
                <ThemedText type="small">
                  {xpStep(player.xp)} / 300 XP toward the next level · {player.xp.toLocaleString('en-US')} total XP
                </ThemedText>
                <PixelButton label="View your profile →" size="small" onPress={() => router.push('/(tabs)/records')} />
              </PixelPanel>

              <PixelPanel title="RECENT PROGRESS">
                {recent.length ? (
                  recent.map((activity, index) => (
                    <View key={`${activity.created}-${index}`} style={styles.activityRow}>
                      <ThemedText type="smallBold">
                        {activity.kind === 'focus'
                          ? 'Study session'
                          : activity.kind === 'module'
                            ? 'Companion module'
                            : activity.kind === 'weekly'
                              ? 'Mystery vault'
                              : 'Study progress'}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                        {activity.ref || 'Recorded activity'}
                      </ThemedText>
                    </View>
                  ))
                ) : (
                  <ThemedText type="small" themeColor="textSecondary">
                    Your completed study sessions and chapters will appear here.
                  </ThemedText>
                )}
                <PixelButton label="Explore your chapters →" size="small" onPress={() => router.push('/(tabs)/worlds')} />
              </PixelPanel>

              <PixelPanel title="YOUR REWARDS">
                <ThemedText type="pixelSmall" themeColor="gold">
                  {player.coins} coins
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Current week: {player.regularFunded ? 'Funded' : 'Not funded'}
                </ThemedText>
                <PixelButton label="Open Reward Vault →" size="small" onPress={() => router.push('/(tabs)/rewards')} />
              </PixelPanel>
            </>
          ) : null}

          {isMaster ? (
            <PixelPanel title="GAME MASTER">
              <ThemedText type="small" themeColor="textSecondary">
                Manage invitations, review evidence and fund rewards.
              </ThemedText>
              <PixelButton label="Open Game Master →" size="small" onPress={() => router.push('/(tabs)/master')} />
            </PixelPanel>
          ) : null}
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
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.three,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  header: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center' },
  headerCopy: { flex: 1, gap: Spacing.half },
  activityRow: { gap: 2 },
});
