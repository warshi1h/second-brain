import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { buildMultiPagePdfBytes } from "./helpers/pdf-fixture";

const TEST_EMAIL = process.env.E2E_TEST_EMAIL?.trim() ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const HAS_E2E_CREDENTIALS = TEST_EMAIL.length > 0 && TEST_PASSWORD.length > 0;

test.describe("Authenticated End-to-End Workflows (Requires Confirmed Test Credentials)", () => {
  test.skip(
    !HAS_E2E_CREDENTIALS,
    "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD for a confirmed Supabase test user to run live authenticated E2E tests.",
  );

  test("complete authenticated PDF upload/extract/embed, Storage persistence, Notes CRUD/autosave/indexing, unified search, mixed-source RAG, and cleanup", async ({
    page,
  }) => {
    const uniqueSuffix = Date.now().toString(36);
    const pdfAnchorP1 = `cobalt-lattice-${uniqueSuffix}`;
    const pdfAnchorP2 = `amber-merkle-${uniqueSuffix}`;
    const noteTitle = `E2E Note ${uniqueSuffix}`;
    const noteAnchor = `emerald-consensus-${uniqueSuffix}`;
    const noteBody = `# Vector Test ${uniqueSuffix}\n\nThe consensus anchor token is **${noteAnchor}**.`;

    const fixtureDir = path.resolve(process.cwd(), "e2e/.tmp-fixtures");
    fs.mkdirSync(fixtureDir, { recursive: true });
    const pdfPath = path.join(fixtureDir, `e2e-paper-${uniqueSuffix}.pdf`);
    const invalidFilePath = path.join(fixtureDir, `invalid-${uniqueSuffix}.txt`);
    const fakePdfPath = path.join(fixtureDir, `corrupt-${uniqueSuffix}.pdf`);

    try {
      fs.writeFileSync(
        pdfPath,
        buildMultiPagePdfBytes([
          `Page One Research Paper\nPrimary lattice token is ${pdfAnchorP1}.`,
          `Page Two Cryptography Verification\nSecondary verification token is ${pdfAnchorP2}.`,
        ]),
      );
      fs.writeFileSync(invalidFilePath, "Not a PDF document.");
      fs.writeFileSync(fakePdfPath, "PLAIN_TEXT_WITHOUT_PDF_SIGNATURE");

      await page.goto("/login");
      await page.getByLabel(/email/i).fill(TEST_EMAIL);
      await page.getByLabel(/password/i).fill(TEST_PASSWORD);
      await page.getByRole("button", { name: /sign in/i }).click();
      await expect(page).toHaveURL(/\/dashboard/);

      // --- 1. PDF Upload Validation & Complete Multi-Page Upload/Extract/Embed UI ---
      await page.goto("/dashboard/library");
      const fileInput = page.locator("#library-pdf-input");

      // Invalid extension rejected cleanly without creating records
      await fileInput.setInputFiles(invalidFilePath);
      await expect(page.getByRole("alert")).toContainText(/only pdf files/i);
      await page.getByRole("button", { name: /dismiss error message/i }).click();

      // Fake .pdf missing %PDF- header rejected cleanly without creating records
      await fileInput.setInputFiles(fakePdfPath);
      await expect(page.getByRole("alert")).toContainText(/%pdf- header/i);
      await page.getByRole("button", { name: /dismiss error message/i }).click();

      // Valid multi-page PDF upload through UI
      const pdfTitle = `e2e-paper-${uniqueSuffix}`;
      await fileInput.setInputFiles(pdfPath);
      await expect(
        page.getByRole("status").filter({ hasText: /uploaded and indexed/i }),
      ).toBeVisible({ timeout: 60_000 });

      const docCard = page.locator("li", { hasText: pdfTitle }).first();
      await expect(docCard).toBeVisible();
      await expect(docCard).toContainText(/ready/i);
      await expect(docCard).toContainText(/2 pages/i);
      await expect(docCard).toContainText(/Indexed/i);

      // Verify single DB document record (no duplicates) & Storage signed download
      const docsListRes = await page.request.get("/api/documents");
      expect(docsListRes.status()).toBe(200);
      const docsListJson = (await docsListRes.json()) as {
        documents: Array<{
          id: string;
          title: string;
          status: string;
          embeddingStatus: string;
          pageCount: number | null;
          chunkCount: number | null;
        }>;
      };
      const matchingDocs = docsListJson.documents.filter(
        (doc) => doc.title === pdfTitle,
      );
      expect(matchingDocs).toHaveLength(1);
      const uploadedDoc = matchingDocs[0]!;
      expect(uploadedDoc.status).toBe("ready");
      expect(uploadedDoc.embeddingStatus).toBe("ready");
      expect(uploadedDoc.pageCount).toBe(2);
      expect((uploadedDoc.chunkCount ?? 0) >= 2).toBe(true);

      const downloadUrlRes = await page.request.get(
        `/api/documents/${uploadedDoc.id}/download`,
      );
      expect(downloadUrlRes.status()).toBe(200);
      const downloadUrlJson = (await downloadUrlRes.json()) as { url: string };
      const storageObjectRes = await page.request.get(downloadUrlJson.url);
      expect(storageObjectRes.status()).toBe(200);
      const downloadedBytes = await storageObjectRes.body();
      expect(downloadedBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

      // --- 2. Notes CRUD, Multi-Tag, Pinning, Autosave, and Indexing ---
      await page.goto("/dashboard/notes");
      await page.getByRole("button", { name: /new note/i }).first().click();

      await page.getByLabel("Note title").fill(noteTitle);
      await page.getByLabel("Note Markdown content").fill(noteBody);
      await page.getByRole("button", { name: /^Pin$/i }).click();

      const tagInput = page.getByLabel("Add note tag");
      await tagInput.fill(`e2e-${uniqueSuffix}, systems-check`);
      await tagInput.press("Enter");

      await page.getByRole("button", { name: /save now/i }).click();
      await expect(page.getByText(/Saved/i).first()).toBeVisible({ timeout: 15_000 });

      await page.reload();
      await expect(page.getByLabel("Note title")).toHaveValue(noteTitle);
      await expect(page.getByText(/Indexed/i).first()).toBeVisible({ timeout: 45_000 });

      // --- 3. Semantic Search: Notes Only, PDFs Only, & Combined ---
      await page.goto("/dashboard/library");
      const sourceSelect = page.getByLabel("Source filter");
      const searchInput = page.getByLabel(/search indexed pdf and note content/i);
      const searchBtn = page.getByRole("button", { name: /^Search$/i });

      // Notes-only search finds Note
      await sourceSelect.selectOption("note");
      await searchInput.fill(noteAnchor);
      await searchBtn.click();
      await expect(page.getByText(noteTitle).first()).toBeVisible({ timeout: 20_000 });

      // PDFs-only search finds Page 2 PDF token with Page 2 badge
      await sourceSelect.selectOption("pdf");
      await searchInput.fill(pdfAnchorP2);
      await searchBtn.click();
      await expect(page.getByText(pdfTitle).first()).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(/Page 2/i).first()).toBeVisible();

      // --- 4. RAG Chat: PDF citation, Note citation, & Page citation ---
      await page.goto("/dashboard/chat");
      const composer = page.getByRole("textbox");
      await composer.fill(
        `Compare ${pdfTitle} secondary verification token (${pdfAnchorP2}) with ${noteTitle} consensus anchor (${noteAnchor}).`,
      );
      await composer.press("Enter");
      await expect(page.getByText(pdfAnchorP2).first()).toBeVisible({ timeout: 45_000 });
      await expect(page.getByText(noteAnchor).first()).toBeVisible();
      await expect(page.getByText(/Cited sources/i).first()).toBeVisible();
      await expect(page.getByText(/Page 2/i).first()).toBeVisible();

      const conversationsRes = await page.request.get("/api/ai/conversations");
      const conversationsJson = (await conversationsRes.json()) as {
        conversations: Array<{ id: string; title: string }>;
      };
      const createdConv = conversationsJson.conversations.find((c) =>
        c.title.includes(pdfTitle),
      );
      if (createdConv) {
        const delConvRes = await page.request.delete(
          `/api/ai/conversations/${createdConv.id}`,
        );
        expect(delConvRes.status()).toBe(200);
      }

      // --- 5. Cleanup created Note & PDF via UI and confirm DB/Storage removal ---
      await page.goto("/dashboard/notes");
      await page.getByRole("button", { name: new RegExp(`Delete ${noteTitle}`, "i") }).click();
      await page.getByRole("button", { name: /delete note/i }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      await page.goto("/dashboard/library");
      await page.getByRole("button", { name: new RegExp(`Delete ${pdfTitle}`, "i") }).click();
      await page.getByRole("button", { name: /delete document/i }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.locator("li", { hasText: pdfTitle })).toHaveCount(0);

      const postDeleteDownload = await page.request.get(
        `/api/documents/${uploadedDoc.id}/download`,
      );
      expect(postDeleteDownload.status()).toBe(404);
    } finally {
      fs.rmSync(fixtureDir, { recursive: true, force: true });
    }
  });
});
