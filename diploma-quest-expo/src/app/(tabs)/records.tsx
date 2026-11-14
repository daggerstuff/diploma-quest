import { useState } from 'react';

import { StyleSheet, TextInput, View } from 'react-native';

import { Ellie, type EllieMood } from '@/components/ellie';
import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { TabShell } from '@/components/tab-shell';
import { ThemedText } from '@/components/themed-text';
import { Meter } from '@/components/meter';
import { AVATAR_CHOICES, AVATAR_NAMES, fmt, level, xpStep } from '@/constants/game';
import { api } from '@/services/api';
import { useQuest } from '@/state/quest';

const ELLIE_MOODS: { mood: EllieMood; label: string }[] = [
  { mood: 'welcome', label: 'Hello' },
  { mood: 'guide', label: 'Guide' },
  { mood: 'thinking', label: 'Thinking' },
  { mood: 'celebrate', label: 'Celebrate' },
  { mood: 'encourage', label: 'Encourage' },
];

export default function RecordsScreen() {
  const { model, run, logout } = useQuest();
  const player = model?.player ?? null;
  const isMaster = model?.user?.role === 'master';

  const [mood, setMood] = useState<EllieMood>('welcome');
  const [name, setName] = useState(player?.name ?? '');
  const [avatar, setAvatar] = useState(player?.avatar ?? '🦊');
  const [csv, setCsv] = useState('');
  const [csvNote, setCsvNote] = useState<string | null>(null);
  const [courseId, setCourseId] = useState('');
  const [status, setStatus] = useState<'completed' | 'in_progress'>('completed');
  const [grade, setGrade] = useState('');
  const [fileB64, setFileB64] = useState<{ name: string; data: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const act = async (mutation: () => Promise<unknown>, failure: string, done?: string) => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      await run(mutation);
      if (done) setSaved(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : failure);
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async () => {
    setError(null);
    try {
      const { File } = await import('expo-file-system');
      const DocumentPicker = (await import('expo-document-picker')).default;
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        type: ['image/png', 'image/jpeg', 'application/pdf'],
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      if (!/\.(png|jpe?g|pdf)$/i.test(asset.name)) {
        setError('Only PNG, JPG, or PDF evidence accepted');
        return;
      }
      if ((asset.size ?? 0) > 5 * 1024 * 1024) {
        setError('Evidence must be 5MB or less');
        return;
      }
      const data = new File(asset.uri).base64Sync();
      setFileB64({ name: asset.name, data });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that file');
    }
  };

  const submitEvidence = async () => {
    if (!courseId) {
      setError('Pick a course first');
      return;
    }
    await act(
      () =>
        api.evidence({
          course_id: courseId,
          status,
          grade: grade.trim() || undefined,
          file: fileB64?.data,
        }),
      'Could not submit evidence',
      'Submitted for review',
    );
    setFileB64(null);
  };

  const previewCsv = async () => {
    setBusy(true);
    setError(null);
    setCsvNote(null);
    try {
      const parsed = await api.importPreview(csv);
      setCsvNote(`Preview: ${parsed.matched.length} matched, ${parsed.unknown.length} unknown${parsed.unknown.length ? ` (${parsed.unknown.join(', ')})` : ''}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not preview CSV');
    } finally {
      setBusy(false);
    }
  };

  const stageCsv = async () => {
    await act(() => api.importStage(csv), 'Could not stage CSV', 'Staged as pending claims');
    setCsvNote(null);
    setCsv('');
  };

  return (
    <TabShell title="Records & Evidence" eyebrow="USCI EVIDENCE LAB">
      {!player ? (
        <PixelPanel title="CHARACTER NOT READY">
          <ThemedText themeColor="textSecondary">The adventurer has not joined yet.</ThemedText>
        </PixelPanel>
      ) : (
        <PixelPanel title="CHARACTER" variant="hero">
          <ThemedText type="pixelSmall">
            {AVATAR_NAMES[player.avatar] ?? 'Hero'} {player.avatar} · {player.name}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Level {level(player.xp)} · {xpStep(player.xp)} / 300 XP toward the next level
          </ThemedText>
          <Meter fraction={xpStep(player.xp) / 300} />
          {isMaster ? (
            <ThemedText type="small" themeColor="textSecondary">
              Character changes are available when signed in as the player.
            </ThemedText>
          ) : (
            <>
              <TextInput
                value={name}
                onChangeText={setName}
                maxLength={30}
                placeholder="Adventurer name"
                placeholderTextColor="#baafd0"
                style={styles.input}
              />
              <View style={styles.wrapRow}>
                {AVATAR_CHOICES.map((choice) => (
                  <PixelButton
                    key={choice}
                    label={`${AVATAR_NAMES[choice]} ${choice}`}
                    size="small"
                    variant={avatar === choice ? 'primary' : 'default'}
                    onPress={() => setAvatar(choice)}
                  />
                ))}
              </View>
              <PixelButton
                label="Save character"
                size="small"
                disabled={busy || !name.trim()}
                onPress={() => void act(() => api.profile(name.trim(), avatar), 'Could not save character', 'Character saved')}
              />
            </>
          )}
        </PixelPanel>
      )}

      {player ? (
        <PixelPanel title="MEET ELLIE">
          <ThemedText type="small" themeColor="textSecondary">
            She has a different expression for each part of your adventure. Say hello!
          </ThemedText>
          <Ellie mood={mood} size={120} style={styles.ellieCenter} />
          <View style={styles.wrapRow}>
            {ELLIE_MOODS.map((entry) => (
              <PixelButton
                key={entry.mood}
                label={entry.label}
                size="small"
                variant={mood === entry.mood ? 'primary' : 'default'}
                onPress={() => setMood(entry.mood)}
              />
            ))}
          </View>
        </PixelPanel>
      ) : null}

      <PixelPanel title="IMPORT FROM CSV">
        <ThemedText type="small" themeColor="textSecondary">
          Expected columns: course_code,status,grade. Unknown courses remain unmatched. No CSV
          record alone unlocks credits.
        </ThemedText>
        <TextInput
          value={csv}
          onChangeText={setCsv}
          multiline
          placeholder="course_code,status,grade&#10;HS002,completed,91%"
          placeholderTextColor="#baafd0"
          style={[styles.input, styles.csvInput]}
        />
        {csvNote ? <ThemedText type="small" themeColor="sky">{csvNote}</ThemedText> : null}
        <View style={styles.wrapRow}>
          <PixelButton label="Preview" size="small" disabled={busy || !csv.trim()} onPress={() => void previewCsv()} />
          <PixelButton label="Stage metadata" size="small" variant="primary" disabled={busy || !csv.trim()} onPress={() => void stageCsv()} />
        </View>
      </PixelPanel>

      <PixelPanel title="ATTACH SCHOOL EVIDENCE">
        <ThemedText type="small" themeColor="textSecondary">
          No live USCI connection yet. Even accepted records mean manual review, not independent
          school authentication. Do not enter USCI passwords here.
        </ThemedText>
        <View style={styles.wrapRow}>
          {(model?.curriculum ?? []).map((course) => (
            <PixelButton
              key={course.id}
              label={course.code}
              size="small"
              variant={courseId === course.id ? 'primary' : 'default'}
              onPress={() => setCourseId(course.id)}
            />
          ))}
        </View>
        <View style={styles.wrapRow}>
          <PixelButton
            label="Completed"
            size="small"
            variant={status === 'completed' ? 'primary' : 'default'}
            onPress={() => setStatus('completed')}
          />
          <PixelButton
            label="In progress"
            size="small"
            variant={status === 'in_progress' ? 'primary' : 'default'}
            onPress={() => setStatus('in_progress')}
          />
        </View>
        <TextInput
          value={grade}
          onChangeText={setGrade}
          maxLength={60}
          placeholder="Grade (optional)"
          placeholderTextColor="#baafd0"
          style={styles.input}
        />
        <View style={styles.wrapRow}>
          <PixelButton label={fileB64 ? `Attached: ${fileB64.name}` : 'Attach PNG/JPG/PDF'} size="small" disabled={busy} onPress={() => void pickFile()} />
          {fileB64 ? <PixelButton label="Remove file" size="small" onPress={() => setFileB64(null)} /> : null}
        </View>
        <PixelButton
          label="Submit for review"
          size="small"
          variant="primary"
          disabled={busy}
          onPress={() => void submitEvidence()}
        />
      </PixelPanel>

      <PixelPanel title="VERIFICATION INBOX">
        {(model?.evidence ?? []).length ? (
          (model?.evidence ?? []).map((entry) => {
            const canAccept =
              isMaster && entry.state === 'pending' && entry.status === 'completed' && !!entry.filename;
            return (
              <View key={entry.id} style={styles.inboxRow}>
                <View style={styles.lootCopy}>
                  <ThemedText type="smallBold">
                    {entry.course_id}{' '}
                    <ThemedText
                      type="small"
                      themeColor={
                        entry.state === 'accepted' ? 'grass' : entry.state === 'rejected' ? 'rose' : 'peach'
                      }>
                      {entry.state}
                    </ThemedText>
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                    {entry.status} · {entry.grade || 'grade not provided'} · {entry.source}
                    {entry.filename ? ' · Original file attached' : ' · Metadata only'}
                  </ThemedText>
                </View>
                {isMaster && entry.state === 'pending' ? (
                  <View style={styles.lootActions}>
                    <PixelButton
                      label="Accept"
                      size="small"
                      variant="mint"
                      disabled={busy || !canAccept}
                      onPress={() => void act(() => api.evidenceReview(entry.id, 'accept'), 'Could not review', 'Evidence accepted')}
                    />
                    <PixelButton
                      label="Reject"
                      size="small"
                      variant="danger"
                      disabled={busy}
                      onPress={() => void act(() => api.evidenceReview(entry.id, 'reject'), 'Could not review', 'Evidence rejected')}
                    />
                  </View>
                ) : null}
              </View>
            );
          })
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            No imported progress yet. Her first portal evidence can go here.
          </ThemedText>
        )}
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

      {error ? <ThemedText themeColor="rose">{error}</ThemedText> : null}
      {saved ? <ThemedText themeColor="grass">{saved}</ThemedText> : null}

      <PixelPanel title="PRIVACY & LEARNING">
        <ThemedText type="small" themeColor="textSecondary">
          Academic records are manually reviewed in this companion app. USCI remains the authority
          for official course credits.
        </ThemedText>
      </PixelPanel>

      <PixelButton label="Sign out" size="small" disabled={busy} onPress={() => void logout()} />
    </TabShell>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 2,
    borderColor: '#ad783f',
    color: '#fff3d8',
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 44,
    fontSize: 15,
    alignSelf: 'stretch',
  },
  csvInput: {
    minHeight: 88,
    textAlignVertical: 'top',
  },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  lootCopy: { flex: 1, gap: 2 },
  lootActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  inboxRow: { gap: 8 },
  ellieCenter: { alignSelf: 'center' },
});
