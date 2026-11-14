import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { api } from '@/services/api';
import type { BootstrapModel } from '@/types/api';

export type QuestStatus = 'booting' | 'ready';

interface QuestContextValue {
  model: BootstrapModel | null;
  status: QuestStatus;
  bootError: string | null;
  refreshing: boolean;
  refresh: () => Promise<BootstrapModel | null>;
  run: <T>(mutation: () => Promise<T>) => Promise<T>;
  logout: () => Promise<void>;
}

const QuestContext = createContext<QuestContextValue | null>(null);

export function QuestProvider({ children }: { children: ReactNode }) {
  const [model, setModel] = useState<BootstrapModel | null>(null);
  const [status, setStatus] = useState<QuestStatus>('booting');
  const [bootError, setBootError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const bootedOnce = useRef(false);

  const refresh = useCallback(async (): Promise<BootstrapModel | null> => {
    if (!bootedOnce.current) setRefreshing(true);
    try {
      const next = await api.bootstrap();
      setModel(next);
      setBootError(null);
      setStatus('ready');
      bootedOnce.current = true;
      return next;
    } catch (error) {
      setBootError(error instanceof Error ? error.message : 'Something went wrong');
      if (!bootedOnce.current) setStatus('ready');
      return null;
    } finally {
      setRefreshing(false);
    }
  }, []);

  const run = useCallback(
    async <T,>(mutation: () => Promise<T>): Promise<T> => {
      // Server is authoritative: every successful mutation is followed by a
      // fresh bootstrap so balances and lists always come from the server.
      const result = await mutation();
      await refresh();
      return result;
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Session is cleared locally even if the server call fails.
    }
    await refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ model, status, bootError, refreshing, refresh, run, logout }),
    [model, status, bootError, refreshing, refresh, run, logout],
  );

  return <QuestContext.Provider value={value}>{children}</QuestContext.Provider>;
}

export function useQuest(): QuestContextValue {
  const context = useContext(QuestContext);
  if (!context) throw new Error('useQuest must be used inside QuestProvider');
  return context;
}
