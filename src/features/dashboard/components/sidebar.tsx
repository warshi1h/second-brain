"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandLogo } from "@/components/ui/brand-mark";
import { AppIcon } from "@/components/ui/icons";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { DASHBOARD_NAV_ITEMS } from "@/features/dashboard/nav-items";

interface SidebarContentProps {
  readonly userEmail: string | null;
  readonly onNavigate?: () => void;
}

function isRouteActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") {
    return pathname === "/dashboard";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarContent({
  userEmail,
  onNavigate,
}: SidebarContentProps) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col justify-between px-4 py-6">
      <div className="space-y-8">
        <div className="px-1.5">
          <Link
            href="/dashboard"
            aria-label="Second Brain Workspace"
            onClick={onNavigate}
            className="inline-flex rounded-md px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface-muted)]"
          >
            <BrandLogo size="md" subtitle="research studio" />
          </Link>
        </div>

        <nav aria-label="Dashboard navigation" className="space-y-1">
          <p className="px-2.5 pb-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--text-subtle)]">
            Menu
          </p>
          {DASHBOARD_NAV_ITEMS.map((item) => {
            const isActive = isRouteActive(pathname, item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className={`group relative flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface-muted)] ${
                  isActive
                    ? "bg-[var(--bg-periwinkle)] text-[var(--accent-cobalt-ink)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-surface)]/70 hover:text-[var(--text-ink)]"
                }`}
              >
                {isActive ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-[var(--accent-cobalt)]"
                  />
                ) : null}
                <AppIcon
                  name={item.icon}
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    isActive
                      ? "text-[var(--accent-cobalt)]"
                      : "text-[var(--text-subtle)] group-hover:text-[var(--text-ink)]"
                  }`}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Quiet colophon footer without unnecessary nested cards */}
      <div className="space-y-3.5 border-t border-[var(--border-hairline)] pt-4">
        <div className="space-y-0.5 px-1">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-subtle)]">
            Signed in as
          </p>
          <p
            className="truncate text-xs font-medium text-[var(--text-ink)]"
            title={userEmail ?? undefined}
          >
            {userEmail ?? "Authenticated user"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1">
            <SignOutButton />
          </div>
          <ThemeToggle compact />
        </div>

        <Link
          href="/"
          onClick={onNavigate}
          className="inline-flex w-full items-center justify-between rounded-md px-1.5 py-1 text-xs text-[var(--text-muted)] transition-colors hover:text-[var(--text-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)]"
        >
          <span>Back to product page</span>
          <span aria-hidden="true">→</span>
        </Link>
      </div>
    </div>
  );
}
