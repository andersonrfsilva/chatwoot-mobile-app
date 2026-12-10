import { settingsActions, settleIosRegistrations, STALE_SESSION } from '../settingsActions';
import settingsReducer, { setPushToken } from '../settingsSlice';
import { SettingsService } from '../settingsService';

const mockToken = jest.fn();
const mockVoipToken = jest.fn();
let mockState: {
  auth: { headers: object | null; user: { id: number } | null };
  settings: { installationUrl: string };
};

jest.mock('@/store/storeAccessor', () => ({ getStore: () => ({ getState: () => mockState }) }));
jest.mock('@/services/voice/chatwootCalls', () => ({
  getVoipToken: () => mockVoipToken(),
  isSystemCallUiAvailable: () => true,
  setConversationCardSession: jest.fn(),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('react-native-permissions', () => jest.requireActual('react-native-permissions/mock'));
jest.mock('@react-native-firebase/messaging', () => ({
  getMessaging: () => ({}),
  getToken: () => mockToken(),
}));
jest.mock('react-native-device-info', () => ({
  getSystemName: () => 'iOS',
  getManufacturer: async () => 'Apple',
  getModel: async () => 'iPhone',
  getApiLevel: async () => 1,
  getBrand: async () => 'Apple',
  getBuildNumber: async () => '1',
  getUniqueId: async () => 'device-1',
}));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('../settingsService', () => ({
  SettingsService: { saveDeviceDetails: jest.fn(), saveVoipToken: jest.fn() },
}));

const headers = { uid: 'x' };
const signIn = () => {
  mockState = {
    auth: { headers, user: { id: 7 } },
    settings: { installationUrl: 'https://one/' },
  };
};
const signOutNow = () => {
  mockState = { ...mockState, auth: { headers: null, user: null } };
};
const run = (thunk: ReturnType<typeof settingsActions.saveDeviceDetails>) =>
  thunk(jest.fn(), () => ({}), undefined);

describe('iOS push registration is bound to the session that started it', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    signIn();
    mockToken.mockResolvedValue('fcm-1');
    mockVoipToken.mockReturnValue('voip-1');
    (SettingsService.saveDeviceDetails as jest.Mock).mockResolvedValue({});
    (SettingsService.saveVoipToken as jest.Mock).mockResolvedValue(undefined);
  });
  afterEach(() => jest.useRealTimers());

  it('does not register after logout during the Firebase wait, and leaves the token alone', async () => {
    const pending = run(settingsActions.saveDeviceDetails());
    signOutNow();
    await jest.advanceTimersByTimeAsync(1000);
    const result = await pending;

    expect(SettingsService.saveDeviceDetails).not.toHaveBeenCalled();
    expect(result.payload).toBe(STALE_SESSION);
    const kept = settingsReducer(settingsReducer(undefined, setPushToken('current')), result);
    expect(kept.pushToken).toBe('current');
  });

  it('guards the POST itself, so a late request cannot go out under new credentials', async () => {
    const pending = run(settingsActions.saveDeviceDetails());
    await jest.advanceTimersByTimeAsync(1000);
    await pending;

    const guard = (SettingsService.saveDeviceDetails as jest.Mock).mock
      .calls[0][2] as () => boolean;
    expect(guard()).toBe(true);
    signOutNow();
    expect(guard()).toBe(false);
  });

  it('records which user and server the confirmed token belongs to', async () => {
    const pending = run(settingsActions.saveDeviceDetails());
    await jest.advanceTimersByTimeAsync(1000);
    const result = await pending;

    expect(settingsReducer(undefined, result).pushRegistration).toEqual({
      token: 'fcm-1',
      userId: 7,
      installationUrl: 'https://one/',
    });
  });

  it('does not post a VoIP token after the session changes while metadata is read', async () => {
    const pending = settingsActions.saveVoipToken()(jest.fn(), () => ({}), undefined);
    signOutNow();
    const result = await pending;

    expect(SettingsService.saveVoipToken).not.toHaveBeenCalled();
    expect(result.type).toBe('settings/saveVoipToken/rejected');
    expect((result as { error: { name?: string } }).error.name).toBe('CanceledError');
  });

  it('lets sign-out wait for a registration that is in flight', async () => {
    let release!: () => void;
    (SettingsService.saveDeviceDetails as jest.Mock).mockReturnValue(
      new Promise<object>(resolve => (release = () => resolve({}))),
    );
    const pending = run(settingsActions.saveDeviceDetails());
    await jest.advanceTimersByTimeAsync(1000);

    let settled = false;
    void settleIosRegistrations().then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    release();
    await pending;
    await settleIosRegistrations();
    expect(settled).toBe(true);
  });
});
