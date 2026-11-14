import { useEffect, useState } from 'react';

import { StyleSheet, ScrollView, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { currentServerUrl, switchServerUrl } from '@/services/api';
import { useQuest } from '@/state/quest';

export default function ConfigureScreen() {
  const { refresh } = useQuest();
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void currentServerUrl().then(setUrl);
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await switchServerUrl(url);
      await refresh();
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the server URL');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <ThemedText type="eyebrow" themeColor="sky">
            ADVENTURE LINK
          </ThemedText>
          <ThemedText type="title">Game server</ThemedText>
          <ThemedText themeColor="textSecondary">
            Your quest lives on a private server. Physical devices require HTTPS; plain HTTP only
            works on an emulator pointing at your computer.
          </ThemedText>

          <PixelPanel title="SERVER URL" style={styles.panel}>
            <TextInput
              value={url}
              onChangeText={setUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="https://quest.pixelthis.app/"
              placeholderTextColor="#baafd0"
              style={styles.input}
            />
            {error ? <ThemedText themeColor="rose">{error}</ThemedText> : null}
            <PixelButton
              label={saving ? 'Saving…' : 'Save server'}
              variant="primary"
              disabled={saving || !url.trim()}
              onPress={() => void save()}
            />
          </PixelPanel>

          <PixelButton label="Back" onPress={() => router.back()} />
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
  panel: { alignSelf: 'stretch' },
  input: {
    borderWidth: 2,
    borderColor: '#ad783f',
    color: '#fff3d8',
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 44,
    fontSize: 15,
  },
});
