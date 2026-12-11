import { createListenerMiddleware, isAnyOf } from "@reduxjs/toolkit";
import { STORAGE_KEYS } from "@/constants/storage";
import { writeStorage, removeStorage } from "@/lib/utils/storage";
import {
  credentialsSet,
  loggedOut,
  sessionExpired,
  userUpdated,
  type AuthState,
  type StoredSession,
} from "@/store/features/authSlice";
import { sidebarToggled, type UiState } from "@/store/features/uiSlice";
import { warehouseSelected, type AppContextState } from "@/store/features/appContextSlice";

type PersistedState = { auth: AuthState; ui: UiState; appContext: AppContextState };

/** Persists selected client state to storage as a side effect, outside reducers. */
export const listenerMiddleware = createListenerMiddleware();

listenerMiddleware.startListening({
  matcher: isAnyOf(credentialsSet, userUpdated),
  effect: (_action, api) => {
    const { auth } = api.getState() as PersistedState;
    if (auth.user && auth.token) {
      const session: StoredSession = { user: auth.user, token: auth.token, expiresAt: auth.expiresAt };
      writeStorage(STORAGE_KEYS.session, session);
    }
  },
});

listenerMiddleware.startListening({
  matcher: isAnyOf(loggedOut, sessionExpired),
  effect: () => removeStorage(STORAGE_KEYS.session),
});

/**
 * Backend tokens expire (`expires_at`, 12 h by default) and there is no refresh
 * endpoint. End the session on the client at that moment instead of waiting
 * for the next request to fail with 401.
 */
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
listenerMiddleware.startListening({
  predicate: (_action, current, previous) =>
    (current as PersistedState).auth.expiresAt !== (previous as PersistedState).auth.expiresAt ||
    (current as PersistedState).auth.token !== (previous as PersistedState).auth.token,
  effect: (_action, api) => {
    clearTimeout(expiryTimer);
    const { auth } = api.getState() as PersistedState;
    if (!auth.token || !auth.expiresAt) return;
    const remaining = Date.parse(auth.expiresAt) - Date.now();
    // setTimeout overflows past ~24.8 days; tokens never live that long.
    if (Number.isFinite(remaining) && remaining < 2 ** 31 - 1) {
      expiryTimer = setTimeout(() => api.dispatch(sessionExpired()), Math.max(remaining, 0));
    }
  },
});

listenerMiddleware.startListening({
  actionCreator: sidebarToggled,
  effect: (_action, api) => {
    const { ui } = api.getState() as PersistedState;
    writeStorage(STORAGE_KEYS.uiPreferences, { sidebarCollapsed: ui.sidebarCollapsed });
  },
});

listenerMiddleware.startListening({
  actionCreator: warehouseSelected,
  effect: (_action, api) => {
    const { appContext } = api.getState() as PersistedState;
    writeStorage(STORAGE_KEYS.appContext, appContext);
  },
});
