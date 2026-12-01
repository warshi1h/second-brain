export type DashboardIconName =
  | "brain"
  | "overview"
  | "library"
  | "chat"
  | "settings"
  | "search"
  | "document"
  | "upload"
  | "plus"
  | "menu"
  | "close"
  | "sparkles";

export interface NavItem {
  readonly label: string;
  readonly href: string;
  readonly icon: DashboardIconName;
}

export interface DashboardStat {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly statusLabel: string;
  readonly description: string;
  readonly icon: DashboardIconName;
}

export interface QuickActionItem {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly statusLabel: string;
  readonly icon: DashboardIconName;
}
