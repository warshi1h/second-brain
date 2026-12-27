import type { SVGProps } from "react";

export type BrandVariant = "auto" | "light" | "dark" | "cobalt";

interface BrandMarkProps extends SVGProps<SVGSVGElement> {
  readonly variant?: BrandVariant;
  readonly decorative?: boolean;
}

/**
 * Open uppercase geometric "S" monogram formed by two 180-degree symmetric
 * curves joined along an oblique waist transition. Tuned for sharp legibility
 * from 16px favicons up to 128px display marks without an enclosing frame.
 */
const UPPER_PATH =
  "M23.5 6.1C21.95 4.8 19.15 4.2 15.65 4.2C10.2 4.2 7.1 7.05 7.1 11.15C7.1 14.75 9.55 16.82 14.35 17.92L17.65 14.08C13.1 13.18 11.45 12.3 11.45 10.8C11.45 9.1 12.95 8.25 15.65 8.25C18.25 8.25 20.15 8.75 21.6 9.58C21.94 9.76 22.34 9.65 22.52 9.32L23.75 7.08C23.92 6.74 23.82 6.35 23.5 6.1Z";

const LOWER_PATH =
  "M8.5 25.9C10.05 27.2 12.85 27.8 16.35 27.8C21.8 27.8 24.9 24.95 24.9 20.85C24.9 17.25 22.45 15.18 17.48 13.95L14.18 17.79C18.9 18.78 20.55 19.7 20.55 21.2C20.55 22.9 19.05 23.75 16.35 23.75C13.75 23.75 11.85 23.25 10.4 22.42C10.06 22.24 9.66 22.35 9.48 22.68L8.25 24.92C8.08 25.26 8.18 25.65 8.5 25.9Z";

export function BrandMark({
  variant = "auto",
  decorative = true,
  className = "h-8 w-8",
  ...props
}: BrandMarkProps) {
  const upperFill =
    variant === "light"
      ? "fill-[#17243A]"
      : variant === "dark" || variant === "cobalt"
        ? "fill-[#F6F2E9]"
        : "fill-[var(--brand-ink)]";

  const lowerFill =
    variant === "light"
      ? "fill-[#365CF5]"
      : variant === "dark" || variant === "cobalt"
        ? "fill-[#DCEB85]"
        : "fill-[var(--brand-accent)]";

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden={decorative ? "true" : undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "second brain mark"}
      className={className}
      {...props}
    >
      <path d={LOWER_PATH} className={lowerFill} />
      <path d={UPPER_PATH} className={upperFill} />
    </svg>
  );
}

interface BrandLogoProps {
  readonly variant?: BrandVariant;
  readonly size?: "sm" | "md" | "lg";
  readonly subtitle?: string;
}

export function BrandLogo({
  variant = "auto",
  size = "md",
  subtitle,
}: BrandLogoProps) {
  const iconSizeClass =
    size === "lg"
      ? "h-9 w-9"
      : size === "sm"
        ? "h-6 w-6"
        : subtitle
          ? "h-8 w-8"
          : "h-7 w-7";
  const wordmarkClass =
    size === "lg"
      ? "text-2xl tracking-[-0.02em]"
      : size === "sm"
        ? "text-base tracking-[-0.015em]"
        : "text-lg tracking-[-0.02em]";
  const textInkClass =
    variant === "light"
      ? "text-[#17243A]"
      : variant === "dark" || variant === "cobalt"
        ? "text-[#F6F2E9]"
        : "text-[var(--text-ink)]";
  const subTextClass =
    variant === "light"
      ? "text-[#46536A]"
      : variant === "dark" || variant === "cobalt"
        ? "text-[#C2CAD8]"
        : "text-[var(--text-subtle)]";

  return (
    <span className="inline-flex items-center gap-1.5">
      <BrandMark variant={variant} className={`${iconSizeClass} shrink-0`} />
      <span className="flex flex-col leading-none">
        <span
          className={`font-serif font-medium lowercase ${wordmarkClass} ${textInkClass}`}
        >
          second brain
        </span>
        {subtitle ? (
          <span
            className={`mt-1 font-mono text-[10px] uppercase tracking-[0.14em] ${subTextClass}`}
          >
            {subtitle}
          </span>
        ) : null}
      </span>
    </span>
  );
}
