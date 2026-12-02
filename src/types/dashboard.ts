import type { AppIconName } from "@/types/ui";

export interface NavItem {
  readonly label: string;
  readonly href: string;
  readonly icon: AppIconName;
}

export interface DashboardStat {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly statusLabel: string;
  readonly description: string;
  readonly icon: AppIconName;
}

export interface QuickActionItem {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly statusLabel: string;
  readonly icon: AppIconName;
}
