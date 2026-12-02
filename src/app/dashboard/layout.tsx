import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/features/dashboard/components/dashboard-shell";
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

  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/login?error=session_expired");
  }

  return (
    <DashboardShell userEmail={user.email ?? null}>{children}</DashboardShell>
  );
}
