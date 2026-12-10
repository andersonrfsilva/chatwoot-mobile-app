import { useAppDispatch, useAppSelector } from '@/hooks';
import { authActions } from '@/store/auth/authActions';
import {
  selectCurrentUserAccountId,
  selectCurrentUserWorkPreferences,
} from '@/store/auth/authSelectors';
import { setCurrentUserWorkPreferences } from '@/store/auth/authSlice';
import { getStore } from '@/store/storeAccessor';
import type { Account } from '@/types/Account';
import type { WorkPreferences } from '@/types/common/AvailabilityStatus';

export const useWorkPreferences = () => {
  const dispatch = useAppDispatch();
  const accountId = useAppSelector(selectCurrentUserAccountId);
  const preferences = useAppSelector(selectCurrentUserWorkPreferences);
  const enabledCount = Object.values(preferences).filter(Boolean).length;

  const isLocked = (key: keyof WorkPreferences) => preferences[key] && enabledCount === 1;

  const toggle = async (key: keyof WorkPreferences) => {
    if (!accountId || isLocked(key)) return;
    const updated = { ...preferences, [key]: !preferences[key] };
    const { headers } = getStore().getState().auth;
    dispatch(setCurrentUserWorkPreferences({ ...updated, accountId }));
    const result = await dispatch(
      authActions.updateWorkPreferences({ profile: { account_id: accountId, ...updated } }),
    );
    if (!authActions.updateWorkPreferences.rejected.match(result)) return;
    // Roll back only the account this write was for, and only if nothing newer replaced it.
    const state = getStore().getState();
    if (state.auth.headers !== headers) return;
    const account = state.auth.user?.accounts?.find(
      (entry: Account) => Number(entry.id) === Number(accountId),
    );
    if (
      account?.accepts_conversations !== updated.accepts_conversations ||
      account?.accepts_calls !== updated.accepts_calls
    )
      return;
    dispatch(setCurrentUserWorkPreferences({ ...preferences, accountId }));
  };

  return { preferences, isLocked, toggle };
};
