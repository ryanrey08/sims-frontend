import type { Paginated } from "@/types/api";
import type { User } from "@/types/models";
import { baseApi } from "../baseApi";
import { LIST_ID, provideListTags } from "../apiTags";
import {
  fromLaravelPage,
  mapUser,
  toPageParams,
  unwrap,
  type ApiCreatedUser,
  type ApiResource,
  type ApiSystemUser,
  type LaravelPage,
} from "../contracts";

/** POST /users. The backend generates the password and returns it once. */
export interface CreateUserInput {
  name: string;
  email: string;
  roleIds: string[];
}

export interface CreatedUser {
  user: User;
  temporaryPassword: string;
}

/** The backend lists users by creation date and accepts only `page` and `per_page`. */
export interface UserListParams {
  page?: number;
  pageSize?: number;
}

const mapOne = (response: ApiResource<ApiSystemUser>) => mapUser(unwrap(response));

const userChanged = (id: string) => [
  { type: "User" as const, id },
  { type: "User" as const, id: LIST_ID },
  { type: "Role" as const, id: LIST_ID },
  "Auth" as const,
];

/**
 * Backend: app/Http/Controllers/Api/V1/SystemUserController.php.
 * There is no endpoint to edit a user's name/email or to delete a user.
 */
export const usersApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getUsers: build.query<Paginated<User>, UserListParams>({
      query: (params) => ({ url: "/users", params: toPageParams(params) }),
      transformResponse: (response: LaravelPage<ApiSystemUser>) => fromLaravelPage(response, mapUser),
      providesTags: (result) => provideListTags("User", result?.data),
    }),
    getUser: build.query<User, string>({
      query: (id) => `/users/${id}`,
      transformResponse: mapOne,
      providesTags: (_result, _error, id) => [{ type: "User", id }],
    }),
    createUser: build.mutation<CreatedUser, CreateUserInput>({
      query: ({ name, email, roleIds }) => ({
        url: "/users",
        method: "POST",
        body: roleIds.length ? { name, email, role_ids: roleIds } : { name, email },
      }),
      transformResponse: (response: ApiCreatedUser) => ({
        user: mapUser(response.data),
        temporaryPassword: response.temporary_password,
      }),
      invalidatesTags: [{ type: "User", id: LIST_ID }, { type: "Role", id: LIST_ID }],
    }),
    /** PUT /users/{id}/roles: replaces the user's roles (needs roles.assign). */
    syncUserRoles: build.mutation<User, { id: string; roleIds: string[] }>({
      query: ({ id, roleIds }) => ({ url: `/users/${id}/roles`, method: "PUT", body: { role_ids: roleIds } }),
      transformResponse: mapOne,
      invalidatesTags: (_result, _error, { id }) => userChanged(id),
    }),
    activateUser: build.mutation<User, string>({
      query: (id) => ({ url: `/users/${id}/activate`, method: "POST" }),
      transformResponse: mapOne,
      invalidatesTags: (_result, _error, id) => userChanged(id),
    }),
    deactivateUser: build.mutation<User, string>({
      query: (id) => ({ url: `/users/${id}/deactivate`, method: "POST" }),
      transformResponse: mapOne,
      invalidatesTags: (_result, _error, id) => userChanged(id),
    }),
  }),
});

export const {
  useGetUsersQuery,
  useGetUserQuery,
  useCreateUserMutation,
  useSyncUserRolesMutation,
  useActivateUserMutation,
  useDeactivateUserMutation,
} = usersApi;
