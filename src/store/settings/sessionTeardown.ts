import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { RecentSearches } from '@/screens/search/utils/recentSearches';
import { stopAndroidPushRegistration } from '@/hooks/useAndroidPushRegistration';
import { getVoipToken } from '@/services/voice/chatwootCalls';
import { callActions } from '@/store/call/callActions';
import { logout } from '@/store/auth/authSlice';
import { getStore } from '@/store/storeAccessor';
import type { AppDispatch } from '@/store';
import { captureSession, settingsActions, settleIosRegistrations } from './settingsActions';
import { clearPushRegistration } from './settingsSlice';

// Bounds everything that needs the network, so a stalled request cannot keep the user signed in.
export const REMOTE_CLEANUP_TIMEOUT_MS = 12000;

let running: Promise<void> | undefined;

const attempt = async <T>(work: () => Promise<T> | T): Promise<T | undefined> => {
  try {
    return await work();
  } catch {
    return undefined;
  }
};

const withTimeout = (work: Promise<unknown>, ms: number) =>
  new Promise<void>(resolve => {
    const timer = setTimeout(resolve, ms);
    work.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });

/**
 * Single sign-out sequence, used by the Settings button and by automatic session expiry.
 * Authenticated cleanup runs first, with the session's own credentials and a time limit; local
 * cleanup and the local logout run whatever happens to it.
 */
const run = async (dispatch: AppDispatch) => {
  try {
    const session = captureSession();
    // A confirmed registration may only be unregistered for the user and server it belongs to.
    const recorded = () => {
      const registration = getStore().getState().settings.pushRegistration;
      return registration &&
        registration.userId === session.userId &&
        registration.installationUrl === session.installationUrl
        ? registration.token
        : undefined;
    };
    // Counts removals not yet confirmed; the saved registration stays until none is left.
    let outstanding = 0;
    const unregister = async (pushToken: string) => {
      outstanding += 1;
      const result = await dispatch(settingsActions.removeDevice({ pushToken }));
      if (settingsActions.removeDevice.fulfilled.match(result)) outstanding -= 1;
    };
    const remote = async () => {
      const androidToken = Platform.OS === 'android' ? stopAndroidPushRegistration() : undefined;
      // Server hangup requires the current session.
      await attempt(() => dispatch(callActions.endLocalCalls()));
      // A registration still in flight must reach the server before the DELETE.
      await attempt(settleIosRegistrations);
      const confirmed = androidToken ? await attempt(() => androidToken) : undefined;
      const token = confirmed ?? recorded();
      if (token) await attempt(() => unregister(token));
      const voipToken = getVoipToken();
      if (voipToken) await attempt(() => unregister(voipToken));
    };
    await withTimeout(remote(), REMOTE_CLEANUP_TIMEOUT_MS);
    await attempt(() => AsyncStorage.removeItem('cwCookie'));
    await attempt(() => RecentSearches.clearAll());
    if (outstanding === 0) dispatch(clearPushRegistration());
  } finally {
    dispatch(logout());
  }
};

/**
 * Single sign-out sequence, used by the Settings button and by automatic session expiry.
 * Authenticated cleanup runs first, with the session's own credentials and a time limit; local
 * cleanup and the local logout run whatever happens to it.
 */
export const signOut = (dispatch: AppDispatch): Promise<void> => {
  if (!running) {
    running = run(dispatch).finally(() => {
      running = undefined;
    });
  }
  return running;
};
