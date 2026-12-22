# SIMS backend integration

How the app talks to the real SIMS backend (the Laravel `backend-api` project, routes under
`/api/v1/sims`), what each screen uses, and what the backend does not support yet.

## Turning it on

```bash
# .env.local
NEXT_PUBLIC_API_MODE=real
NEXT_PUBLIC_API_BASE_URL=/api/backend
SIMS_BACKEND_API_URL=http://localhost:8080/api/v1/sims
```

- `NEXT_PUBLIC_API_MODE=real` sends every supported module to the backend (`BACKEND_RESOURCES` in
  `src/services/api/apiConfig.ts`). Unsupported screens keep the browser's demo data and show an
  amber **Demo data** notice (`src/config/backendCoverage.ts`).
- `NEXT_PUBLIC_API_MODE=mock` with `NEXT_PUBLIC_API_REAL_RESOURCES=auth,warehouses,…` switches
  modules over one at a time.
- The browser never calls the backend directly. Requests go to this app's own proxy
  (`/api/backend/...`, `src/app/api/backend/[...path]/route.ts`), which adds the Sanctum token
  from the httpOnly `sims_token` cookie. No CORS change is needed on the backend, and the token is
  never readable by page scripts.

## How it is built

| Piece | File | Role |
| --- | --- | --- |
| Resource switch | `services/api/apiConfig.ts` | `isRealResource(resource)` decides per module |
| Router | `services/api/backend/dual.ts` | Each RTK Query endpoint keeps its hook; `dual()` sends it to the mock or to a backend adapter |
| Client | `services/api/backend/client.ts` | Pagination (`per_page` ≤ 100, `meta` → app `Paginated`), validation error key mapping, `notSupported()` |
| Adapters | `services/api/backend/{catalog,masters,inventory,documents,access,reportForms,activity}.ts` | Map backend ↔ app models; no component knows the backend's field names |
| Auth | `services/api/endpoints/authApi.ts`, `adapters/backendUser.ts` | Login, logout, `auth/me`, password change; backend permission keys → app permissions |

Conventions handled in the client: integer ids for master data and ULIDs for documents and users
(both strings in the app); pesos as decimal strings; RFC 9457 problem responses, with `errors`
renamed to the form's field names; 401 ends the session and returns to the login page; 403 shows
the backend's message. The backend has no sort parameter, so table headers are not sortable on
backend data (`meta.sortable = false`).

## Endpoints used, by module

| Module (screen) | Backend endpoints |
| --- | --- |
| Sign in / out, session, change password | `POST auth/login`, `POST auth/logout`, `GET auth/me`, `PUT auth/password` |
| Users | `GET/POST users`, `GET users/{id}`, `PUT users/{id}/roles`, `POST users/{id}/activate`, `POST users/{id}/deactivate` |
| Roles & permissions | `GET permissions`, `GET/POST roles`, `GET/PATCH/DELETE roles/{id}` |
| Dashboard | `GET dashboard`, `GET inventory/low-stock`, `GET inventory/movements`, `GET audit-trail` (recent activity) |
| Header search | `GET master-data/items?search=`, `GET master-data/suppliers?search=` |
| Warehouses | `master-data/warehouses` (CRUD), `GET dashboard?warehouse_id=` for its totals |
| Storage locations | `master-data/warehouse-locations` (CRUD) |
| Item Master, Inventory Overview | `master-data/items` (CRUD), `GET inventory/stock?group_by=item` |
| Categories | `master-data/item-categories` (CRUD) |
| Suppliers | `master-data/suppliers` (CRUD), its items via `master-data/items?preferred_supplier_id=` |
| Units, item / property classifications, employees | `master-data/units-of-measure`, `master-data/item-classifications`, `master-data/property-classifications`, `master-data/employees` (CRUD) |
| Property register | `properties` (CRUD) |
| Stock levels, stock inquiry, availability | `GET inventory/stock` (`group_by=warehouse`, `location`, `item`) |
| Movements | `GET inventory/movements` |
| Low stock / reorder | `GET inventory/low-stock` |
| Stock transfers | `stock-transfers` (CRUD), `submit`, `approve`, `return`, `post`, `cancel` |
| Stock adjustments | `stock-adjustments` (same steps) |
| Returns | `stock-returns` (same steps) |
| Physical counts | `physical-counts` (same steps) |
| Receiving | `receiving-reports` (CRUD), `inspect`, `post`, `cancel` |
| Issuance (RIS) | `requisitions` (CRUD), `submit`, `approve`, `return`, `issue`, `cancel`; picks from `inventory/stock?group_by=location` |
| Property assignment / transfer / return / disposal | `property-documents?kind=` (CRUD and the same steps) |
| Quick Adjust Stock / Transfer Stock | Files and submits a `stock-adjustments` / `stock-transfers` document; stock moves when it is approved and posted |
| Forms & Reports | `reports/inspection-and-acceptance`, `reports/accountable-forms`, `reports/stock-cards/{item}`, `reports/supplier-ledgers/{supplier}`, `reports/supplies-and-materials-issued`, `reports/property-acknowledgements?form=par|ics`, `reports/property-transfers`, `reports/unserviceable-property`, `reports/lost-and-damaged-property`, `reports/property-cards/{property}`, `inventory/low-stock`, `inventory/movements`, `audit-trail` |

## Workflow mapping

The app shows two approval steps. On the backend: **submit** (Saving a document submits it),
**approve**, then **post** (or **issue** for requisitions, **inspect** then **post** for receiving).
The app's "Reject" (which always asks for remarks) calls `{id}/return` with them: the document goes
back to its preparer as a draft, with the reason shown, to fix and submit again. A receiving report
has no return step, so rejecting one cancels it. The backend's final `{id}/reject` is not used by
the app's screens; documents rejected that way elsewhere show as rejected with their reason.
Document numbers are assigned by the backend on approval; until then a draft shows `DRAFT-xxxxxx`.

**Separation of duties.** The backend refuses (403) when the same person does two steps of one
document: whoever requests a document cannot approve it, and whoever approves (or, for receiving,
inspects) it cannot post it. Running a full workflow therefore needs two or three different users;
a super admin is not exempt. The app shows the backend's own reason, for example "You approved
ADJ-2026-00001, so someone else must post it."

## Not supported by the backend yet

These keep demo data in the browser and show the **Demo data** notice:

- Purchase orders and purchase requests
- Supply requests (`/requisitions` screen; issuance on the backend is covered by the RIS documents)
- Stock reconciliations
- Notifications and system settings
- Barcode and label management (label codes, templates, print history)
- Maintenance and work orders
- Saved / generated reports, and the valuation, movement and purchasing analytics on `/reports`

These forms return a "not available on the SIMS server yet" message instead of data:
Requisition and Issue Slip, RPCI and RPCPPE as lists (the backend prints them one document at a
time), Waste Materials Report, Inventory Valuation, Stock Aging, PPE Ledger Card with depreciation.

Other actions the backend does not offer, hidden or read-only on backend data:

- Deleting users, editing a user's name or email, user departments (roles and active status can be changed)
- Item and property photos, property attachments, depreciation settings, item subcategory /
  item group / valuation method
- Setting a property's custodian or status directly (they follow from property documents; only
  the "for maintenance" / "for disposal" flag is set on the form)
- Forgot / reset password by email, editing your own profile

## API mismatches found

- **Stock values.** The backend's stock and dashboard figures carry no peso value
  (`value: null`), so stock value and valuation cells show "—".
- **Sorting.** No list endpoint takes a sort parameter; tables keep the backend's order.
- **Users list.** No search or filters on `GET users`; the app filters them after reading every page.
- **Quick stock forms.** The backend never changes stock directly, so Adjust Stock and Transfer
  Stock now file a document for approval instead of moving stock at once.
- **Item type and UoM** are records (`item_classification_id`, `unit_of_measure_id`), not text;
  the forms list them from the backend.
- **Receiving** has no submit step: a draft is inspected, then posted.
- **Purchase order references** on receiving are free text; there are no purchase orders to link.
- **Line costs.** The backend stores each document line's `unit_cost` as sent, so the forms now
  send the item's unit cost with every line (the mock API looked it up itself).
- **Adjustment quantities** are always positive; "Stock Out (Deduct)" on the document gives the
  direction, and the detail view shows those lines with a minus sign.
- **Pending migrations.** `GET dashboard` answers 500 on a database that is missing the
  `sims_property_counts` table; running the backend's pending migrations fixes it. The app shows
  its error state with "Try again" meanwhile.
