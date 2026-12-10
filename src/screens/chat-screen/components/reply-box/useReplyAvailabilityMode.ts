import { useEffect, useRef } from 'react';
import { useAppDispatch } from '@/hooks';
import { REPLY_EDITOR_MODES } from '@/constants';
import { setQuoteMessage, togglePrivateMessage } from '@/store/conversation/sendMessageSlice';

// A closed reply window forces a private note. Reopening it only re-enables the toggle: the mode
// the agent is drafting in stays, and the default (a note on voice-call chats) is applied once.
export const useReplyAvailabilityMode = (
  canSendReply: boolean,
  opensOnCall: boolean | undefined,
  setReplyEditorMode: (mode: (typeof REPLY_EDITOR_MODES)[keyof typeof REPLY_EDITOR_MODES]) => void,
) => {
  const dispatch = useAppDispatch();
  const isFirstRun = useRef(true);
  const defaultApplied = useRef(false);

  useEffect(() => {
    const first = isFirstRun.current;
    isFirstRun.current = false;
    if (canSendReply) {
      setReplyEditorMode(REPLY_EDITOR_MODES.REPLY);
      // The mode is shared across chats, so a freshly opened chat resets it to its default.
      if (first) {
        dispatch(togglePrivateMessage(!!opensOnCall));
        if (opensOnCall !== undefined) defaultApplied.current = true;
      }
      return;
    }
    defaultApplied.current = true;
    setReplyEditorMode(REPLY_EDITOR_MODES.NOTE);
    dispatch(togglePrivateMessage(true));
    dispatch(setQuoteMessage(null));
    // opensOnCall only matters for the first default
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSendReply, dispatch, setReplyEditorMode]);

  useEffect(() => {
    if (!canSendReply || opensOnCall === undefined || defaultApplied.current) return;
    defaultApplied.current = true;
    dispatch(togglePrivateMessage(opensOnCall));
  }, [canSendReply, opensOnCall, dispatch]);
};
