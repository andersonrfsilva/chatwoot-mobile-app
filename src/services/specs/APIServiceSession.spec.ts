import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { apiService, setUnauthorizedHandler } from '../APIService';

const mockDispatch = jest.fn();
const headersA = { 'access-token': 'a', uid: 'u1', client: 'c1' };
const headersB = { 'access-token': 'b', uid: 'u2', client: 'c2' };
let mockState: {
  auth: {
    headers: typeof headersA | null;
    user: { id: number; account_id: number } | null;
    accountEpoch?: number;
  };
  settings: { installationUrl: string };
};

jest.mock('@/store/storeAccessor', () => ({
  getStore: () => ({ getState: () => mockState, dispatch: mockDispatch }),
}));
jest.mock('expo-constants', () => ({ expoConfig: { version: 'test' } }));
jest.mock('expo-device', () => ({ osVersion: 'test', modelName: 'test' }));
jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 34 },
  TurboModuleRegistry: { get: () => null },
}));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));

// A request whose outcome the test decides after changing the store.
const pending = () => {
  let settle!: (outcome: 'ok' | 401) => void;
  let started!: () => void;
  const ready = new Promise<void>(resolve => (started = resolve));
  const adapter: AxiosAdapter = config =>
    new Promise((resolve, reject) => {
      started();
      settle = outcome =>
        outcome === 'ok'
          ? resolve({ data: {}, status: 200, statusText: 'OK', headers: {}, config })
          : reject(
              new AxiosError(
                'Unauthorized',
                'ERR_BAD_REQUEST',
                config as InternalAxiosRequestConfig,
                undefined,
                {
                  data: {},
                  status: 401,
                  statusText: 'Unauthorized',
                  headers: {},
                  config: config as InternalAxiosRequestConfig,
                },
              ),
            );
    });
  return { adapter, ready, settle: (outcome: 'ok' | 401) => settle(outcome) };
};

describe('API requests are bound to the session that sent them', () => {
  beforeEach(() => {
    mockDispatch.mockClear();
    setUnauthorizedHandler(undefined);
    mockState = {
      auth: { headers: headersA, user: { id: 1, account_id: 1 }, accountEpoch: 0 },
      settings: { installationUrl: 'https://one.example/' },
    };
  });

  it('drops a profile response that arrives after logout', async () => {
    const request = pending();
    const result = apiService.get('profile', { adapter: request.adapter });
    await request.ready;
    mockState = { ...mockState, auth: { headers: null, user: null } };
    request.settle('ok');
    await expect(result).rejects.toMatchObject({ code: 'ERR_CANCELED' });
  });

  it('drops a late 401 from the previous login without logging the new session out', async () => {
    const handler = jest.fn();
    setUnauthorizedHandler(handler);
    const request = pending();
    const result = apiService.get('profile', { adapter: request.adapter });
    await request.ready;
    mockState = { ...mockState, auth: { headers: headersB, user: { id: 2, account_id: 9 } } };
    request.settle(401);
    await expect(result).rejects.toMatchObject({ code: 'ERR_CANCELED' });
    expect(handler).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('routes a 401 for the current session through the sign-out handler', async () => {
    const handler = jest.fn();
    setUnauthorizedHandler(handler);
    const request = pending();
    const result = apiService.get('profile', { adapter: request.adapter });
    await request.ready;
    request.settle(401);
    await expect(result).rejects.toMatchObject({ response: { status: 401 } });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('drops a current-account response after A→B→A even though the id matches again', async () => {
    const request = pending();
    const result = apiService.get('labels', { adapter: request.adapter });
    await request.ready;
    mockState.auth = {
      ...mockState.auth,
      user: { id: 1, account_id: 1 },
      accountEpoch: 2,
    };
    request.settle('ok');
    await expect(result).rejects.toMatchObject({ code: 'ERR_CANCELED' });
  });

  it('keeps a response for an account the request named explicitly across a switch', async () => {
    const request = pending();
    const result = apiService.get('labels', { adapter: request.adapter, accountId: 1 } as never);
    await request.ready;
    mockState.auth = { ...mockState.auth, user: { id: 1, account_id: 2 }, accountEpoch: 1 };
    request.settle('ok');
    await expect(result).resolves.toMatchObject({ status: 200 });
  });
});
