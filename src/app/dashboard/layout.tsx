import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/features/dashboard/components/dashboard-shell";
import { isRecoverySessionPending } from "@/lib/auth/recovery";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Dashboard · Second Brain",
  description:
    "Workspace shell for Second Brain — personal AI-powered knowledge management.",
};

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (!getSupabaseEnv()) {
    redirect("/login?error=unconfigured");
  }

  const [cookieStore, supabase] = await Promise.all([cookies(), createClient()]);
  const [{ data: claimsData, error: claimsError }, { data: { user }, error }] =
    await Promise.all([supabase.auth.getClaims(), supabase.auth.getUser()]);

  if (error || !user) {
    redirect("/login?error=session_expired");
  }

  if (
    isRecoverySessionPending(
      cookieStore.getAll(),
      !claimsError ? claimsData?.claims : null,
    )
  ) {
    redirect("/reset-password");
  }

  return (
    <DashboardShell userEmail={user.email ?? null}>{children}</DashboardShell>
  );
}
