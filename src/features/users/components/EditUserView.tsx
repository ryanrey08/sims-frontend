"use client";

import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { DetailList } from "@/components/common/DetailList";
import { PageHeader } from "@/components/common/PageHeader";
import { QueryBoundary } from "@/components/common/QueryBoundary";
import { FormErrorBanner } from "@/components/forms/FormErrorBanner";
import { FormField, FormSection } from "@/components/forms/FormField";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardFooter } from "@/components/ui/Card";
import { useBreadcrumbLabel } from "@/hooks/useBreadcrumbLabel";
import { useToast } from "@/hooks/useToast";
import { applyServerErrors, nonFieldError } from "@/lib/utils/errors";
import { useGetUserQuery, useSyncUserRolesMutation } from "@/services/api/endpoints/usersApi";
import type { User } from "@/types/models";
import { userRolesSchema, type UserRolesValues } from "../schemas/userSchema";
import { RolePicker } from "./RolePicker";

/**
 * Edit user = change their roles (PUT /users/{id}/roles). The backend has no
 * endpoint to change a user's name or email.
 */
function UserRolesForm({ user }: { user: User }) {
  const router = useRouter();
  const toast = useToast();
  const [syncRoles, syncState] = useSyncUserRolesMutation();
  const {
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<UserRolesValues>({
    resolver: zodResolver(userRolesSchema),
    defaultValues: { roleIds: user.roles.map((role) => role.id) },
  });

  const onSubmit = handleSubmit(async ({ roleIds }) => {
    try {
      const saved = await syncRoles({ id: user.id, roleIds }).unwrap();
      toast.success("Roles updated", `${saved.name}: ${saved.roleName}`);
      router.push(`/users/${saved.id}`);
    } catch (error) {
      if (!applyServerErrors(error, setError, { role_ids: "roleIds" })) toast.error("Could not update roles", error);
    }
  });

  return (
    <>
      <PageHeader title={`Edit ${user.name}`} description="Choose which roles this user holds." />
      <Card>
        <form onSubmit={onSubmit} noValidate>
          <CardContent>
            <FormErrorBanner error={nonFieldError(syncState.error)} />
            <FormSection title="Account" description="Name and email cannot be changed here.">
              <DetailList items={[{ label: "Full name", value: user.name }, { label: "Email", value: user.email }]} />
            </FormSection>
            <FormSection title="Roles" description="You can only add or remove roles whose permissions you hold.">
              <FormField label="Roles" htmlFor="roleIds" error={errors.roleIds?.message}>
                <Controller
                  control={control}
                  name="roleIds"
                  render={({ field }) => <RolePicker value={field.value} onChange={field.onChange} />}
                />
              </FormField>
            </FormSection>
          </CardContent>
          <CardFooter>
            <Button variant="outline" onClick={() => router.back()} disabled={isSubmitting}>Cancel</Button>
            <Button type="submit" loading={isSubmitting} disabled={!isDirty}>Save roles</Button>
          </CardFooter>
        </form>
      </Card>
    </>
  );
}

export function EditUserView({ id }: { id: string }) {
  const query = useGetUserQuery(id);
  useBreadcrumbLabel(id, query.data?.name);
  return <QueryBoundary {...query}>{(user) => <UserRolesForm user={user} />}</QueryBoundary>;
}
