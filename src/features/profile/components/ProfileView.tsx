"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { PageHeader } from "@/components/common/PageHeader";
import { ProfileHeader } from "@/components/common/ProfileHeader";
import { FormField, fieldA11y } from "@/components/forms/FormField";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { permissionLabel } from "@/constants/permissions";
import { useToast } from "@/hooks/useToast";
import { useAppSelector } from "@/lib/redux/hooks";
import { applyServerErrors } from "@/lib/utils/errors";
import { apiConfig } from "@/services/api/apiConfig";
import { useChangePasswordMutation, useUpdateProfileMutation } from "@/services/api/endpoints/authApi";
import { selectCurrentUser } from "@/store/features/authSlice";
import { changePasswordSchema, profileSchema, type ChangePasswordValues, type ProfileValues } from "@/features/auth/schemas/authSchemas";

/** The backend has no endpoint to edit one's own name or email: read-only in real mode. */
const PROFILE_EDITABLE = apiConfig.mode === "mock";

function ProfileForm({ name, email }: { name: string; email: string }) {
  const toast = useToast();
  const [updateProfile] = useUpdateProfileMutation();
  const { register, handleSubmit, setError, reset, formState: { errors, isSubmitting, isDirty } } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name, email },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await updateProfile(values).unwrap();
      reset({ name: saved.name, email: saved.email });
      toast.success("Profile updated");
    } catch (error) {
      if (!applyServerErrors(error, setError)) toast.error("Could not update profile", error);
    }
  });
  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader
          title="Personal details"
          description={PROFILE_EDITABLE ? undefined : "Ask a SIMS administrator to change your name or email."}
        />
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label="Full name" htmlFor="name" required error={errors.name?.message}>
            <Input autoComplete="name" readOnly={!PROFILE_EDITABLE} {...fieldA11y("name", errors.name?.message)} {...register("name")} />
          </FormField>
          <FormField label="Email" htmlFor="email" required error={errors.email?.message}>
            <Input type="email" autoComplete="email" readOnly={!PROFILE_EDITABLE} {...fieldA11y("email", errors.email?.message)} {...register("email")} />
          </FormField>
        </CardContent>
        {PROFILE_EDITABLE && (
          <CardFooter>
            <Button type="submit" loading={isSubmitting} disabled={!isDirty}>Save profile</Button>
          </CardFooter>
        )}
      </form>
    </Card>
  );
}

function PasswordForm() {
  const toast = useToast();
  const [changePassword] = useChangePasswordMutation();
  const { register, handleSubmit, setError, reset, formState: { errors, isSubmitting } } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const onSubmit = handleSubmit(async (values) => {
    try {
      await changePassword(values).unwrap();
      reset();
      toast.success("Password changed", "You were signed out on your other devices.");
    } catch (error) {
      // 401 (token revoked after too many wrong guesses) signs the user out globally.
      const mapped = applyServerErrors(error, setError, {
        current_password: "currentPassword",
        password: "newPassword",
        password_confirmation: "confirmPassword",
      });
      if (!mapped) toast.error("Could not change password", error);
    }
  });
  const err = (name: keyof ChangePasswordValues) => errors[name]?.message;
  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader title="Change password" description="At least 12 characters with upper and lowercase letters, a number and a symbol. Your other sessions are signed out." />
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <FormField label="Current password" htmlFor="currentPassword" required error={err("currentPassword")}>
            <Input type="password" autoComplete="current-password" {...fieldA11y("currentPassword", err("currentPassword"))} {...register("currentPassword")} />
          </FormField>
          <FormField label="New password" htmlFor="newPassword" required error={err("newPassword")}>
            <Input type="password" autoComplete="new-password" {...fieldA11y("newPassword", err("newPassword"))} {...register("newPassword")} />
          </FormField>
          <FormField label="Confirm new password" htmlFor="confirmPassword" required error={err("confirmPassword")}>
            <Input type="password" autoComplete="new-password" {...fieldA11y("confirmPassword", err("confirmPassword"))} {...register("confirmPassword")} />
          </FormField>
        </CardContent>
        <CardFooter>
          <Button type="submit" loading={isSubmitting}>Update password</Button>
        </CardFooter>
      </form>
    </Card>
  );
}

export function ProfileView() {
  const user = useAppSelector(selectCurrentUser);
  if (!user) return null;
  return (
    <>
      <PageHeader title="My profile" description="Your account details and access." />
      <ProfileHeader
        name={user.name}
        subtitle={user.email}
        badges={
          <>
            {user.roles.map((role) => <Badge key={role.id} tone="brand">{role.name}</Badge>)}
            {user.isSuperAdmin && <Badge tone="neutral">Super admin</Badge>}
          </>
        }
        meta={[{ label: "Roles", value: user.roleName }, { label: "Permissions", value: user.permissions.length }]}
      />
      <div className="space-y-6">
        <ProfileForm key={`${user.name}-${user.email}`} name={user.name} email={user.email} />
        <PasswordForm />
        <Card>
          <CardHeader
            title="What you can do"
            description={user.isSuperAdmin ? "Super admins hold every permission." : `Granted by: ${user.roleName}.`}
          />
          <CardContent className="flex flex-wrap gap-2">
            {user.permissions.length === 0 && <p className="text-sm text-muted">No permissions yet. Ask an administrator for a role.</p>}
            {user.permissions.map((permission) => <Badge key={permission} tone="brand">{permissionLabel(permission)}</Badge>)}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
