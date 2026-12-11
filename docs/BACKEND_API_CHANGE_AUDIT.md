# Backend API change audit (backend-api `main`)

| | |
|---|---|
| Repository | `~/Desktop/backend/backend-api/backend-api` (`github.com/pokuy31/backend-api`) |
| Branch | `main` (working tree was clean; fast-forward only, nothing local to preserve) |
| Before | `be2de1a` "minor update" |
| After | `ea276fd` "Merge pull request #12 from pokuy31/fix/https-follows-app-url" |
| Pulled | 2026-11-26, `git fetch` + `git pull --ff-only origin main`, no conflicts |
| Backend files changed by this task | none (read-only reference) |

## How SIMS reaches the backend

The API serves three systems (`app/Enums/System.php`: `ebudget`, `engas`, `sims`). Each has its own database, users, roles and tokens. Every system gets one identical route set in `routes/api.php`:

```
/api/v1/sims/auth/login            (public, throttle:auth = 5/min)
/api/v1/sims/...                   (auth:sims guard, Bearer token issued by SIMS only)
```

`routes/ebudget.php` (all the new business modules) is mounted **only** under `/api/v1/ebudget` behind `auth:ebudget`. A SIMS token is rejected there (401), and the new eBudget permissions are filtered out of the SIMS catalog (`Permission::systems()` / `Permission::for(System::Sims)`). **None of the new eBudget modules are reachable from SIMS.**

There are still **no SIMS business endpoints** in the backend (no products, stock, warehouses, suppliers, purchase orders, requisitions, documents, registries, report forms, settings, notifications or dashboard). The only SIMS-reachable endpoints are the shared identity/access/report-sharing set below.

## Cross-cutting behaviour (unchanged unless noted)

| Topic | Behaviour |
|---|---|
| Base path | `/api/v1/{system}`; SIMS = `/api/v1/sims` |
| Auth | Bearer token (`Authorization: Bearer <access_token>`), no cookies, no refresh endpoint. Token TTL `API_TOKEN_TTL_MINUTES` (default 720 min = 12 h); `expires_at` is returned at login. An expired/revoked token gets 401 |
| Errors | RFC 9457 `application/problem+json`: `{ type, title, status, code, detail, request_id, ...extra }`. 422 adds `errors: { field: [messages] }` (snake_case field names). **UPDATED:** a policy denial with its own code now keeps that code/message (e.g. 409 `fiscal_year_not_open`) instead of a generic 403 |
| Domain errors | `AccessControlException`: 403 `insufficient_privileges` (+`missing_permissions`), 403 `super_admin_only`, 409 `built_in_role`, 409 `role_in_use` (+`users`), 409 `last_super_admin`, 409 `self_action` |
| Pagination | Laravel resource collections: `{ data, links, meta: { current_page, from, last_page, path, per_page, to, total, links } }`. Query `page`, `per_page` (default 15, max 100). **No search, filter or sort parameters** on users/roles |
| Rate limits | 120 req/min per API; login 5/min; password change 5/min and 10/h per account (429 with `Retry-After`) |
| CORS | Only origins in `CORS_ALLOWED_ORIGINS`; allowed headers `Accept, Authorization, Content-Type, X-Request-Id`; exposed `Location, Retry-After, X-Request-Id`; no credentials |
| Audit | **UPDATED:** logins (success/failure), logouts and password changes are now audited into a tamper-evident hash-chained audit log. No API response change |
| HTTPS | **UPDATED:** https is forced only when `APP_URL` is https. Local `.env` uses `APP_URL=http://localhost:8080` |

## Endpoint audit — reachable by SIMS

| Module | Endpoint | HTTP Method | Change Type | Request/Response Changes | Frontend Impact |
|---|---|---|---|---|---|
| Health | `/api/v1/health` | GET | UNCHANGED | Public health check | Not used by the UI |
| Auth | `/api/v1/sims/auth/login` | POST | UPDATED (behaviour) | Body `{ email (required, email:rfc, max 255), password (required, max 255), device_name? (max 64, `[\pL\pN ._-]`) }`. 200 `{ token_type: "Bearer", access_token, expires_at (ISO 8601), user: CurrentUser }`. Wrong password, unknown email **or inactive account** → 422 `errors.email = ["These credentials do not match our records."]` (no account enumeration). Now audited | Frontend expected `{ token, user }` at `/auth/login` and a 401/403 on failure. Must read `access_token`/`expires_at`, map `CurrentUser`, show the 422 email error |
| Auth | `/api/v1/sims/auth/me` | GET | UNCHANGED | `CurrentUser` = `{ id (ULID), name, email, is_active, system: { key, name }, roles: [{ id, key, name }], last_login_at, created_at, is_super_admin, permissions: string[] }` wrapped in `{ data: … }` (JsonResource) | Frontend expected a flat `AuthUser { roleId, roleName, department, permissions }`. Must unwrap `data` and map; there is no department |
| Auth | `/api/v1/sims/auth/logout` | POST | UPDATED (behaviour) | 204 No Content; revokes the current token only; now audited | Frontend expected `{ message }`; must accept an empty body |
| Auth | `/api/v1/sims/auth/password` | PUT | **NEW** | Body `{ current_password (required), password (required, confirmed, different from current, `Password::defaults()` = min 12, mixed case, number, symbol, not in a known breach), password_confirmation }`. 204. Wrong current password → 422 `errors.current_password`; the token that guesses wrong 5 times in 15 min is **revoked** → 401. Other tokens of the user are revoked on success; the calling token stays valid. Throttled per account (5/min, 10/h) → 429 | Frontend sent `{ currentPassword, newPassword }` and expected `{ message }`. Must send snake_case + confirmation and map field errors |
| Auth | `/auth/profile`, `/auth/forgot-password`, `/auth/reset-password` | PUT / POST | NOT IN BACKEND | Never existed in the backend; no replacement | Profile editing and password reset cannot work against the real API. Documented; UI disabled in real mode |
| Access | `/api/v1/sims/permissions` | GET | UPDATED | `{ data: [{ key, description }] }`. Now returns **only this system's catalog**: SIMS = `users.view, users.create, users.deactivate, roles.view, roles.manage, roles.assign, reports.view, reports.share`. Requires `roles.view` | Frontend expected a bare `[{ key, module, label }]` with 25 frontend-only keys. Must unwrap and map; role form must accept backend keys |
| Access | `/api/v1/sims/roles` | GET | UNCHANGED | `?page, per_page`. Paginated `Role` = `{ id, key (super_admin/admin/null), name, description, built_in, permissions[], users_count, created_at, updated_at }`. Built-in first, then by name. Requires `roles.view` | Frontend expected `{ data, meta: { page, pageSize, total, totalPages } }` and `isSystem`/`userCount`. Must map |
| Access | `/api/v1/sims/roles` | POST | UPDATED (validation) | Body `{ name (required, max 100, unique), description? (max 500, nullable), permissions (present array; each must be a **SIMS** permission) }`. 201 `{ data: Role }` + `Location`. Actor must hold every permission granted (403 `insufficient_privileges`). Requires `roles.manage` | Body shape matches; response must be unwrapped |
| Access | `/api/v1/sims/roles/{roleId}` | GET | UNCHANGED | `{ data: Role }`; 404 for unknown/non-ULID id. Requires `roles.view` | Unwrap + map |
| Access | `/api/v1/sims/roles/{roleId}` | PATCH | UPDATED (validation) | Partial `{ name?, description?, permissions? }` (SIMS permissions only). Built-in roles → 409 `built_in_role`. Requires `roles.manage` | Frontend used **PUT** — must switch to PATCH; built-in roles must be read-only |
| Access | `/api/v1/sims/roles/{roleId}` | DELETE | UNCHANGED | 204. 409 `built_in_role`, 409 `role_in_use`. Requires `roles.manage` | Handle 204 and 409 messages |
| Users | `/api/v1/sims/users` | GET | UNCHANGED | `?page, per_page`. Paginated `SystemUser` = `{ id, name, email, is_active, system, roles: [{ id, key, name }], last_login_at, created_at }`, ordered by `created_at`. Requires `users.view` | Frontend expected `roleId`, `roleName`, `department`, `status`, search/sort/filters. Must map; backend has no search/sort/filters |
| Users | `/api/v1/sims/users` | POST | UNCHANGED | Body `{ name (required, max 255), email (required, unique, lower-cased), role_ids? (array of role ULIDs, max 20) }`. **No password**: 201 `{ data: SystemUser, temporary_password }` (20 chars, shown once, `Cache-Control: no-store`). Requires `users.create`; assigning roles also needs `roles.assign` and every permission of those roles | Frontend sent `password`, `roleId`, `department`, `status`. Must send `role_ids`, show the temporary password once |
| Users | `/api/v1/sims/users/{userId}` | GET | UNCHANGED | `{ data: SystemUser }`. Requires `users.view` | Unwrap + map |
| Users | `/api/v1/sims/users/{userId}/roles` | PUT | UNCHANGED | Body `{ role_ids: [] }` (present; may be empty). Returns `{ data: SystemUser }`. 403 `insufficient_privileges`, 409 `last_super_admin`. Requires `roles.assign` | Replaces the frontend's `PUT /users/:id` for role changes |
| Users | `/api/v1/sims/users/{userId}/deactivate` | POST | UNCHANGED | `{ data: SystemUser }`; 409 `self_action`, 409 `last_super_admin`. Requires `users.deactivate` | Replaces `PATCH /users/:id/status` |
| Users | `/api/v1/sims/users/{userId}/activate` | POST | UNCHANGED | `{ data: SystemUser }`. Requires `users.deactivate` | Replaces `PATCH /users/:id/status` |
| Users | `PUT /users/{id}` (name/email/department), `DELETE /users/{id}` | PUT / DELETE | NOT IN BACKEND | No endpoint to edit a user's name/email or delete a user | Edit form limited to roles; delete action removed (deactivate instead) |
| Reports | `/api/v1/sims/reports/datasets` | GET | UNCHANGED | `{ data: [{ key, description, source: { key, name }, shared_with_you }] }`. Requires `reports.view`. SIMS currently registers no report feeds of its own | No existing SIMS page consumes it (documented, not wired) |
| Reports | `/api/v1/sims/reports/shares` | GET / POST | UNCHANGED | GET `{ data: [{ id, dataset, system, granted_by, created_at }], datasets: [] }`; POST `{ dataset, system }` → 201/200. Requires `reports.share` | No existing SIMS page; documented, not wired |
| Reports | `/api/v1/sims/reports/shares/{shareId}` | DELETE | UNCHANGED | 204. Requires `reports.share` | Not wired |
| Monitoring | `/pulse` | GET (web) | NEW | Laravel Pulse dashboard (web, HTTP Basic outside `local`) | Not an API endpoint; no frontend impact |

## Endpoint audit — NEW in `main`, eBudget only (not reachable by SIMS)

All require an **eBudget** token (`auth:ebudget`) and eBudget-only permissions. Listed for completeness; **frontend impact for SIMS: none.**

| Module | Endpoints (prefix `/api/v1/ebudget`) | Change Type |
|---|---|---|
| Fiscal years | `GET/POST master-data/fiscal-years`, `GET/PATCH/DELETE …/{id}`, `POST …/{id}/close|reopen|lock` | NEW |
| PREXC items | `GET/POST master-data/prexc-items`, `GET/PATCH/DELETE …/{id}` | NEW |
| Fund sources | `GET/POST master-data/fund-sources`, `GET/PATCH/DELETE …/{id}` | NEW |
| Organizations | `GET/POST master-data/organizations`, `GET/PATCH/DELETE …/{id}` | NEW |
| Allotment classes | `GET/POST master-data/allotment-classes`, `GET/PATCH/DELETE …/{id}` | NEW |
| UACS objects | `GET/POST master-data/uacs-objects`, `GET/PATCH/DELETE …/{id}` | NEW |
| Appropriations | `GET/POST appropriations`, `POST appropriations/import/validate`, `POST appropriations/imports`, `GET appropriations/imports/{id}`, `GET/PATCH/DELETE appropriations/{id}` | NEW |
| Allotments | `GET/POST allotments`, `GET/PATCH/DELETE allotments/{id}`, `POST …/cancel`, `POST …/releases`, `PATCH/DELETE …/releases/{r}`, `POST …/releases/{r}/submit|cancel`, `POST …/attachments`, `GET/DELETE …/attachments/{a}` | NEW |
| Approval requests | `GET approval-requests/{id}`, `POST …/steps/{s}/approve|reject`, `GET …/steps/{s}/signature` | NEW |
| System administration | `GET/PATCH system-administration/agency-profile`, `GET/POST/DELETE …/agency-profile/logo`, `GET/POST approval-workflows`, `GET/PATCH/DELETE …/{id}`, `GET/POST signatories`, `GET/PATCH/DELETE …/{id}` | NEW |

## Removed / deprecated

No endpoint was removed or marked deprecated in this range. The eBudget user/token models moved namespace (`App\Models\Systems\EBudgetUser` → `App\Models\EBudget\EBudgetUser`, with a data migration of token owner class); this does not affect SIMS.

## Database (SIMS)

No SIMS migration was added in this range. Shared-schema changes: audit log hash chain + dead-letter table, Pulse tables, eBudget tables. `php artisan permissions:sync` now restricts each system's stored role permissions to its own catalog (any non-SIMS keys stored on SIMS custom roles are dropped).

## Implementation checklist derived from this audit

1. Base URL → `…/api/v1/sims`; parse problem+json errors (`detail`, `code`, `errors`). 
2. Login: map `access_token`/`expires_at`/`user`; persist expiry; 422 on bad credentials.
3. `me`: unwrap `data`, map `CurrentUser` (roles[], is_super_admin, permissions).
4. Logout: accept 204.
5. Password change: new contract (`current_password`, `password`, `password_confirmation`), 204, 401 on revoke, 429.
6. Profile edit and forgot/reset password: not in backend → disable in real mode, document.
7. Permissions catalog: `{ data: [{ key, description }] }`, SIMS keys added to the frontend permission constants; navigation and guards use `users.create`, `users.deactivate`, `roles.view`, `roles.manage`, `roles.assign`.
8. Roles: paginated mapping, PATCH for updates, built-in roles read-only, 409 handling.
9. Users: paginated mapping (no search/sort/filters), multi-role, create with `role_ids` and one-time temporary password, role sync, activate/deactivate, no edit/delete.
10. Report datasets/shares: documented; no existing page.
