import type { Metadata } from "next";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { LoginForm } from "@/features/auth/components/login-form";
import { sanitizeNextPath } from "@/lib/auth/redirect";

export const metadata: Metadata = {
  title: "Sign in · Second Brain",
  description: "Sign in to access your Second Brain workspace.",
};

const LOGIN_ERROR_MESSAGES: Record<string, string> = {
  confirmation_failed:
    "Your confirmation link is invalid or has expired. Please sign in or request a new confirmation email.",
  session_expired:
    "Your session has expired or is no longer valid. Please sign in again.",
  unconfigured:
    "Authentication is not configured yet. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local.",
};

interface LoginPageProps {
  readonly searchParams: Promise<{
    next?: string;
    error?: string;
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next, "/dashboard");
  const initialErrorMessage = params.error
    ? LOGIN_ERROR_MESSAGES[params.error]
    : undefined;

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to access your personal knowledge workspace."
      footerText="Don't have an account?"
      footerLinkLabel="Create one"
      footerLinkHref="/signup"
    >
      <LoginForm
        nextPath={nextPath}
        initialErrorMessage={initialErrorMessage}
      />
    </AuthShell>
  );
}
