"use client";

import { useSyncExternalStore } from "react";

export type TimestampPreset =
  | "date"
  | "dateTime"
  | "time"
  | "timeWithSeconds";

const PRESET_FORMAT_OPTIONS: Record<
  TimestampPreset,
  Intl.DateTimeFormatOptions
> = {
  date: {
    month: "short",
    day: "numeric",
    year: "numeric",
  },
  dateTime: {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  },
  time: {
    hour: "numeric",
    minute: "2-digit",
  },
  timeWithSeconds: {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  },
};

function subscribeNoop(): () => void {
  return () => undefined;
}

/**
 * Formats an ISO date string cleanly. Uses UTC when `useUtc` is true so SSR
 * and initial hydration markup match deterministically across timezones.
 */
export function formatTimestamp(
  value: string,
  preset: TimestampPreset,
  options?: { readonly useUtc?: boolean },
): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-US", {
    ...PRESET_FORMAT_OPTIONS[preset],
    ...(options?.useUtc ? { timeZone: "UTC" } : {}),
  }).format(parsed);
}

interface LocalTimestampProps {
  readonly value: string;
  readonly preset: TimestampPreset;
  readonly className?: string;
}

/**
 * Hydration-safe timestamp display: renders deterministic UTC text on the server
 * and during initial hydration, then immediately resolves the user's local timezone.
 */
export function LocalTimestamp({
  value,
  preset,
  className,
}: LocalTimestampProps) {
  const isHydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  return (
    <time dateTime={value} className={className}>
      {formatTimestamp(value, preset, { useUtc: !isHydrated })}
    </time>
  );
}
