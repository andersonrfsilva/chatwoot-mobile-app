import { AppState, Platform } from 'react-native';
import {
  isLocalNotificationServiceRunning,
  setConversationCardSession,
  startLocalNotificationService,
} from '@/services/voice/chatwootCalls';
import { getStore } from '@/store/storeAccessor';

export const startLocalWatcherIfEnabled = () => {
  if (
    Platform.OS !== 'android' ||
    process.env.EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM !== '1' ||
    AppState.currentState !== 'active' ||
    isLocalNotificationServiceRunning()
  ) {
    return;
  }

  const { auth, settings } = getStore().getState();
  if (
    settings.localWatcherEnabled === false ||
    !auth.headers ||
    !auth.user?.id ||
    !settings.installationUrl
  ) {
    return;
  }

  if (setConversationCardSession(settings.installationUrl, String(auth.user.id))) {
    startLocalNotificationService();
  }
};
