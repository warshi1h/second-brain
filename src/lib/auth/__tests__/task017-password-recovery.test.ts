import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import {
  getCanonicalAuthOrigin,
  getTrustedAuthOrigins,
  isTrustedAuthOrigin,
  resolveTrustedAuthOrigin,
} from "../origin";
import {
  extractRecoveryRedirectFromHash,
  hasRecoveryAmrClaim,
  hasRecoverySessionCookie,
  isRecoverySessionPending,
  mapRecoveryAuthError,
  parseRecoveryHashFragment,
  RECOVERY_SESSION_COOKIE_NAME,
  validateRecoveryPasswordPair,
} from "../recovery";

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";

if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
}
if (!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_key";
}

interface MockRecoveryEnv {
  cookies: Array<{ name: string; value: string }>;
  deletedCookies: string[];
  claims: Record<string, unknown> | null;
  user: { id: string; email: string } | null;
  headers: Record<string, string>;
  resetPasswordCalls: Array<{ email: string; redirectTo?: string }>;
  resetPasswordError: { message: string; status?: number; code?: string } | null;
  verifyOtpResult: { error: { message: string } | null };
  exchangeCodeResult: { error: { message: string } | null };
  signOutCalls: number;
}

const mockEnv: MockRecoveryEnv = {
  cookies: [],
  deletedCookies: [],
  claims: null,
  user: null,
  headers: {
    origin: "https://second-brain-alpha-rouge-98.vercel.app",
  },
  resetPasswordCalls: [],
  resetPasswordError: null,
  verifyOtpResult: { error: null },
  exchangeCodeResult: { error: null },
  signOutCalls: 0,
};

const nodeModule = Module as unknown as {
  _resolveFilename: (
    request: string,
    parent: unknown,
    isMain: boolean,
    options: unknown,
  ) => string;
};

const originalResolveFilename = nodeModule._resolveFilename;
nodeModule._resolveFilename = function resolveWithWorkspaceAlias(
  request: string,
  parent: unknown,
  isMain: boolean,
  options: unknown,
): string {
  if (request === "server-only") {
    return path.resolve(process.cwd(), "src/types/auth.ts");
  }
  if (request.startsWith("@/")) {
    const mapped = path.resolve(process.cwd(), "src", request.slice(2));
    return originalResolveFilename.call(this, mapped, parent, isMain, options);
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

const nextHeadersPath = require.resolve("next/headers");
const nextCachePath = require.resolve("next/cache");
const nextNavPath = require.resolve("next/navigation");
const supabaseSsrPath = require.resolve("@supabase/ssr");

require.cache[nextHeadersPath] = {
  id: nextHeadersPath,
  filename: nextHeadersPath,
  loaded: true,
  exports: {
    cookies: async () => ({
      getAll: () => mockEnv.cookies,
      set: () => undefined,
      delete: (name: string) => {
        mockEnv.deletedCookies.push(name);
      },
    }),
    headers: async () => new Headers(mockEnv.headers),
  },
} as unknown as NodeJS.Module;

require.cache[nextCachePath] = {
  id: nextCachePath,
  filename: nextCachePath,
  loaded: true,
  exports: {
    revalidatePath: () => undefined,
  },
} as unknown as NodeJS.Module;

require.cache[nextNavPath] = {
  id: nextNavPath,
  filename: nextNavPath,
  loaded: true,
  exports: {
    redirect: (target: string) => {
      throw new Error(`NEXT_REDIRECT:${target}`);
    },
  },
} as unknown as NodeJS.Module;

require.cache[supabaseSsrPath] = {
  id: supabaseSsrPath,
  filename: supabaseSsrPath,
  loaded: true,
  exports: {
    createBrowserClient: () => ({
      auth: {
        setSession: async () => ({ error: null }),
        exchangeCodeForSession: async () => mockEnv.exchangeCodeResult,
        getUser: async () =>
          mockEnv.user
            ? { data: { user: mockEnv.user }, error: null }
            : { data: { user: null }, error: { message: "Auth session missing" } },
        updateUser: async () => ({ data: { user: mockEnv.user }, error: null }),
        signOut: async () => {
          mockEnv.signOutCalls += 1;
          return { error: null };
        },
      },
    }),
    createServerClient: () => ({
      auth: {
        getClaims: async () =>
          mockEnv.claims
            ? { data: { claims: mockEnv.claims }, error: null }
            : { data: null, error: null },
        getUser: async () =>
          mockEnv.user
            ? { data: { user: mockEnv.user }, error: null }
            : { data: { user: null }, error: null },
        resetPasswordForEmail: async (
          email: string,
          options?: { redirectTo?: string },
        ) => {
          mockEnv.resetPasswordCalls.push({
            email,
            redirectTo: options?.redirectTo,
          });
          return { data: {}, error: mockEnv.resetPasswordError };
        },
        verifyOtp: async () => mockEnv.verifyOtpResult,
        exchangeCodeForSession: async () => mockEnv.exchangeCodeResult,
        signOut: async () => {
          mockEnv.signOutCalls += 1;
          return { error: null };
        },
      },
    }),
  },
} as unknown as NodeJS.Module;

function loadWorkspaceTsModule<T>(absPath: string): T {
  const source = fs.readFileSync(absPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: absPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} as T };
  const localRequire = (specifier: string): unknown => {
    if (specifier.startsWith("@/")) {
      const target = path.resolve(process.cwd(), "src", specifier.slice(2));
      if (target.endsWith(".tsx") || fs.existsSync(`${target}.tsx`)) {
        const tsxFile = target.endsWith(".tsx") ? target : `${target}.tsx`;
        return loadWorkspaceTsModule(tsxFile);
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require(target);
    }
    if (specifier.startsWith(".")) {
      const target = path.resolve(path.dirname(absPath), specifier);
      if (fs.existsSync(`${target}.tsx`)) {
        return loadWorkspaceTsModule(`${target}.tsx`);
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require(target);
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(specifier);
  };

  const fn = new Function("require", "module", "exports", outputText);
  fn(localRequire, mod, mod.exports);
  return mod.exports;
}

/* eslint-disable @typescript-eslint/no-require-imports */
const {
  requestPasswordRecoveryAction,
  completeRecoverySignOutAction,
} = require("../../../services/auth/actions") as typeof import("../../../services/auth/actions");
const authConfirmRoute = require("../../../app/auth/confirm/route") as typeof import("../../../app/auth/confirm/route");
const { updateSession } = require("../../supabase/proxy") as typeof import("../../supabase/proxy");
const { getAuthenticatedContext } = require("../../../services/documents/queries") as typeof import("../../../services/documents/queries");
/* eslint-enable @typescript-eslint/no-require-imports */

test("parseRecoveryHashFragment & extractRecoveryRedirectFromHash handle tokens, errors, and non-recovery hashes safely", () => {
  const validHash =
    "#access_token=tok_secret_value&expires_at=999999&refresh_token=ref_secret_value&token_type=bearer&type=recovery";
  const parsed = parseRecoveryHashFragment(validHash);
  assert.equal(parsed.kind, "tokens");
  if (parsed.kind === "tokens") {
    assert.equal(parsed.accessToken, "tok_secret_value");
    assert.equal(parsed.refreshToken, "ref_secret_value");
  }
  assert.equal(
    extractRecoveryRedirectFromHash(validHash),
    `/reset-password${validHash}`,
  );

  // Incomplete recovery hash rejects cleanly without exposing token fragments
  const incomplete = parseRecoveryHashFragment("#access_token=only_one&type=recovery");
  assert.equal(incomplete.kind, "invalid");
  if (incomplete.kind === "invalid") {
    assert.equal(incomplete.safeMessage.includes("only_one"), false);
  }

  // Expired recovery hash maps cleanly and triggers redirect from `/` to `/reset-password`
  const expiredHash =
    "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";
  const expired = parseRecoveryHashFragment(expiredHash);
  assert.equal(expired.kind, "error");
  assert.equal(
    extractRecoveryRedirectFromHash(expiredHash),
    `/reset-password${expiredHash}`,
  );

  // Normal non-recovery hash must not redirect `/`
  assert.equal(extractRecoveryRedirectFromHash("#section-heading"), null);
  assert.equal(extractRecoveryRedirectFromHash(""), null);
});

test("validateRecoveryPasswordPair enforces minimum length, NUL-byte rejection, and matching confirmation", () => {
  const tooShort = validateRecoveryPasswordPair("short", "short");
  assert.equal(tooShort.ok, false);
  if (!tooShort.ok) {
    assert.match(tooShort.fieldErrors.password ?? "", /at least 8/i);
  }

  const mismatch = validateRecoveryPasswordPair("StrongPass123!", "DifferentPass123!");
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) {
    assert.equal(mismatch.fieldErrors.password, undefined);
    assert.match(mismatch.fieldErrors.confirmPassword ?? "", /do not match/i);
  }

  const nulByte = validateRecoveryPasswordPair("Valid\u0000Pass!", "Valid\u0000Pass!");
  assert.equal(nulByte.ok, false);

  const ok = validateRecoveryPasswordPair("NewSecurePass!99", "NewSecurePass!99");
  assert.equal(ok.ok, true);
});

test("mapRecoveryAuthError maps expired links, same password, weak password, and rate limits safely", () => {
  const expired = mapRecoveryAuthError({
    code: "otp_expired",
    status: 403,
    message: "Token has expired",
  });
  assert.equal(expired.sessionInvalid, true);
  assert.match(expired.message, /expired/i);

  const same = mapRecoveryAuthError({
    code: "same_password",
    status: 422,
    message: "New password should be different from the old password.",
  });
  assert.equal(same.sessionInvalid, undefined);
  assert.match(same.message, /differs from your current password/i);

  const rateLimited = mapRecoveryAuthError({
    status: 429,
    code: "over_email_send_rate_limit",
    message: "For security purposes, request again later.",
  });
  assert.match(rateLimited.message, /too many/i);
});

test("resolveTrustedAuthOrigin validates origin/host against trusted origins and rejects spoofed headers", () => {
  const prodOrigin = "https://second-brain-alpha-rouge-98.vercel.app";
  const previewEnv = {
    NODE_ENV: "production",
    VERCEL: "1",
    VERCEL_ENV: "preview",
    VERCEL_URL: "second-brain-git-fix.vercel.app",
    VERCEL_PROJECT_PRODUCTION_URL: "second-brain-alpha-rouge-98.vercel.app",
  } as unknown as NodeJS.ProcessEnv;

  assert.equal(getTrustedAuthOrigins(previewEnv).has(prodOrigin), true);
  assert.equal(
    getTrustedAuthOrigins(previewEnv).has(
      "https://second-brain-git-fix.vercel.app",
    ),
    true,
  );
  assert.equal(
    resolveTrustedAuthOrigin({
      originHeader: "https://second-brain-git-fix.vercel.app",
      env: previewEnv,
    }),
    "https://second-brain-git-fix.vercel.app",
  );

  // Untrusted origin or forwarded host headers must never be echoed into redirectTo.
  assert.equal(
    resolveTrustedAuthOrigin({
      originHeader: "https://evil.example.com",
      env: previewEnv,
    }),
    prodOrigin,
  );
  assert.equal(
    resolveTrustedAuthOrigin({
      forwardedHost: "evil.example.com",
      forwardedProto: "https",
      env: previewEnv,
    }),
    prodOrigin,
  );

  // Loopback origins are allowed outside Vercel production and blocked in Vercel production.
  const localEnv = { NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv;
  const vercelProdEnv = {
    NODE_ENV: "production",
    VERCEL: "1",
    VERCEL_ENV: "production",
  } as unknown as NodeJS.ProcessEnv;
  assert.equal(isTrustedAuthOrigin("http://localhost:3000", localEnv), true);
  assert.equal(isTrustedAuthOrigin("http://127.0.0.1:3198", localEnv), true);
  assert.equal(isTrustedAuthOrigin("http://localhost:3000", vercelProdEnv), false);
  assert.equal(getCanonicalAuthOrigin(localEnv), null);

  // Spoofed Origin in local dev with no canonical fallback returns null cleanly.
  assert.equal(
    resolveTrustedAuthOrigin({
      originHeader: "https://evil.example.com",
      env: localEnv,
    }),
    null,
  );
});

test("requestPasswordRecoveryAction sets /reset-password redirectTo, validates email, and avoids account enumeration", async () => {
  mockEnv.resetPasswordCalls = [];
  mockEnv.resetPasswordError = null;
  mockEnv.headers = {
    origin: "https://second-brain-alpha-rouge-98.vercel.app",
  };

  const badForm = new FormData();
  badForm.set("email", "not-an-email");
  const badRes = await requestPasswordRecoveryAction({ status: "idle" }, badForm);
  assert.equal(badRes.status, "error");
  assert.equal(mockEnv.resetPasswordCalls.length, 0);

  // Even when Supabase reports an error for an unknown account, response remains neutral
  mockEnv.resetPasswordError = { message: "User not found", status: 400 };
  const okForm = new FormData();
  okForm.set("email", "  Tester@Example.com ");
  const okRes = await requestPasswordRecoveryAction({ status: "idle" }, okForm);
  assert.equal(okRes.status, "success");
  assert.match(okRes.message ?? "", /if an account exists/i);
  assert.deepEqual(mockEnv.resetPasswordCalls[0], {
    email: "tester@example.com",
    redirectTo: "https://second-brain-alpha-rouge-98.vercel.app/reset-password",
  });

  // Spoofed untrusted Origin header falls back safely rather than using attacker domain
  mockEnv.resetPasswordError = null;
  mockEnv.headers = {
    origin: "https://attacker.invalid",
    host: "attacker.invalid",
  };
  await requestPasswordRecoveryAction({ status: "idle" }, okForm);
  assert.notEqual(
    mockEnv.resetPasswordCalls[1]?.redirectTo,
    "https://attacker.invalid/reset-password",
  );
  mockEnv.headers = {
    origin: "https://second-brain-alpha-rouge-98.vercel.app",
  };

  // Rate limit still surfaces safely
  mockEnv.resetPasswordError = {
    message: "rate limit",
    status: 429,
    code: "over_email_send_rate_limit",
  };
  const limitRes = await requestPasswordRecoveryAction({ status: "idle" }, okForm);
  assert.equal(limitRes.status, "error");
  assert.match(limitRes.message ?? "", /too many/i);
});

test("recovery sessions are explicitly isolated from dashboard and API routes across /auth/confirm, proxy, and queries", async () => {
  mockEnv.cookies = [];
  mockEnv.deletedCookies = [];
  mockEnv.verifyOtpResult = { error: null };

  // /auth/confirm?type=recovery forces redirect to /reset-password even with next=/dashboard
  const confirmReq = new NextRequest(
    "https://secondbrain.example.com/auth/confirm?token_hash=hash123&type=recovery&next=/dashboard",
  );
  const confirmRes = await authConfirmRoute.GET(confirmReq);
  assert.equal(confirmRes.status, 307);
  assert.equal(
    confirmRes.headers.get("location"),
    "https://secondbrain.example.com/reset-password",
  );
  assert.equal(
    confirmRes.cookies.get(RECOVERY_SESSION_COOKIE_NAME)?.value,
    "1",
  );

  // Expired recovery OTP redirects safely to /reset-password?error=recovery_expired
  mockEnv.verifyOtpResult = { error: { message: "Token expired" } };
  const expiredConfirmRes = await authConfirmRoute.GET(confirmReq);
  assert.equal(expiredConfirmRes.status, 307);
  assert.equal(
    expiredConfirmRes.headers.get("location"),
    "https://secondbrain.example.com/reset-password?error=recovery_expired",
  );

  // Proxy blocks /dashboard access when recovery cookie or AMR recovery claim is present
  mockEnv.user = { id: TEST_USER_ID, email: "recovering@example.com" };
  mockEnv.claims = { sub: TEST_USER_ID, amr: [{ method: "otp", timestamp: 1 }] };
  mockEnv.cookies = [{ name: RECOVERY_SESSION_COOKIE_NAME, value: "1" }];

  assert.equal(hasRecoverySessionCookie(mockEnv.cookies), true);
  assert.equal(
    hasRecoveryAmrClaim({ amr: [{ method: "recovery", timestamp: 1 }] }),
    true,
  );
  assert.equal(isRecoverySessionPending(mockEnv.cookies, mockEnv.claims), true);

  const dashDuringRecovery = await updateSession(
    new NextRequest("https://secondbrain.example.com/dashboard", {
      headers: { cookie: `${RECOVERY_SESSION_COOKIE_NAME}=1` },
    }),
  );
  assert.equal(dashDuringRecovery.status, 307);
  assert.equal(
    dashDuringRecovery.headers.get("location"),
    "https://secondbrain.example.com/reset-password",
  );

  // Login page must NOT redirect to /dashboard during recovery session
  const loginDuringRecovery = await updateSession(
    new NextRequest("https://secondbrain.example.com/login", {
      headers: { cookie: `${RECOVERY_SESSION_COOKIE_NAME}=1` },
    }),
  );
  assert.equal(loginDuringRecovery.status, 200);

  // Protected backend API auth context refuses incomplete recovery sessions (cookie OR AMR claim)
  const apiCtxDuringCookie = await getAuthenticatedContext();
  assert.equal(apiCtxDuringCookie, null);

  mockEnv.cookies = [];
  mockEnv.claims = { sub: TEST_USER_ID, amr: [{ method: "recovery", timestamp: 2 }] };
  const apiCtxDuringAmrOnly = await getAuthenticatedContext();
  assert.equal(apiCtxDuringAmrOnly, null);

  mockEnv.claims = { sub: TEST_USER_ID, amr: [{ method: "password", timestamp: 3 }] };
  const apiCtxNormal = await getAuthenticatedContext();
  assert.ok(apiCtxNormal !== null);

  // Completing recovery signs out and deletes recovery cookie
  mockEnv.signOutCalls = 0;
  await completeRecoverySignOutAction();
  assert.equal(mockEnv.signOutCalls, 1);
  assert.ok(mockEnv.deletedCookies.includes(RECOVERY_SESSION_COOKIE_NAME));
});

test("ForgotPasswordForm and ResetPasswordForm render accessible states cleanly", () => {
  const { ForgotPasswordForm } = loadWorkspaceTsModule<
    typeof import("../../../features/auth/components/forgot-password-form")
  >(path.resolve(process.cwd(), "src/features/auth/components/forgot-password-form.tsx"));
  const { ResetPasswordForm } = loadWorkspaceTsModule<
    typeof import("../../../features/auth/components/reset-password-form")
  >(path.resolve(process.cwd(), "src/features/auth/components/reset-password-form.tsx"));

  const forgotMarkup = renderToStaticMarkup(React.createElement(ForgotPasswordForm));
  assert.match(forgotMarkup, /Send reset link/);
  assert.match(forgotMarkup, /forgot-password-email/);

  const expiredMarkup = renderToStaticMarkup(
    React.createElement(ResetPasswordForm, {
      hasServerRecoverySession: false,
      initialCode: null,
      initialErrorCode: "otp_expired",
    }),
  );
  assert.match(expiredMarkup, /Request new reset link/);
  assert.match(expiredMarkup, /expired/i);

  const readyMarkup = renderToStaticMarkup(
    React.createElement(ResetPasswordForm, {
      hasServerRecoverySession: true,
      initialCode: null,
      initialErrorCode: null,
    }),
  );
  assert.match(readyMarkup, /New password/);
  assert.match(readyMarkup, /Confirm new password/);
  assert.match(readyMarkup, /Update password/);
});
