# Frontend API integration audit (sims-frontend)

Audited against backend-api `main` @ `ea276fd` (see `BACKEND_API_CHANGE_AUDIT.md`).

## Architecture found

| Piece | Location | Finding |
|---|---|---|
| Store | `src/lib/redux/store.ts` | One store: `auth`, `ui`, `appContext` slices + the RTK Query `api` slice + a listener middleware that persists the session. Kept as is |
| API slice | `src/services/api/baseApi.ts` | One `createApi`, endpoints injected per module from `src/services/api/endpoints/*.ts`. Kept as is |
| Base query | `src/services/api/baseQuery.ts` | `NEXT_PUBLIC_API_MODE` picks the in-browser mock (`src/mocks`) or `fetchBaseQuery`. Real mode adds `Authorization: Bearer`, normalizes errors, dispatches `sessionExpired()` on 401. **Error parser read `message`; backend sends problem+json `detail`/`code`** → updated |
| Config | `src/services/api/apiConfig.ts`, `.env.example` | Default base URL `http://localhost:8000/api` did not include `/v1/sims` and pointed at the wrong port (backend `.env` serves 8080) → updated |
| Auth | `authSlice`, `listeners.ts`, `provider.tsx`, `DashboardShell`, `AuthLayout` | Token + user persisted in localStorage; no expiry handling → `expiresAt` added and checked on restore |
| Permissions | `src/constants/permissions.ts`, `usePermissions`, `<Can>`, `navigation.ts` (`ROUTE_RULES`, `firstAllowedPath`) | 25 frontend-invented keys. Only `users.view`, `roles.manage`, `reports.view` exist in the backend; `users.manage` does not. Backend adds `users.create`, `users.deactivate`, `roles.view`, `roles.assign`, `reports.share` → added and used |
| Mock API | `src/mocks/**` | Mock routes for identity spoke a frontend-only contract → rewritten to the backend contract so both modes share one set of endpoint definitions and mappers |

The frontend had **never been connected to this backend**: every path, payload and response shape was designed against the mock.

## Page → endpoint map

Legend — **Action**: what this task does. **Status** after the task:
✅ integrated with the real backend contract · ⚠️ partially (backend lacks part of the feature) · ⛔ no backend endpoint exists (mock only, documented)

### Identity and access (backend endpoints exist)

| Page / feature | Route | Frontend hook(s) | Backend endpoint | Action | Status |
|---|---|---|---|---|---|
| Sign in | `/login` | `useLoginMutation` | `POST /auth/login` | Update response mapping (`access_token`, `expires_at`, `user`), 422 credential error, expiry persisted | ✅ |
| Session bootstrap | dashboard shell | `useGetMeQuery` | `GET /auth/me` | Unwrap `data`, map `CurrentUser` | ✅ |
| Sign out | user menu | `useLogoutMutation` | `POST /auth/logout` (204) | Accept empty body | ✅ |
| Expired / revoked token | all | base query | any 401 | `sessionExpired()` → `/login?next=` banner; client-side expiry check on restore | ✅ |
| Forbidden | all | base query | any 403 | problem+json `detail` shown in banners/toasts | ✅ |
| Change password | `/profile` | `useChangePasswordMutation` | `PUT /auth/password` (NEW) | New body `{ current_password, password, password_confirmation }`, field-error mapping, 401 revoke, 429 | ✅ |
| Edit profile (name/email) | `/profile` | `useUpdateProfileMutation` | none | Read-only in real mode, endpoint kept for mock only | ⛔ |
| Forgot / reset password | `/forgot-password`, `/reset-password` | `useForgotPasswordMutation`, `useResetPasswordMutation` | none | Real mode shows "ask an administrator" instead of the form | ⛔ |
| Users list | `/users` | `useGetUsersQuery`, `useActivateUserMutation`, `useDeactivateUserMutation` | `GET /users`, `POST /users/{id}/activate|deactivate` | Map pagination (`page`, `per_page`), multi-role column, activate/deactivate, remove unsupported search/sort/filters and delete | ⚠️ (no search/sort/filter/delete in backend) |
| Add user | `/users/new` | `useCreateUserMutation` | `POST /users` | Send `name, email, role_ids`; show one-time `temporary_password`; drop password/department/status fields | ✅ |
| User detail | `/users/[id]` | `useGetUserQuery`, `useGetPermissionsQuery` | `GET /users/{id}` | Map roles[], show active state | ✅ |
| Edit user (roles) | `/users/[id]/edit` | `useSyncUserRolesMutation` | `PUT /users/{id}/roles` | Edit = role assignment (multi-select); name/email read-only | ⚠️ (no name/email edit in backend) |
| Roles list | `/roles` | `useGetRolesQuery`, `useDeleteRoleMutation` | `GET /roles`, `DELETE /roles/{id}` | Map `built_in`/`users_count`, catalog size from `/permissions`, 409 messages, permission-gated actions | ✅ |
| Add / edit role | `/roles/new`, `/roles/[id]` | `useCreateRoleMutation`, `useUpdateRoleMutation`, `useGetPermissionsQuery` | `POST /roles`, `PATCH /roles/{id}`, `GET /permissions` | PATCH instead of PUT; permissions from the backend catalog; built-in roles read-only; limits name 100 / description 500 | ✅ |
| Navigation + route guards | sidebar, `ROUTE_RULES` | `usePermissions` | `permissions[]` from `/auth/me` | New keys; `/roles` needs `roles.view`, `/users/new` needs `users.create`, `/users/[id]/edit` needs `roles.assign` | ✅ |
| Report datasets / sharing | — | — | `GET /reports/datasets`, `GET/POST/DELETE /reports/shares` | No existing page; not wired (would be new UI) | ⛔ (frontend gap) |

### Business modules (no backend endpoint exists)

These pages call endpoints that **do not exist** in backend-api. Nothing was invented. In mock mode they work as before; in real mode the request reaches the backend and the page shows its normal error state (404 problem+json "The requested resource was not found."). For a real SIMS user these menus are also hidden, because the backend catalog has none of their permission keys.

| Page / feature | Route(s) | Frontend endpoints (mock contract) | Backend | Status |
|---|---|---|---|---|
| Dashboard, global search | `/dashboard`, header | `GET /dashboard/summary`, `/dashboard/activities`, `/search` | none | ⛔ |
| Item master / products | `/products/**` | `/products/**` | none | ⛔ |
| Categories | `/categories` | `/categories/**` | none | ⛔ |
| Warehouses, locations | `/warehouses/**` | `/warehouses/**`, `/masters/locations` | none | ⛔ |
| Stock management, inquiry, reorder, movements, adjust, transfer | `/inventory/**` | `/inventory/**` | none | ⛔ |
| Barcode / QR | `/inventory/labels` | `/masters/label-*` | none | ⛔ |
| Suppliers | `/suppliers/**` | `/suppliers/**` | none | ⛔ |
| Purchase orders | `/purchase-orders/**` | `/purchase-orders/**` | none | ⛔ |
| Requisitions | `/requisitions/**` | `/requisitions/**` | none | ⛔ |
| Transaction documents + approvals | `/documents/[type]/**` | `/documents/**` | none (eBudget's approval workflow is eBudget-only) | ⛔ |
| Registries | `/masters/[resource]` | `/masters/**` | none | ⛔ |
| Property management, maintenance, disposal, reports | `/property/**` | `/masters/properties`, `/masters/work-orders`, `/documents/property-*` | none | ⛔ |
| Forms and reports, monitoring | `/forms/**`, `/reports` | `/reports/forms/:code`, `/reports/valuation|movements|purchasing` | none (`/reports/datasets` is a different feature) | ⛔ |
| Settings | `/settings` | `/settings`, `/settings/reset-demo-data` | none | ⛔ |
| Notifications | `/notifications`, header | `/notifications/**` | none | ⛔ |

## Created / updated / replaced / removed

| Kind | Item |
|---|---|
| Created | `src/services/api/contracts.ts` (backend wire types + mappers), `src/features/users/components/RolePicker.tsx`, `src/features/auth/components/PasswordResetUnavailable.tsx`, `useSyncUserRolesMutation`, `useActivateUserMutation`, `useDeactivateUserMutation`, `src/mocks/handlers/backendShapes.ts` |
| Updated | `apiConfig.ts`, `baseQuery.ts`, `authApi.ts`, `usersApi.ts`, `rolesApi.ts`, `authSlice.ts`, `listeners.ts`, `provider.tsx`, `permissions.ts`, `navigation.ts`, `types/models.ts`, users/roles/profile/auth views, identity mock handlers and seed |
| Replaced | `PUT /users/:id` → `PUT /users/:id/roles`; `PATCH /users/:id/status` → `POST /users/:id/activate|deactivate`; `PUT /roles/:id` → `PATCH /roles/:id` |
| Removed | `useUpdateUserMutation`, `useUpdateUserStatusMutation`, `useDeleteUserMutation` (no backend support); `users.manage` permission key |

## Verification (2026-11-26)

| Check | Result |
|---|---|
| `tsc --noEmit` | pass |
| `eslint src` | pass (0 errors; 1 existing warning in `components/labels/Codes.tsx`) |
| `next build` (mock and real mode, separate dist dirs) | pass |
| Automated tests | none exist in this project |
| Mock mode, in a browser (backend wire shapes) | wrong-password banner; login + expiry stored; add user (duplicate-email 422 inline, one-time temporary password dialog); user detail; edit roles (multi-role sync); deactivate (confirm) / activate; self row has no deactivate; roles list (built-in badge, catalog coverage); delete in-use role → 409 toast; create role (duplicate-name 422 inline); edit role via PATCH; built-in role read-only; password change (client policy, wrong current password inline, success); expired session → `/login?next=` banner; logout clears session; permission gating for Requester (no Administration menu, `/users` restricted) and Inventory Manager (users view only) |
| Real mode against backend-api | **not runtime-tested**: Docker was not running on this Mac, so the backend was not started (starting it would also run new migrations). Verified that real mode sends `POST http://localhost:8080/api/v1/sims/auth/login` with `{ email, password, device_name }` and `Accept: application/json`, and shows "Unable to reach the server" when it is down |
