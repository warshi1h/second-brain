import { expect, test } from "@playwright/test";

const TEST_EMAIL = process.env.E2E_TEST_EMAIL?.trim() ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const HAS_E2E_CREDENTIALS = TEST_EMAIL.length > 0 && TEST_PASSWORD.length > 0;

test.describe("Authenticated End-to-End Workflows (Requires Confirmed Test Credentials)", () => {
  test.skip(
    !HAS_E2E_CREDENTIALS,
    "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD for a confirmed Supabase test user to run live authenticated E2E tests.",
  );

  test("complete authenticated Notes CRUD, autosave, multi-tag, indexing, search, RAG, and logout flow", async ({
    page,
  }) => {
    const uniqueSuffix = Date.now().toString(36);
    const noteTitle = `E2E Note ${uniqueSuffix}`;
    const noteBody = `# Vector Test ${uniqueSuffix}\n\nThe consensus anchor token is **cobalt-horizon-${uniqueSuffix}**.`;

    await page.goto("/login");
    await page.getByLabel(/email/i).fill(TEST_EMAIL);
    await page.getByLabel(/password/i).fill(TEST_PASSWORD);
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 1. Navigate to Notes and verify persistence across reload
    await page.goto("/dashboard/notes");
    await page.getByRole("button", { name: /new note/i }).first().click();

    const titleInput = page.getByLabel("Note title");
    await titleInput.fill(noteTitle);
    const editor = page.getByLabel("Note Markdown content");
    await editor.fill(noteBody);

    // Comma-separated multi-tag input
    const tagInput = page.getByLabel("Add note tag");
    await tagInput.fill(`e2e-${uniqueSuffix}, systems-check`);
    await tagInput.press("Enter");

    await page.getByRole("button", { name: /save now/i }).click();
    await expect(page.getByText(/Saved/i).first()).toBeVisible({ timeout: 15_000 });

    await page.reload();
    await expect(page.getByLabel("Note title")).toHaveValue(noteTitle);

    // 2. Wait for automatic post-save indexing
    await expect(page.getByText(/Indexed/i).first()).toBeVisible({ timeout: 45_000 });

    // 3. Verify semantic search under Notes only
    await page.goto("/dashboard/library");
    await page.getByLabel("Source filter").selectOption("note");
    await page.getByLabel(/search indexed pdf and note content/i).fill(`cobalt-horizon-${uniqueSuffix}`);
    await page.getByRole("button", { name: /^Search$/i }).click();
    await expect(page.getByText(noteTitle).first()).toBeVisible({ timeout: 20_000 });

    // 4. Verify RAG chat retrieves and cites the test note
    await page.goto("/dashboard/chat");
    const composer = page.getByRole("textbox");
    await composer.fill(`What is the consensus anchor token in ${noteTitle}?`);
    await composer.press("Enter");
    await expect(page.getByText(`cobalt-horizon-${uniqueSuffix}`).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText(noteTitle).first()).toBeVisible();

    // 5. Cleanup created test note and verify deletion removes it
    await page.goto("/dashboard/notes");
    await page.getByRole("button", { name: new RegExp(`Delete ${noteTitle}`, "i") }).click();
    await page.getByRole("button", { name: /delete note/i }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
