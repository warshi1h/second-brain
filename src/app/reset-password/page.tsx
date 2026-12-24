import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { ResetPasswordForm } from "@/features/auth/components/reset-password-form";
import { isRecoverySessionPending } from "@/lib/auth/recovery";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Choose a new password · Second Brain",
  description:
    "Set a new password for your Second Brain account using a verified recovery session.",
};

interface ResetPasswordPageProps {
  readonly searchParams: Promise<{
    readonly code?: string;
    readonly error?: string;
    readonly error_code?: string;
  }>;
}

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const params = await searchParams;
  const initialCode =
    typeof params.code === "string" && params.code.trim().length > 0
      ? params.code.trim()
      : null;
  const initialErrorCode =
    typeof params.error_code === "string" && params.error_code.trim().length > 0
      ? params.error_code.trim()
      : typeof params.error === "string" && params.error.trim().length > 0
        ? params.error.trim()
        : null;

  let hasServerRecoverySession = false;

  if (!initialErrorCode && getSupabaseEnv()) {
    const cookieStore = await cookies();
    const supabase = await createClient();
    const [{ data: claimsData, error: claimsError }, { data: userData, error: userError }] =
      await Promise.all([
        supabase.auth.getClaims(),
        supabase.auth.getUser(),
      ]);

    const claims = !claimsError ? claimsData?.claims : null;
    if (
      !userError &&
      userData.user &&
      isRecoverySessionPending(cookieStore.getAll(), claims)
    ) {
      hasServerRecoverySession = true;
    }
  }

  return (
    <AuthShell
      title="Set a new password"
      description="Choose a strong new password for your Second Brain account."
      footerText="Remembered your password?"
      footerLinkLabel="Sign in"
      footerLinkHref="/login"
    >
      <ResetPasswordForm
        hasServerRecoverySession={hasServerRecoverySession}
        initialCode={initialCode}
        initialErrorCode={initialErrorCode}
      />
    </AuthShell>
  );
}
