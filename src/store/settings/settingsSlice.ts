import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { settingsActions, STALE_SESSION } from './settingsActions';
import * as RootNavigation from '@/utils/navigationUtils';
import { NotificationSettings } from './settingsTypes';
import { Theme } from '@/types/common/Theme';

export type PushRegistration = { token: string; userId: number; installationUrl: string };

interface SettingsState {
  baseUrl: string;
  installationUrl: string;
  uiFlags: {
    isSettingUrl: boolean;
    isUpdating: boolean;
    isLocaleSet: boolean;
  };
  notificationSettings: NotificationSettings;
  localeValue: string;
  webSocketUrl: string;
  theme: Theme;
  version: string;
  pushToken: string;
  // Last push subscription the server confirmed, scoped to who owns it. The slice survives
  // logout, so the token is only usable for the same user on the same installation.
  pushRegistration: PushRegistration | null;
  compactChat: boolean;
  localWatcherEnabled: boolean;
}
const initialState: SettingsState = {
  baseUrl: 'app.chatwoot.com',
  installationUrl: 'https://app.chatwoot.com/',
  uiFlags: {
    isSettingUrl: false,
    isUpdating: false,
    isLocaleSet: false,
  },
  localeValue: 'en',
  notificationSettings: {
    account_id: 0,
    all_email_flags: [],
    all_push_flags: [],
    id: 0,
    selected_email_flags: [],
    selected_push_flags: [],
    user_id: 0,
  },
  webSocketUrl: 'wss://app.chatwoot.com/cable',
  theme: 'system',
  version: '',
  pushToken: '',
  pushRegistration: null,
  compactChat: false,
  localWatcherEnabled: true,
};
export const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {
    setPushToken: (state, action: PayloadAction<string>) => {
      state.pushToken = action.payload;
    },
    setPushRegistration: (state, action: PayloadAction<PushRegistration>) => {
      state.pushRegistration = action.payload;
    },
    clearPushRegistration: state => {
      state.pushRegistration = null;
    },
    resetNotificationSettings: state => {
      state.notificationSettings = initialState.notificationSettings;
    },
    setLocalWatcherEnabled: (state, action: PayloadAction<boolean>) => {
      state.localWatcherEnabled = action.payload;
    },
    resetSettings: state => {
      state.uiFlags.isSettingUrl = false;
      state.uiFlags.isUpdating = false;
    },
    setTheme: (state, action: PayloadAction<Theme>) => {
      state.theme = action.payload;
    },
    setCompactChat: (state, action: PayloadAction<boolean>) => {
      state.compactChat = action.payload;
    },
    setLocale: (state, action) => {
      state.localeValue = action.payload;
      state.uiFlags.isLocaleSet = true;
    },
  },
  extraReducers: builder => {
    builder
      .addCase(settingsActions.setInstallationUrl.pending, state => {
        state.uiFlags.isSettingUrl = true;
      })
      .addCase(settingsActions.setInstallationUrl.fulfilled, (state, action) => {
        state.uiFlags.isSettingUrl = false;
        state.installationUrl = action.payload.installationUrl;
        state.baseUrl = action.payload.baseUrl;
        state.webSocketUrl = action.payload.webSocketUrl;
        RootNavigation.navigate('Login');
      })
      .addCase(settingsActions.setInstallationUrl.rejected, state => {
        state.uiFlags.isSettingUrl = false;
        state.installationUrl = '';
        state.baseUrl = '';
      })
      .addCase(settingsActions.getNotificationSettings.fulfilled, (state, action) => {
        state.notificationSettings = action.payload;
      })
      .addCase(settingsActions.updateNotificationSettings.pending, state => {
        state.uiFlags.isUpdating = true;
      })
      .addCase(settingsActions.updateNotificationSettings.fulfilled, (state, action) => {
        state.uiFlags.isUpdating = false;
        state.notificationSettings = action.payload;
      })
      .addCase(settingsActions.updateNotificationSettings.rejected, state => {
        state.uiFlags.isUpdating = false;
      })
      .addCase(settingsActions.getChatwootVersion.fulfilled, (state, action) => {
        const { version } = action.payload;
        state.version = version;
      })
      .addCase(settingsActions.saveDeviceDetails.fulfilled, (state, action) => {
        if (action?.payload?.fcmToken) {
          state.pushToken = action.payload.fcmToken;
          state.pushRegistration = {
            token: action.payload.fcmToken,
            userId: action.payload.userId,
            installationUrl: action.payload.installationUrl,
          };
        }
      })
      .addCase(settingsActions.saveDeviceDetails.rejected, (state, action) => {
        // A result for a previous session must not touch the current token.
        if (action.payload === STALE_SESSION) return;
        state.pushToken = '';
      });
  },
});
export const {
  resetSettings,
  resetNotificationSettings,
  setLocale,
  setTheme,
  setPushToken,
  setPushRegistration,
  clearPushRegistration,
  setCompactChat,
  setLocalWatcherEnabled,
} = settingsSlice.actions;
export default settingsSlice.reducer;
