# AI Workflow Note

## AI Tools Used
- Coding assistant (for architecture design, incremental implementation, Ponytail complexity reviews, and test authoring).

## Where AI Materially Sped Up Work
- **Scaffolding & boilerplate:** Setting up the Express + Mongoose + Vite + TypeScript single-repo setup and TipTap schema/extensions (`extensions.ts`).
- **Format handling:** Writing the streaming `.docx` XML text extractor (`server/docx.ts`) with `yauzl` + `saxes` and the client-side `.docx` exporter (`src/exportWord.ts`).
- **Integration test suite:** Authoring `node:test` cases (`server/api.test.ts`, `server/export.test.ts`) covering signup/login, ownership, sharing roles, revocation, deletion, partial saves, version conflicts, SSE presence/comments, import validation, and Word export round-tripping.

## What AI-Generated Output Was Changed or Rejected
- **Database choice:** Rejected the initial SQL/Cloudflare D1 proposal in favor of MongoDB so TipTap JSON, collaborators, and version checks could be updated atomically in one document.
- **Autosave cadence:** Rejected the initial 800 ms debounce because short typing pauses triggered unnecessary writes and full-document payloads; replaced with a 5 s idle / 30 s checkpoint (`src/autosave.ts`), dirty-checking via `doc.eq()`, and partial `PATCH` updates.
- **Auth & sharing flow:** Replaced the initial header-based demo user switcher with password login and MongoDB-backed bearer sessions (`server/auth.ts`) so permissions are tied to real session tokens.
- **Redundant DB reads & mock UI:** Removed extra `findOne` pre-reads in sharing routes, removed seeded mock documents/folders, and moved inline formatting to selection-only while keeping block/history tools visible.

## How Correctness, UX Quality, and Reliability Were Verified
- **Type safety & bundling:** `npm run build` (`tsc --noEmit && vite build`) verified zero TypeScript errors and clean code-splitting (TipTap and `docx` lazy-loaded).
- **Automated tests:** `npm test` (`node --test server/*.test.ts`) ran 12 tests against a disposable MongoDB database covering signup/login, sharing, revocation, deletion, OCC `409` conflicts, SSE presence/comments, file imports, and `.docx` export.
- **Security & validation boundaries:** Enforced Zod strict schemas, 1 MB JSON body limits, UTF-8/size checks on uploads, and `DOCTYPE`/depth guards on `.docx` XML parsing.
