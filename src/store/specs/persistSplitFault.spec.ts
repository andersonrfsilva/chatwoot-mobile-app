import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@notifee/react-native', () => ({ __esModule: true, default: {} }));
jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  setUser: jest.fn(),
  setTag: jest.fn(),
  setContext: jest.fn(),
}));

const serialize = (state: Record<string, unknown>) =>
  JSON.stringify(
    Object.fromEntries(Object.entries(state).map(([key, value]) => [key, JSON.stringify(value)])),
  );

const session = {
  auth: { accessToken: 'token', user: { id: 1, name: 'Agent' } },
  settings: {
    baseUrl: 'chat.example.com',
    installationUrl: 'https://chat.example.com/',
    webSocketUrl: 'wss://chat.example.com/cable',
  },
};

const loadStore = async () => {
  let loaded!: typeof import('@/store');
  jest.isolateModules(() => {
    loaded = jest.requireActual('@/store');
  });
  const { persistor } = loaded;
  await new Promise<void>(resolve => {
    if (persistor.getState().bootstrapped) return resolve();
    persistor.subscribe(() => persistor.getState().bootstrapped && resolve());
  });
  return loaded;
};

describe('session split interrupted by a failed write', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it.each(['persist:auth', 'persist:settings'])(
    'keeps the session when only the root write lands and %s fails',
    async failing => {
      await AsyncStorage.setItem(
        'persist:Root',
        serialize({ ...session, labels: { ids: [] }, _persist: { version: 2, rehydrated: true } }),
      );
      const setItem = AsyncStorage.setItem as jest.Mock;
      const real = setItem.getMockImplementation()!;
      setItem.mockImplementation((key: string, value: string) =>
        key === failing ? Promise.reject(new Error('disk full')) : real(key, value),
      );
      const first = await loadStore();
      await first.persistor.flush().catch(() => {});
      setItem.mockImplementation(real);

      // Restart from whatever reached the disk.
      const second = await loadStore();
      expect(second.store.getState().auth.accessToken).toBe('token');
      expect(second.store.getState().settings.installationUrl).toBe('https://chat.example.com/');
    },
  );
});
