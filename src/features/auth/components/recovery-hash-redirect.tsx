"use client";

import { useEffect, useState } from "react";
import { extractRecoveryRedirectFromHash } from "@/lib/auth/recovery";

/**
 * Inspects URL hash fragments on `/` when Supabase redirects a recovery flow
 * to the project Site URL (`#access_token=...&type=recovery`), forwarding it
 * exclusively to `/reset-password` while keeping tokens out of query strings.
 */
export function RecoveryHashRedirect() {
  const [isRedirecting, setIsRedirecting] = useState(false);

  useEffect(() => {
    const target = extractRecoveryRedirectFromHash(window.location.hash);
    if (!target) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      setIsRedirecting(true);
      window.location.replace(target);
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, []);

  if (!isRedirecting) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-canvas)]/95 px-6 text-center text-sm text-[var(--text-ink)]"
    >
      <div className="space-y-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-5 shadow-[var(--shadow-dialog)]">
        <p className="font-serif text-base font-medium text-[var(--text-ink)]">
          Opening password reset...
        </p>
        <p className="font-mono text-xs text-[var(--text-muted)]">
          Verifying your recovery link securely.
        </p>
      </div>
    </div>
  );
}
