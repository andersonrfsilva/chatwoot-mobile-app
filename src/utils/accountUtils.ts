import type { AppDispatch } from '@/store';
import type { Account } from '@/types/Account';
import { getStore } from '@/store/storeAccessor';
import { setAccount } from '@/store/auth/authSlice';
import { clearInboxes } from '@/store/inbox/inboxSlice';
import { clearTeams } from '@/store/team/teamSlice';
import { clearLabels } from '@/store/label/labelSlice';
import { clearContactLabels } from '@/store/contact/contactLabelSlice';
import { clearContactConversations } from '@/store/contact/contactConversationSlice';
import { resetNotificationSettings } from '@/store/settings/settingsSlice';
import { authActions } from '@/store/auth/authActions';
import { clearAllConversations } from '@/store/conversation/conversationSlice';
import { clearAllContacts } from '@/store/contact/contactSlice';
import { resetNotifications } from '@/store/notification/notificationSlice';
import { clearSearchResults } from '@/store/search/searchSlice';
import { clearSelection } from '@/store/conversation/conversationSelectedSlice';
import { setCurrentState } from '@/store/conversation/conversationHeaderSlice';
import { resetFilters } from '@/store/conversation/conversationFilterSlice';
import { clearAssignableAgents } from '@/store/assignable-agent/assignableAgentSlice';
import { clearAllParticipants } from '@/store/conversation-participant/conversationParticipantSlice';
import { resetCopilot } from '@/store/copilot/copilotSlice';
import { resetSendMessageState } from '@/store/conversation/sendMessageSlice';
import { keepOnlyLocalCall } from '@/store/call/callSlice';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import {
  selectActiveCall,
  selectCallsState,
  selectLocalCallSid,
  selectPlacingCall,
} from '@/store/call/callSelectors';
import i18n from '@/i18n';
import { showToast } from '@/utils/toastUtils';

// Account switches interrupt the signaling socket.
const accountWithCall = (): number | null => {
  const state = getStore().getState();
  const calls = selectCallsState(state);
  const ownSid = calls.joiningCallSid ?? selectLocalCallSid(state);
  const call = selectActiveCall(state) ?? calls.calls.find(entry => entry.callSid === ownSid);
  const placing = selectPlacingCall(state);
  if (!call && !placing && !calls.isJoining) return null;
  return call?.accountId ?? placing?.accountId ?? selectCurrentUserAccountId(state) ?? null;
};

export const switchAccount = (dispatch: AppDispatch, accountId: number) => {
  const callAccountId = accountWithCall();
  if (callAccountId != null && Number(callAccountId) !== Number(accountId)) {
    showToast({ message: i18n.t('CONVERSATION.VOICE_WIDGET.END_CALL_TO_SWITCH_ACCOUNT') });
    return false;
  }
  dispatch(clearInboxes());
  dispatch(clearTeams());
  dispatch(clearLabels());
  dispatch(clearContactLabels());
  dispatch(clearContactConversations());
  dispatch(resetNotificationSettings());
  dispatch(clearAllContacts());
  dispatch(clearAllConversations());
  dispatch(resetNotifications());
  dispatch(clearSearchResults());
  dispatch(clearSelection());
  dispatch(setCurrentState('none'));
  dispatch(resetFilters());
  dispatch(clearAssignableAgents());
  dispatch(clearAllParticipants());
  dispatch(resetCopilot());
  dispatch(resetSendMessageState());
  dispatch((keep, getState) =>
    keep(
      keepOnlyLocalCall({ leaving: selectCurrentUserAccountId(getState()), entering: accountId }),
    ),
  );
  dispatch(setAccount(accountId));
  void persistActiveAccount(dispatch, accountId);
  return true;
};

// Account selection writes are sent one at a time and only the newest target is sent, so the
// server's final choice matches the last selection even if it handles requests out of order.
let selectionSeq = 0;
let selectionChain: Promise<unknown> = Promise.resolve();

// A failed write is reported by the thunk itself (error toast); the local selection is kept, as
// a profile refresh keeps it too, so a newer choice is never rolled back by an older failure.
const persistActiveAccount = (dispatch: AppDispatch, accountId: number) => {
  const seq = ++selectionSeq;
  const send = async () => {
    if (seq !== selectionSeq) return;
    await dispatch(authActions.setActiveAccount({ profile: { account_id: accountId } }));
  };
  selectionChain = selectionChain.then(send, send);
  return selectionChain;
};

export type AccountSwitchTarget =
  | { status: 'none' }
  | { status: 'active' }
  | { status: 'inaccessible' }
  | { status: 'switch'; accountId: number };

// Tells apart "no account named", "already active" and "not a member account".
export const getAccountSwitchTarget = (accountId?: number | null): AccountSwitchTarget => {
  if (!accountId) return { status: 'none' };
  const { user } = getStore().getState().auth;
  if (!user) return { status: 'inaccessible' };
  const hasAccess = (user.accounts ?? []).some(
    (account: Account) => Number(account.id) === Number(accountId),
  );
  if (!hasAccess) return { status: 'inaccessible' };
  if (Number(user.account_id) === Number(accountId)) return { status: 'active' };
  return { status: 'switch', accountId };
};

// Returns null when no switch is needed or possible: id missing, already active, or not a member.
export const resolveAccountSwitch = (accountId?: number | null): number | null => {
  const target = getAccountSwitchTarget(accountId);
  return target.status === 'switch' ? target.accountId : null;
};
