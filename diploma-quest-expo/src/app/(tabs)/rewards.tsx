import { useState } from 'react';

import { StyleSheet, View } from 'react-native';

import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { TabShell } from '@/components/tab-shell';
import { ThemedText } from '@/components/themed-text';
import { fmt } from '@/constants/game';
import { api } from '@/services/api';
import { useQuest } from '@/state/quest';

export default function RewardsScreen() {
  const { model, run } = useQuest();
  const player = model?.player ?? null;
  const isMaster = model?.user?.role === 'master';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!player) {
    return (
      <TabShell title="Reward Vault" eyebrow="TREASURE & CELEBRATIONS">
        <PixelPanel title="NOT YET">
          <ThemedText themeColor="textSecondary">A player must register first.</ThemedText>
        </PixelPanel>
      </TabShell>
    );
  }

  const act = async (mutation: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setError(null);
    try {
      await run(mutation);
    } catch (e) {
      setError(e instanceof Error ? e.message : failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <TabShell title="Reward Vault" eyebrow="TREASURE & CELEBRATIONS">
      <PixelPanel title="REWARD TREASURY" variant="hero">
        <ThemedText type="pixelSmall" themeColor="gold">
          {player.coins} coins available
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          4 coins = $1. Coins carry forward; they can only be awarded from funded allocations.
        </ThemedText>
        <ThemedText type="small">
          Milestone reserve: {fmt(player.milestoneReserveCents)}
        </ThemedText>
      </PixelPanel>

      {error ? <ThemedText themeColor="rose">{error}</ThemedText> : null}

      <PixelPanel title="REWARD SHOP">
        {(model?.rewards ?? []).map((reward) => (
          <View key={reward.id} style={styles.lootRow}>
            <View style={styles.lootCopy}>
              <ThemedText type="smallBold">{reward.name}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Worth {fmt(reward.coins * 25)} in treats, shopping or experiences.
              </ThemedText>
            </View>
            <PixelButton
              label={`${reward.coins} coins`}
              size="small"
              variant="primary"
              disabled={busy || player.coins < reward.coins}
              onPress={() => void act(() => api.redeem(reward.id), 'Could not redeem')}
            />
          </View>
        ))}
      </PixelPanel>

      <PixelPanel title="MILESTONE CELEBRATIONS">
        {(model?.milestones ?? []).map((milestone) => {
          const eligible = milestone.credits
            ? player.credits >= milestone.credits
            : player.verified.length >= (milestone.courses ?? 0);
          return (
            <View key={milestone.id} style={styles.lootRow}>
              <View style={styles.lootCopy}>
                <ThemedText type="smallBold">{milestone.name}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {fmt(milestone.cents)} · {eligible ? 'Unlocked' : 'Locked'} · pool{' '}
                  {fmt(player.milestoneReserveCents)}
                </ThemedText>
              </View>
              {isMaster ? (
                <PixelButton
                  label="Award"
                  size="small"
                  disabled={busy || !eligible || player.milestoneReserveCents < milestone.cents}
                  onPress={() => void act(() => api.milestone(milestone.id), 'Could not award')}
                />
              ) : null}
            </View>
          );
        })}
      </PixelPanel>

      <PixelPanel title="RECENT REDEMPTIONS">
        {(model?.claims ?? []).length ? (
          (model?.claims ?? []).map((claim) => (
            <View key={claim.id} style={styles.lootRow}>
              <View style={styles.lootCopy}>
                <ThemedText type="smallBold">{claim.reward_id} · {fmt(claim.amount_cents)}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {claim.created.slice(0, 10)}
                </ThemedText>
              </View>
              <View style={styles.lootActions}>
                <ThemedText type="small" themeColor={claim.fulfilled ? 'grass' : 'peach'}>
                  {claim.fulfilled ? 'Delivered' : 'Owed'}
                </ThemedText>
                {isMaster && !claim.fulfilled ? (
                  <PixelButton
                    label="Mark delivered"
                    size="small"
                    disabled={busy}
                    onPress={() => void act(() => api.fulfill(claim.id), 'Could not update')}
                  />
                ) : null}
              </View>
            </View>
          ))
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            No reward redemptions yet.
          </ThemedText>
        )}
      </PixelPanel>
    </TabShell>
  );
}

const styles = StyleSheet.create({
  lootRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  lootCopy: { flex: 1, gap: 2 },
  lootActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
