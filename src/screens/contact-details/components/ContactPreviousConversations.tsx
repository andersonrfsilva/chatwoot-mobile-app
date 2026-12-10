import React from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';

import i18n from '@/i18n';
import { useTailwind } from '@/theme/useTailwind';
import { useAppDispatch, useAppSelector } from '@/hooks';
import { getLastMessage, IOS_DESIGN } from '@/utils';
import { useIsInDetailPane } from '@/navigation/split/SplitViewContext';
import {
  selectContactConversationsByContactId,
  selectHasFailedContactConversations,
  selectHasLoadedContactConversations,
} from '@/store/contact/contactConversationSlice';

import { contactConversationActions } from '@/store/contact/contactConversationActions';
import { PreviousConversationItem } from './PreviousConversationItem';

interface ContactPreviousConversationsProps {
  contactId: number;
  currentConversationId?: number;
}

export const ContactPreviousConversations = (props: ContactPreviousConversationsProps) => {
  const { contactId, currentConversationId } = props;
  const tailwind = useTailwind();
  const isInPane = useIsInDetailPane() || IOS_DESIGN;

  const conversations = useAppSelector(selectContactConversationsByContactId(contactId));
  const hasLoaded = useAppSelector(selectHasLoadedContactConversations(contactId));
  const hasFailed = useAppSelector(selectHasFailedContactConversations(contactId));
  const dispatch = useAppDispatch();

  const retry = () => {
    dispatch(contactConversationActions.getContactConversations({ contactId }));
  };

  const retryRow = (
    <Pressable
      accessibilityRole="button"
      onPress={retry}
      style={tailwind.style('items-center justify-center py-4 px-4')}>
      <Animated.Text
        style={tailwind.style('text-base font-inter-420-20 leading-[22px] text-gray-900')}>
        {i18n.t('CONTACT_CONVERSATIONS.ERROR', {
          defaultValue: 'Could not load previous conversations',
        })}
      </Animated.Text>
      <Animated.Text
        style={tailwind.style('text-sm font-inter-medium-24 leading-[20px] text-blue-800')}>
        {i18n.t('CONTACT_CONVERSATIONS.RETRY', { defaultValue: 'Retry' })}
      </Animated.Text>
    </Pressable>
  );

  const previousConversations = conversations.filter(
    conversation =>
      conversation.id !== currentConversationId &&
      getLastMessage({ ...conversation, messages: conversation.messages ?? [] }) !== null,
  );

  const renderContent = () => {
    if (!hasLoaded && hasFailed) {
      return (
        <Animated.View
          style={[
            tailwind.style('rounded-[13px] mx-4 bg-white'),
            isInPane ? null : styles.listShadow,
          ]}>
          {retryRow}
        </Animated.View>
      );
    }

    if (!hasLoaded) {
      return (
        <Animated.View style={tailwind.style('items-center justify-center py-6')}>
          <ActivityIndicator />
        </Animated.View>
      );
    }

    return (
      <Animated.View
        style={[
          tailwind.style('rounded-[13px] mx-4 bg-white'),
          isInPane ? null : styles.listShadow,
        ]}>
        <Animated.View style={tailwind.style('rounded-[13px] overflow-hidden')}>
          {previousConversations.length === 0 ? (
            <Animated.View style={tailwind.style('items-center justify-center py-4 px-4')}>
              <Animated.Text
                style={tailwind.style(
                  'text-base font-inter-420-20 leading-[22px] tracking-[0.16px] text-gray-900',
                )}>
                {i18n.t('CONTACT_CONVERSATIONS.EMPTY')}
              </Animated.Text>
            </Animated.View>
          ) : (
            previousConversations.map(conversation => (
              <PreviousConversationItem
                key={conversation.id}
                conversation={conversation}
                contactId={contactId}
              />
            ))
          )}
          {hasFailed ? retryRow : null}
        </Animated.View>
      </Animated.View>
    );
  };

  return (
    <Animated.View style={tailwind.style('pt-10')}>
      <Animated.View style={tailwind.style('pl-4 pb-3')}>
        <Animated.Text
          style={tailwind.style(
            'text-sm font-inter-medium-24 leading-[16px] tracking-[0.32px] text-gray-700',
          )}>
          {i18n.t('CONTACT_CONVERSATIONS.TITLE')}
        </Animated.Text>
      </Animated.View>
      {renderContent()}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  listShadow:
    Platform.select({
      ios: {
        shadowColor: '#00000040',
        shadowOffset: { width: 0, height: 0.15 },
        shadowRadius: 2,
        shadowOpacity: 0.35,
        elevation: 2,
      },
      android: {
        elevation: 4,
      },
    }) || {},
});
