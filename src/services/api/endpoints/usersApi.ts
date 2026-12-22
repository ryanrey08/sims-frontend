import type { ListParams, MessageResponse, Paginated } from "@/types/api";
import type { User } from "@/types/models";
import { cleanParams } from "@/lib/utils/query";
import { baseApi } from "../baseApi";
import { access, type CreatedUser } from "../backend/access";
import { dual } from "../backend/dual";
import { LIST_ID, provideListTags } from "../apiTags";

export interface UserInput {
  name: string;
  email: string;
  roleId: string;
  department: string;
  status: User["status"];
  /** Only sent on create: the initial password. */
  password?: string;
}

export const usersApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getUsers: build.query<Paginated<User>, ListParams>({
      queryFn: dual("users", (params) => ({ url: "/users", params: cleanParams(params) }), access.users),
      providesTags: (result) => provideListTags("User", result?.data),
    }),
    getUser: build.query<User, string>({
      queryFn: dual("users", (id) => `/users/${id}`, access.user),
      providesTags: (_result, _error, id) => [{ type: "User", id }],
    }),
    createUser: build.mutation<CreatedUser, UserInput>({
      queryFn: dual("users", (body) => ({ url: "/users", method: "POST", body }), access.createUser),
      invalidatesTags: [{ type: "User", id: LIST_ID }, { type: "Role", id: LIST_ID }, "Activity"],
    }),
    updateUser: build.mutation<User, { id: string; body: UserInput; current?: User }>({
      queryFn: dual("users", ({ id, body }) => ({ url: `/users/${id}`, method: "PUT", body }), (api, { id, body, current }) => access.updateUser(api, id, body, current)),
      invalidatesTags: (_result, _error, { id }) => [
        { type: "User", id },
        { type: "User", id: LIST_ID },
        { type: "Role", id: LIST_ID },
        "Auth",
        "Activity",
      ],
    }),
    updateUserStatus: build.mutation<User, { id: string; status: User["status"] }>({
      queryFn: dual("users", ({ id, status }) => ({ url: `/users/${id}/status`, method: "PATCH", body: { status } }), (api, { id, status }) => access.setStatus(api, id, status)),
      invalidatesTags: (_result, _error, { id }) => [{ type: "User", id }, { type: "User", id: LIST_ID }, "Activity"],
    }),
    deleteUser: build.mutation<MessageResponse, string>({
      queryFn: dual("users", (id) => ({ url: `/users/${id}`, method: "DELETE" }), access.removeUser),
      invalidatesTags: (_result, _error, id) => [
        { type: "User", id },
        { type: "User", id: LIST_ID },
        { type: "Role", id: LIST_ID },
        "Activity",
      ],
    }),
  }),
});

export const {
  useGetUsersQuery,
  useGetUserQuery,
  useCreateUserMutation,
  useUpdateUserMutation,
  useUpdateUserStatusMutation,
  useDeleteUserMutation,
} = usersApi;
