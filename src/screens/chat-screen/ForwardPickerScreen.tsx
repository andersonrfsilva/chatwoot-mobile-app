import { useTailwind } from '@/theme/useTailwind';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { Avatar } from '@/components-next';
import { GlassCircleButton } from '@/components-next/side-toolbar/GlassCircleButton';
import { useAppDispatch, useAppSelector } from '@/hooks';
import i18n from '@/i18n';
import { PaneHeader } from '@/navigation/split/PaneHeader';
import type { TabBarExcludedScreenParamList } from '@/navigation/tabs/AppTabs';
import { IOSSearchField } from '@/screens/search/components/header/IOSSearchField';
import { transformSearchConversation } from '@/screens/search/utils/transformers';
import { selectUserId, selectUserName, selectUserThumbnail } from '@/store/auth/authSelectors';
import { selectAllConversations } from '@/store/conversation/conversationSelectors';
import { SearchService } from '@/store/search/searchService';
import { CloseIcon } from '@/svg-icons';
import type { Conversation } from '@/types';
import { useHaptic } from '@/utils';
import { showToast } from '@/utils/toastUtils';
import { forwardMessage } from './components/message-item/forwardMessage';

type ForwardPickerScreenProps = NativeStackScreenProps<
  TabBarExcludedScreenParamList,
  'ForwardPicker'
>;

const SEARCH_DEBOUNCE_MS = 300;
const RECENT_LIMIT = 50;

const conversationTitle = (conversation: Conversation) =>
  conversation.meta?.sender?.name || `#${conversation.id}`;

const ForwardPickerScreen = ({ route, navigation }: ForwardPickerScreenProps) => {
  const tailwind = useTailwind();
  const dispatch = useAppDispatch();
  const haptic = useHaptic();
  const { message } = route.params;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Conversation[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const userId = useAppSelector(selectUserId);
  const userName = useAppSelector(selectUserName);
  const userThumbnail = useAppSelector(selectUserThumbnail);
  const stored = useAppSelector(selectAllConversations);

  const recent = useMemo(
    () =>
      stored
        .filter(conversation => Boolean(conversation))
        .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
        .slice(0, RECENT_LIMIT),
    [stored],
  );

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults(null);
      setIsSearching(false);
      return;
    }
    const controller = new AbortController();
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const { items } = await SearchService.searchSection(
          'search/conversations',
          data =>
            (
              (data as { payload?: { conversations?: unknown[] } }).payload?.conversations ?? []
            ).map(transformSearchConversation),
          { q },
          controller.signal,
        );
        setResults(items as Conversation[]);
      } catch {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setIsSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const send = async (conversation: Conversation) => {
    setIsSending(true);
    const ok = await forwardMessage(dispatch, message, conversation.id, {
      id: userId ?? 0,
      thumbnail: userThumbnail ?? '',
      name: userName ?? '',
    } as never);
    showToast({
      message: i18n.t(ok ? 'CONVERSATION.FORWARD.SUCCESS' : 'CONVERSATION.FORWARD.ERROR'),
    });
    if (ok) {
      navigation.goBack();
    } else {
      setIsSending(false);
    }
  };

  const confirm = (conversation: Conversation) => {
    if (isSending) return;
    haptic?.();
    Alert.alert(
      i18n.t('CONVERSATION.FORWARD.CONFIRM_TITLE'),
      i18n.t('CONVERSATION.FORWARD.CONFIRM_BODY', { name: conversationTitle(conversation) }),
      [
        { text: i18n.t('CONVERSATION.COMPOSE.CLOSE'), style: 'cancel' },
        { text: i18n.t('CONVERSATION.FORWARD.CONFIRM_ACTION'), onPress: () => send(conversation) },
      ],
    );
  };

  const rows = results ?? recent;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={tailwind.style('flex-1 bg-white')}>
      <PaneHeader
        title={i18n.t('CONVERSATION.FORWARD.TITLE')}
        left={
          <GlassCircleButton
            icon={<CloseIcon stroke={tailwind.color('text-gray-950')} strokeWidth={1.5} />}
            onPress={navigation.goBack}
            accessibilityLabel={i18n.t('CONVERSATION.COMPOSE.CLOSE')}
          />
        }
      />
      <View style={tailwind.style('flex-row px-4 pb-2')}>
        <IOSSearchField
          value={query}
          isLoading={isSearching || isSending}
          onChangeText={setQuery}
          onClear={() => setQuery('')}
          placeholder={i18n.t('CONVERSATION.FORWARD.SEARCH')}
        />
      </View>
      <FlatList
        data={rows}
        keyExtractor={conversation => String(conversation.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={tailwind.style('pb-10')}
        ListEmptyComponent={
          isSearching ? null : (
            <Text style={tailwind.style('text-center pt-8 text-gray-700')}>
              {i18n.t('CONVERSATION.FORWARD.EMPTY')}
            </Text>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => confirm(item)}
            accessibilityRole="button"
            style={({ pressed }) => tailwind.style('pl-4', pressed && 'bg-gray-100')}>
            <View
              style={tailwind.style(
                'flex-row items-center min-h-11 py-[9px] pr-4 gap-3 border-b-[0.5px] border-b-blackA-A6',
              )}>
              <Avatar
                size="xl"
                initialsClassName="text-[11px]"
                src={item.meta?.sender?.thumbnail ? { uri: item.meta.sender.thumbnail } : undefined}
                name={conversationTitle(item)}
              />
              <Text
                numberOfLines={1}
                style={tailwind.style(
                  'flex-1 text-[17px] leading-[22px] font-inter-normal-20 text-gray-950',
                )}>
                {conversationTitle(item)}
              </Text>
              <Text style={tailwind.style('text-[13px] text-gray-700')}>#{item.id}</Text>
            </View>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
};

export default ForwardPickerScreen;
