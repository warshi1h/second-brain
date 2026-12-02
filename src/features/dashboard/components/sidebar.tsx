"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import {
  AppIcon,
  BrainIcon,
  UserIcon,
} from "@/components/ui/icons";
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
    <div className="flex h-full flex-col justify-between px-3 py-5">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2">
          <Link
            href="/dashboard"
            onClick={onNavigate}
            className="group flex items-center gap-2.5 rounded-lg px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 transition-colors group-hover:border-indigo-400/50 group-hover:bg-indigo-500/15">
              <BrainIcon className="h-4 w-4" />
            </span>
            <div className="flex flex-col">
              <span className="text-sm font-semibold tracking-tight text-zinc-100">
                Second Brain
              </span>
              <span className="text-[11px] text-zinc-500">Workspace</span>
            </div>
          </Link>
        </div>

        <nav aria-label="Dashboard navigation" className="space-y-1">
          <p className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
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
                className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 ${
                  isActive
                    ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-300"
                    : "border-transparent text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                }`}
              >
                <AppIcon
                  name={item.icon}
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? "text-indigo-400" : "text-zinc-500"
                  }`}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 px-2">
        <div className="space-y-2.5 rounded-lg border border-zinc-800/80 bg-zinc-900/50 p-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-indigo-500/25 bg-indigo-500/10 text-indigo-400">
              <UserIcon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-zinc-400">
                Signed in as
              </p>
              <p
                className="truncate text-xs font-medium text-zinc-200"
                title={userEmail ?? undefined}
              >
                {userEmail ?? "Authenticated user"}
              </p>
            </div>
          </div>

          <SignOutButton />
        </div>

        <Link
          href="/"
          onClick={onNavigate}
          className="inline-flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs text-zinc-500 transition-colors hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
        >
          <span>Back to product page</span>
          <span aria-hidden="true">→</span>
        </Link>
      </div>
    </div>
  );
}
