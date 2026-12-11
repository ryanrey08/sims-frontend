import { z } from "zod";
import { emailField, requiredString } from "@/schemas/common";

/** POST /users (StoreSystemUserRequest): name ≤ 255, email unique, up to 20 roles. */
export const createUserSchema = z.object({
  name: requiredString("Full name", 255),
  email: emailField.pipe(z.string().max(255, "Email must be at most 255 characters.")),
  roleIds: z.array(z.string()).max(20, "Choose at most 20 roles."),
});
export type CreateUserValues = z.infer<typeof createUserSchema>;

/** PUT /users/{id}/roles (SyncUserRolesRequest): may be empty. */
export const userRolesSchema = z.object({
  roleIds: z.array(z.string()).max(20, "Choose at most 20 roles."),
});
export type UserRolesValues = z.infer<typeof userRolesSchema>;
