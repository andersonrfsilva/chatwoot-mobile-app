import { useTailwind } from '@/theme/useTailwind';
import React, { useCallback, useLayoutEffect, useRef } from 'react';

import Animated, {
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSlaPillVisibility } from '../../SlaPillVisibility';
import { FlashList, FlashListRef } from '@shopify/flash-list';
import { useAppKeyboardAnimation } from '@/utils';
import { Message } from '@/types';
import { MessageComponent } from '../message-item/Message';
import { useRefsContext } from '@/context';
import { MESSAGE_TYPES } from '@/constants';

export type FlashListRenderProps = {
  item: { date: string } | Message;
  index: number;
};

const AnimatedFlashlist = Animated.createAnimatedComponent(FlashList<Message | { date: string }>);

// Distance from the newest edge (offset 0 in the inverted list) still treated as "at the bottom".
const NEAR_NEWEST_OFFSET = 120;

type ListItem = Message | { date: string };

const getItemType = (item: ListItem) => ('date' in item ? 'date' : 'message');

const keyExtractor = (item: ListItem) =>
  'date' in item ? item.date.toString() : item.id.toString();

type DateSectionProps = { item: { date: string } };

const DateSection = ({ item }: DateSectionProps) => {
  const tailwind = useTailwind();
  return (
    <Animated.View style={tailwind.style('flex flex-row justify-center items-center py-4')}>
      <Animated.View style={tailwind.style('rounded-lg py-1 px-[7px] bg-blackA-A3')}>
        <Animated.Text
          style={tailwind.style(
            'text-cxs font-inter-420-20 tracking-[0.32px] text-blackA-A11 leading-[15px]',
          )}>
          {item.date}
        </Animated.Text>
      </Animated.View>
    </Animated.View>
  );
};

type MessagesListPresentationProps = {
  messages: (Message | { date: string })[];
  isFlashListReady: boolean;
  setFlashListReady: (ready: boolean) => void;
  onEndReached: () => void;
  onStartReached: () => void;
  isEmailInbox: boolean;
  currentUserId: number;
  isSearchNavigation?: boolean;
  highlightedMessageId?: number;
};

export const MessagesList = ({
  messages,
  isFlashListReady,
  setFlashListReady,
  onEndReached,
  onStartReached,
  isEmailInbox,
  currentUserId,
  isSearchNavigation = false,
  highlightedMessageId,
}: MessagesListPresentationProps) => {
  const tailwind = useTailwind();
  const { progress, height } = useAppKeyboardAnimation();
  const { messageListRef } = useRefsContext();
  const slaPill = useSlaPillVisibility();
  const isPillShown = useSharedValue(1);
  const isNearNewestShared = useSharedValue(true);
  const isNearNewest = useRef(true);
  const setNearNewest = useCallback((near: boolean) => {
    isNearNewest.current = near;
  }, []);
  const onScroll = useAnimatedScrollHandler({
    onScroll: event => {
      const near = event.contentOffset.y < NEAR_NEWEST_OFFSET;
      if (near !== isNearNewestShared.value) {
        isNearNewestShared.value = near;
        scheduleOnRN(setNearNewest, near);
      }
      if (!slaPill) return;
      const shouldShow = event.contentOffset.y < 8 ? 1 : 0;
      if (shouldShow === isPillShown.value) return;
      isPillShown.value = shouldShow;
      slaPill.value = withTiming(shouldShow, { duration: 180 });
    },
  });
  const typedMessageListRef = messageListRef as React.RefObject<
    FlashListRef<Message | { date: string }>
  >;

  // FlashList anchors the previous message when new items are prepended.
  const newest = messages[0];
  const newestId = newest && !('date' in newest) ? newest.id : null;
  const isOwnOutgoing =
    newestId !== null &&
    newest &&
    !('date' in newest) &&
    newest.messageType === MESSAGE_TYPES.OUTGOING &&
    (newest.sender?.id ?? newest.senderId) === currentUserId;
  const lastNewestId = useRef(newestId);
  useLayoutEffect(() => {
    if (newestId === lastNewestId.current) return;
    const isFirstLoad = lastNewestId.current === null;
    lastNewestId.current = newestId;
    if (isFirstLoad || newestId === null) return;
    // Search navigation pages newer history in at the bottom; following it would chain loads.
    if (!isOwnOutgoing && (isSearchNavigation || !isNearNewest.current)) return;
    const frame = requestAnimationFrame(() => {
      typedMessageListRef.current?.scrollToOffset({ offset: 0, animated: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [newestId, isOwnOutgoing, isSearchNavigation, typedMessageListRef]);

  // Highlight is read here, not baked into the data, so it never rebuilds the rows.
  const handleRender = useCallback(
    ({ item, index }: { item: ListItem; index: number }) => {
      if ('date' in item) {
        return <DateSection item={item} />;
      }

      const isTarget = highlightedMessageId !== undefined && highlightedMessageId === item.id;

      return (
        <MessageComponent
          item={item}
          index={index}
          isEmailInbox={isEmailInbox}
          currentUserId={currentUserId}
          isTargetMessage={isTarget}
        />
      );
    },
    [highlightedMessageId, isEmailInbox, currentUserId],
  );

  const animatedFlashlistStyle = useAnimatedStyle(() => {
    return {
      marginBottom: withSpring(interpolate(progress.value, [0, 1], [0, height.value]), {
        stiffness: 240,
        damping: 38,
      }),
    };
  });

  return (
    <Animated.View style={[tailwind.style('flex-1 min-h-10'), animatedFlashlistStyle]}>
      <AnimatedFlashlist
        onLoad={() => {
          // Search navigation positions once items are drawn (measured), so
          // scroll-to-target lands accurately.
          if (isSearchNavigation && !isFlashListReady) {
            setFlashListReady(true);
          }
        }}
        onScrollBeginDrag={() => {
          // Normal chat becomes ready on the first user drag, which gates pagination.
          if (!isSearchNavigation && !isFlashListReady) {
            setFlashListReady(true);
          }
        }}
        ref={typedMessageListRef}
        // Data is newest-first, so inverted renders index 0 at the visual bottom.
        // Older history loads via onEndReached, newer via onStartReached.
        inverted
        onScroll={onScroll}
        scrollEventThrottle={16}
        getItemType={getItemType}
        extraData={highlightedMessageId}
        drawDistance={500}
        showsVerticalScrollIndicator={false}
        renderItem={handleRender}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.2}
        onStartReached={onStartReached}
        onStartReachedThreshold={0.1}
        data={messages}
        contentContainerStyle={tailwind.style('px-3')}
        keyboardShouldPersistTaps="handled"
        keyExtractor={keyExtractor}
      />
    </Animated.View>
  );
};
