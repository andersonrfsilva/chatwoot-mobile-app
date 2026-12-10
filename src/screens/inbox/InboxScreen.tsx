import { useTailwind } from '@/theme/useTailwind';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, StatusBar } from 'react-native';
import Animated, { SharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SplitView } from '@/navigation/split/SplitView';
import { SplitEmptyState } from '@/navigation/split/SplitEmptyState';
import {
  HeaderSpacer,
  PullToRefreshIndicator,
  ScrollEdgeHeader,
  useScrollEdge,
} from '@/components-next/side-toolbar';
import { FlashList, ListRenderItem } from '@shopify/flash-list';

import { InboxListStateProvider } from '@/context';
import type { Notification } from '@/types/Notification';
import { useAppDispatch, useAppSelector } from '@/hooks';
import { notificationActions } from '@/store/notification/notificationAction';
import {
  selectIsAllNotificationsFetched,
  selectIsLoadingNotifications,
  selectNotificationsCurrentPage,
  selectNotificationsError,
  getFilteredNotifications,
  selectClearReadPending,
  selectNotificationsReloadToken,
} from '@/store/notification/notificationSelectors';
import { InboxHeader, InboxItemContainer } from './components';
import { useInboxListStateContext } from '@/context';
import {
  requestNotificationsReload,
  resetNotifications,
} from '@/store/notification/notificationSlice';
import { showToast } from '@/utils/toastUtils';
import { IOS_DESIGN, useTabBarHeight, useIsSplitLayout, useSideTabBarLayout } from '@/utils';
import i18n from '@/i18n';
import { selectSortOrder } from '@/store/notification/notificationFilterSlice';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { EmptyStateIcon, NotificationPaneEmptyIcon } from '@/svg-icons';
import { InboxSortTypes } from '@/store/notification/notificationTypes';
import { useInboxRevalidation } from './useInboxRevalidation';

const AnimatedFlashlist = Animated.createAnimatedComponent(FlashList<Notification>);

const keyExtractor = (item: Notification) => String(item.id);

// Defined at module level so FlashList keeps one footer type across parent renders.
const InboxListFooter = React.memo(
  ({ visible, bottomInset }: { visible: boolean; bottomInset: number }) => {
    const tailwind = useTailwind();
    if (!visible) return null;
    return (
      <Animated.View
        style={tailwind.style('flex-1 items-center justify-center pt-8', `pb-[${bottomInset}px]`)}>
        <ActivityIndicator size="small" />
      </Animated.View>
    );
  },
);
InboxListFooter.displayName = 'InboxListFooter';

type OverlayListProps = {
  overlayHeaderHeight?: number;
  splitEmpty?: boolean;
  scrollY?: SharedValue<number>;
  isDragging?: SharedValue<number>;
  onScroll?: ReturnType<typeof useScrollEdge>['onScroll'];
};
const InboxList = ({
  overlayHeaderHeight = 0,
  splitEmpty = false,
  onScroll,
  scrollY,
  isDragging,
}: OverlayListProps) => {
  const tailwind = useTailwind();
  const tabBarHeight = useTabBarHeight();
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const isNotificationsLoading = useAppSelector(selectIsLoadingNotifications);
  const isAllNotificationsFetched = useAppSelector(selectIsAllNotificationsFetched);
  const currentPage = useAppSelector(selectNotificationsCurrentPage);
  const fetchError = useAppSelector(selectNotificationsError);
  const sortOrder = useAppSelector(selectSortOrder);
  const accountId = useAppSelector(selectCurrentUserAccountId);

  const clearReadPending = useAppSelector(selectClearReadPending);
  const reloadToken = useAppSelector(selectNotificationsReloadToken);

  const notifications = useAppSelector(state => getFilteredNotifications(state, sortOrder));

  const previousSortOrder = useRef(sortOrder);
  const pendingFetch = useRef<{
    kind: 'reset' | 'refresh' | 'reconcile' | 'more';
    accountId: typeof accountId;
    sortOrder: InboxSortTypes;
    request: Promise<unknown>;
  } | null>(null);

  const dispatch = useAppDispatch();

  useEffect(() => {
    if (previousSortOrder.current !== sortOrder) {
      previousSortOrder.current = sortOrder;
      clearAndFetchNotifications(sortOrder);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortOrder]);

  // Refetch when the active account changes.
  useEffect(() => {
    clearAndFetchNotifications(sortOrder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  const fetchNotifications = useCallback(
    (
      kind: 'reset' | 'refresh' | 'reconcile' | 'more',
      sortOrder: InboxSortTypes,
      page: number = 1,
    ) => {
      const request = dispatch(
        notificationActions.fetchNotifications({
          page,
          sort_order: sortOrder,
          reconcile: kind === 'reconcile',
        }),
      );
      pendingFetch.current = { kind, accountId, sortOrder, request };
      void request.finally(() => {
        if (pendingFetch.current?.request === request) pendingFetch.current = null;
      });
      return request;
    },
    [accountId, dispatch],
  );

  // New account or sort order: the rows on screen belong to another query, so drop them.
  const clearAndFetchNotifications = useCallback(
    (sortOrder: InboxSortTypes) => {
      dispatch(resetNotifications());
      return fetchNotifications('reset', sortOrder);
    },
    [dispatch, fetchNotifications],
  );

  // Same query: keep the rows on screen so a failed refresh never looks like an empty inbox.
  const refreshNotifications = useCallback(
    (sortOrder: InboxSortTypes) => fetchNotifications('refresh', sortOrder),
    [fetchNotifications],
  );

  const revalidateNotifications = useCallback(() => {
    const pending = pendingFetch.current;
    if (pending && pending.accountId === accountId && pending.sortOrder === sortOrder) {
      // A page in flight cannot be replaced; reconcile once it lands.
      if (pending.kind === 'more') void pending.request.finally(() => revalidateRef.current());
      return;
    }
    fetchNotifications('reconcile', sortOrder);
  }, [accountId, fetchNotifications, sortOrder]);
  const revalidateRef = useRef(revalidateNotifications);
  revalidateRef.current = revalidateNotifications;
  useInboxRevalidation(revalidateNotifications);

  // Offset pagination shifts after a bulk change: reload page 1 once the server state has flipped.
  const previousReloadToken = useRef(reloadToken);
  useEffect(() => {
    if (previousReloadToken.current === reloadToken) return;
    previousReloadToken.current = reloadToken;
    refreshNotifications(sortOrder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadToken]);

  // Fallback when no notification.deleted socket event arrives.
  useEffect(() => {
    if (!clearReadPending) return;
    const timer = setTimeout(() => dispatch(requestNotificationsReload()), 5000);
    return () => clearTimeout(timer);
  }, [clearReadPending, dispatch]);

  const handleOnEndReached = () => {
    const shouldLoadMore =
      !isAllNotificationsFetched && !isNotificationsLoading && !isLoadingMore && !clearReadPending;
    if (!shouldLoadMore) return;
    // The store advances the page only when the response is accepted.
    const request = fetchNotifications('more', sortOrder, Number(currentPage) + 1);
    setIsLoadingMore(true);
    void request.finally(() => setIsLoadingMore(false));
  };

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    refreshNotifications(sortOrder).finally(() => {
      setIsRefreshing(false);
    });
  }, [refreshNotifications, sortOrder]);

  const { openedRowIndex } = useInboxListStateContext();

  const handleRender: ListRenderItem<Notification> = useCallback(
    ({ item, index }) => (
      <InboxItemContainer
        item={item}
        index={index}
        nextConversationId={notifications[index + 1]?.primaryActor?.id}
        openedRowIndex={openedRowIndex as SharedValue<number | null>}
      />
    ),
    [notifications, openedRowIndex],
  );

  const handleScrollBeginDrag = useCallback(() => {
    openedRowIndex.value = -1;
  }, [openedRowIndex]);

  const shouldShowEmptyLoader = isNotificationsLoading && notifications.length === 0;

  return shouldShowEmptyLoader ? (
    <Animated.View
      style={tailwind.style('flex-1 items-center justify-center', `pb-[${tabBarHeight}px]`)}>
      <ActivityIndicator />
    </Animated.View>
  ) : notifications.length === 0 ? (
    <Animated.View style={tailwind.style('flex-1')}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={overlayHeaderHeight ? 'transparent' : undefined}
          />
        }
        contentContainerStyle={tailwind.style(
          'flex-1 items-center justify-center',
          `pb-[${tabBarHeight}px]`,
        )}>
        {fetchError ? (
          <>
            <Animated.Text style={tailwind.style('text-md tracking-[0.32px] text-gray-800')}>
              {i18n.t('NOTIFICATION.FETCH_ERROR')}
            </Animated.Text>
            <Pressable
              accessibilityRole="button"
              onPress={handleRefresh}
              style={tailwind.style('mt-4 px-4 py-2')}>
              <Animated.Text style={tailwind.style('text-md font-medium text-blue-800')}>
                {i18n.t('NOTIFICATION.RETRY')}
              </Animated.Text>
            </Pressable>
          </>
        ) : splitEmpty ? (
          <SplitEmptyState message={i18n.t('NOTIFICATION.EMPTY')} />
        ) : (
          <>
            <EmptyStateIcon />
            <Animated.Text style={tailwind.style('pt-6 text-md tracking-[0.32px] text-gray-800')}>
              {i18n.t('NOTIFICATION.EMPTY')}
            </Animated.Text>
          </>
        )}
      </Animated.ScrollView>
      {overlayHeaderHeight && scrollY && isDragging ? (
        <PullToRefreshIndicator
          scrollY={scrollY}
          isDragging={isDragging}
          top={overlayHeaderHeight}
          refreshing={isRefreshing}
        />
      ) : null}
    </Animated.View>
  ) : (
    <Animated.View style={tailwind.style('flex-1')}>
      <AnimatedFlashlist
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={overlayHeaderHeight ? 'transparent' : undefined}
          />
        }
        onScroll={onScroll}
        scrollEventThrottle={16}
        ListHeaderComponent={
          overlayHeaderHeight ? <HeaderSpacer height={overlayHeaderHeight} /> : null
        }
        scrollIndicatorInsets={overlayHeaderHeight ? { top: overlayHeaderHeight } : undefined}
        showsVerticalScrollIndicator={false}
        data={notifications}
        keyExtractor={keyExtractor}
        onScrollBeginDrag={handleScrollBeginDrag}
        onEndReached={handleOnEndReached}
        onEndReachedThreshold={0.5}
        ListFooterComponent={<InboxListFooter visible={isLoadingMore} bottomInset={tabBarHeight} />}
        renderItem={handleRender}
        contentContainerStyle={tailwind.style(`pb-[${tabBarHeight - 1}px]`)}
      />
      {overlayHeaderHeight && scrollY && isDragging ? (
        <PullToRefreshIndicator
          scrollY={scrollY}
          isDragging={isDragging}
          top={overlayHeaderHeight}
          refreshing={isRefreshing}
        />
      ) : null}
    </Animated.View>
  );
};

const InboxScreen = () => {
  const tailwind = useTailwind();
  const isSplit = useIsSplitLayout();
  const [headerHeight, setHeaderHeight] = useState(0);
  const sideTabBar = useSideTabBarLayout();
  const hasOverlayHeader = IOS_DESIGN || sideTabBar !== null;
  const scrollEdge = useScrollEdge();
  const sortOrder = useAppSelector(selectSortOrder);
  const dispatch = useAppDispatch();

  // Memoize the markAllAsRead callback
  const markAllAsRead = useCallback(async () => {
    const result = await dispatch(notificationActions.markAllAsRead());
    if (notificationActions.markAllAsRead.fulfilled.match(result)) {
      showToast({
        message: i18n.t('NOTIFICATION.ALERTS.MARK_ALL_READ'),
      });
    }
  }, [dispatch]);

  const clearRead = useCallback(() => {
    Alert.alert(
      i18n.t('NOTIFICATION.CLEAR_READ_CONFIRM_TITLE'),
      i18n.t('NOTIFICATION.CLEAR_READ_CONFIRM_MESSAGE'),
      [
        { text: i18n.t('NOTIFICATION.CANCEL'), style: 'cancel' },
        {
          text: i18n.t('NOTIFICATION.DELETE'),
          style: 'destructive',
          onPress: async () => {
            const result = await dispatch(notificationActions.deleteAllRead());
            showToast({
              message: i18n.t(
                notificationActions.deleteAllRead.fulfilled.match(result)
                  ? 'NOTIFICATION.ALERTS.DELETE_ALL_READ'
                  : 'NOTIFICATION.ALERTS.DELETE_ALL_READ_FAILED',
              ),
            });
          },
        },
      ],
    );
  }, [dispatch]);

  return (
    <SplitView
      resetKey={sortOrder}
      emptyIcon={<NotificationPaneEmptyIcon />}
      emptyMessage={i18n.t('NOTIFICATION.SPLIT_VIEW_EMPTY')}>
      <SafeAreaView
        edges={
          hasOverlayHeader
            ? isSplit
              ? ['left']
              : ['left', 'right']
            : isSplit
              ? ['top', 'left']
              : ['top', 'left', 'right']
        }
        style={tailwind.style('flex-1 bg-white')}>
        <StatusBar
          translucent
          backgroundColor={tailwind.color('bg-white')}
          barStyle={tailwind.isDark ? 'light-content' : 'dark-content'}
        />
        <InboxListStateProvider>
          {hasOverlayHeader ? (
            <>
              <Animated.View style={tailwind.style('flex-1')}>
                {headerHeight ? (
                  <InboxList
                    overlayHeaderHeight={headerHeight}
                    splitEmpty={isSplit}
                    onScroll={scrollEdge.onScroll}
                    scrollY={scrollEdge.scrollY}
                    isDragging={scrollEdge.isDragging}
                  />
                ) : null}
              </Animated.View>
              <ScrollEdgeHeader
                scrollY={scrollEdge.scrollY}
                onHeightChange={setHeaderHeight}
                insetSides={!isSplit}>
                <InboxHeader markAllAsRead={markAllAsRead} clearRead={clearRead} />
              </ScrollEdgeHeader>
            </>
          ) : (
            <>
              <InboxHeader markAllAsRead={markAllAsRead} clearRead={clearRead} />
              <InboxList />
            </>
          )}
        </InboxListStateProvider>
      </SafeAreaView>
    </SplitView>
  );
};

export default InboxScreen;
