import Link from "next/link";
import { ArrowLeft, KeyRound } from "lucide-react";

/**
 * The SIMS backend has no self-service password reset (no forgot/reset
 * endpoints). In real mode an administrator creates a new account password.
 */
export function PasswordResetUnavailable() {
  return (
    <div role="status">
      <Link href="/login" className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Back to sign in
      </Link>
      <div className="mb-4 inline-flex rounded-full bg-brand-50 p-3 text-brand-700">
        <KeyRound className="h-6 w-6" />
      </div>
      <h2 className="text-2xl font-bold text-ink">Forgot your password?</h2>
      <p className="mt-2 text-sm text-muted">
        Password reset by email is not available yet. Ask a SIMS administrator to help you regain access. Once you are signed in, you can change
        your password from My profile.
      </p>
    </div>
  );
}
