"use client";

import { useCallback } from "react";
import type { Permission } from "@/constants/permissions";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectPermissionSet } from "@/store/features/authSlice";

/** Returns a checker for the signed-in user's permissions. */
export function usePermissions() {
  const permissions = useAppSelector(selectPermissionSet);
  const can = useCallback(
    (permission?: Permission | Permission[]) => {
      if (!permission) return true;
      const required = Array.isArray(permission) ? permission : [permission];
      return required.some((item) => permissions.has(item));
    },
    [permissions],
  );
  return { can, permissions };
}

/**
 * Whether the signed-in user holds one of the backend's own permissions (real mode). A super
 * admin holds them all; in mock mode, or without backend grants, `fallback` decides.
 */
export function useBackendGrant() {
  const user = useAppSelector((state) => state.auth.user);
  return useCallback(
    (grant: string | undefined, fallback: boolean) => {
      if (!grant || !user?.grants) return fallback;
      return Boolean(user.isSuperAdmin) || user.grants.includes(grant);
    },
    [user],
  );
}
