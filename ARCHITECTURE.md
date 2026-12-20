# Architecture Note — Docstor

## What Was Prioritized and Why

Under a tight 4–6 hour timebox, I prioritized **correctness of persistence, server-side authorization, and a coherent editing workflow** over real-time multiplayer infrastructure:

1. **Modular Monolith (`server/` + `src/`):** Single TypeScript/Node.js Express server serving both the `/api/v1` REST API and the Vite-built React frontend (`dist/`). Zero cross-service coordination overhead and straightforward single-process deployment (`npm run build && npm start`).
2. **MongoDB Single-Document Model ([server/models.ts](server/models.ts)):** TipTap represents rich-text content as nested JSON (`ProseMirror` document tree). Storing `title`, `ownerId`, `content`, `version`, and embedded `collaborators` (`userId`, `role: 'editor' | 'viewer'`) in one MongoDB document lets us enforce **authorization + optimistic concurrency control + content update** in a single atomic `Document.updateOne` query.
3. **Asynchronous Collaboration with Optimistic Concurrency Control ([server/api.ts](server/api.ts), [src/DocumentEditor.tsx](src/DocumentEditor.tsx)):** Every save sends the expected `version`. Stale writes return `409 Conflict` without overwriting newer edits, keeping the user's unsaved draft on screen with **Save as copy** and **Reload latest** recovery actions.
4. **Live Presence, Typing & Comments via SSE ([server/api.ts](server/api.ts)):** An in-memory SSE room per document (`GET/POST /api/v1/documents/:id/presence`) streams active viewers, live typing indicators, and comment updates across open tabs without adding WebSocket or Redis dependencies (single-process assumption noted for scaling).
4. **Cost-Aware Debounced Autosave ([src/autosave.ts](src/autosave.ts)):** Waits 5 seconds after the last edit (with a 30-second checkpoint during continuous typing), skips unchanged drafts via ProseMirror's `doc.eq()`, and sends partial `PATCH` payloads (title-only on rename).
5. **Safe File Import & Client-Side Export ([server/docx.ts](server/docx.ts), [src/exportWord.ts](src/exportWord.ts)):**
   - **Import:** Supports UTF-8 `.txt`, `.md`, `.markdown`, `.csv` (up to 100 KB) and `.docx` (up to 2 MB zip / 2 MB `word/document.xml` / 100 KB extracted text). Parses `word/document.xml` with `yauzl` + `saxes` (rejecting `DOCTYPE` and deep nesting) rather than extracting arbitrary zip paths.
   - **Export:** Generates `.docx` directly in the browser via `docx` (lazy-loaded), preserving headings, lists, and inline marks without server load.
6. **Session Auth & Lightweight Signup ([server/auth.ts](server/auth.ts)):** Supports both three seeded demo accounts (`Alex`, `Maya`, `Sam`) and lightweight email/password registration (`POST /api/v1/signup` using Node `crypto.scrypt` + `timingSafeEqual`), issuing SHA-256 hashed bearer tokens stored in MongoDB `Session` documents (8-hour TTL).

## Intentional Scope Cuts

- **Deferred:** Real-time WebSockets / CRDTs (Yjs), live cursor selection sync, full revision history, OAuth/password reset, and preserving `.docx` styling/images on import.
- **With another 2–4 hours:** Add Yjs/WebSocket sync for real-time collaboration, full revision snapshots, and end-to-end Playwright browser tests in CI.
