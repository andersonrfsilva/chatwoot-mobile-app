import type { Dispatch } from '@reduxjs/toolkit';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { MESSAGE_TYPES } from '@/constants';
import { conversationActions } from '@/store/conversation/conversationActions';
import type { AttachmentFile, SendMessagePayload } from '@/store/conversation/conversationTypes';
import type { ImageMetadata, Message } from '@/types';
import { isPersistedMessage } from './messageActions';

type Sender = SendMessagePayload['sender'];

const FALLBACK_MIME: Record<ImageMetadata['fileType'], string> = {
  image: 'image/jpeg',
  video: 'video/mp4',
  audio: 'audio/mpeg',
  file: 'application/octet-stream',
  ig_reel: 'video/mp4',
};

// Persisted, public, non-deleted, non-activity message with something to send. Private notes are
// excluded: forwarding one would publish it to a customer.
export const canForwardMessage = (message: Message) =>
  isPersistedMessage(message) &&
  !message.private &&
  !message.contentAttributes?.deleted &&
  message.messageType !== MESSAGE_TYPES.ACTIVITY &&
  (!!message.content || !!message.attachments?.length);

const attachmentFileName = (attachment: ImageMetadata) => {
  const path = attachment.dataUrl.split(/[?#]/)[0];
  const last = path.substring(path.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(last) || attachment.fallbackTitle;
  } catch {
    return last || attachment.fallbackTitle;
  }
};

// Chatwoot has no forward endpoint outside email, so each attachment is downloaded to the cache.
const downloadAttachment = async (attachment: ImageMetadata): Promise<AttachmentFile> => {
  const response = await ReactNativeBlobUtil.config({ fileCache: true }).fetch(
    'GET',
    attachment.dataUrl,
  );
  const status = response.info().status;
  if (status < 200 || status >= 300) {
    await response.flush();
    throw new Error(`Attachment download failed with status ${status}`);
  }
  const path = response.path();
  return {
    uri: `file://${path}`,
    type: attachment.contentType || FALLBACK_MIME[attachment.fileType] || FALLBACK_MIME.file,
    fileName: attachmentFileName(attachment),
    fileSize: attachment.fileSize,
    originalPath: path,
  };
};

// The reply box sends one file per message, so a multi-attachment message becomes one message per
// file; the text rides with the first file (as the caption) or goes alone.
export const buildForwardPayloads = (
  message: Pick<Message, 'content'>,
  targetConversationId: number,
  sender: Sender,
  files: AttachmentFile[],
): SendMessagePayload[] => {
  const base = { conversationId: targetConversationId, private: false, sender };
  if (files.length === 0) {
    return [{ ...base, message: message.content }];
  }
  return files.map((file, index) => ({
    ...base,
    message: index === 0 ? message.content || '' : '',
    file,
  }));
};

export const forwardMessage = async (
  dispatch: Dispatch,
  message: Message,
  targetConversationId: number,
  sender: Sender,
): Promise<boolean> => {
  const files: AttachmentFile[] = [];
  // A failed send leaves a pending row whose Retry re-reads this file, so it stays in the cache.
  let failedFile: AttachmentFile | undefined;
  try {
    for (const attachment of message.attachments ?? []) {
      files.push(await downloadAttachment(attachment));
    }
    for (const payload of buildForwardPayloads(message, targetConversationId, sender, files)) {
      try {
        await (
          dispatch(conversationActions.sendMessage(payload) as never) as unknown as {
            unwrap: () => Promise<unknown>;
          }
        ).unwrap();
      } catch (error) {
        failedFile = payload.file;
        throw error;
      }
    }
    return true;
  } catch {
    return false;
  } finally {
    await Promise.all(
      files
        .filter(file => file !== failedFile)
        .map(file => ReactNativeBlobUtil.fs.unlink(file.originalPath ?? '').catch(() => {})),
    );
  }
};
