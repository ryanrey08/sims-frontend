import type { Permission } from "@/constants/permissions";
import type { ListParams, MessageResponse, Paginated } from "@/types/api";
import type { PermissionDefinition, Role } from "@/types/models";
import { cleanParams } from "@/lib/utils/query";
import { baseApi } from "../baseApi";
import { access } from "../backend/access";
import { dual } from "../backend/dual";
import { LIST_ID, provideListTags } from "../apiTags";

export interface RoleInput {
  name: string;
  description: string;
  permissions: Permission[];
}

export const rolesApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getRoles: build.query<Paginated<Role>, ListParams | void>({
      queryFn: dual("roles", (params) => ({ url: "/roles", params: cleanParams(params ?? undefined) }), (api, params) => access.roles(api, params ?? undefined)),
      providesTags: (result) => provideListTags("Role", result?.data),
    }),
    getRole: build.query<Role, string>({
      queryFn: dual("roles", (id) => `/roles/${id}`, access.role),
      providesTags: (_result, _error, id) => [{ type: "Role", id }],
    }),
    getPermissions: build.query<PermissionDefinition[], void>({
      queryFn: dual("permissions", () => "/permissions", (api) => access.permissions(api)),
      keepUnusedDataFor: 600,
    }),
    createRole: build.mutation<Role, RoleInput>({
      queryFn: dual("roles", (body) => ({ url: "/roles", method: "POST", body }), (api, body) => access.saveRole(api, undefined, body)),
      invalidatesTags: [{ type: "Role", id: LIST_ID }, "Activity"],
    }),
    updateRole: build.mutation<Role, { id: string; body: RoleInput }>({
      queryFn: dual("roles", ({ id, body }) => ({ url: `/roles/${id}`, method: "PUT", body }), (api, { id, body }) => access.saveRole(api, id, body)),
      // Permissions may change for the signed-in user, so refresh "Auth" too.
      invalidatesTags: (_result, _error, { id }) => [
        { type: "Role", id },
        { type: "Role", id: LIST_ID },
        { type: "User", id: LIST_ID },
        "Auth",
        "Activity",
      ],
    }),
    deleteRole: build.mutation<MessageResponse, string>({
      queryFn: dual("roles", (id) => ({ url: `/roles/${id}`, method: "DELETE" }), access.removeRole),
      invalidatesTags: (_result, _error, id) => [{ type: "Role", id }, { type: "Role", id: LIST_ID }, "Activity"],
    }),
  }),
});

export const {
  useGetRolesQuery,
  useGetRoleQuery,
  useGetPermissionsQuery,
  useCreateRoleMutation,
  useUpdateRoleMutation,
  useDeleteRoleMutation,
} = rolesApi;
