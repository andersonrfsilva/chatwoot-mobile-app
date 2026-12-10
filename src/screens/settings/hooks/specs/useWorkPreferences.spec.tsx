import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import TestRenderer, { act } from 'react-test-renderer';

import authReducer, { setAccount, type AuthState } from '@/store/auth/authSlice';
import { setStore } from '@/store/storeAccessor';
import { useWorkPreferences } from '../useWorkPreferences';

const mockUpdate = jest.fn();
let mockStore: {
  dispatch: unknown;
  getState: () => unknown;
  subscribe: (l: () => void) => () => void;
};

jest.mock('@/hooks', () => {
  const { useSyncExternalStore } = jest.requireActual('react');
  return {
    useAppDispatch: () => mockStore.dispatch,
    useAppSelector: (selector: (state: unknown) => unknown) =>
      useSyncExternalStore(mockStore.subscribe, () => selector(mockStore.getState())),
  };
});

jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/services/APIService', () => ({
  apiService: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));
jest.mock('@/store/auth/authService', () => ({
  AuthService: { updateWorkPreferences: (payload: unknown) => mockUpdate(payload) },
}));

const on = { accepts_conversations: true, accepts_calls: true };
const initial = (conversations = true): AuthState =>
  ({
    user: {
      id: 1,
      account_id: 1,
      accounts: [
        { id: 1, ...on, accepts_conversations: conversations },
        { id: 2, ...on },
      ],
    },
    headers: { 'access-token': 't', uid: 'u', client: 'c' },
    uiFlags: { isLoggingIn: false, isResettingPassword: false, isVerifyingMfa: false },
    error: null,
    mfaToken: null,
    verificationChannel: null,
    accessToken: null,
  }) as never;

const setup = (conversations = true) => {
  const store = configureStore({
    reducer: { auth: authReducer },
    preloadedState: { auth: initial(conversations) },
    middleware: getDefault => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  setStore(store as never);
  mockStore = store as never;
  let api!: ReturnType<typeof useWorkPreferences>;
  const Probe = () => {
    api = useWorkPreferences();
    return null;
  };
  act(() => {
    TestRenderer.create(<Probe />);
  });
  return { store, toggle: (key: 'accepts_conversations' | 'accepts_calls') => api.toggle(key) };
};

const prefs = (store: ReturnType<typeof setup>['store'], id: number) =>
  store.getState().auth.user!.accounts!.find(account => account.id === id)!;

describe('useWorkPreferences', () => {
  beforeEach(() => jest.clearAllMocks());

  it('rolls a failed write back on the account it was made for after switching accounts', async () => {
    const { store, toggle } = setup();
    let reject!: (error: unknown) => void;
    mockUpdate.mockReturnValue(new Promise((_, r) => (reject = r)));

    let write!: Promise<void>;
    act(() => {
      write = toggle('accepts_calls');
    });
    expect(prefs(store, 1).accepts_calls).toBe(false);
    act(() => {
      store.dispatch(setAccount(2));
    });
    await act(async () => {
      reject({ response: { status: 500 } });
      await write;
    });

    expect(prefs(store, 1).accepts_calls).toBe(true);
    expect(prefs(store, 2).accepts_calls).toBe(true);
    expect(store.getState().auth.user!.account_id).toBe(2);
  });

  it('does not roll back over a newer write to the same account', async () => {
    const { store, toggle } = setup(false);
    let rejectFirst!: (error: unknown) => void;
    mockUpdate
      .mockReturnValueOnce(new Promise((_, r) => (rejectFirst = r)))
      .mockReturnValueOnce(new Promise(() => {}));

    let first!: Promise<void>;
    act(() => {
      first = toggle('accepts_conversations');
    });
    // A newer optimistic write to the same account lands before the first one fails.
    act(() => {
      void toggle('accepts_calls');
    });
    await act(async () => {
      rejectFirst({ response: { status: 500 } });
      await first;
    });

    expect(prefs(store, 1)).toMatchObject({ accepts_conversations: true, accepts_calls: false });
  });
});
