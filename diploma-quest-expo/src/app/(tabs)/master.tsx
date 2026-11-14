import { useState } from 'react';

import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';

import { Ellie } from '@/components/ellie';
import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { TabShell } from '@/components/tab-shell';
import { ThemedText } from '@/components/themed-text';
import { fmt } from '@/constants/game';
import { api } from '@/services/api';
import { useQuest } from '@/state/quest';

interface StatusResult {
  ok: boolean;
  initialized: boolean;
  playerRegistered: boolean;
  player: {
    name: string;
    username: string;
    registeredAt: string;
    onboardingComplete: boolean;
    activityCount: number;
    evidenceCount: number;
  } | null;
}

export default function MasterScreen() {
  const { model, run } = useQuest();
  const router = useRouter();
  const isMaster = model?.user?.role === 'master';
  const player = model?.player ?? null;

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusResult | null>(null);
  const [invite, setInvite] = useState<string | null>(null);

  if (!isMaster) {
    return (
      <TabShell title="Game Master" eyebrow="ADVENTURE CONTROL">
        <PixelPanel title="RESTRICTED">
          <ThemedText themeColor="textSecondary">Game Master only.</ThemedText>
        </PixelPanel>
      </TabShell>
    );
  }

  const act = async <T,>(mutation: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setError(null);
    try {
      return await run(mutation);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const checkStatus = async () => {
    try {
      setBusy(true);
      setError(null);
      setStatus(await api.adminStatus());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check status');
    } finally {
      setBusy(false);
    }
  };

  const generateInvite = async () => {
    const result = await act(() => api.invite());
    if (result?.invite) setInvite(result.invite);
  };

  return (
    <TabShell title="Game Master" eyebrow="ADVENTURE CONTROL">
      <View style={styles.ellieRow}>
        <Ellie mood="master" size={72} />
        <ThemedText type="small" themeColor="textSecondary">
          Manage invitations, review evidence and fund rewards. Evidence review lives in Records.
        </ThemedText>
      </View>

      {error ? <ThemedText themeColor="rose">{error}</ThemedText> : null}

      <PixelPanel title="PLAYER ACCOUNT STATUS">
        <PixelButton label="Check player status" size="small" disabled={busy} onPress={() => void checkStatus()} />
        <PixelButton
          label="Preview birthday event"
          size="small"
          disabled={busy}
          onPress={() => router.push('/birthday?preview=1')}
        />
        {status ? (
          <ThemedText type="small" themeColor="textSecondary">
            {status.playerRegistered
              ? `Player ${status.player?.name ?? ''} registered ${status.player?.registeredAt?.slice(0, 10) ?? ''} · introduction ${status.player?.onboardingComplete ? 'complete' : 'pending'} · ${status.player?.activityCount ?? 0} activities · ${status.player?.evidenceCount ?? 0} evidence records`
              : 'Player account not registered yet'}
          </ThemedText>
        ) : null}
      </PixelPanel>

      <PixelPanel title="INVITE THE PLAYER">
        <ThemedText type="small" themeColor="textSecondary">
          Create a 72-hour single-use registration code. Only someone you share it with can
          register the player account.
        </ThemedText>
        <PixelButton label="Generate invitation" size="small" variant="primary" disabled={busy} onPress={() => void generateInvite()} />
        {invite ? (
          <ThemedText type="code" themeColor="gold" selectable>
            {invite}
          </ThemedText>
        ) : null}
      </PixelPanel>

      <PixelPanel title="WEEKLY FUNDING">
        <ThemedText type="small" themeColor="textSecondary">
          $25 / week: $15 regular, $7.50 milestones, $2.50 surprises. Funding is bookkeeping. No
          payment is processed.
        </ThemedText>
        <PixelButton
          label={player?.regularFunded ? '✓ Current week funded' : 'Record $25 funding'}
          size="small"
          variant="mint"
          disabled={busy || !player || player.regularFunded}
          onPress={() => void act(() => api.fund())}
        />
      </PixelPanel>

      <PixelPanel title="AUDITABLE LEDGER">
        {(model?.ledger ?? []).length ? (
          (model?.ledger ?? []).map((entry, index) => (
            <ThemedText key={`${entry.created}-${index}`} type="small" themeColor="textSecondary" numberOfLines={2}>
              {entry.created.slice(0, 10)} · {entry.kind} · {entry.coins} coins · {fmt(entry.amount_cents)} · {entry.detail}
            </ThemedText>
          ))
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            No ledger entries yet.
          </ThemedText>
        )}
      </PixelPanel>

      <PixelPanel title="VERIFICATION BOUNDARIES">
        <ThemedText type="small" themeColor="textSecondary">
          Only the Game Master can accept school evidence, award milestones, and mark rewards
          delivered. Academic records are stored locally on this server with password-based login
          and private file access.
        </ThemedText>
      </PixelPanel>
    </TabShell>
  );
}

const styles = StyleSheet.create({
  ellieRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
});
