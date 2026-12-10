/**
 * This code was taken from https://github.com/GetStream/react-native-samples/blob/main/projects/WhatsAppClone/src/utils/AudioManager.ts
 * All credits goes the Awesome Developer [@vanGalilea](https://github.com/vanGalilea/vanGalilea)
 */

import AudioRecorderPlayer, { PlayBackType } from 'react-native-audio-recorder-player';

export type Callback = (args: { status: AudioStatus; data?: PlayBackType }) => void;

type Path = string | undefined;

export enum AudioStatus {
  PLAYING = 'PLAYING',
  STARTED = 'STARTED',
  PAUSED = 'PAUSED',
  RESUMED = 'RESUMED',
  STOPPED = 'STOPPED',
}

let audioRecorderPlayer: AudioRecorderPlayer | undefined;
let currentPath: Path;
let currentCallback: Callback = () => {};
let currentPosition = 0;
let cutOff = false;
// Bumped whenever a session starts or is stopped, so a late start or callback can tell it is stale.
let generation = 0;

// Interrupted playback can report premature completion.
const CUT_OFF_GAP_MS = 1500;

const noop: Callback = () => {};

// Resolves false when another start or stop superseded this one while the native player was starting.
const play = async (path: string, gen: number, from = 0) => {
  cutOff = false;
  const player = new AudioRecorderPlayer();
  audioRecorderPlayer = player;
  try {
    await player.startPlayer(path);
    if (gen === generation && from > 0) await player.seekToPlayer(from);
  } catch (error) {
    if (audioRecorderPlayer === player) audioRecorderPlayer = undefined;
    player.removePlayBackListener();
    throw error;
  }
  if (gen !== generation) {
    await releaseNative(player);
    return false;
  }
  player.addPlayBackListener(async e => {
    if (audioRecorderPlayer !== player) return;
    if (e.currentPosition === e.duration) {
      if (currentPosition > 0 && e.duration - currentPosition > CUT_OFF_GAP_MS) {
        const stoppedAt = currentPosition;
        if (!(await releasePlayer(player))) return;
        currentPosition = stoppedAt;
        cutOff = true;
        currentCallback({ status: AudioStatus.PAUSED, data: { ...e, currentPosition: stoppedAt } });
        return;
      }
      currentCallback({
        status: AudioStatus.STOPPED,
        data: e,
      });
      await endSession();
    } else {
      currentPosition = e.currentPosition;
      currentCallback({
        status: AudioStatus.PLAYING,
        data: e,
      });
    }
  });
  return true;
};

const releaseNative = async (player: AudioRecorderPlayer) => {
  player.removePlayBackListener();
  await player.stopPlayer().catch(() => {});
};

const releasePlayer = async (player: AudioRecorderPlayer) => {
  await releaseNative(player);
  if (audioRecorderPlayer !== player) return false;
  audioRecorderPlayer = undefined;
  return true;
};

// Clears the session state synchronously, then waits for the native stop.
const endSession = () => {
  const player = audioRecorderPlayer;
  const callback = currentCallback;
  audioRecorderPlayer = undefined;
  cutOff = false;
  currentPosition = 0;
  const released = player ? releaseNative(player) : Promise.resolve();
  callback({ status: AudioStatus.STOPPED });
  return released;
};

/**
 * Resolves true when this call started or resumed playback, false when a newer start or a stop
 * superseded it; rejects when the native player cannot start.
 */
export const startPlayer = async (path: string, callback: Callback) => {
  const gen = ++generation;
  if (currentPath !== undefined && currentPath !== path) {
    if (audioRecorderPlayer !== undefined) {
      await endSession();
    } else {
      currentPosition = 0;
      currentCallback({ status: AudioStatus.STOPPED });
    }
    if (gen !== generation) return false;
  }
  currentPath = path;
  currentCallback = callback;

  if (currentPosition > 0) {
    await resumePlayer();
    return gen === generation;
  }

  if (!(await play(path, gen))) return false;
  callback({
    status: AudioStatus.STARTED,
  });
  return true;
};

export const pausePlayer = async () => {
  await audioRecorderPlayer?.pausePlayer();
  currentCallback({ status: AudioStatus.PAUSED });
};

export const resumePlayer = async () => {
  const gen = generation;
  if (!audioRecorderPlayer && currentPath && cutOff) {
    if (!(await play(currentPath, gen, currentPosition))) return;
  } else {
    await audioRecorderPlayer?.resumePlayer();
  }
  currentCallback({ status: AudioStatus.RESUMED });
};

// Seek completion can precede progress events.
export const seekTo = async (position: number) => {
  currentPosition = position;
  await audioRecorderPlayer?.seekToPlayer(position);
  currentCallback({ status: AudioStatus.PLAYING });
};

/**
 * Stops playback. With an `owner` (the callback it passed to `startPlayer`), only that session is
 * stopped; resolves whether a session was stopped.
 */
export const stopPlayer = async (owner?: Callback) => {
  if (owner && currentCallback !== owner) return false;
  generation++;
  const released = endSession();
  currentPath = undefined;
  currentCallback = noop;
  await released;
  return true;
};
