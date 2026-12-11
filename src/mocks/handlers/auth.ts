import { getDb, newId, nowISO, persistDb } from "../database/db";
import { toApiCurrentUser } from "./backendShapes";
import { bodyOf, MockHttpError, requireFields, validationFailed, type MockRequest, type MockRoute } from "./utils";

/**
 * Mirrors SystemAuthController (backend-api). Profile editing and password
 * reset are mock-only conveniences: the backend has no such endpoints.
 */

/** Same lifetime as the backend default (API_TOKEN_TTL_MINUTES = 720). */
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

function currentUser(request: MockRequest) {
  const user = request.userId ? getDb().users.find((item) => item.id === request.userId) : undefined;
  if (!user) throw new MockHttpError(401, "Authentication is required.");
  return user;
}

export const authRoutes: MockRoute[] = [
  {
    method: "POST",
    pattern: "/auth/login",
    public: true,
    handler: (request) => {
      const body = bodyOf<{ email: string; password: string }>(request);
      requireFields(body, ["email", "password"]);
      const db = getDb();
      const email = body.email.trim().toLowerCase();
      const user = db.users.find((item) => item.email.toLowerCase() === email);
      // Like the backend: one 422 for unknown email, wrong password and inactive account.
      if (!user || db.credentials[user.email] !== body.password || !user.isActive) {
        validationFailed({ email: ["These credentials do not match our records."] });
      }
      const token = `mock.${newId("token")}`;
      db.sessions[token] = user.id;
      user.lastLoginAt = nowISO();
      persistDb();
      return {
        token_type: "Bearer",
        access_token: token,
        expires_at: new Date(Date.now() + TOKEN_TTL_MS).toISOString(),
        user: toApiCurrentUser(user),
      };
    },
  },
  {
    method: "POST",
    pattern: "/auth/logout",
    public: true,
    handler: () => null,
  },
  { method: "GET", pattern: "/auth/me", handler: (request) => ({ data: toApiCurrentUser(currentUser(request)) }) },
  {
    method: "PUT",
    pattern: "/auth/password",
    handler: (request) => {
      const body = bodyOf<{ current_password?: string; password?: string; password_confirmation?: string }>(request);
      requireFields(body as Record<string, unknown>, ["current_password", "password"]);
      const db = getDb();
      const user = currentUser(request);
      if (body.password !== body.password_confirmation) {
        validationFailed({ password: ["The password field confirmation does not match."] });
      }
      if (body.password === body.current_password) {
        validationFailed({ password: ["The password field and current password must be different."] });
      }
      if (db.credentials[user.email] !== body.current_password) {
        validationFailed({ current_password: ["The password is incorrect."] });
      }
      db.credentials[user.email] = body.password!;
      persistDb();
      return null;
    },
  },
  {
    method: "PUT",
    pattern: "/auth/profile",
    handler: (request) => {
      const body = bodyOf<{ name: string; email: string }>(request);
      requireFields(body, ["name", "email"]);
      const db = getDb();
      const user = currentUser(request);
      const clash = db.users.some((item) => item.id !== user.id && item.email.toLowerCase() === body.email.toLowerCase());
      if (clash) validationFailed({ email: ["The email has already been taken."] });
      if (user.email !== body.email) {
        db.credentials[body.email] = db.credentials[user.email];
        delete db.credentials[user.email];
      }
      Object.assign(user, { name: body.name, email: body.email, updatedAt: nowISO() });
      persistDb();
      return { data: toApiCurrentUser(user) };
    },
  },
  {
    method: "POST",
    pattern: "/auth/forgot-password",
    public: true,
    handler: (request) => {
      const body = bodyOf<{ email: string }>(request);
      requireFields(body, ["email"]);
      const db = getDb();
      const user = db.users.find((item) => item.email.toLowerCase() === body.email.toLowerCase());
      if (user) {
        // In mock mode the reset token is "demo-reset-token" so the reset page can be tried end to end.
        db.resetTokens["demo-reset-token"] = user.email;
        persistDb();
      }
      // Same response whether or not the account exists, to avoid account enumeration.
      return { message: "If an account exists for that email, a reset link has been sent." };
    },
  },
  {
    method: "POST",
    pattern: "/auth/reset-password",
    public: true,
    handler: (request) => {
      const body = bodyOf<{ token: string; password: string }>(request);
      requireFields(body, ["token", "password"]);
      const db = getDb();
      const email = db.resetTokens[body.token];
      if (!email) throw new MockHttpError(400, "This reset link is invalid or has expired.");
      db.credentials[email] = body.password;
      delete db.resetTokens[body.token];
      persistDb();
      return { message: "Your password has been reset. You can now sign in." };
    },
  },
];
