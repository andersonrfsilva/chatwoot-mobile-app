import React, { useEffect } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTailwind } from '@/theme/useTailwind';
import { useAppDispatch } from '@/hooks';
import { Avatar } from '@/components-next';
import { contactActions } from '@/store/contact/contactActions';
import {
  filterGroupParticipants,
  sanitizeMentionName,
  type GroupParticipant,
} from '../message-item/groupParticipants';
import type { MentionSuggestionsProps } from './mentions-input';

type Props = MentionSuggestionsProps & {
  participants: GroupParticipant[];
  contactId?: number;
};

// WhatsApp-like @ picker for group participants (name + phone). Mounted only while the "@"
// keyword is active, so the roster is refreshed once per open without blocking the cached list.
export const GroupParticipantSuggestions = ({
  keyword,
  onSuggestionPress,
  participants,
  contactId,
}: Props) => {
  const tailwind = useTailwind();
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (contactId) dispatch(contactActions.refreshContact(contactId));
  }, [dispatch, contactId]);

  const matches = filterGroupParticipants(participants, keyword ?? '');
  if (!matches.length) return null;

  return (
    <Animated.View
      style={[
        tailwind.style(
          'bg-white border-t border-gray-200 rounded-[13px] mx-4 px-2 w-full max-h-[250px]',
          Platform.OS === 'ios' ? 'absolute bottom-full' : 'relative h-[150px]',
        ),
        styles.listShadow,
      ]}>
      <ScrollView keyboardShouldPersistTaps="always">
        {matches.slice(0, 50).map(({ phone, name }) => (
          <Pressable
            key={phone}
            onPress={() =>
              onSuggestionPress({ id: phone, name: sanitizeMentionName(name) || phone })
            }
            style={tailwind.style('flex flex-row items-center')}>
            <Avatar src={{ uri: undefined }} name={name} size="md" />
            <Animated.View style={tailwind.style('flex-1 ml-3 py-[11px] pr-3')}>
              <Animated.Text
                numberOfLines={1}
                style={tailwind.style('text-base text-gray-950 font-inter-420-20 leading-[21px]')}>
                {name}
              </Animated.Text>
              {name !== phone ? (
                <Animated.Text
                  numberOfLines={1}
                  style={tailwind.style('text-sm text-gray-700 font-inter-420-20')}>
                  +{phone}
                </Animated.Text>
              ) : null}
            </Animated.View>
          </Pressable>
        ))}
      </ScrollView>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  listShadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 4,
  },
});
