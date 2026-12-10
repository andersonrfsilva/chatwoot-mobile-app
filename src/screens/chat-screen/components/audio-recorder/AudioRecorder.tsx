import { useTailwind } from '@/theme/useTailwind';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, PermissionsAndroid, Platform, Pressable } from 'react-native';
import AudioRecorderPlayer, {
  RecordBackType,
  AVEncodingOption,
} from 'react-native-audio-recorder-player';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { isUndefined } from 'lodash';
import * as Sentry from '@sentry/react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';

import { TEXT_INPUT_CONTAINER_HEIGHT } from '@/constants';
import { useChatWindowContext, useContainerWidth } from '@/context';
import { SendIcon, Trash } from '@/svg-icons';
import { Icon } from '@/components-next';
import { PauseIcon, PlayIcon } from '../message-components';
import { useAppDispatch, useAppSelector } from '@/hooks';
import {
  addNewCachePath,
  selectLocalRecordedAudioCacheFilePaths,
} from '@/store/conversation/localRecordedAudioCacheSlice';
import { convertAacToWav } from '@/utils/audioConverter';
import type { AttachmentFile } from '@/store/conversation/conversationTypes';
import { usePaneRightInset } from '@/navigation/split/usePaneRightInset';

const ARPlayer = new AudioRecorderPlayer();

// The native recorder is shared, so a leaving composer's stop must finish before the next composer
// starts; recorder start and stop calls run through this queue.
let recorderQueue: Promise<unknown> = Promise.resolve();
const enqueueRecorderCall = <T,>(call: () => Promise<T> | T) => {
  const result = recorderQueue.then(call);
  recorderQueue = result.catch(() => {});
  return result;
};

/**
 * ! Handling Audio Server Side
 * https://github.com/jsierles/react-native-audio/issues/107
 */

/**
 * The function `millisecondsToTimeString` converts a given number of milliseconds into a formatted
 * time string in the format "mm:ss".
 * @param {number} milliseconds - The `milliseconds` parameter is a number representing the duration in
 * milliseconds that you want to convert to a time string.
 * @returns The function `millisecondsToTimeString` returns a string in the format "mm:ss", where "mm"
 * represents the minutes and "ss" represents the seconds.
 */
const millisecondsToTimeString = (milliseconds: number | undefined) => {
  // Check if the input is not a valid number or is negative
  if ((milliseconds && isNaN(milliseconds)) || isUndefined(milliseconds)) {
    return '00:00';
  }

  // Convert milliseconds to seconds
  const totalSeconds = Math.floor(milliseconds / 1000);

  // Calculate the minutes and seconds
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  // Create the time string with leading zeros
  const minutesString = String(minutes).padStart(2, '0');
  const secondsString = String(seconds).padStart(2, '0');

  return `${minutesString}:${secondsString}`;
};

export const AudioRecorder = ({
  onRecordingComplete,
  audioFormat,
}: {
  onRecordingComplete: (audioFile: AttachmentFile) => void;
  audioFormat: 'audio/m4a' | 'audio/wav';
}) => {
  const tailwind = useTailwind();
  const RecorderSegmentWidth = useContainerWidth() - usePaneRightInset() - 8 - 80 - 12;
  const localRecordedAudioCacheFilePaths = useAppSelector(selectLocalRecordedAudioCacheFilePaths);
  const dispatch = useAppDispatch();
  const [isSending, setIsSending] = useState(false);

  const { setIsVoiceRecorderOpen } = useChatWindowContext();

  const [isAudioRecording, setIsAudioRecording] = useState(false);

  const [recorderData, setRecorderData] = useState<RecordBackType | undefined>(undefined);

  // 'idle' until the user sends or discards; the two are mutually exclusive.
  const phaseRef = useRef<'idle' | 'sending' | 'discarding'>('idle');
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    let recorderStarted = false;

    const startRecording = async () => {
      if (Platform.OS === 'android') {
        let granted = false;
        try {
          granted =
            (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) ===
            PermissionsAndroid.RESULTS.GRANTED;
        } catch (err) {
          console.warn(err);
        }
        if (!isMountedRef.current) return;
        if (!granted) {
          setIsVoiceRecorderOpen(false);
          return;
        }
      }
      const dirs = ReactNativeBlobUtil.fs.dirs;
      const path = Platform.select({
        ios: `audio-${localRecordedAudioCacheFilePaths.length}.m4a`,
        android: `${dirs.CacheDir}/audio-${localRecordedAudioCacheFilePaths.length}.aac`,
      });

      try {
        const value = await enqueueRecorderCall(async () => {
          if (!isMountedRef.current) return undefined;
          ARPlayer.addRecordBackListener((recordingMeta: RecordBackType) => {
            if (isMountedRef.current) setRecorderData(recordingMeta);
          });
          recorderStarted = true;
          return ARPlayer.startRecorder(path, {
            AVFormatIDKeyIOS: AVEncodingOption.aac,
            AVNumberOfChannelsKeyIOS: 2,
            AVSampleRateKeyIOS: 44100,
            AudioSourceAndroid: 1, // MIC
            OutputFormatAndroid: 6, // AAC_ADTS
            AudioEncoderAndroid: 3, // AAC
            AudioSamplingRateAndroid: 16000,
            AudioEncodingBitRateAndroid: 128000,
            AudioChannelsAndroid: 2,
          });
        });
        if (value && isMountedRef.current) {
          setIsAudioRecording(true);
        }
      } catch (error) {
        if (!isMountedRef.current) return;
        Alert.alert(
          'Error preparing audio file',
          error instanceof Error ? error.message : String(error),
        );
        deleteRecorder();
      }
    };
    startRecording();

    return () => {
      isMountedRef.current = false;
      // A send or discard in flight already stops the recorder itself.
      const needsStop = phaseRef.current === 'idle';
      enqueueRecorderCall(async () => {
        if (!recorderStarted) return;
        ARPlayer.removeRecordBackListener();
        if (needsStop) await ARPlayer.stopRecorder().catch(() => {});
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deleteRecorder = async () => {
    if (phaseRef.current !== 'idle') return;
    phaseRef.current = 'discarding';
    try {
      await enqueueRecorderCall(() => ARPlayer.stopRecorder());
    } catch {
      // Nothing was recording (start failed or permission denied); still leave recorder mode.
    }
    if (isMountedRef.current) setIsVoiceRecorderOpen(false);
  };

  const createAudioFile = async (value: string) => {
    const cleanPath =
      Platform.select({
        ios: value.replace('file://', ''),
        android: value.replace(/\/\/+/g, '/'),
      }) || value;
    let finalPath = cleanPath;
    const stats = await ReactNativeBlobUtil.fs.stat(finalPath);

    if (Platform.OS === 'android') {
      return {
        uri: finalPath,
        originalPath: finalPath,
        type: 'audio/aac',
        fileName: `audio-${localRecordedAudioCacheFilePaths.length}.aac`,
        name: `audio-${localRecordedAudioCacheFilePaths.length}.aac`,
        fileSize: stats.size,
      };
    }

    const finalExtension = audioFormat === 'audio/wav' ? 'wav' : 'm4a';

    if (audioFormat === 'audio/wav') {
      finalPath = await convertAacToWav(cleanPath);
      finalPath = finalPath.replace('file://', '');
    }

    const audioFile = {
      uri: Platform.OS === 'ios' ? `file://${finalPath}` : finalPath,
      originalPath: finalPath,
      type: audioFormat,
      fileName: `audio-${localRecordedAudioCacheFilePaths.length}.${finalExtension}`,
      name: `audio-${localRecordedAudioCacheFilePaths.length}.${finalExtension}`,
      fileSize: stats.size,
    };

    return audioFile;
  };

  const sendRecordedMessage = () => {
    if (phaseRef.current !== 'idle') return;
    phaseRef.current = 'sending';
    setIsSending(true);
    enqueueRecorderCall(() => ARPlayer.stopRecorder())
      .then(async value => {
        try {
          const audioFile = await createAudioFile(value);
          // The composer may have been left while the file was prepared; do not send from it.
          if (!isMountedRef.current) return;
          dispatch(addNewCachePath(audioFile.originalPath));
          setIsVoiceRecorderOpen(false);
          onRecordingComplete(audioFile);
        } catch (error) {
          Sentry.captureException(error);
          if (isMountedRef.current) {
            Alert.alert(
              'Error preparing audio file',
              error instanceof Error ? error.message : String(error),
            );
          }
        }
      })
      .catch(e => {
        console.error('Recording error:', e);
        if (isMountedRef.current) Alert.alert('Recording Error', e.toString());
      })
      .finally(() => {
        // A failed send leaves the recorder open for another attempt.
        phaseRef.current = 'idle';
        if (isMountedRef.current) setIsSending(false);
      });
  };

  const toggleRecorder = async () => {
    if (isAudioRecording) {
      await ARPlayer.pauseRecorder();
    } else {
      await ARPlayer.resumeRecorder();
    }

    setIsAudioRecording(!isAudioRecording);
  };

  return (
    <Animated.View
      exiting={SlideOutDown.mass(1).damping(18).stiffness(105)}
      entering={SlideInDown.mass(1).damping(18).stiffness(105)}
      style={tailwind.style(
        'px-1 flex flex-row items-center overflow-hidden',
        `max-h-[${TEXT_INPUT_CONTAINER_HEIGHT}px]`,
      )}>
      <Pressable
        disabled={isSending}
        onPress={deleteRecorder}
        style={tailwind.style('h-10 w-10 flex items-center justify-center')}>
        <Icon icon={<Trash />} size={28} />
      </Pressable>
      <Animated.View
        style={tailwind.style(
          'bg-blue-800 px-3 py-[7px] rounded-2xl min-h-9 flex flex-row items-center justify-between mx-1.5',
          `w-[${RecorderSegmentWidth}px]`,
        )}>
        <Pressable onPress={toggleRecorder} hitSlop={12}>
          {isAudioRecording ? (
            <Animated.View>
              <Icon icon={<PauseIcon fill={'white'} />} />
            </Animated.View>
          ) : (
            <Animated.View>
              <Icon icon={<PlayIcon fill={'white'} />} />
            </Animated.View>
          )}
        </Pressable>
        <Animated.Text
          style={tailwind.style(
            'text-xs leading-[14px] font-inter-420-20 tracking-[0.32px] text-whiteA-A12',
          )}>
          {millisecondsToTimeString(recorderData?.currentPosition)}
        </Animated.Text>
      </Animated.View>
      <Pressable
        disabled={isSending}
        onPress={sendRecordedMessage}
        style={tailwind.style('h-10 w-10 flex items-center justify-center')}>
        <Animated.View
          style={tailwind.style(
            'flex items-center justify-center h-7 w-7 rounded-full bg-blue-800',
          )}>
          <Icon icon={<SendIcon />} size={16} />
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
};
