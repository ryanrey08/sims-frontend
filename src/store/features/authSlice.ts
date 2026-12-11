import { createSelector, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Permission } from "@/constants/permissions";
import type { AuthUser } from "@/types/models";

export type AuthStatus = "unknown" | "authenticated" | "unauthenticated";

export interface AuthState {
  user: AuthUser | null;
  token: string | null;
  /** ISO time the backend token expires (login `expires_at`). Null when unknown. */
  expiresAt: string | null;
  status: AuthStatus;
  /** Set when the API reports an expired or invalid session. */
  sessionExpired: boolean;
}

const initialState: AuthState = { user: null, token: null, expiresAt: null, status: "unknown", sessionExpired: false };

/** Persisted session. `expiresAt` is optional so sessions saved by older builds still load. */
export interface StoredSession {
  user: AuthUser;
  token: string;
  expiresAt?: string | null;
}

export function isSessionExpired(expiresAt: string | null | undefined, now = Date.now()) {
  return Boolean(expiresAt && Date.parse(expiresAt) <= now);
}

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    /** Restores a persisted session on the client after hydration. */
    sessionRestored(state, action: PayloadAction<StoredSession | null>) {
      const session = action.payload;
      // A session saved by an older build has a user without `roles`: sign in again.
      if (session && Array.isArray(session.user?.roles) && !isSessionExpired(session.expiresAt)) {
        state.user = session.user;
        state.token = session.token;
        state.expiresAt = session.expiresAt ?? null;
        state.status = "authenticated";
      } else {
        state.status = "unauthenticated";
        state.sessionExpired = Boolean(session && isSessionExpired(session.expiresAt));
      }
    },
    credentialsSet(state, action: PayloadAction<{ user: AuthUser; token: string; expiresAt: string | null }>) {
      state.user = action.payload.user;
      state.token = action.payload.token;
      state.expiresAt = action.payload.expiresAt;
      state.status = "authenticated";
      state.sessionExpired = false;
    },
    userUpdated(state, action: PayloadAction<AuthUser>) {
      state.user = action.payload;
    },
    loggedOut(state) {
      state.user = null;
      state.token = null;
      state.expiresAt = null;
      state.status = "unauthenticated";
    },
    sessionExpired(state) {
      state.user = null;
      state.token = null;
      state.expiresAt = null;
      state.status = "unauthenticated";
      state.sessionExpired = true;
    },
  },
});

export const { sessionRestored, credentialsSet, userUpdated, loggedOut, sessionExpired } = authSlice.actions;
export default authSlice.reducer;

type WithAuth = { auth: AuthState };
export const selectAuth = (state: WithAuth) => state.auth;
export const selectCurrentUser = (state: WithAuth) => state.auth.user;
export const selectAuthToken = (state: WithAuth) => state.auth.token;
export const selectAuthStatus = (state: WithAuth) => state.auth.status;
export const selectPermissionSet = createSelector(
  [selectCurrentUser],
  (user) => new Set<Permission>(user?.permissions ?? []),
);
