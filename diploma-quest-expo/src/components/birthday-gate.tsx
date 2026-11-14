import { useEffect } from 'react';

import { usePathname, useRouter } from 'expo-router';

import { useQuest } from '@/state/quest';

/**
 * Central navigation guard. The server's bootstrap payload decides where the
 * player belongs; the client never guesses.
 */
export function BootDispatcher() {
  const { model, status } = useQuest();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status !== 'ready' || !model) return;
    if (!['/', '/auth', '/onboarding'].includes(pathname)) return;

    if (!model.authenticated) {
      if (pathname !== '/auth') router.replace('/auth');
      return;
    }

    const role = model.user?.role;
    if (role === 'player' && !model.onboardingComplete) {
      if (pathname !== '/onboarding') router.replace('/onboarding');
      return;
    }

    // Authenticated and set up: tabs are home for master and player alike.
    if (pathname === '/auth' || pathname === '/onboarding') router.replace('/(tabs)');
  }, [model, status, pathname, router]);

  return null;
}

/** Presents the birthday celebration when the server says it is time. */
export function BirthdayGate() {
  const { model } = useQuest();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const birthday = model?.birthday;
    const isPlayer = model?.user?.role === 'player';
    if (
      model?.authenticated &&
      isPlayer &&
      model.onboardingComplete &&
      birthday?.eligible &&
      birthday.shouldShow &&
      birthday.eventId &&
      pathname !== '/birthday'
    ) {
      // The celebration stays until the player dismisses it (server-tracked),
      // mirroring public/birthday.js: it re-presents after refreshes.
      router.push('/birthday');
    }
  }, [model, router, pathname]);

  return null;
}
