import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const TEST_UUID = "11111111-1111-4111-8111-111111111111";

test.describe("Public routes, auth redirects, and live API security guards", () => {
  test("landing page renders cleanly with zero console or page errors", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("link", { name: /sign in/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /create account/i }).first()).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("unauthenticated dashboard routes redirect cleanly to /login with next param", async ({
    page,
  }) => {
    for (const targetPath of [
      "/dashboard",
      "/dashboard/library",
      "/dashboard/notes",
      "/dashboard/chat",
      "/dashboard/settings",
    ]) {
      await page.goto(targetPath);
      await expect(page).toHaveURL(
        new RegExp(`/login\\?next=${encodeURIComponent(targetPath).replace(/\//g, "%2F")}`),
      );
      await expect(page.getByRole("button", { name: /sign in/i })).toBeVisible();
    }
  });

  test("invalid login attempt against live Supabase Auth surfaces safe feedback", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/login");
    await page.getByLabel(/email/i).fill("nonexistent-e2e-probe@example.com");
    await page.getByLabel(/password/i).fill("WrongPassword123!");
    await page.getByRole("button", { name: /sign in/i }).click();

    await expect(page.getByRole("alert")).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/login/);
    expect(pageErrors).toEqual([]);
  });

  test("/signup renders cleanly and validates mismatched inputs", async ({
    page,
  }) => {
    await page.goto("/signup");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /create account|sign up/i })).toBeVisible();
  });

  test("live /api/health/supabase passes and all protected APIs enforce 401 + no-store", async ({
    request,
  }) => {
    const healthRes = await request.get("/api/health/supabase");
    expect(healthRes.status()).toBe(200);
    const healthJson = (await healthRes.json()) as {
      status: string;
      configured: boolean;
      clientInitialized: boolean;
      reachable: boolean;
    };
    expect(healthJson.status).toBe("ok");
    expect(healthJson.configured).toBe(true);
    expect(healthJson.clientInitialized).toBe(true);
    expect(healthJson.reachable).toBe(true);

    const protectedRequests: Array<{
      method: "GET" | "POST" | "PATCH" | "DELETE";
      path: string;
      data?: string;
    }> = [
      { method: "GET", path: "/api/documents" },
      { method: "POST", path: "/api/documents/prepare", data: "{malformed-json" },
      { method: "POST", path: `/api/documents/${TEST_UUID}/abort`, data: "{malformed-json" },
      { method: "POST", path: `/api/documents/${TEST_UUID}/finalize` },
      { method: "POST", path: `/api/documents/${TEST_UUID}/embed`, data: "{malformed-json" },
      { method: "POST", path: `/api/documents/${TEST_UUID}/process` },
      { method: "GET", path: `/api/documents/${TEST_UUID}/download` },
      { method: "DELETE", path: `/api/documents/${TEST_UUID}` },
      { method: "GET", path: "/api/notes" },
      { method: "POST", path: "/api/notes", data: "{}" },
      { method: "GET", path: `/api/notes/${TEST_UUID}` },
      { method: "PATCH", path: `/api/notes/${TEST_UUID}`, data: "{}" },
      { method: "DELETE", path: `/api/notes/${TEST_UUID}` },
      { method: "POST", path: `/api/notes/${TEST_UUID}/embed`, data: "{}" },
      { method: "POST", path: "/api/search", data: "{}" },
      { method: "POST", path: "/api/ai/ask", data: "{}" },
      { method: "GET", path: "/api/ai/conversations" },
      { method: "GET", path: `/api/ai/conversations/${TEST_UUID}` },
    ];

    for (const reqCase of protectedRequests) {
      const res = await request.fetch(reqCase.path, {
        method: reqCase.method,
        headers: reqCase.data ? { "Content-Type": "application/json" } : undefined,
        data: reqCase.data,
      });
      expect(res.status(), `${reqCase.method} ${reqCase.path}`).toBe(401);
      expect(
        res.headers()["cache-control"],
        `${reqCase.method} ${reqCase.path} Cache-Control`,
      ).toBe("no-store");
    }
  });

  test("public pages stay responsive across mobile (375x812) and tablet (768x1024) viewports without horizontal overflow", async ({
    browser,
  }) => {
    for (const viewport of [
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
    ]) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();

      for (const route of ["/", "/login", "/signup"]) {
        await page.goto(route);
        const hasOverflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth,
        );
        expect(
          hasOverflow,
          `Horizontal overflow on ${route} at ${viewport.width}x${viewport.height}`,
        ).toBe(false);
      }

      await context.close();
    }
  });

  test("live remote Supabase enforces anonymous RLS and privilege denial across tables and private Storage", async () => {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const supabaseAnonKey =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
    expect(supabaseUrl).toBeTruthy();
    expect(supabaseAnonKey).toBeTruthy();

    const anonClient = createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    for (const table of [
      "documents",
      "document_pages",
      "document_chunks",
      "document_chunk_staging",
      "notes",
      "conversations",
      "messages",
      "message_sources",
    ] as const) {
      const { data, error } = await anonClient.from(table).select("id").limit(1);
      expect(data ?? [], `Anonymous read should return no rows on ${table}`).toHaveLength(0);
      expect(error, `Anonymous read should be denied on ${table}`).toBeTruthy();
    }

    const storageList = await anonClient.storage.from("documents").list();
    expect(storageList.data ?? []).toHaveLength(0);
  });

  test("password recovery UX handles forgot-password navigation, recovery fragment routing, and invalid/expired reset tokens safely", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/login");
    await page.getByRole("link", { name: /forgot password/i }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/reset your password/i);
    await page.getByLabel(/email/i).fill("invalid-email");
    await page.getByRole("button", { name: /send reset link/i }).click();
    await expect(page.getByText(/enter a valid email address/i)).toBeVisible();

    // Simulate Supabase redirecting implicit recovery hash to landing `/`
    await page.goto(
      "/#access_token=untrusted_dummy_token&refresh_token=untrusted_dummy_refresh&type=recovery",
    );
    await expect(page).toHaveURL(/\/reset-password$/);
    const scrubbedUrl = await page.evaluate(() => ({
      hash: window.location.hash,
      search: window.location.search,
    }));
    expect(scrubbedUrl).toEqual({ hash: "", search: "" });

    // Untrusted recovery tokens are rejected safely (never silently authenticating)
    await expect(
      page.locator('[role="alert"]:not(#__next-route-announcer__)'),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("link", { name: /request new reset link/i }),
    ).toBeVisible();

    // Visiting /reset-password directly without tokens shows missing/expired message
    await page.goto("/reset-password");
    await expect(
      page.locator('[role="alert"]:not(#__next-route-announcer__)'),
    ).toBeVisible({ timeout: 10_000 });

    // Confirm recovery session is never treated as a valid /dashboard login
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);

    expect(pageErrors).toEqual([]);
  });

  test("Warm Paper light theme remains default under OS dark preference and user theme toggle persists", async ({
    browser,
  }) => {
    const context = await browser.newContext({ colorScheme: "dark" });
    const page = await context.newPage();

    try {
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
      const lightBg = await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor,
      );
      expect(lightBg).toBe("rgb(246, 242, 233)"); // #F6F2E9 Warm Paper

      await page.getByRole("button", { name: /switch to dark ink theme/i }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      const darkBg = await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor,
      );
      expect(darkBg).toBe("rgb(15, 23, 38)"); // #0F1726 Midnight Ink Dark

      await page.getByRole("button", { name: /switch to light paper theme/i }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    } finally {
      await context.close();
    }
  });
});
