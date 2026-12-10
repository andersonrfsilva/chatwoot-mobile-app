import { combineReducers, configureStore } from '@reduxjs/toolkit';

import authReducer, { type AuthState } from '@/store/auth/authSlice';
import inboxReducer, { inboxAdapter } from '@/store/inbox/inboxSlice';
import labelReducer, { labelAdapter } from '@/store/label/labelSlice';
import teamReducer, { teamAdapter } from '@/store/team/teamSlice';
import contactLabelReducer from '@/store/contact/contactLabelSlice';
import contactConversationReducer from '@/store/contact/contactConversationSlice';
import callReducer from '@/store/call/callSlice';
import settingsReducer from '@/store/settings/settingsSlice';
import { setStore } from '@/store/storeAccessor';
import { contactLabelActions } from '@/store/contact/contactLabelActions';
import { contactConversationActions } from '@/store/contact/contactConversationActions';
import axios from 'axios';
import { getAccountSwitchTarget, switchAccount } from '../accountUtils';
import { showToast } from '../toastUtils';

const mockSetActive = jest.fn();

jest.mock('../toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/services/APIService', () => ({
  apiService: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));
jest.mock('@/store/auth/authService', () => ({
  AuthService: { setActiveAccount: (payload: unknown) => mockSetActive(payload) },
}));

const headers = { 'access-token': 't', uid: 'u', client: 'c' };
const authState = (): AuthState => ({
  user: { id: 1, account_id: 1, accounts: [{ id: 1 }, { id: 2 }, { id: 3 }] } as never,
  accessToken: null,
  headers,
  uiFlags: { isLoggingIn: false, isResettingPassword: false, isVerifyingMfa: false },
  error: null,
  mfaToken: null,
  verificationChannel: null,
});

const build = () => {
  const store = configureStore({
    reducer: combineReducers({
      auth: authReducer,
      inbox: inboxReducer,
      labels: labelReducer,
      team: teamReducer,
      contactLabels: contactLabelReducer,
      contactConversations: contactConversationReducer,
      settings: settingsReducer,
      calls: callReducer,
    }),
    preloadedState: {
      auth: authState(),
      inbox: inboxAdapter.setAll(inboxAdapter.getInitialState({ isLoading: false }), [
        { id: 10, name: 'Old inbox' } as never,
      ]),
      labels: labelAdapter.setAll(labelAdapter.getInitialState({ isLoading: false }), [
        { id: 20, title: 'old-label' } as never,
      ]),
      team: teamAdapter.setAll(teamAdapter.getInitialState({ isLoading: false }), [
        { id: 30, name: 'Old team' } as never,
      ]),
    } as never,
    middleware: getDefault => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  setStore(store as never);
  return store;
};

const flush = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe('switching account', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSetActive.mockResolvedValue({});
  });

  it("clears the previous account's inboxes, labels, teams, contact caches and notification settings", () => {
    const store = build();
    store.dispatch(
      contactLabelActions.getContactLabels.fulfilled({ contactId: 5, labels: ['vip'] }, 'r', {
        contactId: 5,
      } as never),
    );
    store.dispatch(
      contactConversationActions.getContactConversations.fulfilled(
        { contactId: 5, conversations: [{ id: 1 } as never] },
        'r',
        { contactId: 5 } as never,
      ),
    );

    expect(switchAccount(store.dispatch as never, 2)).toBe(true);

    const state = store.getState() as never as {
      inbox: { ids: number[] };
      labels: { ids: number[] };
      team: { ids: number[] };
      contactLabels: { records: object };
      contactConversations: { records: object };
      settings: { notificationSettings: { id: number } };
      auth: AuthState;
    };
    expect(state.inbox.ids).toEqual([]);
    expect(state.labels.ids).toEqual([]);
    expect(state.team.ids).toEqual([]);
    expect(state.contactLabels.records).toEqual({});
    expect(state.contactConversations.records).toEqual({});
    expect(state.settings.notificationSettings.id).toBe(0);
    expect(state.auth.user?.account_id).toBe(2);
  });

  it('sends the selection one at a time and only the newest one after a rapid sequence', async () => {
    const store = build();
    const releases: (() => void)[] = [];
    mockSetActive.mockImplementation(
      () => new Promise<object>(resolve => releases.push(() => resolve({}))),
    );

    switchAccount(store.dispatch as never, 2);
    await flush();
    switchAccount(store.dispatch as never, 3);
    switchAccount(store.dispatch as never, 1);
    await flush();
    expect(mockSetActive.mock.calls.map(([p]) => p.profile.account_id)).toEqual([2]);

    releases[0]();
    await flush();
    expect(mockSetActive.mock.calls.map(([p]) => p.profile.account_id)).toEqual([2, 1]);
    releases[1]();
    await flush();
  });

  it('does not send a selection that a newer one replaced while it waited', async () => {
    const store = build();
    let release!: () => void;
    mockSetActive
      .mockImplementationOnce(() => new Promise(resolve => (release = () => resolve({}))))
      .mockResolvedValue({});

    switchAccount(store.dispatch as never, 2);
    await flush();
    switchAccount(store.dispatch as never, 3);
    switchAccount(store.dispatch as never, 1);
    release();
    await flush();

    expect(mockSetActive.mock.calls.map(([p]) => p.profile.account_id)).toEqual([2, 1]);
  });

  const accountOf = (store: ReturnType<typeof build>) =>
    (store.getState() as never as { auth: AuthState }).auth.user?.account_id;
  const sent = () => mockSetActive.mock.calls.map(([p]) => p.profile.account_id);
  const labelsOf = (store: ReturnType<typeof build>) =>
    (store.getState() as never as { labels: { ids: number[] } }).labels.ids;

  it('rolls back to the confirmed account when the server rejects the switch', async () => {
    const store = build();
    mockSetActive.mockRejectedValue({ errors: ['offline'] });

    switchAccount(store.dispatch as never, 2);
    expect(accountOf(store)).toBe(2);
    await flush();

    expect(accountOf(store)).toBe(1);
    expect(labelsOf(store)).toEqual([]);
    expect(sent()).toEqual([2]);
    expect(showToast).toHaveBeenCalledWith({ message: 'SETTINGS.SWITCH_ACCOUNT_FAILED' });
  });

  it('does not roll back a rejected write that a newer selection superseded', async () => {
    const store = build();
    let fail!: (error: unknown) => void;
    mockSetActive
      .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
      .mockResolvedValue({});

    switchAccount(store.dispatch as never, 2);
    await flush();
    switchAccount(store.dispatch as never, 3);
    fail({ errors: ['offline'] });
    await flush();

    expect(accountOf(store)).toBe(3);
    expect(sent()).toEqual([2, 3]);
    expect(showToast).not.toHaveBeenCalledWith({ message: 'SETTINGS.SWITCH_ACCOUNT_FAILED' });
  });

  it('rolls back to the last confirmed account, not the one before it', async () => {
    const store = build();
    mockSetActive.mockResolvedValueOnce({}).mockRejectedValueOnce({ errors: ['offline'] });

    switchAccount(store.dispatch as never, 2);
    await flush();
    switchAccount(store.dispatch as never, 3);
    await flush();

    expect(accountOf(store)).toBe(2);
    expect(sent()).toEqual([2, 3]);
  });

  it('does not roll back when the session fence cancelled the write', async () => {
    const store = build();
    mockSetActive.mockRejectedValue(new axios.CanceledError('Ignoring previous session'));

    switchAccount(store.dispatch as never, 2);
    await flush();

    expect(accountOf(store)).toBe(2);
    expect(showToast).not.toHaveBeenCalledWith({ message: 'SETTINGS.SWITCH_ACCOUNT_FAILED' });
  });
});

describe('getAccountSwitchTarget', () => {
  it('tells apart no account, the active account, a member account and a stranger', () => {
    build();
    expect(getAccountSwitchTarget(undefined)).toEqual({ status: 'none' });
    expect(getAccountSwitchTarget(1)).toEqual({ status: 'active' });
    expect(getAccountSwitchTarget(2)).toEqual({ status: 'switch', accountId: 2 });
    expect(getAccountSwitchTarget(99)).toEqual({ status: 'inaccessible' });
  });
});
