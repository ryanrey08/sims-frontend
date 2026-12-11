"use client";

import Link from "next/link";
import { Pencil } from "lucide-react";
import { Can } from "@/components/common/Can";
import { ProfileHeader } from "@/components/common/ProfileHeader";
import { QueryBoundary } from "@/components/common/QueryBoundary";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { PERMISSIONS, permissionLabel } from "@/constants/permissions";
import { useBreadcrumbLabel } from "@/hooks/useBreadcrumbLabel";
import { usePermissions } from "@/hooks/usePermission";
import { formatDateTime } from "@/lib/utils/format";
import { useGetRolesQuery } from "@/services/api/endpoints/rolesApi";
import { useGetUserQuery } from "@/services/api/endpoints/usersApi";
import type { User } from "@/types/models";

function UserDetail({ user }: { user: User }) {
  const { can } = usePermissions();
  // Role permissions come from the role list, which needs roles.view.
  const { data: roles } = useGetRolesQuery(undefined, { skip: !can(PERMISSIONS.rolesView) });
  const held = new Set(user.roles.map((role) => role.id));
  const permissions = [...new Set((roles?.data ?? []).filter((role) => held.has(role.id)).flatMap((role) => role.permissions))];
  return (
    <>
      <ProfileHeader
        name={user.name}
        subtitle={user.email}
        badges={<StatusBadge status={user.status} />}
        meta={[
          { label: "Roles", value: user.roleName },
          { label: "Last sign-in", value: user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "Never" },
          { label: "Created", value: formatDateTime(user.createdAt) },
        ]}
        actions={
          <Can permission={PERMISSIONS.rolesAssign}>
            <ButtonLink href={`/users/${user.id}/edit`} variant="secondary" leftIcon={<Pencil className="h-4 w-4" />}>Edit roles</ButtonLink>
          </Can>
        }
      />
      <Card>
        <CardHeader title="Roles and effective permissions" description={user.roles.length ? undefined : "This user has no role and cannot use any module."} />
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {user.roles.map((role) =>
              can(PERMISSIONS.rolesView) ? (
                <Link key={role.id} href={`/roles/${role.id}`} className="text-sm font-medium text-brand-700 hover:underline">{role.name}</Link>
              ) : (
                <Badge key={role.id} tone="neutral">{role.name}</Badge>
              ),
            )}
          </div>
          {roles && (
            <div className="flex flex-wrap gap-2">
              {permissions.map((permission) => (
                <Badge key={permission} tone="brand">{permissionLabel(permission)}</Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}

export function UserDetailView({ id }: { id: string }) {
  const query = useGetUserQuery(id);
  useBreadcrumbLabel(id, query.data?.name);
  return <QueryBoundary {...query}>{(user) => <UserDetail user={user} />}</QueryBoundary>;
}
