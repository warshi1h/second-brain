import type { Metadata } from "next";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { SignupForm } from "@/features/auth/components/signup-form";

export const metadata: Metadata = {
  title: "Create account · Second Brain",
  description: "Create a Second Brain account to organize and query your notes.",
};

export default function SignupPage() {
  return (
    <AuthShell
      title="Create your account"
      description="Start organizing your notes and documents in one workspace."
      footerText="Already have an account?"
      footerLinkLabel="Sign in"
      footerLinkHref="/login"
    >
      <SignupForm />
    </AuthShell>
  );
}
