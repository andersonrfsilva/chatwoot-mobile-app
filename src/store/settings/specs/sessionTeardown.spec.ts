import { signOut, REMOTE_CLEANUP_TIMEOUT_MS } from '../sessionTeardown';

type Registration = { token: string; userId: number; installationUrl: string } | null;

const mockStop = jest.fn();
const mockRemoveItem = jest.fn();
const mockClearSearches = jest.fn();
const mockRemoveDevice = jest.fn();
const mockEndCalls = jest.fn();
const mockVoip = jest.fn();
let mockRegistration: Registration = null;

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  removeItem: (...args: unknown[]) => mockRemoveItem(...args),
}));
jest.mock('@/screens/search/utils/recentSearches', () => ({
  RecentSearches: { clearAll: () => mockClearSearches() },
}));
jest.mock('@/hooks/useAndroidPushRegistration', () => ({
  stopAndroidPushRegistration: () => mockStop(),
}));
jest.mock('@/services/voice/chatwootCalls', () => ({ getVoipToken: () => mockVoip() }));
jest.mock('@/store/call/callActions', () => ({
  callActions: { endLocalCalls: () => ({ type: 'endLocalCalls' }) },
}));
jest.mock('@/store/auth/authSlice', () => ({ logout: () => ({ type: 'auth/logout' }) }));
jest.mock('../settingsSlice', () => ({
  clearPushRegistration: () => ({ type: 'settings/clearPushRegistration' }),
}));
jest.mock('@/store/storeAccessor', () => ({
  getStore: () => ({
    getState: () => ({
      settings: { installationUrl: 'https://one/', pushRegistration: mockRegistration },
      auth: { headers: { uid: 'x' }, user: { id: 1 } },
    }),
  }),
}));
jest.mock('../settingsActions', () => {
  const headers = { uid: 'x' };
  return {
    captureSession: () => ({
      userId: 1,
      installationUrl: 'https://one/',
      current: () => !!headers,
    }),
    settleIosRegistrations: () => Promise.resolve(),
    settingsActions: {
      removeDevice: Object.assign(
        (arg: { pushToken: string }) => ({ type: 'removeDevice', ...arg }),
        { fulfilled: { match: (result: { ok?: boolean }) => !!result?.ok } },
      ),
    },
  };
});

const dispatched: string[] = [];
const dispatch = jest.fn((action: { type: string; pushToken?: string }) => {
  dispatched.push(action.type);
  if (action.type === 'removeDevice') return mockRemoveDevice(action.pushToken);
  if (action.type === 'endLocalCalls') return mockEndCalls();
  return action;
});

describe('signOut', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    dispatched.length = 0;
    mockRegistration = null;
    mockStop.mockResolvedValue(undefined);
    mockRemoveItem.mockResolvedValue(undefined);
    mockClearSearches.mockResolvedValue(undefined);
    mockRemoveDevice.mockResolvedValue({ ok: true });
    mockEndCalls.mockResolvedValue(undefined);
    mockVoip.mockReturnValue(undefined);
  });

  it('signs out locally even when every cleanup step fails', async () => {
    mockStop.mockRejectedValue(new Error('stop'));
    mockEndCalls.mockRejectedValue(new Error('calls'));
    mockRemoveItem.mockRejectedValue(new Error('storage'));
    mockClearSearches.mockRejectedValue(new Error('storage'));
    mockRegistration = { token: 'tok', userId: 1, installationUrl: 'https://one/' };
    mockRemoveDevice.mockRejectedValue(new Error('network'));

    await signOut(dispatch as never);

    expect(dispatched).toContain('auth/logout');
    // The removal failed, so the registration is kept for a later attempt.
    expect(dispatched).not.toContain('settings/clearPushRegistration');
  });

  it('does not wait forever on a stalled request', async () => {
    jest.useFakeTimers();
    try {
      mockEndCalls.mockReturnValue(new Promise(() => {}));
      const done = signOut(dispatch as never);
      await jest.advanceTimersByTimeAsync(REMOTE_CLEANUP_TIMEOUT_MS);
      await done;
      expect(dispatched).toContain('auth/logout');
      expect(mockRemoveItem).toHaveBeenCalledWith('cwCookie');
    } finally {
      jest.useRealTimers();
    }
  });

  it('unregisters the confirmed registration of this user and forgets it', async () => {
    mockRegistration = { token: 'saved', userId: 1, installationUrl: 'https://one/' };

    await signOut(dispatch as never);

    expect(mockRemoveDevice).toHaveBeenCalledWith('saved');
    expect(dispatched.indexOf('removeDevice')).toBeLessThan(dispatched.indexOf('auth/logout'));
    expect(dispatched).toContain('settings/clearPushRegistration');
  });

  it('never uses a token recorded for another user or server', async () => {
    mockRegistration = { token: 'theirs', userId: 2, installationUrl: 'https://one/' };
    await signOut(dispatch as never);
    mockRegistration = { token: 'elsewhere', userId: 1, installationUrl: 'https://two/' };
    await signOut(dispatch as never);

    expect(mockRemoveDevice).not.toHaveBeenCalled();
  });

  it('prefers the token confirmed in this run over the saved one', async () => {
    mockRegistration = { token: 'saved', userId: 1, installationUrl: 'https://one/' };
    mockStop.mockResolvedValue('fresh');

    await signOut(dispatch as never);

    expect(mockRemoveDevice).toHaveBeenCalledWith('fresh');
    expect(mockRemoveDevice).not.toHaveBeenCalledWith('saved');
  });

  it('runs once when called again while it is in progress', async () => {
    const first = signOut(dispatch as never);
    const second = signOut(dispatch as never);
    await Promise.all([first, second]);
    expect(dispatched.filter(type => type === 'auth/logout')).toHaveLength(1);
  });
});
