import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";
import { buildMultiPagePdfBytes } from "./helpers/pdf-fixture";

const USER_A_EMAIL = process.env.E2E_TEST_EMAIL?.trim() ?? "";
const USER_A_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const USER_B_EMAIL = process.env.E2E_TEST_USER2_EMAIL?.trim() ?? "";
const USER_B_PASSWORD = process.env.E2E_TEST_USER2_PASSWORD ?? "";

const HAS_TWO_USERS =
  USER_A_EMAIL.length > 0 &&
  USER_A_PASSWORD.length > 0 &&
  USER_B_EMAIL.length > 0 &&
  USER_B_PASSWORD.length > 0 &&
  USER_A_EMAIL.toLowerCase() !== USER_B_EMAIL.toLowerCase();

test.describe("Two-User Supabase Database & Storage RLS Isolation (Requires Two Confirmed Accounts)", () => {
  test.skip(
    !HAS_TWO_USERS,
    "Set distinct E2E_TEST_EMAIL/E2E_TEST_PASSWORD and E2E_TEST_USER2_EMAIL/E2E_TEST_USER2_PASSWORD for two confirmed Supabase users to run live RLS isolation tests.",
  );

  test("User B cannot read, download, search, chat against, modify, or delete User A resources across DB and Storage", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const suffix = Date.now().toString(36);
    const pdfSecretToken = `rls-pdf-secret-${suffix}`;
    const noteSecretToken = `rls-note-secret-${suffix}`;
    const noteTitle = `RLS Private Note ${suffix}`;

    const fixtureDir = path.resolve(process.cwd(), "e2e/.tmp-rls-fixtures");
    fs.mkdirSync(fixtureDir, { recursive: true });
    const pdfPath = path.join(fixtureDir, `rls-doc-${suffix}.pdf`);
    fs.writeFileSync(
      pdfPath,
      buildMultiPagePdfBytes([
        `Confidential PDF Page 1\nSecret isolation token: ${pdfSecretToken}.`,
        `Confidential PDF Page 2\nSecond page confidential details.`,
      ]),
    );

    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    let createdDocId: string | null = null;
    let createdNoteId: string | null = null;
    let createdConvId: string | null = null;
    let userBOwnNoteId: string | null = null;

    try {
      // --- 1. Authenticate User A and create disposable PDF, Note, and Chat ---
      await pageA.goto("/login");
      await pageA.getByLabel(/email/i).fill(USER_A_EMAIL);
      await pageA.getByLabel(/password/i).fill(USER_A_PASSWORD);
      await pageA.getByRole("button", { name: /sign in/i }).click();
      await expect(pageA).toHaveURL(/\/dashboard/);

      await pageA.goto("/dashboard/library");
      await pageA.locator("#library-pdf-input").setInputFiles(pdfPath);
      await expect(
        pageA.getByRole("status").filter({ hasText: /uploaded and indexed/i }),
      ).toBeVisible({ timeout: 60_000 });

      const docsResA = await pageA.request.get("/api/documents");
      expect(docsResA.status()).toBe(200);
      const docsJsonA = (await docsResA.json()) as {
        documents: Array<{ id: string; title: string; filePath: string }>;
      };
      const docA = docsJsonA.documents.find((d) =>
        d.title.includes(`rls-doc-${suffix}`),
      );
      expect(docA).toBeTruthy();
      createdDocId = docA!.id;

      const createNoteResA = await pageA.request.post("/api/notes", {
        data: {
          title: noteTitle,
          content: `# Private Note\n\nSecret note token: ${noteSecretToken}.`,
          tags: ["rls-test"],
          isPinned: true,
        },
      });
      expect(createNoteResA.status()).toBe(201);
      const createNoteJsonA = (await createNoteResA.json()) as {
        note: { id: string; contentVersion: number };
      };
      createdNoteId = createNoteJsonA.note.id;

      const embedNoteResA = await pageA.request.post(
        `/api/notes/${createdNoteId}/embed`,
        { data: { expectedContentVersion: createNoteJsonA.note.contentVersion } },
      );
      expect(embedNoteResA.status()).toBe(200);

      const askResA = await pageA.request.post("/api/ai/ask", {
        data: {
          question: `What is the secret note token in ${noteTitle}?`,
        },
      });
      expect(askResA.status()).toBe(200);
      const askJsonA = (await askResA.json()) as {
        conversation: { id: string };
      };
      createdConvId = askJsonA.conversation.id;

      // --- 2. Authenticate User B in isolated browser context and probe User A IDs ---
      await pageB.goto("/login");
      await pageB.getByLabel(/email/i).fill(USER_B_EMAIL);
      await pageB.getByLabel(/password/i).fill(USER_B_PASSWORD);
      await pageB.getByRole("button", { name: /sign in/i }).click();
      await expect(pageB).toHaveURL(/\/dashboard/);

      const listDocsB = await pageB.request.get("/api/documents");
      expect(listDocsB.status()).toBe(200);
      const listDocsJsonB = (await listDocsB.json()) as {
        documents: Array<{ id: string }>;
      };
      expect(listDocsJsonB.documents.some((d) => d.id === createdDocId)).toBe(
        false,
      );

      const probes = [
        { method: "GET" as const, path: `/api/documents/${createdDocId}/download` },
        { method: "POST" as const, path: `/api/documents/${createdDocId}/process` },
        { method: "POST" as const, path: `/api/documents/${createdDocId}/embed`, data: {} },
        { method: "DELETE" as const, path: `/api/documents/${createdDocId}` },
        { method: "GET" as const, path: `/api/notes/${createdNoteId}` },
        {
          method: "PATCH" as const,
          path: `/api/notes/${createdNoteId}`,
          data: { title: "Cross-user overwrite" },
        },
        { method: "POST" as const, path: `/api/notes/${createdNoteId}/embed`, data: {} },
        { method: "DELETE" as const, path: `/api/notes/${createdNoteId}` },
        { method: "GET" as const, path: `/api/ai/conversations/${createdConvId}` },
        {
          method: "PATCH" as const,
          path: `/api/ai/conversations/${createdConvId}`,
          data: { title: "Cross-user rename" },
        },
        { method: "DELETE" as const, path: `/api/ai/conversations/${createdConvId}` },
      ];
      const probeResponses = await Promise.all(
        probes.map(async (probe) => ({
          probe,
          res: await pageB.request.fetch(probe.path, {
            method: probe.method,
            data: probe.data,
          }),
        })),
      );
      for (const { probe, res } of probeResponses) {
        expect(res.status(), `User B ${probe.method} ${probe.path}`).toBe(404);
      }

      const [listNotesB, ownNoteCreateB] = await Promise.all([
        pageB.request.get("/api/notes"),
        pageB.request.post("/api/notes", {
          data: {
            title: `User B Own Note ${suffix}`,
            content: `User B owns this note (${suffix}).`,
          },
        }),
      ]);
      expect(listNotesB.status()).toBe(200);
      const listNotesJsonB = (await listNotesB.json()) as {
        notes: Array<{ id: string }>;
      };
      expect(listNotesJsonB.notes.some((n) => n.id === createdNoteId)).toBe(
        false,
      );

      expect(ownNoteCreateB.status()).toBe(201);
      const ownNoteJsonB = (await ownNoteCreateB.json()) as {
        note: { id: string };
      };
      userBOwnNoteId = ownNoteJsonB.note.id;
      const ownNoteReadB = await pageB.request.get(`/api/notes/${userBOwnNoteId}`);
      expect(ownNoteReadB.status()).toBe(200);
      const ownNoteDeleteB = await pageB.request.delete(
        `/api/notes/${userBOwnNoteId}`,
      );
      expect(ownNoteDeleteB.status(), await ownNoteDeleteB.text()).toBe(200);
      userBOwnNoteId = null;

      const searchResultsB = await Promise.all(
        [pdfSecretToken, noteSecretToken].map((secretQuery) =>
          pageB.request.post("/api/search", {
            data: { query: secretQuery, matchThreshold: 0.2 },
          }),
        ),
      );
      for (const searchB of searchResultsB) {
        expect(searchB.status()).toBe(200);
        const searchJsonB = (await searchB.json()) as {
          totalMatches: number;
          matches: unknown[];
        };
        expect(searchJsonB.totalMatches).toBe(0);
        expect(searchJsonB.matches).toHaveLength(0);
      }

      // Direct Supabase PostgREST & Storage API probe using User B's real JWT session
      // (strictly using publishable/anon key + User B auth, never service-role).
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
      const supabaseAnonKey =
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
      expect(supabaseUrl).toBeTruthy();
      expect(supabaseAnonKey).toBeTruthy();

      const userBClient = createClient(supabaseUrl!, supabaseAnonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const signInB = await userBClient.auth.signInWithPassword({
        email: USER_B_EMAIL,
        password: USER_B_PASSWORD,
      });
      expect(signInB.error).toBeNull();
      expect(signInB.data.user?.id).toBeTruthy();

      const userAFolder = docA!.filePath.split("/")[0] ?? "";
      const [
        docQuery,
        pagesQuery,
        chunksQuery,
        noteQuery,
        convQuery,
        msgQuery,
        srcQuery,
        storageDownload,
        storageList,
      ] = await Promise.all([
        userBClient.from("documents").select("id").eq("id", createdDocId!),
        userBClient
          .from("document_pages")
          .select("id")
          .eq("document_id", createdDocId!),
        userBClient
          .from("document_chunks")
          .select("id")
          .eq("document_id", createdDocId!),
        userBClient.from("notes").select("id").eq("id", createdNoteId!),
        userBClient
          .from("conversations")
          .select("id")
          .eq("id", createdConvId!),
        userBClient
          .from("messages")
          .select("id")
          .eq("conversation_id", createdConvId!),
        userBClient
          .from("message_sources")
          .select("id")
          .eq("document_id", createdDocId!),
        userBClient.storage.from("documents").download(docA!.filePath),
        userBClient.storage.from("documents").list(userAFolder),
      ]);

      expect(docQuery.data ?? []).toHaveLength(0);
      expect(pagesQuery.data ?? []).toHaveLength(0);
      expect(chunksQuery.data ?? []).toHaveLength(0);
      expect(noteQuery.data ?? []).toHaveLength(0);
      expect(convQuery.data ?? []).toHaveLength(0);
      expect(msgQuery.data ?? []).toHaveLength(0);
      expect(srcQuery.data ?? []).toHaveLength(0);
      expect(storageDownload.data).toBeNull();
      expect(storageDownload.error).toBeTruthy();
      expect(storageList.data ?? []).toHaveLength(0);

      await userBClient.auth.signOut();

      // --- 3. Verify User A retains full access to their own resources ---
      const downloadA = await pageA.request.get(
        `/api/documents/${createdDocId}/download`,
      );
      expect(downloadA.status()).toBe(200);
      const getNoteA = await pageA.request.get(`/api/notes/${createdNoteId}`);
      expect(getNoteA.status()).toBe(200);
      const getConvA = await pageA.request.get(
        `/api/ai/conversations/${createdConvId}`,
      );
      expect(getConvA.status()).toBe(200);
    } finally {
      // --- 4. Cleanup all User A disposable test data ---
      if (createdConvId) {
        await pageA.request
          .delete(`/api/ai/conversations/${createdConvId}`)
          .catch(() => undefined);
      }
      if (createdNoteId) {
        await pageA.request
          .delete(`/api/notes/${createdNoteId}`)
          .catch(() => undefined);
      }
      if (createdDocId) {
        await pageA.request
          .delete(`/api/documents/${createdDocId}`)
          .catch(() => undefined);
      }
      if (userBOwnNoteId) {
        await pageB.request
          .delete(`/api/notes/${userBOwnNoteId}`)
          .catch(() => undefined);
      }

      await contextA.close();
      await contextB.close();
      fs.rmSync(fixtureDir, { recursive: true, force: true });
    }
  });
});
