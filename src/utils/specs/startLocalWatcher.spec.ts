import { AppState, Platform } from 'react-native';
import { startLocalWatcherIfEnabled } from '../startLocalWatcher';

const mockStart = jest.fn();
const mockSetSession = jest.fn();
const mockRunning = jest.fn();
const mockState = {
  auth: { headers: {} as object | null, user: { id: 7 } },
  settings: {
    installationUrl: 'https://example.test/',
    localWatcherEnabled: undefined as boolean | undefined,
  },
};

jest.mock('react-native', () => ({
  AppState: { currentState: 'active' },
  Platform: { OS: 'android' },
}));
jest.mock('@/store/storeAccessor', () => ({ getStore: () => ({ getState: () => mockState }) }));
jest.mock('@/services/voice/chatwootCalls', () => ({
  isLocalNotificationServiceRunning: () => mockRunning(),
  setConversationCardSession: (...args: unknown[]) => mockSetSession(...args),
  startLocalNotificationService: () => mockStart(),
}));

const originalFlag = process.env.EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM;
beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM = '1';
  Platform.OS = 'android';
  AppState.currentState = 'active';
  mockState.settings.localWatcherEnabled = undefined;
  mockState.auth.headers = {};
  mockRunning.mockReturnValue(false);
  mockSetSession.mockReturnValue(true);
});
afterAll(() => {
  if (originalFlag === undefined) delete process.env.EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM;
  else process.env.EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM = originalFlag;
});

it('starts in a signed-in foreground session on upgrades with no stored choice', () => {
  startLocalWatcherIfEnabled();
  expect(mockSetSession).toHaveBeenCalledWith('https://example.test/', '7');
  expect(mockStart).toHaveBeenCalledTimes(1);
});

it('honors opt-out and starts again when explicitly enabled', () => {
  mockState.settings.localWatcherEnabled = false;
  startLocalWatcherIfEnabled();
  expect(mockStart).not.toHaveBeenCalled();
  mockState.settings.localWatcherEnabled = true;
  startLocalWatcherIfEnabled();
  expect(mockStart).toHaveBeenCalledTimes(1);
});

it.each([
  'background',
  'signed out',
  'already running',
  'Firebase build',
  'iOS',
  'invalid session',
])('does not start when %s', condition => {
  if (condition === 'background') AppState.currentState = 'background';
  if (condition === 'signed out') mockState.auth.headers = null;
  if (condition === 'already running') mockRunning.mockReturnValue(true);
  if (condition === 'Firebase build') delete process.env.EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM;
  if (condition === 'iOS') Platform.OS = 'ios';
  if (condition === 'invalid session') mockSetSession.mockReturnValue(false);
  startLocalWatcherIfEnabled();
  expect(mockStart).not.toHaveBeenCalled();
});
