import { NativeTabs } from 'expo-router/native-tabs';

import { Colors } from '@/constants/theme';
import { useQuest } from '@/state/quest';

export default function TabLayout() {
  const { model } = useQuest();
  const isMaster = model?.user?.role === 'master';

  return (
    <NativeTabs
      backgroundColor={Colors.dark.background}
      indicatorColor={Colors.dark.backgroundSelected}
      labelStyle={{ selected: { color: Colors.dark.gold } }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="house.fill" md="home" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="worlds">
        <NativeTabs.Trigger.Label>Worlds</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="map.fill" md="map" />
      </NativeTabs.Trigger>

      {isMaster ? (
        <NativeTabs.Trigger name="master">
          <NativeTabs.Trigger.Label>Game Master</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="crown.fill" md="stars" />
        </NativeTabs.Trigger>
      ) : (
        <NativeTabs.Trigger name="quests">
          <NativeTabs.Trigger.Label>Quests</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="flag.fill" md="flag" />
        </NativeTabs.Trigger>
      )}

      <NativeTabs.Trigger name="rewards">
        <NativeTabs.Trigger.Label>Rewards</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="gift.fill" md="card_giftcard" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="records">
        <NativeTabs.Trigger.Label>Records</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="book.fill" md="menu_book" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
