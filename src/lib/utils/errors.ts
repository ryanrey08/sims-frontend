import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { ApiError } from "@/types/api";

export function isApiError(error: unknown): error is ApiError {
  return typeof error === "object" && error !== null && "message" in error && "status" in error;
}

export function getErrorMessage(error: unknown, fallback = "Something went wrong. Please try again.") {
  if (isApiError(error)) return error.message || fallback;
  if (error instanceof Error) return error.message;
  return fallback;
}

/** snake_case / dotted backend field → camelCase form field ("current_password" → "currentPassword", "role_ids.0" → "roleIds"). */
function toFormField(field: string) {
  return field.split(".")[0].replace(/_([a-z])/g, (_match, char: string) => char.toUpperCase());
}

/**
 * Copies server-side validation errors onto React Hook Form fields. Backend keys
 * are converted to camelCase; `fieldMap` renames them further (e.g. { password: "newPassword" }).
 * Returns true if any were applied.
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fieldMap: Record<string, Path<T>> = {},
) {
  if (!isApiError(error) || !error.errors) return false;
  let applied = false;
  for (const [field, messages] of Object.entries(error.errors)) {
    if (messages?.length) {
      const target = fieldMap[field] ?? fieldMap[field.split(".")[0]] ?? (toFormField(field) as Path<T>);
      setError(target, { type: "server", message: messages[0] });
      applied = true;
    }
  }
  return applied;
}

/** Returns the error only when it is not a field-level validation error (those are shown inline). */
export function nonFieldError(error: unknown) {
  if (!error) return null;
  return isApiError(error) && error.errors ? null : error;
}
