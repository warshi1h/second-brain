const PRODUCTION_SITE_ORIGIN = "https://second-brain-alpha-rouge-98.vercel.app";
const VALID_HOSTNAME_REGEX = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

function normalizeHttpOrigin(rawValue: string | undefined | null): string | null {
  if (!rawValue) {
    return null;
  }

  const trimmed = rawValue.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function normalizeVercelHostOrigin(rawHost: string | undefined | null): string | null {
  if (!rawHost) {
    return null;
  }

  const stripped = rawHost.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  if (!stripped || !VALID_HOSTNAME_REGEX.test(stripped)) {
    return null;
  }

  return normalizeHttpOrigin(`https://${stripped}`);
}

function isLocalDevelopmentOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "http:") {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "[::1]" ||
      hostname === "::1"
    );
  } catch {
    return false;
  }
}

/**
 * Returns the explicit set of trusted origins from server configuration and
 * Vercel platform environment variables. Never trusts unverified request headers.
 */
export function getTrustedAuthOrigins(
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  const origins = new Set<string>([PRODUCTION_SITE_ORIGIN]);

  const appOrigin = normalizeHttpOrigin(env.NEXT_PUBLIC_APP_URL);
  if (appOrigin) {
    origins.add(appOrigin);
  }

  const extraOrigins = env.AUTH_TRUSTED_ORIGINS?.split(",") ?? [];
  for (const candidate of extraOrigins) {
    const normalized = normalizeHttpOrigin(candidate);
    if (normalized) {
      origins.add(normalized);
    }
  }

  for (const vercelHost of [
    env.VERCEL_PROJECT_PRODUCTION_URL,
    env.VERCEL_URL,
    env.VERCEL_BRANCH_URL,
  ]) {
    const normalized = normalizeVercelHostOrigin(vercelHost);
    if (normalized) {
      origins.add(normalized);
    }
  }

  return origins;
}

/**
 * Returns a deterministic canonical origin derived strictly from server config
 * when incoming request headers are missing or fail trust validation.
 */
export function getCanonicalAuthOrigin(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const explicitAppOrigin = normalizeHttpOrigin(env.NEXT_PUBLIC_APP_URL);
  if (explicitAppOrigin) {
    return explicitAppOrigin;
  }

  const vercelProdOrigin = normalizeVercelHostOrigin(
    env.VERCEL_PROJECT_PRODUCTION_URL,
  );
  if (vercelProdOrigin) {
    return vercelProdOrigin;
  }

  const vercelDeploymentOrigin = normalizeVercelHostOrigin(env.VERCEL_URL);
  if (vercelDeploymentOrigin) {
    return vercelDeploymentOrigin;
  }

  if (env.VERCEL === "1" || env.VERCEL_ENV === "production") {
    return PRODUCTION_SITE_ORIGIN;
  }

  return null;
}

export function isTrustedAuthOrigin(
  candidateOrigin: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const normalized = normalizeHttpOrigin(candidateOrigin);
  if (!normalized) {
    return false;
  }

  if (getTrustedAuthOrigins(env).has(normalized)) {
    return true;
  }

  // Allow loopback HTTP origins only outside Vercel production deployments.
  if (env.VERCEL_ENV !== "production" && isLocalDevelopmentOrigin(normalized)) {
    return true;
  }

  return false;
}

/**
 * Resolves a safe origin for Supabase auth email redirect links by validating
 * request `origin`/`host` headers strictly against trusted origins, falling
 * back to canonical server configuration instead of echoing spoofed headers.
 */
export function resolveTrustedAuthOrigin(options: {
  readonly originHeader?: string | null;
  readonly forwardedHost?: string | null;
  readonly host?: string | null;
  readonly forwardedProto?: string | null;
  readonly env?: NodeJS.ProcessEnv;
}): string | null {
  const env = options.env ?? process.env;

  if (options.originHeader) {
    const candidateOrigin = normalizeHttpOrigin(options.originHeader);
    if (candidateOrigin && isTrustedAuthOrigin(candidateOrigin, env)) {
      return candidateOrigin;
    }
    return getCanonicalAuthOrigin(env);
  }

  const rawHost = options.forwardedHost ?? options.host;
  const primaryHost = rawHost?.split(",")[0]?.trim() ?? "";
  if (primaryHost && VALID_HOSTNAME_REGEX.test(primaryHost)) {
    const primaryProto = options.forwardedProto
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    const candidateLocal = normalizeHttpOrigin(`http://${primaryHost}`);
    const protocol =
      primaryProto === "https"
        ? "https"
        : candidateLocal && isLocalDevelopmentOrigin(candidateLocal)
          ? "http"
          : "https";
    const candidateOrigin = normalizeHttpOrigin(`${protocol}://${primaryHost}`);
    if (candidateOrigin && isTrustedAuthOrigin(candidateOrigin, env)) {
      return candidateOrigin;
    }
  }

  return getCanonicalAuthOrigin(env);
}
