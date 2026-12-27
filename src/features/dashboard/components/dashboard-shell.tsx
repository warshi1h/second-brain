"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BrandLogo } from "@/components/ui/brand-mark";
import { CloseIcon, MenuIcon } from "@/components/ui/icons";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { SidebarContent } from "@/features/dashboard/components/sidebar";

interface DashboardShellProps {
  readonly userEmail: string | null;
  readonly children: React.ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function DashboardShell({ userEmail, children }: DashboardShellProps) {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  const closeDrawer = useCallback(() => {
    setIsDrawerOpen(false);
    requestAnimationFrame(() => {
      menuButtonRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!isDrawerOpen) {
      return;
    }

    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDrawer();
        return;
      }

      if (event.key === "Tab" && drawerRef.current) {
        const focusable = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        );
        if (focusable.length === 0) {
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) {
          return;
        }

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isDrawerOpen, closeDrawer]);

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      {/* Desktop persistent Linen editorial rail */}
      <aside
        aria-label="Primary sidebar"
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-[var(--border-hairline)] lg:bg-[var(--bg-surface-muted)]"
      >
        <SidebarContent userEmail={userEmail} />
      </aside>

      {/* Mobile & tablet slide-over drawer */}
      {isDrawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            aria-hidden="true"
            onClick={closeDrawer}
            className="fixed inset-0 bg-[var(--bg-overlay)]"
          />
          <div
            id="mobile-dashboard-drawer"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Dashboard navigation"
            className="relative flex h-full w-72 max-w-[85vw] flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] shadow-[var(--shadow-dialog)]"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-subtle)]">
                Navigation
              </span>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closeDrawer}
                aria-label="Close navigation menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <SidebarContent
                userEmail={userEmail}
                onNavigate={() => setIsDrawerOpen(false)}
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* Main content area with generous editorial whitespace */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Mobile & tablet sticky top bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-topbar)] px-4 py-3 backdrop-blur-sm lg:hidden">
          <Link
            href="/dashboard"
            aria-label="Second Brain Workspace"
            className="rounded-md px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
          >
            <BrandLogo size="sm" />
          </Link>

          <div className="flex items-center gap-2">
            <ThemeToggle compact />
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={isDrawerOpen}
              aria-controls="mobile-dashboard-drawer"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-ink)] transition-colors hover:border-[var(--accent-cobalt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
            >
              <MenuIcon className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-7 sm:px-8 lg:px-12 lg:py-10">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
