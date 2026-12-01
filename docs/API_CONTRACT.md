# Second Brain — API Contract (Planned)

> **Status**: Draft specification for Phase 3+. No API routes are implemented in Phase 1.

---

## Conventions

- **Base Path**: `/api` (Next.js App Router Route Handlers under `src/app/api/`)
- **Data Format**: `application/json; charset=utf-8`
- **Authentication (Future)**: Authenticated requests resolved via Supabase session cookies; unauthenticated requests to protected endpoints return `401 Unauthorized`.

### Standard Error Envelope

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable explanation of the failure."
  }
}
```

---

## Planned Endpoints

### Health Check (Optional Utility)
- `GET /api/health` — Returns `{ "status": "ok" }` for deployment readiness checks.

### Notes (Phase 3)
- `GET /api/notes` — List notes for the authenticated user (supports pagination and tag filtering).
- `POST /api/notes` — Create a new note (`{ title, content, tagIds? }`).
- `GET /api/notes/[id]` — Fetch a single note by ID.
- `PATCH /api/notes/[id]` — Update note title, content, or tags.
- `DELETE /api/notes/[id]` — Delete a note and cascade associated chunks.

### Search & AI Synthesis (Phase 4)
- `POST /api/search` — Hybrid keyword + semantic retrieval over user notes and document chunks.
- `POST /api/ai/ask` — Grounded Q&A against retrieved knowledge context via the Gemini API.
- `POST /api/documents/ingest` — Upload and parse source documents into notes and embedded chunks.
