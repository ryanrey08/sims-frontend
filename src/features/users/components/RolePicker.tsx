"use client";

import { Lock } from "lucide-react";
import { ErrorState } from "@/components/common/States";
import { Checkbox } from "@/components/ui/Checkbox";
import { Skeleton } from "@/components/ui/Skeleton";
import { useGetRolesQuery } from "@/services/api/endpoints/rolesApi";

/** Multi-select of this system's roles. A SIMS user can hold several roles. */
export function RolePicker({
  value,
  onChange,
  disabled,
}: {
  value: string[];
  onChange: (roleIds: string[]) => void;
  disabled?: boolean;
}) {
  const { data, isLoading, error, refetch } = useGetRolesQuery();
  if (isLoading) return <Skeleton className="h-24" />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const roles = data?.data ?? [];
  if (!roles.length) return <p className="text-sm text-muted">No roles exist yet.</p>;
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {roles.map((role) => (
        <Checkbox
          key={role.id}
          id={`role-${role.id}`}
          disabled={disabled}
          label={
            <span className="inline-flex items-center gap-1.5">
              {role.name}
              {role.isSystem && <Lock className="h-3 w-3 text-muted" aria-label="Built-in role" />}
            </span>
          }
          description={role.description || `${role.permissions.length} permissions`}
          checked={value.includes(role.id)}
          onChange={(event) =>
            onChange(event.target.checked ? [...value, role.id] : value.filter((id) => id !== role.id))
          }
        />
      ))}
    </div>
  );
}
