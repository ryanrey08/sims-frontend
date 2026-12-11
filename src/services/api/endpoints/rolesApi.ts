import type { Paginated } from "@/types/api";
import type { PermissionDefinition, Role } from "@/types/models";
import { baseApi } from "../baseApi";
import { LIST_ID, provideListTags } from "../apiTags";
import {
  fromLaravelPage,
  mapPermission,
  mapRole,
  toPageParams,
  unwrap,
  type ApiPermission,
  type ApiResource,
  type ApiRole,
  type LaravelPage,
} from "../contracts";

export interface RoleInput {
  name: string;
  description: string;
  permissions: string[];
}

/** Roles are few; the role pages and pickers load them in one page (backend max 100). */
const ALL_ROLES = { page: 1, pageSize: 100 };

/**
 * Backend: app/Http/Controllers/Api/V1/SystemRoleController.php. Built-in roles
 * cannot be edited or deleted (409 built_in_role); a role still assigned to
 * users cannot be deleted (409 role_in_use).
 */
export const rolesApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getRoles: build.query<Paginated<Role>, { page?: number; pageSize?: number } | void>({
      query: (params) => ({ url: "/roles", params: toPageParams(params ?? ALL_ROLES) }),
      transformResponse: (response: LaravelPage<ApiRole>) => fromLaravelPage(response, mapRole),
      providesTags: (result) => provideListTags("Role", result?.data),
    }),
    getRole: build.query<Role, string>({
      query: (id) => `/roles/${id}`,
      transformResponse: (response: ApiResource<ApiRole>) => mapRole(unwrap(response)),
      providesTags: (_result, _error, id) => [{ type: "Role", id }],
    }),
    /** This system's permission catalog. */
    getPermissions: build.query<PermissionDefinition[], void>({
      query: () => "/permissions",
      transformResponse: (response: ApiResource<ApiPermission[]>) => unwrap(response).map(mapPermission),
      keepUnusedDataFor: 600,
    }),
    createRole: build.mutation<Role, RoleInput>({
      query: (body) => ({ url: "/roles", method: "POST", body }),
      transformResponse: (response: ApiResource<ApiRole>) => mapRole(unwrap(response)),
      invalidatesTags: [{ type: "Role", id: LIST_ID }],
    }),
    /** PATCH: every field is optional on the backend. */
    updateRole: build.mutation<Role, { id: string; body: Partial<RoleInput> }>({
      query: ({ id, body }) => ({ url: `/roles/${id}`, method: "PATCH", body }),
      transformResponse: (response: ApiResource<ApiRole>) => mapRole(unwrap(response)),
      // Permissions may change for the signed-in user, so refresh "Auth" too.
      invalidatesTags: (_result, _error, { id }) => [
        { type: "Role", id },
        { type: "Role", id: LIST_ID },
        { type: "User", id: LIST_ID },
        "Auth",
      ],
    }),
    /** 204 No Content. */
    deleteRole: build.mutation<null, string>({
      query: (id) => ({ url: `/roles/${id}`, method: "DELETE" }),
      invalidatesTags: (_result, _error, id) => [{ type: "Role", id }, { type: "Role", id: LIST_ID }],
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
