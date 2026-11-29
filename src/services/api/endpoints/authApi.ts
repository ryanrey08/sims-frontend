import type { ApiError, MessageResponse } from "@/types/api";
import type { AuthUser } from "@/types/models";
import { credentialsSet, loggedOut, userUpdated } from "@/store/features/authSlice";
import { COOKIE_SESSION_TOKEN, isRealResource } from "../apiConfig";
import { toAuthUser, unwrapUser } from "../adapters/backendUser";
import { baseApi } from "../baseApi";

export interface LoginRequest {
  email: string;
  password: string;
  /** Keep the session after the browser closes (real backend only). */
  remember?: boolean;
}
export interface LoginResponse {
  token: string;
  user: AuthUser;
}

/**
 * Sign-in uses the real backend when "auth" is in NEXT_PUBLIC_API_REAL_RESOURCES (or the whole app
 * is in real mode). The backend token then stays in an httpOnly cookie set by the same-origin proxy,
 * and COOKIE_SESSION_TOKEN takes its place in the client state.
 */
const REAL_AUTH = isRealResource("auth");

/** For features the backend does not offer yet, a clear message instead of a 404. */
function notAvailable(feature: string): { error: ApiError } {
  return { error: { status: "CUSTOM_ERROR", message: `${feature} is not available yet. Ask an administrator for help.` } };
}

export const authApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    login: build.mutation<LoginResponse, LoginRequest>({
      query: (body) => ({ url: "/auth/login", method: "POST", body }),
      transformResponse: (response: unknown): LoginResponse =>
        REAL_AUTH
          ? { token: COOKIE_SESSION_TOKEN, user: toAuthUser(unwrapUser((response as { user: unknown }).user)) }
          : (response as LoginResponse),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(credentialsSet(data));
        } catch {
          // Error is surfaced by the form through the mutation result.
        }
      },
    }),
    logout: build.mutation<MessageResponse, void>({
      query: () => ({ url: "/auth/logout", method: "POST" }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        // Clear the client session whether or not the server call succeeds.
        await queryFulfilled.catch(() => undefined);
        dispatch(loggedOut());
        dispatch(baseApi.util.resetApiState());
      },
    }),
    getMe: build.query<AuthUser, void>({
      query: () => "/auth/me",
      transformResponse: (response: unknown): AuthUser => (REAL_AUTH ? toAuthUser(unwrapUser(response)) : (response as AuthUser)),
      providesTags: ["Auth"],
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(userUpdated(data));
        } catch {
          // 401 is handled globally by the base query.
        }
      },
    }),
    updateProfile: REAL_AUTH
      ? build.mutation<AuthUser, { name: string; email: string }>({ queryFn: () => notAvailable("Editing your profile") })
      : build.mutation<AuthUser, { name: string; email: string }>({
          query: (body) => ({ url: "/auth/profile", method: "PUT", body }),
          invalidatesTags: ["User"],
          async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
            try {
              const { data } = await queryFulfilled;
              dispatch(userUpdated(data));
              dispatch(authApi.util.upsertQueryData("getMe", undefined, data));
            } catch {
              // handled by the form
            }
          },
        }),
    changePassword: build.mutation<MessageResponse, { currentPassword: string; newPassword: string }>({
      query: ({ currentPassword, newPassword }) =>
        REAL_AUTH
          ? {
              url: "/auth/password",
              method: "PUT",
              body: { current_password: currentPassword, password: newPassword, password_confirmation: newPassword },
            }
          : { url: "/auth/password", method: "PUT", body: { currentPassword, newPassword } },
      // The backend answers 204 and signs out the user's other sessions.
      transformResponse: (response: unknown): MessageResponse =>
        REAL_AUTH ? { message: "Password changed. Your other sessions were signed out." } : (response as MessageResponse),
    }),
    forgotPassword: REAL_AUTH
      ? build.mutation<MessageResponse, { email: string }>({ queryFn: () => notAvailable("Resetting a password by email") })
      : build.mutation<MessageResponse, { email: string }>({
          query: (body) => ({ url: "/auth/forgot-password", method: "POST", body }),
        }),
    resetPassword: REAL_AUTH
      ? build.mutation<MessageResponse, { token: string; password: string }>({ queryFn: () => notAvailable("Resetting a password by email") })
      : build.mutation<MessageResponse, { token: string; password: string }>({
          query: (body) => ({ url: "/auth/reset-password", method: "POST", body }),
        }),
  }),
});

export const {
  useLoginMutation,
  useLogoutMutation,
  useGetMeQuery,
  useUpdateProfileMutation,
  useChangePasswordMutation,
  useForgotPasswordMutation,
  useResetPasswordMutation,
} = authApi;
