# API integration

The frontend talks to **backend-api** (`github.com/pokuy31/backend-api`, synced at `main` `ea276fd`). See
`BACKEND_API_CHANGE_AUDIT.md` for what the backend offers and `FRONTEND_API_INTEGRATION_AUDIT.md` for
which page uses which endpoint.

## Configuration

`src/services/api/apiConfig.ts` reads (all build-time, rebuild after changing):

| Variable | Values | Notes |
|---|---|---|
| `NEXT_PUBLIC_API_MODE` | `mock` (default) · `real` | `real` sends every request to the backend; it never falls back to mock data |
| `NEXT_PUBLIC_API_BASE_URL` | default `http://localhost:8080/api/v1/sims` | The SIMS route prefix of backend-api. No trailing slash. Endpoint paths below are relative to it |
| `NEXT_PUBLIC_MOCK_DELAY_MS` | number | Mock latency only |

Backend side (in backend-api's `.env`, not changed by this project):

- `CORS_ALLOWED_ORIGINS` must list this app's origin, e.g. `http://localhost:3000`. It is **empty** in the local `.env`, so a browser in real mode is blocked by CORS until it is set.
- `APP_PORT=8080` / `APP_URL=http://localhost:8080` locally. `API_TOKEN_TTL_MINUTES` (default 720) sets the token lifetime.

## Request pipeline

All requests go through one RTK Query slice (`baseApi.ts`) and `appBaseQuery` (`baseQuery.ts`):

- **Real mode**: `fetchBaseQuery` with `Accept: application/json`, `Authorization: Bearer <token>` when signed in, a 20 s timeout and a stable query-string serializer.
- **Mock mode**: the same arguments are served in the browser by `src/mocks/mockBaseQuery.ts`. For identity endpoints the mock returns the **backend's exact wire shapes** (`src/mocks/handlers/backendShapes.ts`), so both modes run the same endpoint definitions and mappers.
- Backend wire types and mappers live in `src/services/api/contracts.ts` (`ApiCurrentUser`, `ApiSystemUser`, `ApiRole`, `ApiPermission`, `LaravelPage`, `mapUser`, `mapRole`, `fromLaravelPage`, …). Endpoints use `transformResponse` so components only see the frontend models in `src/types/models.ts`.

### Errors

The backend renders every error as RFC 9457 problem details (`application/problem+json`):

```json
{ "type": "about:blank", "title": "Conflict", "status": 409, "code": "role_in_use",
  "detail": "This role is still assigned to users. Remove it from them first.", "request_id": "…", "users": 2 }
```

`normalizeError` turns it into `ApiError { status, message (= detail), code, requestId, errors? }`. A 422 carries
`errors: { field: [messages] }` with **snake_case** keys; `applyServerErrors(error, setError, fieldMap?)` converts them to
camelCase form fields (`current_password` → `currentPassword`, `role_ids.0` → `roleIds`) and accepts explicit renames.
Other errors appear as banners or toasts with the backend's `detail`.

| Status | Meaning | Frontend handling |
|---|---|---|
| 401 `unauthenticated` | missing, expired or revoked token | `sessionExpired()` → `/login?next=…` with "Your session has ended" |
| 403 `forbidden`, `insufficient_privileges`, `super_admin_only` | missing permission / escalation | toast or banner with `detail` |
| 404 `not_found` | unknown id (ids are ULIDs) | page error state |
| 409 `built_in_role`, `role_in_use`, `last_super_admin`, `self_action` | business rule | toast with `detail` |
| 422 `validation_failed` | field errors | inline on the form |
| 429 `too_many_requests` | rate limit (login 5/min, password change 5/min · 10/h) | "Too many attempts" message |

## Authentication

Stateless Bearer tokens, one per sign-in; **no refresh endpoint**.

1. `POST /auth/login` `{ email, password, device_name: "sims-web" }` → `{ token_type, access_token, expires_at, user }`. Wrong password, unknown email and inactive account all return the same 422 `errors.email`, shown on the login form.
2. The token, `expires_at` and the mapped user are stored in Redux and persisted to `localStorage` (`listeners.ts`). On reload an expired session is dropped; while the app is open a timer ends the session at `expires_at`.
3. `GET /auth/me` (dashboard shell) refreshes the user and permissions; the response is `{ data: CurrentUser }`.
4. `POST /auth/logout` → 204; the client session is cleared even if the call fails.
5. `PUT /auth/password` `{ current_password, password, password_confirmation }` → 204 (My profile). Other tokens of the user are revoked; a token that sends a wrong current password 5 times in 15 minutes is revoked (401 → signed out). Policy: min 12, mixed case, number, symbol, not found in a breach (`passwordField` mirrors all but the breach check).

Not in the backend (mock mode only): `PUT /auth/profile`, `POST /auth/forgot-password`, `POST /auth/reset-password`. In real mode the profile form is read-only and the forgot/reset pages say to ask an administrator.

## Permissions

The backend's SIMS catalog (`GET /permissions`) is: `users.view`, `users.create`, `users.deactivate`, `roles.view`,
`roles.manage`, `roles.assign`, `reports.view`, `reports.share` (`BACKEND_PERMISSIONS` in `src/constants/permissions.ts`).
Super admins hold the whole catalog. `/auth/me` returns the effective list, which drives `usePermissions`, `<Can>`, the
sidebar and `ROUTE_RULES` in `src/config/navigation.ts`:

| Route / action | Permission |
|---|---|
| `/users`, `/users/[id]` | `users.view` |
| Add user (`/users/new`) | `users.create` (+ `roles.assign` to pick roles) |
| Edit roles (`/users/[id]/edit`) | `roles.assign` |
| Activate / deactivate | `users.deactivate` (never on yourself) |
| `/roles`, `/roles/[id]` (view) | `roles.view` |
| Add / edit / delete role | `roles.manage` (built-in roles are read-only) |

The other frontend keys (`products.view`, `inventory.adjust`, …) guard modules with **no backend endpoint**; the backend
never grants them, so a real SIMS user does not see those menus.

## Backend endpoints in use

Paths are relative to `NEXT_PUBLIC_API_BASE_URL` (`/api/v1/sims`).

### authApi.ts
| Method | Path | Body / params | Returns (mapped) |
|---|---|---|---|
| POST | `/auth/login` | `{ email, password, device_name }` | `{ token, expiresAt, user: AuthUser }` |
| GET | `/auth/me` | – | `AuthUser { id, name, email, isActive, isSuperAdmin, roles[], roleName, permissions[], lastLoginAt }` |
| POST | `/auth/logout` | – | 204 |
| PUT | `/auth/password` | `{ current_password, password, password_confirmation }` | 204 |

### usersApi.ts
| Method | Path | Body / params | Returns (mapped) |
|---|---|---|---|
| GET | `/users` | `page`, `per_page` (≤ 100). No search, sort or filters | `Paginated<User>` from the Laravel paginator, ordered by creation |
| GET | `/users/:id` | – | `User { id, name, email, status, roles[], roleName, lastLoginAt, createdAt }` |
| POST | `/users` | `{ name, email, role_ids? }` | `{ user, temporaryPassword }` — the password is shown once in a dialog |
| PUT | `/users/:id/roles` | `{ role_ids: [] }` | `User` |
| POST | `/users/:id/activate` · `/users/:id/deactivate` | – | `User` |

There is no endpoint to rename a user, change their email or delete them.

### rolesApi.ts
| Method | Path | Body / params | Returns (mapped) |
|---|---|---|---|
| GET | `/roles` | `page`, `per_page` (the app asks for 100) | `Paginated<Role>`, built-in first |
| GET | `/roles/:id` | – | `Role { id, key, name, description, permissions[], isSystem, userCount }` |
| POST | `/roles` | `{ name ≤ 100, description ≤ 500, permissions[] }` | `Role` |
| PATCH | `/roles/:id` | any of the above | `Role` (409 for built-in roles) |
| DELETE | `/roles/:id` | – | 204 (409 when still assigned) |
| GET | `/permissions` | – | `PermissionDefinition[] { key, module, label }` |

### Available but not wired (no existing page)
`GET /reports/datasets`, `GET/POST /reports/shares`, `DELETE /reports/shares/:id` (permissions `reports.view` / `reports.share`).

## Modules without a backend (mock contract)

The endpoints below are served **only by the mock API**. backend-api has no SIMS business endpoints yet. They describe
what the frontend expects if those endpoints are built; in real mode these pages show their error state (404).
Mock list endpoints use `page`, `pageSize`, `search`, `sortBy`, `sortOrder` and return
`{ data, meta: { page, pageSize, total, totalPages } }`; when building them in Laravel, return the standard paginator and
map it with `fromLaravelPage` like users and roles.

### dashboardApi.ts
| GET | `/dashboard/summary` | `warehouseId?` | `DashboardSummary` |
|---|---|---|---|
| GET | `/dashboard/activities` | `limit?` | `ActivityLog[]` |
| GET | `/search` | `q` | `{ products[], suppliers[], purchaseOrders[] }` of `{ id, title, subtitle }` |

### productsApi.ts / categoriesApi.ts
| Method | Path | Notes |
|---|---|---|
| GET | `/products` | filters: `categoryId, status, stockStatus, preferredSupplierId, warehouseId` (scopes stock totals) |
| GET | `/products/:id` · `/products/:id/stock` · `/products/:id/movements?limit=` | detail, stock per warehouse, recent movements |
| POST / PUT | `/products` · `/products/:id` | `sku, name, description, categoryId, unit, unitCost, reorderLevel, reorderQuantity, preferredSupplierId, barcode?, status` |
| PATCH | `/products/:id/status` | `{ status: "active" | "discontinued" }` |
| DELETE | `/products/:id` | 409 if the product has stock history |
| GET/POST/PUT/DELETE | `/categories`, `/categories/:id` | `code, name, description, status`; delete blocked while products exist |

### suppliersApi.ts
| GET | `/suppliers` (filters `status, paymentTerms`) · `/suppliers/:id` · `/suppliers/:id/purchase-orders` · `/suppliers/:id/products` |
|---|
| POST / PUT `/suppliers[/:id]` — `code, name, contactPerson, email, phone, address, tin?, paymentTerms, leadTimeDays, status` |
| PATCH `/suppliers/:id/status` · DELETE `/suppliers/:id` (409 if it has purchase orders) |

### warehousesApi.ts
| GET `/warehouses` (filters `status, type`) · `/warehouses/:id` — includes derived `locationCount, itemCount, totalUnits, stockValue` |
|---|
| POST / PUT `/warehouses[/:id]` — `code, name, type (central|supplies|property|field), address, region, city, barangay, postalCode, manager?, phone?, status, allowTransactions, allowTransfer, allowPhysicalInventory, defaultReceiving, defaultIssuance, remarks` |
| DELETE `/warehouses/:id` (409 if it has stock history) |

### inventoryApi.ts
| Method | Path | Body / params |
|---|---|---|
| GET | `/inventory/stock` | filters `warehouseId, categoryId, productId, stockStatus` → `Paginated<StockLevel>`; each level includes `warehouseCode`, `reserved` (held by pending issuances, transfers and stock-out adjustments) and `available` |
| GET | `/inventory/summary` | `warehouseId?` → `{ totalItems, totalValue, belowReorder, outOfStock, valueTrend: [{ label, value }] }` (last 6 months; Stock Management cards and chart) |
| GET | `/inventory/movements` | filters `type, warehouseId, productId, from, to` → `Paginated<StockMovement>` |
| GET | `/inventory/availability` | `productId, warehouseId` → `{ quantity }` |
| POST | `/inventory/adjustments` | `{ productId, warehouseId, direction: "in"|"out", quantity, reason }` → `StockMovement` (422 if out > available) |
| POST | `/inventory/transfers` | `{ productId, fromWarehouseId, toWarehouseId, quantity, reason }` → `StockMovement` (records transfer-out and transfer-in) |

### purchaseOrdersApi.ts
| Method | Path | Body |
|---|---|---|
| GET | `/purchase-orders` | filters `status, supplierId, warehouseId, from, to` |
| GET | `/purchase-orders/:id` | items include `sku, productName, unit` |
| POST / PUT | `/purchase-orders[/:id]` | `{ supplierId, warehouseId, orderDate, expectedDate, notes?, status: "draft"|"pending", items: [{ productId, quantity, unitCost }] }`; PUT only for draft/pending |
| PATCH | `/purchase-orders/:id/status` | `{ status }` — draft→pending, pending→approved, draft/pending/approved→cancelled |
| POST | `/purchase-orders/:id/receive` | `{ items: [{ productId, quantity }], notes? }` → adds stock, sets `partially-received`/`received` |
| DELETE | `/purchase-orders/:id` | drafts only |

### requisitionsApi.ts
| Method | Path | Body |
|---|---|---|
| GET | `/requisitions` | filters `status, department, warehouseId, priority`; items include `available` |
| GET | `/requisitions/:id` | |
| POST | `/requisitions` | `{ department, warehouseId, neededBy, purpose, priority, remarks?, items: [{ productId, quantity }] }` |
| PATCH | `/requisitions/:id/status` | `{ status: "approved"|"rejected"|"cancelled", remarks? }` (reason required for rejection) |
| POST | `/requisitions/:id/issue` | `{ items: [{ productId, quantity }] }` → deducts stock, status `issued` |

### reportsApi.ts
| GET | `/reports/valuation` | `warehouseId, categoryId` → `ValuationReport` |
|---|---|---|
| GET | `/reports/movements` | `warehouseId, categoryId, from, to` → `MovementReport` |
| GET | `/reports/purchasing` | `supplierId, from, to` → `PurchasingReport` |

### settingsApi.ts · notificationsApi.ts
| Path | Notes |
|---|---|
| `GET/PUT /settings` | `SystemSettings` |
| `POST /settings/reset-demo-data` | mock only |
| `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/read-all` | |

### Config-driven modules (registries, documents, forms) — mock only

These endpoints serve the modules generated from `src/config/masterData.ts`, `src/config/documents.ts` and `src/config/reportForms.ts`. The `:resource`, `:type` and `:code` values are the `key`/`code` entries in those files.

#### mastersApi.ts — registries
| Method | Path | Notes |
|---|---|---|
| GET | `/masters/:resource` | list params plus any field as a filter; reference fields come back with a `<field>__label` companion |
| GET | `/masters/:resource/:id` | |
| POST / PUT | `/masters/:resource[/:id]` | body = the config's fields; 422 for required/unique violations |
| DELETE | `/masters/:resource/:id` | 409 when the record is referenced |

Resources: `locations`, `item-classifications`, `units`, `property-classifications`, `employees`, `properties`, `label-codes` (barcodes / QR codes), `label-templates`, `label-prints` (print history), `work-orders` (maintenance requests and work orders; `tasks`, `parts`, `activity` and `attachments` are JSON strings), `generated-reports` (report hub history).

Products also accept the Item Master fields `itemType, shortDescription, subcategory, itemGroup, brand, model, accountCode, minStock, maxStock, defaultWarehouseId, unitPrice, valuationMethod, specifications, remarks, imageUrl` and return `reservedStock`.

#### documentsApi.ts — transaction documents with approval
| Method | Path | Body |
|---|---|---|
| GET | `/documents/:type` | filters `status` (also the display statuses `completed`, `in-transit`, `in-progress`, `variance`), `from, to, search`, and any header field (e.g. `warehouseId`, `issuanceType=RIS`) → `Paginated<TransactionDocument>` |
| GET | `/documents/summary` | `{ [type]: { total, pending } }` |
| GET | `/documents/:type/:id` | items include `code, description, unit`; `labels` holds reference names |
| POST / PUT | `/documents/:type[/:id]` | `{ date, fields: {…}, items: [{ refId, quantity, countedQty?, poQty?, receivedQty?, condition?, remarks? }], remarks?, attachments?: [{ name, size, type }], submit }` |
| POST | `/documents/:type/:id/submit` · `/approve` · `/reject` · `/cancel` | `{ remarks? }` (required for reject) |

`approvals` is an ordered array of `{ role, status: waiting|pending|approved|rejected, by, at, remarks }`. The last approval posts the document and applies its effect (stock movements or property accountability changes). Types: `stock-transfers`, `stock-adjustments`, `receiving` (GRN; accepted quantity is `quantity`, rejected = received − accepted), `issuances` (RIS / ICS / PAR; the number prefix follows `issuanceType`), `purchase-requests` (Department Head → Procurement → Finance), `returns`, `physical-counts` (Stock Count, prefix CNT), `reconciliations`, `property-assignments`, `property-transfers`, `property-returns`, `property-disposals`. Numbers use five digits, e.g. `ST-2026-00129`.

#### reportFormsApi.ts — forms and monitoring
| GET | `/reports/forms/:code` | filters `warehouseId, productId, supplierId, employeeId, propertyId, from, to` → `ReportTable` `{ title, subtitle?, meta?, columns[{key,label,format,align}], rows[], totals?, signatories? }` |
|---|---|---|

Codes: `iar, raaf, supplier-ledger, stock-card, inventory-ledger, ics, ris, rsmi, wmr, rpci, low-stock, reorder, valuation, stock-aging, movement-history, property-card, par, rpcppe, iirup, rlsddp, ptr, ppe-ledger, audit-trail`.

## Using the API in components

```tsx
const list = useListState({ sortBy: "name" });                 // search, filters, sort, page
const { data, isLoading, isFetching, error } = useGetProductsQuery(list.params);
const [updateProduct] = useUpdateProductMutation();
await updateProduct({ id, body }).unwrap();                    // throws ApiError on failure
```

- Conditional fetching: pass `{ skip: true }` until inputs are ready, e.g. `useGetAvailabilityQuery(args, { skip: !productId })`.
- Lazy queries: `useLazyGetProductsQuery()` for CSV export, `useLazyGlobalSearchQuery()` in the header.
- Identical arguments share one request and one cache entry (deduplication).

## Adding a module

1. Add wire types and a mapper to `src/services/api/contracts.ts`, frontend types to `src/types/models.ts` and a tag to `apiTags.ts`.
2. Create `src/services/api/endpoints/<module>Api.ts` with `baseApi.injectEndpoints`.
3. (Mock mode) add handlers in `src/mocks/handlers/` and register them in `handlers/index.ts`.
4. Build views under `src/features/<module>/`, add thin pages under `src/app/(dashboard)/`, and add the menu item + route rule in `src/config/navigation.ts`.

## Connecting to the local backend

1. In backend-api: start it (`make up` / Docker), and set `CORS_ALLOWED_ORIGINS=http://localhost:3000` in its `.env`.
2. Create a SIMS user there with `php artisan system:create-user` (and `system:set-password`), or use an existing SIMS account. Run `php artisan permissions:sync` after migrating.
3. Here: set `NEXT_PUBLIC_API_MODE=real` and `NEXT_PUBLIC_API_BASE_URL=http://localhost:8080/api/v1/sims` in `.env.local`, then restart `npm run dev` (or rebuild).
4. Sign in. The demo-account panel is hidden in real mode; menus follow the backend permissions.

