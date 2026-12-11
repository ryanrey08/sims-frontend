import type { MessageResponse } from "@/types/api";
import type { AuthUser } from "@/types/models";
import { credentialsSet, loggedOut, userUpdated } from "@/store/features/authSlice";
import { baseApi } from "../baseApi";
import { mapCurrentUser, unwrap, type ApiCurrentUser, type ApiLoginResponse, type ApiResource } from "../contracts";

export interface LoginRequest {
  email: string;
  password: string;
}
export interface LoginResponse {
  token: string;
  expiresAt: string | null;
  user: AuthUser;
}
export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/** Labels the token in the backend's audit trail (`device_name`, `[\pL\pN ._-]{1,64}`). */
const DEVICE_NAME = "sims-web";

/**
 * Backend: POST /auth/login, GET /auth/me, POST /auth/logout, PUT /auth/password
 * (app/Http/Controllers/Api/V1/SystemAuthController.php). Profile editing and
 * password reset have no backend endpoint; they only work in mock mode.
 */
export const authApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    login: build.mutation<LoginResponse, LoginRequest>({
      query: ({ email, password }) => ({
        url: "/auth/login",
        method: "POST",
        body: { email, password, device_name: DEVICE_NAME },
      }),
      transformResponse: (response: ApiLoginResponse) => ({
        token: response.access_token,
        expiresAt: response.expires_at ?? null,
        user: mapCurrentUser(response.user),
      }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(credentialsSet(data));
        } catch {
          // Error is surfaced by the form through the mutation result.
        }
      },
    }),
    /** 204 No Content: revokes the current token only. */
    logout: build.mutation<null, void>({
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
      transformResponse: (response: ApiResource<ApiCurrentUser> | ApiCurrentUser) => mapCurrentUser(unwrap(response)),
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
    /**
     * PUT /auth/password → 204. 422 `current_password` / `password`; 401 when the
     * token is revoked after too many wrong current passwords; 429 when throttled.
     * Every other token of the user is revoked; this one stays valid.
     */
    changePassword: build.mutation<null, ChangePasswordRequest>({
      query: ({ currentPassword, newPassword, confirmPassword }) => ({
        url: "/auth/password",
        method: "PUT",
        body: { current_password: currentPassword, password: newPassword, password_confirmation: confirmPassword },
      }),
    }),
    /** Mock mode only: the backend has no profile endpoint. */
    updateProfile: build.mutation<AuthUser, { name: string; email: string }>({
      query: (body) => ({ url: "/auth/profile", method: "PUT", body }),
      transformResponse: (response: ApiResource<ApiCurrentUser>) => mapCurrentUser(unwrap(response)),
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
    /** Mock mode only: the backend has no password reset. */
    forgotPassword: build.mutation<MessageResponse, { email: string }>({
      query: (body) => ({ url: "/auth/forgot-password", method: "POST", body }),
    }),
    /** Mock mode only: the backend has no password reset. */
    resetPassword: build.mutation<MessageResponse, { token: string; password: string }>({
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
