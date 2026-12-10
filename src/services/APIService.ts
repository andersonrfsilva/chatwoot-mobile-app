import axios, {
  AxiosRequestConfig,
  AxiosResponse,
  AxiosError,
  InternalAxiosRequestConfig,
} from 'axios';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

import { getStore } from '@/store/storeAccessor';
import I18n from '@/i18n';
import { showToast } from '@/utils/toastUtils';

const nonAccountRoutes = [
  'profile',
  'profile/availability',
  'notification_subscriptions',
  'profile/set_active_account',
  'profile/work_preferences',
];

const CLIENT_NAME = 'Chatwoot Mobile';
const CLIENT_VERSION = Constants.expoConfig?.version ?? 'unknown';

function deviceHeaders(): Record<string, string> {
  const platform = Platform.OS;
  const osVersion = String(Device.osVersion ?? Platform.Version);
  const model = Device.modelName ?? 'Unknown';
  return {
    'X-Chatwoot-Client-Name': CLIENT_NAME,
    'X-Chatwoot-Client-Version': CLIENT_VERSION,
    'X-Chatwoot-Platform': platform,
    'X-Chatwoot-Platform-Version': osVersion,
    'X-Chatwoot-Device-Model': model,
    'User-Agent': `${CLIENT_NAME}/${CLIENT_VERSION} (${platform} ${osVersion}; ${model})`,
  };
}

export type AccountScopedRequestConfig = AxiosRequestConfig & {
  accountId?: number;
  quietStatuses?: number[];
  sessionCurrent?: () => boolean;
};

type RequestSession = {
  credentials: string;
  userId?: number;
  installationUrl?: string;
  // Set for requests sent to the account that was active at the time.
  account?: { id: number; epoch: number };
};

type BoundRequestConfig = AccountScopedRequestConfig & { requestSession?: RequestSession };

const credentialsOf = (
  headers?: { 'access-token'?: string; uid?: string; client?: string } | null,
) => (headers ? `${headers['access-token']}|${headers.uid}|${headers.client}` : '');

const isPreviousSession = (config?: AxiosRequestConfig) => {
  const guard = (config as AccountScopedRequestConfig | undefined)?.sessionCurrent;
  return guard !== undefined && !guard();
};

// True when the session (or, for current-account requests, the account visit) that sent the
// request is no longer the current one, so its outcome must not touch the store.
const isStaleRequest = (config?: AxiosRequestConfig) => {
  if (isPreviousSession(config)) return true;
  const bound = (config as BoundRequestConfig | undefined)?.requestSession;
  if (!bound) return false;
  const { auth, settings } = getStore().getState();
  if (
    bound.credentials !== credentialsOf(auth.headers) ||
    bound.userId !== auth.user?.id ||
    bound.installationUrl !== settings?.installationUrl
  )
    return true;
  return (
    !!bound.account &&
    (bound.account.id !== auth.user?.account_id || bound.account.epoch !== (auth.accountEpoch ?? 0))
  );
};

let onUnauthorized: (() => void) | undefined;

/** Routes an expired session through the app's sign-out sequence instead of a bare logout. */
export const setUnauthorizedHandler = (handler?: () => void) => {
  onUnauthorized = handler;
};

class APIService {
  private static instance: APIService;
  private api = axios.create();

  private constructor() {
    Object.assign(this.api.defaults.headers.common, deviceHeaders());
    this.setupInterceptors();
  }

  public static getInstance(): APIService {
    if (!APIService.instance) {
      APIService.instance = new APIService();
    }
    return APIService.instance;
  }

  private getHeaders() {
    const store = getStore();
    const state = store.getState();
    const headers = state.auth.headers;
    if (!headers) return {};

    return {
      'access-token': headers['access-token'],
      uid: headers.uid,
      client: headers.client,
    };
  }

  private setupInterceptors() {
    this.api.interceptors.request.use(
      async (config: AxiosRequestConfig): Promise<InternalAxiosRequestConfig> => {
        if (isPreviousSession(config)) throw new axios.CanceledError('Ignoring previous session');
        const headers = this.getHeaders();
        const store = getStore();
        const state = store.getState();
        config.baseURL = state.settings?.installationUrl;
        const explicitAccountId = (config as AccountScopedRequestConfig).accountId;
        const accountId = explicitAccountId ?? state.auth.user?.account_id;
        const session: RequestSession = {
          credentials: credentialsOf(state.auth.headers),
          userId: state.auth.user?.id,
          installationUrl: state.settings?.installationUrl,
        };
        (config as BoundRequestConfig).requestSession = session;
        if (accountId && config.url !== undefined && !nonAccountRoutes.includes(config.url)) {
          if (!explicitAccountId) {
            session.account = { id: accountId, epoch: state.auth.accountEpoch ?? 0 };
          }
          config.url = `api/v1/accounts/${accountId}/${config.url}`;
        } else if (nonAccountRoutes.includes(config.url || '')) {
          config.url = `api/v1/${config.url}`;
        }
        return {
          ...config,
          headers: {
            ...config.headers,
            ...headers,
          },
        } as InternalAxiosRequestConfig;
      },
      (error: AxiosError) => Promise.reject(error),
    );

    this.api.interceptors.response.use(
      (response: AxiosResponse) => {
        // Drop responses for a previous session or account so stale data can't repopulate the UI.
        if (isStaleRequest(response.config)) {
          return Promise.reject(new axios.CanceledError('Ignoring previous session'));
        }
        return response;
      },
      async (error: AxiosError) => {
        if (axios.isCancel(error)) {
          return Promise.reject(error);
        }
        // Ignore errors for a previous session or account before global handling (avoids a stale
        // 401 logging out the new session or a stale error toast).
        if (isStaleRequest(error.config)) {
          return Promise.reject(new axios.CanceledError('Ignoring previous session'));
        }
        if (error.response?.status === 401) {
          if (onUnauthorized) onUnauthorized();
          else getStore().dispatch({ type: 'auth/logout' });
        } else {
          const quiet = (error.config as AccountScopedRequestConfig | undefined)?.quietStatuses;
          if (!quiet?.includes(error.response?.status ?? -1)) {
            showToast({ message: I18n.t('ERRORS.COMMON_ERROR') });
          }
        }
        return Promise.reject(error);
      },
    );
  }

  public async get<T>(url: string, config?: AxiosRequestConfig) {
    return this.api.get<T>(url, config);
  }
  public async post<T, D = unknown>(url: string, data?: D, config?: AxiosRequestConfig) {
    return this.api.post<T>(url, data, config);
  }

  public async put<T, D = unknown>(url: string, data?: D, config?: AxiosRequestConfig) {
    return this.api.put<T>(url, data, config);
  }

  public async delete<T>(url: string, config?: AxiosRequestConfig) {
    return this.api.delete<T>(url, config);
  }
}

export const apiService = APIService.getInstance();
