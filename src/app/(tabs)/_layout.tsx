import { View } from 'react-native';

import AppTabs from '@/components/app-tabs';
import { NotificationsButton } from '@/components/notifications';

/** The tabs, with the bell notifications button floating in the same spot over every tab. */
export default function TabLayout() {
  return (
    <View style={{ flex: 1 }}>
      <AppTabs />
      <NotificationsButton />
    </View>
  );
}
