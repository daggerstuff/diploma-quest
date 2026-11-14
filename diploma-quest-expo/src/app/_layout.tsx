import { useEffect } from 'react';

import { DarkTheme, ThemeProvider } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';

import { Colors } from '@/constants/theme';
import { BootDispatcher, BirthdayGate } from '@/components/birthday-gate';
import { QuestProvider } from '@/state/quest';

SplashScreen.preventAutoHideAsync();

const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: Colors.dark.background,
    card: Colors.dark.backgroundElement,
    text: Colors.dark.text,
    primary: Colors.dark.gold,
    border: Colors.dark.border,
  },
};

export default function RootLayout() {
  const [loaded] = useFonts({
    'Press Start 2P': require('@/assets/fonts/PressStart2P-Regular.ttf'),
    'Pixelify Sans': require('@/assets/fonts/PixelifySans.ttf'),
  });

  useEffect(() => {
    if (loaded) SplashScreen.hideAsync();
  }, [loaded]);

  if (!loaded) return null;

  return (
    <ThemeProvider value={navTheme}>
      <QuestProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="configure" />
          <Stack.Screen name="auth" />
          <Stack.Screen name="onboarding" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="course/[id]" />
          <Stack.Screen name="birthday" options={{ presentation: 'fullScreenModal' }} />
        </Stack>
        <BootDispatcher />
        <BirthdayGate />
      </QuestProvider>
    </ThemeProvider>
  );
}
