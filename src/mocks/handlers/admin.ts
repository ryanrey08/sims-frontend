import { ALL_PERMISSIONS, PERMISSION_LABELS, PERMISSIONS, type Permission } from "@/constants/permissions";
import type { SystemSettings } from "@/types/models";
import { getDb, newId, nowISO, persistDb, resetDb } from "../database/db";
import type { MockRole, MockUser } from "../database/types";
import { logActivityEntry } from "./activity";
import { isSuperAdmin, laravelPage, permissionsOf, toApiRole, toApiUser } from "./backendShapes";
import { bodyOf, MockHttpError, notFound, requireFields, requirePermission, validationFailed, type MockRequest, type MockRoute } from "./utils";

/**
 * Users, roles and the permission catalog mirror SystemUserController and
 * SystemRoleController (backend-api), including their wire shapes, status
 * codes and access rules. Settings and notifications are mock-only.
 */

function findUser(id: string): MockUser {
  return getDb().users.find((item) => item.id === id) ?? notFound("User");
}
function findRole(id: string): MockRole {
  return getDb().roles.find((item) => item.id === id) ?? notFound("Role");
}
function actorOf(request: MockRequest): MockUser {
  return findUser(request.userId ?? "");
}
function domainError(status: number, code: string, message: string): never {
  throw new MockHttpError(status, message, undefined, code);
}

/** AccessControl::assertHoldsAll: nobody can grant a permission they do not hold. */
function assertHoldsAll(actor: MockUser, permissions: string[]) {
  if (isSuperAdmin(actor)) return;
  const held = permissionsOf(actor);
  if (permissions.some((key) => !held.includes(key))) {
    domainError(403, "insufficient_privileges", "You cannot grant or change permissions you do not hold.");
  }
}

function assertCanControlRole(actor: MockUser, role: MockRole) {
  if (role.key === "super_admin" && !isSuperAdmin(actor)) domainError(403, "super_admin_only", "Only a super admin can do this.");
  assertHoldsAll(actor, role.key ? [...ALL_PERMISSIONS] : role.permissions);
}

function assertAnotherSuperAdminRemains(leaving: MockUser) {
  const others = getDb().users.filter((user) => user.id !== leaving.id && user.isActive && isSuperAdmin(user));
  if (!others.length) domainError(409, "last_super_admin", "A system must keep at least one active super admin.");
}

function validRoleIds(body: { role_ids?: unknown }, required: boolean): string[] {
  if (body.role_ids === undefined) {
    if (required) validationFailed({ role_ids: ["The role ids field must be present."] });
    return [];
  }
  if (!Array.isArray(body.role_ids)) validationFailed({ role_ids: ["The role ids field must be an array."] });
  const ids = body.role_ids as string[];
  const roles = getDb().roles;
  ids.forEach((id, index) => {
    if (!roles.some((role) => role.id === id)) validationFailed({ [`role_ids.${index}`]: ["The selected role is invalid."] });
  });
  return [...new Set(ids)];
}

function validPermissions(value: unknown): string[] {
  if (!Array.isArray(value)) validationFailed({ permissions: ["The permissions field must be an array."] });
  const keys = value as string[];
  keys.forEach((key, index) => {
    if (!ALL_PERMISSIONS.includes(key as Permission)) validationFailed({ [`permissions.${index}`]: ["The selected permission is invalid."] });
  });
  return [...new Set(keys)];
}

function assertRoleName(name: unknown, excludeId?: string) {
  if (typeof name !== "string" || !name.trim()) validationFailed({ name: ["The name field is required."] });
  if (name.length > 100) validationFailed({ name: ["The name field must not be greater than 100 characters."] });
  const clash = getDb().roles.some((role) => role.id !== excludeId && role.name.toLowerCase() === name.trim().toLowerCase());
  if (clash) validationFailed({ name: ["The name has already been taken."] });
}

/** Temporary password like Str::password(20). */
function temporaryPassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

export const PERMISSION_CATALOG = ALL_PERMISSIONS.map((key) => ({ key, description: PERMISSION_LABELS[key] }));

export const adminRoutes: MockRoute[] = [
  // Users ------------------------------------------------------------------
  {
    method: "GET",
    pattern: "/users",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.usersView);
      const users = [...getDb().users].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      return laravelPage(users.map(toApiUser), request.query);
    },
  },
  {
    method: "GET",
    pattern: "/users/:id",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.usersView);
      return { data: toApiUser(findUser(request.params.id)) };
    },
  },
  {
    method: "POST",
    pattern: "/users",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.usersCreate);
      const body = bodyOf<{ name?: string; email?: string; role_ids?: unknown }>(request);
      requireFields(body as Record<string, unknown>, ["name", "email"]);
      const email = body.email!.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) validationFailed({ email: ["The email field must be a valid email address."] });
      const db = getDb();
      if (db.users.some((user) => user.email.toLowerCase() === email)) validationFailed({ email: ["The email has already been taken."] });
      const roleIds = validRoleIds(body, false);
      const actor = actorOf(request);
      if (roleIds.length) {
        if (!permissionsOf(actor).includes(PERMISSIONS.rolesAssign)) {
          domainError(403, "insufficient_privileges", "You cannot grant or change permissions you do not hold.");
        }
        roleIds.forEach((id) => assertCanControlRole(actor, findRole(id)));
      }
      const timestamp = nowISO();
      const user: MockUser = {
        id: newId("user"),
        name: body.name!.trim(),
        email,
        roleIds,
        isActive: true,
        lastLoginAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const password = temporaryPassword();
      db.users.push(user);
      db.credentials[user.email] = password;
      logActivityEntry(request, "created user account for", user.name, "Users");
      persistDb();
      return { data: toApiUser(user), temporary_password: password };
    },
  },
  {
    method: "PUT",
    pattern: "/users/:id/roles",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.rolesAssign);
      const actor = actorOf(request);
      const target = findUser(request.params.id);
      const wanted = validRoleIds(bodyOf<{ role_ids?: unknown }>(request), true);
      const current = target.roleIds;
      const changed = [...wanted.filter((id) => !current.includes(id)), ...current.filter((id) => !wanted.includes(id))];
      if (changed.length) {
        changed.forEach((id) => assertCanControlRole(actor, findRole(id)));
        const losesSuperAdmin = current.filter((id) => !wanted.includes(id)).some((id) => findRole(id).key === "super_admin");
        if (losesSuperAdmin) assertAnotherSuperAdminRemains(target);
        target.roleIds = wanted;
        target.updatedAt = nowISO();
        logActivityEntry(request, "changed roles of", target.name, "Users");
        persistDb();
      }
      return { data: toApiUser(target) };
    },
  },
  ...(["activate", "deactivate"] as const).map<MockRoute>((action) => ({
    method: "POST",
    pattern: `/users/:id/${action}`,
    handler: (request) => {
      requirePermission(request, PERMISSIONS.usersDeactivate);
      const actor = actorOf(request);
      const target = findUser(request.params.id);
      if (target.id === actor.id) domainError(409, "self_action", "You cannot do this to your own account.");
      const active = action === "activate";
      if (!active && isSuperAdmin(target)) assertAnotherSuperAdminRemains(target);
      if (target.isActive !== active) {
        target.isActive = active;
        target.updatedAt = nowISO();
        if (!active) {
          // Deactivating revokes every token of the user.
          const db = getDb();
          Object.entries(db.sessions).forEach(([token, userId]) => {
            if (userId === target.id) delete db.sessions[token];
          });
        }
        logActivityEntry(request, `${action}d account of`, target.name, "Users");
        persistDb();
      }
      return { data: toApiUser(target) };
    },
  })),

  // Roles and permissions ------------------------------------------------------
  {
    method: "GET",
    pattern: "/permissions",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.rolesView);
      return { data: PERMISSION_CATALOG };
    },
  },
  {
    method: "GET",
    pattern: "/roles",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.rolesView);
      const roles = [...getDb().roles].sort(
        (a, b) => Number(a.key === null) - Number(b.key === null) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      );
      return laravelPage(roles.map(toApiRole), request.query);
    },
  },
  {
    method: "GET",
    pattern: "/roles/:id",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.rolesView);
      return { data: toApiRole(findRole(request.params.id)) };
    },
  },
  {
    method: "POST",
    pattern: "/roles",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.rolesManage);
      const body = bodyOf<{ name?: string; description?: string | null; permissions?: unknown }>(request);
      assertRoleName(body.name);
      if (body.permissions === undefined) validationFailed({ permissions: ["The permissions field must be present."] });
      const permissions = validPermissions(body.permissions);
      if ((body.description ?? "").length > 500) validationFailed({ description: ["The description field must not be greater than 500 characters."] });
      assertHoldsAll(actorOf(request), permissions);
      const timestamp = nowISO();
      const role: MockRole = {
        id: newId("role"),
        key: null,
        name: body.name!.trim(),
        description: body.description || null,
        permissions,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      getDb().roles.push(role);
      logActivityEntry(request, "created role", role.name, "Roles");
      persistDb();
      return { data: toApiRole(role) };
    },
  },
  {
    method: "PATCH",
    pattern: "/roles/:id",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.rolesManage);
      const role = findRole(request.params.id);
      if (role.key) domainError(409, "built_in_role", "Built-in roles cannot be edited or deleted.");
      const actor = actorOf(request);
      assertCanControlRole(actor, role);
      const body = bodyOf<{ name?: string; description?: string | null; permissions?: unknown }>(request);
      if (body.name !== undefined) assertRoleName(body.name, role.id);
      if ((body.description ?? "").length > 500) validationFailed({ description: ["The description field must not be greater than 500 characters."] });
      const permissions = body.permissions === undefined ? undefined : validPermissions(body.permissions);
      if (permissions) assertHoldsAll(actor, permissions);
      Object.assign(role, {
        name: body.name?.trim() ?? role.name,
        description: body.description === undefined ? role.description : body.description || null,
        permissions: permissions ?? role.permissions,
        updatedAt: nowISO(),
      });
      logActivityEntry(request, "updated role", role.name, "Roles");
      persistDb();
      return { data: toApiRole(role) };
    },
  },
  {
    method: "DELETE",
    pattern: "/roles/:id",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.rolesManage);
      const db = getDb();
      const role = findRole(request.params.id);
      if (role.key) domainError(409, "built_in_role", "Built-in roles cannot be edited or deleted.");
      assertCanControlRole(actorOf(request), role);
      if (db.users.some((user) => user.roleIds.includes(role.id))) {
        domainError(409, "role_in_use", "This role is still assigned to users. Remove it from them first.");
      }
      db.roles = db.roles.filter((item) => item.id !== role.id);
      logActivityEntry(request, "deleted role", role.name, "Roles");
      persistDb();
      return null;
    },
  },

  // Settings --------------------------------------------------------------------
  { method: "GET", pattern: "/settings", handler: () => getDb().settings },
  {
    method: "PUT",
    pattern: "/settings",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.settingsManage);
      const body = bodyOf<Partial<SystemSettings>>(request);
      requireFields(body as Record<string, unknown>, ["organizationName", "currency", "poPrefix", "requisitionPrefix", "defaultWarehouseId"]);
      const db = getDb();
      db.settings = { ...db.settings, ...body, updatedAt: nowISO() };
      logActivityEntry(request, "updated", "system settings", "Settings");
      persistDb();
      return db.settings;
    },
  },
  {
    method: "POST",
    pattern: "/settings/reset-demo-data",
    handler: (request) => {
      requirePermission(request, PERMISSIONS.settingsManage);
      resetDb();
      return { message: "Demo data restored." };
    },
  },

  // Notifications ----------------------------------------------------------------
  {
    method: "GET",
    pattern: "/notifications",
    handler: () => [...getDb().notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  },
  {
    method: "PATCH",
    pattern: "/notifications/:id/read",
    handler: ({ params }) => {
      const notification = getDb().notifications.find((item) => item.id === params.id) ?? notFound("Notification");
      notification.read = true;
      persistDb();
      return notification;
    },
  },
  {
    method: "POST",
    pattern: "/notifications/read-all",
    handler: () => {
      getDb().notifications.forEach((item) => {
        item.read = true;
      });
      persistDb();
      return { message: "All notifications marked as read." };
    },
  },
];
