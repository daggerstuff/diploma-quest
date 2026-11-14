import { useState } from 'react';

import { StyleSheet, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { Ellie } from '@/components/ellie';
import { PixelButton } from '@/components/pixel-button';
import { PixelPanel } from '@/components/pixel-panel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { api } from '@/services/api';
import { useQuest } from '@/state/quest';

type Mode = 'login' | 'register';

export default function AuthScreen() {
  const { model, run } = useQuest();
  const initialized = model?.initialized ?? false;
  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const joining = initialized && mode === 'register';
  const formType = !initialized ? 'setup' : joining ? 'register' : 'login';

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (formType === 'setup') await run(() => api.setup(username.trim(), password));
      else if (formType === 'login') await run(() => api.login(username.trim(), password));
      else await run(() => api.register(username.trim(), password, invite.trim(), name.trim()));
      // BootDispatcher routes to onboarding or tabs once the model updates.
      router.replace('/(tabs)');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.hero}>
            <Ellie mood="guide" size={96} />
            <View style={styles.heroCopy}>
              <ThemedText type="eyebrow" themeColor="sky">
                {formType === 'setup' ? 'GAME MASTER SETUP' : joining ? 'WELCOME, NEW ADVENTURER' : 'WELCOME BACK'}
              </ThemedText>
              <ThemedText type="title">
                {formType === 'setup' ? 'Set up Game Master' : joining ? 'Join your quest' : 'Sign in'}
              </ThemedText>
              <ThemedText themeColor="textSecondary">
                {formType === 'setup'
                  ? 'Create the account that manages rewards.'
                  : joining
                    ? 'This takes about a minute. We will show you around afterwards.'
                    : 'Your progress will be right where you left it.'}
              </ThemedText>
            </View>
          </View>

          <PixelPanel style={styles.panel}>
            {initialized ? (
              <View style={styles.switchRow}>
                <PixelButton
                  label="Sign in"
                  size="small"
                  variant={mode === 'login' ? 'primary' : 'default'}
                  onPress={() => setMode('login')}
                />
                <PixelButton
                  label="I am new"
                  size="small"
                  variant={mode === 'register' ? 'primary' : 'default'}
                  onPress={() => setMode('register')}
                />
              </View>
            ) : null}

            {joining ? (
              <>
                <Field label="Invitation code">
                  <TextInput
                    value={invite}
                    onChangeText={setInvite}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="Paste your invitation code"
                    placeholderTextColor="#baafd0"
                    style={styles.input}
                  />
                </Field>
                <Field label="What should we call you?">
                  <TextInput
                    value={name}
                    onChangeText={setName}
                    maxLength={30}
                    autoCapitalize="none"
                    placeholder="Tay"
                    placeholderTextColor="#baafd0"
                    style={styles.input}
                  />
                </Field>
              </>
            ) : null}

            <Field label={joining ? 'Choose a username' : 'Username'}>
              <TextInput
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={30}
                placeholder="3–30 letters, numbers, . _ or -"
                placeholderTextColor="#baafd0"
                style={styles.input}
              />
            </Field>

            <Field label={joining || !initialized ? 'Create a password' : 'Password'}>
              <View style={styles.passwordRow}>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={256}
                  placeholder={joining || !initialized ? 'At least 12 characters' : 'Your password'}
                  placeholderTextColor="#baafd0"
                  style={[styles.input, styles.passwordInput]}
                />
                <PixelButton
                  label={showPassword ? 'Hide' : 'Show'}
                  size="small"
                  onPress={() => setShowPassword((v) => !v)}
                />
              </View>
            </Field>

            {error ? <ThemedText themeColor="rose">{error}</ThemedText> : null}

            <PixelButton
              label={
                formType === 'setup'
                  ? 'Create account'
                  : joining
                    ? 'Create my account'
                    : busy
                      ? 'Signing in…'
                      : 'Sign in'
              }
              variant="primary"
              disabled={busy || !username.trim() || !password}
              onPress={() => void submit()}
            />
          </PixelPanel>

          <PixelButton
            label="Connection trouble? Server settings"
            onPress={() => router.push('/configure')}
          />
          <ThemedText type="small" themeColor="textSecondary" style={styles.footnote}>
            Independent of USCI. Actual school credits are reviewed separately.
          </ThemedText>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <ThemedText type="smallBold">{label}</ThemedText>
      {children}
    </View>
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
  hero: { flexDirection: 'row', gap: Spacing.three, alignItems: 'center' },
  heroCopy: { flex: 1, gap: Spacing.half },
  panel: { alignSelf: 'stretch', gap: Spacing.three },
  switchRow: { flexDirection: 'row', gap: Spacing.two },
  field: { gap: Spacing.half },
  input: {
    borderWidth: 2,
    borderColor: '#ad783f',
    color: '#fff3d8',
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 44,
    fontSize: 15,
  },
  passwordRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  passwordInput: { flex: 1 },
  footnote: { textAlign: 'center' },
});
