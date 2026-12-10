import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { authActions } from './authActions';
import { User } from '@/types/User';
import type { WorkPreferences } from '@/types/common/AvailabilityStatus';
import { AuthHeaders, VerificationChannel } from './authTypes';
export interface AuthState {
  user: User | null;
  accessToken: string | null;
  uiFlags: {
    isLoggingIn: boolean;
    isResettingPassword: boolean;
    isVerifyingMfa: boolean;
  };
  headers: AuthHeaders | null;
  error: string | null;
  mfaToken: string | null;
  verificationChannel: VerificationChannel | null;
  // Bumped whenever the selected account changes, so a response can tell a later visit to the
  // same account (A→B→A) from the one that sent the request.
  accountEpoch?: number;
}
const initialState: AuthState = {
  user: null,
  accessToken: null,
  uiFlags: {
    isLoggingIn: false,
    isResettingPassword: false,
    isVerifyingMfa: false,
  },
  headers: null,
  error: null,
  mfaToken: null,
  verificationChannel: null,
};
// Merges a profile payload without letting it change the selected account, unless the selected
// account is no longer a member account (e.g. access was removed).
const mergeProfile = (current: User, incoming: Partial<User>): User => {
  const activeAccountId = current.account_id;
  const mergedUser = { ...current, ...incoming } as User;
  const keepLocalAccount =
    activeAccountId != null &&
    (mergedUser.accounts ?? []).some(account => Number(account.id) === Number(activeAccountId));
  return { ...mergedUser, ...(keepLocalAccount ? { account_id: activeAccountId } : {}) };
};

// A profile response belongs to the signed-in user it was requested for.
const isCurrentProfile = (state: AuthState, incoming?: { id?: number }) =>
  !!state.user && !!state.headers && (incoming?.id == null || incoming.id === state.user.id);

export const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    logout: () => initialState,
    resetAuth: state => {
      state.user = null;
      state.accessToken = null;
      state.headers = null;
      state.mfaToken = null;
      state.verificationChannel = null;
      state.error = null;
      state.uiFlags = {
        isLoggingIn: false,
        isResettingPassword: false,
        isVerifyingMfa: false,
      };
    },
    clearAuthError: state => {
      state.error = null;
    },
    clearMfaToken: state => {
      state.mfaToken = null;
      state.verificationChannel = null;
    },
    setCurrentUserAvailability(state, action) {
      const { users } = action.payload;
      const userId = state.user?.id;

      // Only proceed if we have a valid user and matching availability data
      if (!userId || !users[userId] || !state.user?.accounts) {
        return;
      }

      const newAvailability = users[userId];
      let needsUpdate = false;

      // Update the accounts array with the new availability
      const updatedAccounts = state.user.accounts.map(account => {
        if (account.id === state.user?.account_id) {
          // Since this event triggers frequently, we should verify if a state update is necessary to prevent unnecessary component re-renders.
          const shouldUpdateAccount =
            !account.availability || // availability doesn't exist
            account.availability !== newAvailability || // availability doesn't match
            account.availability_status !== newAvailability; // availability_status doesn't match
          if (shouldUpdateAccount) {
            needsUpdate = true;
            return {
              ...account,
              availability: newAvailability,
              availability_status: newAvailability,
            };
          }
        }
        return account;
      });
      if (needsUpdate) {
        state.user = {
          ...state.user,
          accounts: updatedAccounts,
        };
      }
    },
    // `accountId` targets the account the write was made for; it defaults to the active one.
    setCurrentUserWorkPreferences(
      state,
      action: PayloadAction<WorkPreferences & { accountId?: number }>,
    ) {
      const {
        accepts_conversations: acceptsConversations,
        accepts_calls: acceptsCalls,
        accountId = state.user?.account_id,
      } = action.payload;
      const account = state.user?.accounts?.find(({ id }) => Number(id) === Number(accountId));
      if (!account) return;
      if (account.accepts_conversations !== acceptsConversations) {
        account.accepts_conversations = acceptsConversations;
      }
      if (account.accepts_calls !== acceptsCalls) {
        account.accepts_calls = acceptsCalls;
      }
    },
    setAccount: (state, action) => {
      if (state.user && state.user.account_id !== action.payload) {
        state.user.account_id = action.payload;
        state.accountEpoch = (state.accountEpoch ?? 0) + 1;
      }
    },
  },
  extraReducers: builder => {
    builder
      .addCase(authActions.login.pending, state => {
        state.uiFlags.isLoggingIn = true;
        state.error = null;
      })
      .addCase(authActions.login.fulfilled, (state, action) => {
        // Enrolment is required before a session can be issued; the login screen
        // tells the user to set it up on the web app.
        if ('mfa_setup_required' in action.payload) {
          state.uiFlags.isLoggingIn = false;
          state.error = null;
          return;
        }
        // Check if MFA is required
        if ('mfa_required' in action.payload) {
          state.mfaToken = action.payload.mfa_token;
          state.verificationChannel = action.payload.verification_channel ?? null;
          state.uiFlags.isLoggingIn = false;
          state.error = null;
        } else {
          // Regular login success
          state.user = action.payload.user;
          state.headers = action.payload.headers;
          state.uiFlags.isLoggingIn = false;
          state.error = null;
          state.mfaToken = null;
          state.verificationChannel = null;
        }
      })
      .addCase(authActions.getProfile.fulfilled, (state, action) => {
        // The profile route returns the user itself, whatever ProfileResponse claims.
        const profile = action.payload as unknown as User;
        if (!isCurrentProfile(state, profile)) return;
        state.user = mergeProfile(state.user!, profile);
      })
      .addCase(authActions.login.rejected, (state, action) => {
        state.uiFlags.isLoggingIn = false;
        state.error = action.payload?.errors[0] ?? null;
      })
      .addCase(authActions.resetPassword.pending, state => {
        state.uiFlags.isResettingPassword = true;
        state.error = null;
      })
      .addCase(authActions.resetPassword.fulfilled, (state, action) => {
        state.uiFlags.isResettingPassword = false;
        state.error = null;
      })
      .addCase(authActions.resetPassword.rejected, (state, action) => {
        state.uiFlags.isResettingPassword = false;
      })
      .addCase(authActions.updateAvailability.fulfilled, (state, action) => {
        if (!isCurrentProfile(state, action.payload.user)) return;
        state.user = mergeProfile(state.user!, action.payload.user);
        // Server applies status asynchronously; apply it to the account that was modified.
        const availability = action.meta.arg?.profile?.availability;
        const accountId = action.meta.arg?.profile?.account_id ?? state.user.account_id;
        if (availability && state.user.accounts) {
          state.user.accounts = state.user.accounts.map(account =>
            Number(account.id) === Number(accountId)
              ? { ...account, availability, availability_status: availability }
              : account,
          );
        }
      })
      .addCase(authActions.updateWorkPreferences.fulfilled, (state, action) => {
        if (!isCurrentProfile(state, action.payload.user)) return;
        state.user = mergeProfile(state.user!, action.payload.user);
      })
      .addCase(authActions.verifyMfa.pending, state => {
        state.uiFlags.isVerifyingMfa = true;
        state.error = null;
      })
      .addCase(authActions.verifyMfa.fulfilled, (state, action) => {
        if ('mfa_setup_required' in action.payload) {
          state.uiFlags.isVerifyingMfa = false;
          state.error = null;
          state.mfaToken = null;
          state.verificationChannel = null;
          return;
        }
        state.user = action.payload.user;
        state.headers = action.payload.headers;
        state.uiFlags.isVerifyingMfa = false;
        state.error = null;
        state.mfaToken = null;
        state.verificationChannel = null;
      })
      .addCase(authActions.verifyMfa.rejected, (state, action) => {
        state.uiFlags.isVerifyingMfa = false;
        state.error = action.payload?.errors[0] ?? null;
      })
      .addCase(authActions.loginWithSso.pending, state => {
        state.uiFlags.isLoggingIn = true;
        state.error = null;
      })
      .addCase(authActions.loginWithSso.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.headers = action.payload.headers;
        state.uiFlags.isLoggingIn = false;
        state.error = null;
        state.mfaToken = null;
        state.verificationChannel = null;
      })
      .addCase(authActions.loginWithSso.rejected, (state, action) => {
        state.uiFlags.isLoggingIn = false;
        state.error = action.payload?.errors[0] ?? null;
      });
  },
});
export const {
  logout,
  setAccount,
  resetAuth,
  setCurrentUserAvailability,
  setCurrentUserWorkPreferences,
  clearAuthError,
  clearMfaToken,
} = authSlice.actions;
export default authSlice.reducer;
