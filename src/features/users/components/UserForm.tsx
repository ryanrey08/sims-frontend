"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Copy } from "lucide-react";
import { Can } from "@/components/common/Can";
import { PageHeader } from "@/components/common/PageHeader";
import { SuccessDialog } from "@/components/common/SuccessDialog";
import { FormErrorBanner } from "@/components/forms/FormErrorBanner";
import { FormField, FormSection, RequiredNote, fieldA11y } from "@/components/forms/FormField";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardFooter } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PERMISSIONS } from "@/constants/permissions";
import { usePermissions } from "@/hooks/usePermission";
import { useToast } from "@/hooks/useToast";
import { applyServerErrors, nonFieldError } from "@/lib/utils/errors";
import { useCreateUserMutation, type CreatedUser } from "@/services/api/endpoints/usersApi";
import { createUserSchema, type CreateUserValues } from "../schemas/userSchema";
import { RolePicker } from "./RolePicker";

/**
 * Add user: POST /users. The backend generates a temporary password and
 * returns it exactly once, so it is shown here for the admin to hand over.
 */
export function UserForm() {
  const router = useRouter();
  const toast = useToast();
  const { can } = usePermissions();
  const [createUser, createState] = useCreateUserMutation();
  const [created, setCreated] = useState<CreatedUser | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: "", email: "", roleIds: [] },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      // Assigning roles needs roles.assign on top of users.create.
      const roleIds = can(PERMISSIONS.rolesAssign) ? values.roleIds : [];
      setCreated(await createUser({ ...values, roleIds }).unwrap());
    } catch (error) {
      if (!applyServerErrors(error, setError, { role_ids: "roleIds" })) toast.error("Could not create user", error);
    }
  });

  const err = (name: keyof CreateUserValues) => errors[name]?.message;

  const copyPassword = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.temporaryPassword);
      toast.success("Temporary password copied");
    } catch {
      toast.error("Could not copy", "Select the password and copy it manually.");
    }
  };

  return (
    <>
      <PageHeader title="Add user" description="Grant someone access to SIMS. A temporary password is generated for them." />
      <Card>
        <form onSubmit={onSubmit} noValidate>
          <CardContent>
            <FormErrorBanner error={nonFieldError(createState.error)} />
            <RequiredNote />
            <div className="mt-4">
              <FormSection title="Account">
                <FormField label="Full name" htmlFor="name" required error={err("name")}>
                  <Input autoComplete="off" {...fieldA11y("name", err("name"))} {...register("name")} />
                </FormField>
                <FormField label="Email" htmlFor="email" required error={err("email")}>
                  <Input type="email" autoComplete="off" {...fieldA11y("email", err("email"))} {...register("email")} />
                </FormField>
              </FormSection>
              <Can permission={PERMISSIONS.rolesAssign}>
                <FormSection title="Roles" description="Roles control which modules and actions are available. You can only assign roles whose permissions you hold.">
                  <FormField label="Roles" htmlFor="roleIds" error={err("roleIds")}>
                    <Controller
                      control={control}
                      name="roleIds"
                      render={({ field }) => <RolePicker value={field.value} onChange={field.onChange} />}
                    />
                  </FormField>
                </FormSection>
              </Can>
            </div>
          </CardContent>
          <CardFooter>
            <Button variant="outline" onClick={() => router.back()} disabled={isSubmitting}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create user</Button>
          </CardFooter>
        </form>
      </Card>
      <SuccessDialog
        open={Boolean(created)}
        title="User created"
        message="Share this temporary password with the user. It is shown only once."
        details={
          created
            ? [
                { label: "Name", value: created.user.name },
                { label: "Email", value: created.user.email },
                { label: "Roles", value: created.user.roleName },
                { label: "Password", value: <code className="select-all break-all font-mono">{created.temporaryPassword}</code> },
              ]
            : undefined
        }
        actions={
          <>
            <Button variant="outline" leftIcon={<Copy className="h-4 w-4" />} onClick={copyPassword}>Copy password</Button>
            <Button onClick={() => created && router.push(`/users/${created.user.id}`)}>View user</Button>
          </>
        }
        onClose={() => created && router.push(`/users/${created.user.id}`)}
      />
    </>
  );
}
