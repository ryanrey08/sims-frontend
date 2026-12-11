"use client";

import { Users as UsersIcon } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Pencil, Plus, Power } from "lucide-react";
import { Can } from "@/components/common/Can";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { DataTable, type Column } from "@/components/tables/DataTable";
import { RowActions } from "@/components/tables/RowActions";
import { Avatar } from "@/components/ui/Avatar";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Card } from "@/components/ui/Card";
import { PERMISSIONS } from "@/constants/permissions";
import { useListState } from "@/hooks/useListState";
import { usePermissions } from "@/hooks/usePermission";
import { useToast } from "@/hooks/useToast";
import { useAppSelector } from "@/lib/redux/hooks";
import { formatRelative } from "@/lib/utils/format";
import { useActivateUserMutation, useDeactivateUserMutation, useGetUsersQuery } from "@/services/api/endpoints/usersApi";
import { selectCurrentUser } from "@/store/features/authSlice";
import type { User } from "@/types/models";

export function UsersListView() {
  const router = useRouter();
  const toast = useToast();
  const me = useAppSelector(selectCurrentUser);
  const { can } = usePermissions();
  const canAssign = can(PERMISSIONS.rolesAssign);
  const canDeactivate = can(PERMISSIONS.usersDeactivate);
  // The backend lists users by creation date and only paginates (no search, filters or sorting).
  const list = useListState();
  const { data, isLoading, isFetching, error, refetch } = useGetUsersQuery({ page: list.page, pageSize: list.pageSize });
  const [activate] = useActivateUserMutation();
  const [deactivate, { isLoading: deactivating }] = useDeactivateUserMutation();
  const [toDeactivate, setToDeactivate] = useState<User | null>(null);

  const reactivate = async (user: User) => {
    try {
      await activate(user.id).unwrap();
      toast.success("User activated", user.name);
    } catch (statusError) {
      toast.error("Could not activate user", statusError);
    }
  };

  const columns: Column<User>[] = [
    { key: "name", header: "User", cell: (row) => (
      <div className="flex items-center gap-3">
        <Avatar name={row.name} size="sm" />
        <div className="min-w-0">
          <p className="truncate font-medium">{row.name}{row.id === me?.id && <span className="ml-2 text-xs text-muted">(you)</span>}</p>
          <p className="truncate text-xs text-muted">{row.email}</p>
        </div>
      </div>
    ) },
    { key: "roleName", header: "Roles", cell: (row) => row.roleName },
    { key: "lastLoginAt", header: "Last sign-in", hideOnMobile: true, cell: (row) => (row.lastLoginAt ? formatRelative(row.lastLoginAt) : "Never") },
    { key: "status", header: "Status", cell: (row) => <StatusBadge status={row.status} /> },
    {
      key: "actions",
      header: "",
      align: "right",
      hideOnMobile: true,
      cell: (row) => (
        <RowActions
          label={row.name}
          actions={[
            { label: "View", icon: Eye, onSelect: () => router.push(`/users/${row.id}`) },
            { label: "Edit roles", icon: Pencil, onSelect: () => router.push(`/users/${row.id}/edit`), hidden: !canAssign },
            {
              label: row.status === "active" ? "Deactivate" : "Activate",
              icon: Power,
              danger: row.status === "active",
              onSelect: () => (row.status === "active" ? setToDeactivate(row) : reactivate(row)),
              hidden: !canDeactivate || row.id === me?.id,
            },
          ]}
        />
      ),
    },
  ];

  return (
    <>
      <PageHeader
        icon={UsersIcon}
        title="Users"
        description="Accounts that can sign in to SIMS, with their roles."
        actions={
          <Can permission={PERMISSIONS.usersCreate}>
            <ButtonLink href="/users/new" leftIcon={<Plus className="h-4 w-4" />}>Add user</ButtonLink>
          </Can>
        }
      />
      <Card>
        <DataTable
          caption="Users"
          columns={columns}
          rows={data?.data}
          rowKey={(row) => row.id}
          loading={isLoading}
          fetching={isFetching}
          error={error}
          onRetry={refetch}
          meta={data?.meta}
          onPageChange={list.setPage}
          onPageSizeChange={list.setPageSize}
          onRowClick={(row) => router.push(`/users/${row.id}`)}
        />
      </Card>
      <ConfirmDialog
        open={Boolean(toDeactivate)}
        title="Deactivate user?"
        description={toDeactivate && `${toDeactivate.name} will be signed out everywhere and can no longer sign in. You can activate them again later.`}
        confirmLabel="Deactivate"
        loading={deactivating}
        onConfirm={async () => {
          if (!toDeactivate) return;
          try {
            await deactivate(toDeactivate.id).unwrap();
            toast.success("User deactivated", toDeactivate.name);
          } catch (statusError) {
            toast.error("Could not deactivate user", statusError);
          }
          setToDeactivate(null);
        }}
        onClose={() => setToDeactivate(null)}
      />
    </>
  );
}
