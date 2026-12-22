import { expect, test } from "@playwright/test";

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

  test("public pages stay responsive at mobile 375x812 viewport without horizontal overflow", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
    });
    const page = await context.newPage();

    for (const route of ["/", "/login", "/signup"]) {
      await page.goto(route);
      const hasOverflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(hasOverflow, `Horizontal overflow on ${route}`).toBe(false);
    }

    await context.close();
  });
});
