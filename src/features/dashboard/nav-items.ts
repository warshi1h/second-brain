import type { NavItem } from "@/types/dashboard";

export const DASHBOARD_NAV_ITEMS: readonly NavItem[] = [
  {
    label: "Overview",
    href: "/dashboard",
    icon: "overview",
  },
  {
    label: "My Library",
    href: "/dashboard/library",
    icon: "library",
  },
  {
    label: "Notes",
    href: "/dashboard/notes",
    icon: "notes",
  },
  {
    label: "AI Assistant",
    href: "/dashboard/chat",
    icon: "chat",
  },
  {
    label: "Settings",
    href: "/dashboard/settings",
    icon: "settings",
  },
] as const;
