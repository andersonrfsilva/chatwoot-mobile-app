import { useCallback, useEffect, useRef, useState } from 'react';
import { FlashListRef } from '@shopify/flash-list';
import { Message } from '@/types';

type MessageOrDate = Message | { date: string };

interface UseScrollToMessageParams {
  // Target opened from search. Undefined for a normal chat session.
  messageId?: number;
  // Target from tapping a quoted reply. Set transiently, then cleared.
  scrollToMessageId?: number;
  clearScrollToMessageId: () => void;
  messages: MessageOrDate[];
  messageListRef: React.RefObject<FlashListRef<MessageOrDate> | null>;
  isFlashListReady: boolean;
  isLoadingMessages: boolean;
}

// Reveal the list even if the target never appears in the data (e.g. deleted).
const TARGET_NOT_FOUND_TIMEOUT_MS = 5000;
// How long the highlight stays set before it is cleared so it can replay.
const HIGHLIGHT_DURATION_MS = 1600;
// Delay before highlighting an animated (quote-tap) scroll so the pulse plays
// once the scroll has moved rather than during it. Search jumps are instant.
const ANIMATED_HIGHLIGHT_DELAY_MS = 350;

const findMessage = (messages: MessageOrDate[], id: number) =>
  messages.find(item => !('date' in item) && 'id' in item && item.id === id);

/**
 * Drives scroll-to-message for both entry points (search navigation and quoted
 * reply taps): the target is scrolled to center and then highlighted. Returns
 * the id to highlight and whether the list should be shown (search keeps it
 * hidden until the target is positioned).
 */
export function useScrollToMessage({
  messageId,
  scrollToMessageId,
  clearScrollToMessageId,
  messages,
  messageListRef,
  isFlashListReady,
  isLoadingMessages,
}: UseScrollToMessageParams) {
  const [highlightedMessageId, setHighlightedMessageId] = useState<number | undefined>(undefined);
  // The search target whose list has been revealed. Visibility is derived from the current
  // target, so a target change hides the list in the same render instead of after an effect.
  const [revealedMessageId, setRevealedMessageId] = useState<number | undefined>(undefined);
  const isListVisible = !messageId || revealedMessageId === messageId;
  // Bumped to retry positioning when the list ref or the item was not usable yet.
  const [positionAttempt, setPositionAttempt] = useState(0);

  // Read messages from a ref so scrollThenHighlight keeps a stable identity and
  // the effects below don't re-run on every data change.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Scroll the target to center, then highlight it. scrollToIndex is
  // fire-and-forget; the highlight is deferred so it resets for repeat taps and
  // plays after an animated scroll rather than during it.
  const scrollThenHighlight = useCallback(
    (id: number, animated: boolean) => {
      const item = findMessage(messagesRef.current, id);
      if (!item) return false;
      setHighlightedMessageId(undefined);
      try {
        // scrollToItem resolves the index at call time, so it tolerates the list
        // shifting (e.g. newer messages prepending).
        messageListRef.current?.scrollToItem({ item, viewPosition: 0.5, animated });
      } catch {
        // Item can be transiently unresolvable during a layout change.
      }
      clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(
        () => setHighlightedMessageId(id),
        animated ? ANIMATED_HIGHLIGHT_DELAY_MS : 0,
      );
      return true;
    },
    [messageListRef],
  );

  useEffect(() => () => clearTimeout(highlightTimerRef.current), []);

  // Clear the highlight once it has played so it can be triggered again.
  useEffect(() => {
    if (highlightedMessageId === undefined) return;
    const timer = setTimeout(() => setHighlightedMessageId(undefined), HIGHLIGHT_DURATION_MS);
    return () => clearTimeout(timer);
  }, [highlightedMessageId]);

  // Search navigation: position the target once it has loaded and the list is
  // laid out, then reveal the list. `positionedMessageId` is the target that was actually
  // scrolled to; it is only set after scrollToItem ran, so a missing list ref retries.
  const positionedMessageIdRef = useRef<number | undefined>(undefined);
  const frameRef = useRef<{ outer?: number; inner?: number }>({});

  // Work queued for a target is dropped when the target changes or the list goes away.
  useEffect(
    () => () => {
      cancelAnimationFrame(frameRef.current.outer ?? 0);
      cancelAnimationFrame(frameRef.current.inner ?? 0);
      frameRef.current = {};
      positionedMessageIdRef.current = undefined;
      clearTimeout(highlightTimerRef.current);
      setRevealedMessageId(undefined);
      setHighlightedMessageId(undefined);
    },
    [messageId],
  );

  useEffect(() => {
    if (
      !messageId ||
      !isFlashListReady ||
      positionedMessageIdRef.current === messageId ||
      revealedMessageId === messageId ||
      messages.length === 0
    ) {
      return;
    }

    const targetItem = findMessage(messages, messageId);
    if (!targetItem) {
      // Target not in the data; reveal once loading settles so the list isn't stuck.
      if (!isLoadingMessages) {
        positionedMessageIdRef.current = messageId;
        setRevealedMessageId(messageId);
      }
      return;
    }

    const list = messageListRef.current;
    let scrolled = false;
    try {
      // scrollToItem resolves the index at call time, so it tolerates the list shifting.
      list?.scrollToItem({ item: targetItem, viewPosition: 0.5, animated: false });
      scrolled = !!list;
    } catch {
      // Item can be transiently unresolvable during a layout change.
    }
    if (!scrolled) {
      // Not positioned: try again on the next frame instead of spending the only attempt.
      const frame = requestAnimationFrame(() => setPositionAttempt(attempt => attempt + 1));
      return () => cancelAnimationFrame(frame);
    }

    positionedMessageIdRef.current = messageId;
    // Reveal after the centering scroll has committed (so it isn't seen as a
    // jump), then play the highlight in place. This must survive dependency-change
    // re-renders (e.g. the follow-up newer-messages fetch); it is cancelled only when
    // the target changes or the component unmounts, and checks the target again when it runs.
    frameRef.current.outer = requestAnimationFrame(() => {
      frameRef.current.inner = requestAnimationFrame(() => {
        if (positionedMessageIdRef.current !== messageId) return;
        setRevealedMessageId(messageId);
        setHighlightedMessageId(messageId);
      });
    });
  }, [
    messageId,
    isFlashListReady,
    isLoadingMessages,
    messages,
    messageListRef,
    revealedMessageId,
    positionAttempt,
  ]);

  useEffect(() => {
    if (!messageId) return;
    const timer = setTimeout(() => {
      if (positionedMessageIdRef.current !== messageId) setRevealedMessageId(messageId);
    }, TARGET_NOT_FOUND_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [messageId]);

  // Quoted reply tap: animate-scroll to the target, then clear the transient id.
  useEffect(() => {
    if (scrollToMessageId === undefined) return;
    scrollThenHighlight(scrollToMessageId, true);
    const timer = setTimeout(() => clearScrollToMessageId(), HIGHLIGHT_DURATION_MS);
    return () => clearTimeout(timer);
  }, [scrollToMessageId, scrollThenHighlight, clearScrollToMessageId]);

  return { highlightedMessageId, isListVisible };
}
