import { createAsyncThunk } from '@reduxjs/toolkit';
import * as Sentry from '@sentry/react-native';
import axios from 'axios';

import { getMessaging, getToken } from '@react-native-firebase/messaging';
import {
  getSystemName,
  getManufacturer,
  getModel,
  getApiLevel,
  getBrand,
  getBuildNumber,
  getUniqueId,
} from 'react-native-device-info';

import { SettingsService } from './settingsService';
import type {
  NotificationSettings,
  NotificationSettingsPayload,
  InstallationUrls,
  PushPayload,
  VoipPushPayload,
} from './settingsTypes';
import { getVoipToken, isSystemCallUiAvailable } from '@/services/voice/chatwootCalls';
import I18n from '@/i18n';
import { URL_TYPE } from '@/constants/url';
import { checkValidUrl, extractDomain, handleApiError, buildWebSocketUrl } from './settingsUtils';
import { showToast } from '@/utils/toastUtils';
import { isUnactionablePushError } from '@/utils/sentryUtils';
import { getStore } from '@/store/storeAccessor';
import { setConversationCardSession } from '@/services/voice/chatwootCalls';

export const STALE_SESSION = 'stale-session';

// Binds a registration to the session that started it. A late result for a previous session
// must neither reach the server under new credentials nor change the stored token.
export const captureSession = () => {
  const initial = getStore().getState();
  const headers = initial.auth.headers;
  const userId = initial.auth.user?.id;
  const installationUrl = initial.settings.installationUrl;
  const current = () => {
    const state = getStore().getState();
    return (
      !!headers &&
      !!userId &&
      !!installationUrl &&
      state.auth.headers === headers &&
      state.auth.user?.id === userId &&
      state.settings.installationUrl === installationUrl
    );
  };
  return { userId, installationUrl, current };
};

// iOS registrations in flight. Sign-out waits for them so its DELETE never races their POST.
const iosRegistrations = new Set<Promise<unknown>>();
const track = <T>(work: Promise<T>) => {
  iosRegistrations.add(work);
  const done = () => iosRegistrations.delete(work);
  work.then(done, done);
  return work;
};
export const settleIosRegistrations = () =>
  Promise.allSettled([...iosRegistrations]).then(() => undefined);

const createSettingsThunk = <TResponse, TPayload>(
  type: string,
  handler: (payload: TPayload) => Promise<TResponse>,
  errorMessage?: string,
) => {
  return createAsyncThunk<TResponse, TPayload>(type, async (payload, { rejectWithValue }) => {
    try {
      return await handler(payload);
    } catch (error) {
      return rejectWithValue(handleApiError(error, errorMessage));
    }
  });
};
export const saveKnownDeviceToken = async (
  fcmToken: string,
  isCurrent: () => boolean,
  android = false,
) => {
  const deviceId = await getUniqueId();
  const devicePlatform = getSystemName();
  const manufacturer = await getManufacturer();
  const model = await getModel();
  const apiLevel = await getApiLevel();
  const brandName = await getBrand();
  const buildNumber = await getBuildNumber();
  const pushData: PushPayload = {
    subscription_type: 'fcm',
    subscription_attributes: {
      deviceName: `${manufacturer} ${model}`,
      devicePlatform,
      apiLevel: apiLevel.toString(),
      brandName,
      buildNumber,
      push_token: fcmToken,
      device_id: deviceId,
    },
  };
  if (android && devicePlatform === 'Android' && isCurrent()) {
    const state = getStore().getState();
    const origin = state.settings.installationUrl;
    const userId = state.auth.user?.id;
    if (
      state.auth.headers &&
      userId &&
      origin &&
      setConversationCardSession(origin, String(userId)) &&
      isCurrent()
    ) {
      pushData.subscription_attributes.android_conversation_cards = 'v1';
    }
  }
  if (!isCurrent()) return false;
  await SettingsService.saveDeviceDetails(pushData, android, isCurrent);
  return true;
};

export const registerAndroidToken = (token: string, isCurrent: () => boolean) => async () =>
  saveKnownDeviceToken(token, isCurrent, true);

export const settingsActions = {
  setInstallationUrl: createAsyncThunk<InstallationUrls, string>(
    'settings/setInstallationUrl',
    async (url, { rejectWithValue }) => {
      try {
        const installationUrl = extractDomain({ url });
        const INSTALLATION_URL = `${URL_TYPE}${installationUrl}/`;
        const WEB_SOCKET_URL = buildWebSocketUrl(installationUrl);

        if (!checkValidUrl({ url: INSTALLATION_URL })) {
          throw new Error(I18n.t('CONFIGURE_URL.ERROR'));
        }

        const isValid = await SettingsService.verifyInstallationUrl(INSTALLATION_URL);

        if (!isValid) {
          throw new Error(I18n.t('CONFIGURE_URL.ERROR'));
        }

        return {
          installationUrl: INSTALLATION_URL,
          webSocketUrl: WEB_SOCKET_URL,
          baseUrl: installationUrl,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : I18n.t('CONFIGURE_URL.ERROR');
        showToast({ message });
        return rejectWithValue(message);
      }
    },
  ),

  getNotificationSettings: createSettingsThunk<NotificationSettings, void>(
    'settings/getNotificationSettings',
    () => SettingsService.getNotificationSettings(),
  ),

  updateNotificationSettings: createSettingsThunk<
    NotificationSettings,
    NotificationSettingsPayload
  >('settings/updateNotificationSettings', SettingsService.updateNotificationSettings),

  getChatwootVersion: createSettingsThunk<{ version: string }, { installationUrl: string }>(
    'settings/getChatwootVersion',
    ({ installationUrl }) => SettingsService.getChatwootVersion(installationUrl),
  ),

  saveDeviceDetails: createAsyncThunk<
    { fcmToken: string; userId: number; installationUrl: string },
    void
  >('settings/saveDeviceDetails', async (_, { rejectWithValue }) => {
    const session = captureSession();
    return track(
      (async () => {
        try {
          if (!session.current()) return rejectWithValue(STALE_SESSION);
          const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
          // https://github.com/invertase/react-native-firebase/issues/6893#issuecomment-1427998691
          // await messaging().registerDeviceForRemoteMessages();
          await sleep(1000);
          const fcmToken = await getToken(getMessaging());

          const sent = await saveKnownDeviceToken(fcmToken, session.current);
          if (!sent || !session.current()) return rejectWithValue(STALE_SESSION);
          return {
            fcmToken,
            userId: session.userId as number,
            installationUrl: session.installationUrl,
          };
        } catch (error) {
          if (!session.current()) return rejectWithValue(STALE_SESSION);
          if (!isUnactionablePushError(error)) {
            Sentry.captureException(error);
          }
          return rejectWithValue(
            error instanceof Error ? error.message : 'Error saving device details',
          );
        }
      })(),
    );
  }),

  saveVoipToken: createAsyncThunk<{ voipToken: string | null }, void>(
    'settings/saveVoipToken',
    async () => {
      if (!isSystemCallUiAvailable()) return { voipToken: null };
      const voipToken = getVoipToken() ?? null;
      if (!voipToken) return { voipToken: null };
      const session = captureSession();
      return track(
        (async () => {
          if (!session.current()) throw new axios.CanceledError('Ignoring previous session');
          const payload: VoipPushPayload = {
            subscription_type: 'apns_voip',
            subscription_attributes: {
              devicePlatform: getSystemName(),
              push_token: voipToken,
              device_id: await getUniqueId(),
            },
          };
          if (!session.current()) throw new axios.CanceledError('Ignoring previous session');
          await SettingsService.saveVoipToken(payload, session.current);
          return { voipToken };
        })(),
      );
    },
  ),

  removeDevice: createSettingsThunk<void, { pushToken: string }>(
    'settings/removeDevice',
    ({ pushToken }) => {
      const session = captureSession();
      return SettingsService.removeDevice({ push_token: pushToken }, session.current);
    },
  ),
};
