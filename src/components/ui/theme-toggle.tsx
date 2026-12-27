"use client";

import { useCallback, useSyncExternalStore } from "react";

export type AppTheme = "light" | "dark";

const THEME_STORAGE_KEY = "sb_theme" as const;
const THEME_CHANGE_EVENT = "sb-theme-change" as const;

function readCurrentTheme(): AppTheme {
  if (typeof document === "undefined") {
    return "light";
  }
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function subscribeToTheme(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) {
      const next: AppTheme = event.newValue === "dark" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      callback();
    }
  };

  const handleCustom = () => {
    callback();
  };

  window.addEventListener("storage", handleStorage);
  window.addEventListener(THEME_CHANGE_EVENT, handleCustom);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(THEME_CHANGE_EVENT, handleCustom);
  };
}

interface ThemeToggleProps {
  readonly compact?: boolean;
}

export function ThemeToggle({ compact = false }: ThemeToggleProps) {
  const theme = useSyncExternalStore<AppTheme>(
    subscribeToTheme,
    readCurrentTheme,
    () => "light",
  );

  const toggleTheme = useCallback(() => {
    const next: AppTheme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures in restricted contexts.
    }
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  }, [theme]);

  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light paper theme" : "Switch to dark ink theme"}
      aria-pressed={isDark}
      className={`inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--accent-cobalt)] hover:text-[var(--text-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-cobalt)] ${
        compact ? "px-2.5 py-1.5" : "px-3 py-1.5"
      }`}
    >
      {isDark ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 text-[var(--accent-citrus)]"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 text-[var(--text-ink)]"
        >
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      )}
      {!compact ? (
        <span className="font-mono text-[11px]">
          {isDark ? "Paper" : "Dark"}
        </span>
      ) : null}
    </button>
  );
}
