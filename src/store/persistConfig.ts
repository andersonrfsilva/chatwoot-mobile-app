import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import type { Reducer } from '@reduxjs/toolkit';
import { getStoredState, persistReducer, type PersistedState } from 'redux-persist';
import authSlice from '@/store/auth/authSlice';
import settingsSlice from '@/store/settings/settingsSlice';
import { repairPersistedWebSocketUrl } from '@/store/settings/settingsUtils';

export const ROOT_PERSIST_KEY = 'Root';
export const ROOT_PERSIST_VERSION = 2;

export const SESSION_SLICES = ['auth', 'settings'] as const;
type SessionSlice = (typeof SESSION_SLICES)[number];

let rootRead: Promise<string | null> | undefined;

/**
 * Reads the root entry once per launch. The session configs fall back to the
 * same snapshot, so they never observe a root entry already rewritten without
 * the session slices.
 */
const readRoot = () => {
  rootRead ??= AsyncStorage.getItem(`persist:${ROOT_PERSIST_KEY}`);
  return rootRead;
};

const parseRoot = (raw: string): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(JSON.parse(raw) as Record<string, string>).map(([key, value]) => [
      key,
      JSON.parse(value),
    ]),
  );

const serializeEntry = (state: unknown) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries({ ...(state as object), _persist: { version: -1, rehydrated: true } }).map(
        ([key, value]) => [key, JSON.stringify(value)],
      ),
    ),
  );

let legacyMigration: Promise<void> | undefined;
let legacyIncomplete = false;

/**
 * Installs that predate the split keep their session inside the root entry, which the first root
 * write after launch rewrites without it. The session entries are therefore written, before
 * anything else can be persisted, so an interrupted or failed write leaves the root entry intact
 * and the next launch repeats the move. A slice that already has its own entry is never
 * overwritten, so a session cleared on logout is not revived. If a move fails, root writes are
 * skipped for the rest of the launch (see `rootStorage`).
 */
const migrateLegacySession = () =>
  (legacyMigration ??= (async () => {
    for (const key of SESSION_SLICES) {
      try {
        const legacy = await readSliceFromRoot(key);
        if (legacy === undefined || (await AsyncStorage.getItem(`persist:${key}`))) continue;
        await AsyncStorage.setItem(`persist:${key}`, serializeEntry(legacy));
      } catch {
        // The in-memory fallback in the session configs still restores the session this launch;
        // the root entry must keep holding it until a later launch completes the move.
        legacyIncomplete = true;
      }
    }
  })());

/** Root storage that leaves the root entry untouched while a legacy session move is unfinished. */
export const rootStorage = {
  ...AsyncStorage,
  setItem: (key: string, value: string) =>
    legacyIncomplete ? Promise.resolve() : AsyncStorage.setItem(key, value),
};

/**
 * Android cannot read a value larger than its ~2 MB cursor window, so a large
 * cache fails to load here. redux-persist then starts the root slices empty.
 */
export const getRootStoredState = async () => {
  try {
    await migrateLegacySession();
    const raw = await readRoot();
    return raw ? parseRoot(raw) : undefined;
  } catch (error) {
    Sentry.captureException(error, { tags: { persistKey: ROOT_PERSIST_KEY } });
    throw error;
  }
};

// A failed root read is reported by getRootStoredState.
const readSliceFromRoot = async (key: SessionSlice) => {
  try {
    const raw = await readRoot();
    const root = raw ? parseRoot(raw) : undefined;
    const version = (root?._persist as { version?: number } | undefined)?.version ?? 0;
    return version >= ROOT_PERSIST_VERSION ? root?.[key] : undefined;
  } catch {
    return undefined;
  }
};

export const withoutSessionSlices = <T extends Record<string, unknown>>(state: T) => {
  const rest: Record<string, unknown> = { ...state };
  SESSION_SLICES.forEach(key => delete rest[key]);
  return rest as Omit<T, SessionSlice>;
};

/**
 * Persists a session slice under its own key so it survives a root entry that
 * cannot be read. Installs that predate the split restore it from the root entry.
 */
const persistSessionReducer = <S>(
  key: SessionSlice,
  reducer: Reducer<S>,
  repair: (state: S) => S = state => state,
) =>
  persistReducer<S>(
    {
      key,
      storage: AsyncStorage,
      getStoredState: async config => {
        await migrateLegacySession();
        return ((await getStoredState(config)) ?? (await readSliceFromRoot(key))) as PersistedState;
      },
      migrate: async state => (state ? (repair(state as S) as S & PersistedState) : state),
    },
    reducer,
  );

export const persistedAuthSlice = persistSessionReducer('auth', authSlice);

export const persistedSettingsSlice = persistSessionReducer(
  'settings',
  settingsSlice,
  repairPersistedWebSocketUrl,
);
