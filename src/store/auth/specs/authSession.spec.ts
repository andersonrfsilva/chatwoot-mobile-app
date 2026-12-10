import authReducer, {
  setAccount,
  setCurrentUserWorkPreferences,
  type AuthState,
} from '@/store/auth/authSlice';
import { authActions } from '@/store/auth/authActions';
import { selectLoggedIn } from '@/store/auth/authSelectors';
import type { RootState } from '@/store';
import type { User } from '@/types/User';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/services/APIService', () => ({
  apiService: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

const account = (id: number, extra = {}) => ({ id, name: `A${id}`, ...extra });
const user = (accountId: number, id = 1): User =>
  ({
    id,
    account_id: accountId,
    accounts: [
      account(1, { accepts_conversations: true, accepts_calls: true }),
      account(2, { accepts_conversations: true, accepts_calls: true }),
    ],
  }) as unknown as User;

const signedIn = (accountId = 1): AuthState => ({
  user: user(accountId),
  accessToken: null,
  headers: { 'access-token': 't', uid: 'u', client: 'c' },
  uiFlags: { isLoggingIn: false, isResettingPassword: false, isVerifyingMfa: false },
  error: null,
  mfaToken: null,
  verificationChannel: null,
});
const signedOut = (): AuthState => ({ ...signedIn(), user: null, headers: null });

const meta = (arg: unknown) => ({ arg, requestId: 'r', requestStatus: 'fulfilled' as const });

describe('auth session binding', () => {
  it('does not sign the user in again when a profile resolves after logout', () => {
    const state = authReducer(signedOut(), {
      type: authActions.getProfile.fulfilled.type,
      payload: user(1),
      meta: meta(undefined),
    });
    expect(state.user).toBeNull();
  });

  it("does not merge another user's profile into the current session", () => {
    const state = authReducer(signedIn(1), {
      type: authActions.getProfile.fulfilled.type,
      payload: { ...user(2, 99), name: 'Intruder' },
      meta: meta(undefined),
    });
    expect(state.user).toMatchObject({ id: 1, account_id: 1 });
    expect(state.user).not.toHaveProperty('name', 'Intruder');
  });

  it('is signed in only with a user and usable headers', () => {
    const select = (auth: AuthState) => selectLoggedIn({ auth } as unknown as RootState);
    expect(select(signedIn())).toBe(true);
    expect(select({ ...signedIn(), headers: null })).toBe(false);
  });
});

describe('profile mutations and account selection', () => {
  it('does not move the selection back when a mutation for the old account completes', () => {
    // Availability set in account 1, then the agent switched to 2 before the response.
    const state = authReducer(authReducer(signedIn(1), setAccount(2)), {
      type: authActions.updateAvailability.fulfilled.type,
      payload: { user: user(1) },
      meta: meta({ profile: { availability: 'busy', account_id: 1 } }),
    });
    expect(state.user?.account_id).toBe(2);
    const accounts = state.user!.accounts!;
    expect(accounts.find(({ id }) => id === 1)).toMatchObject({ availability: 'busy' });
    expect(accounts.find(({ id }) => id === 2)).not.toHaveProperty('availability', 'busy');
  });

  it('does not move the selection back when work preferences complete late', () => {
    const state = authReducer(authReducer(signedIn(1), setAccount(2)), {
      type: authActions.updateWorkPreferences.fulfilled.type,
      payload: { user: user(1) },
      meta: meta({}),
    });
    expect(state.user?.account_id).toBe(2);
  });

  it('applies a work preference rollback to the account it was made for', () => {
    const switched = authReducer(signedIn(1), setAccount(2));
    const state = authReducer(
      switched,
      setCurrentUserWorkPreferences({
        accepts_conversations: false,
        accepts_calls: true,
        accountId: 1,
      }),
    );
    const accounts = state.user!.accounts!;
    expect(accounts.find(({ id }) => id === 1)).toMatchObject({ accepts_conversations: false });
    expect(accounts.find(({ id }) => id === 2)).toMatchObject({ accepts_conversations: true });
  });

  it('counts each real change of the selected account', () => {
    let state = authReducer(signedIn(1), setAccount(2));
    state = authReducer(state, setAccount(2));
    state = authReducer(state, setAccount(1));
    expect(state.accountEpoch).toBe(2);
  });
});
