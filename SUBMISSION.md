# Submission Checklist — Docstor

## Included Files
- Source code (`src/`, `server/`, `extensions.ts`, `formats.ts`, `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.env.example`)
- `README.md` — Local setup, run instructions, and feature walkthrough
- `ARCHITECTURE.md` — System design, tradeoffs, and scope cuts
- `AI_WORKFLOW.md` — AI tools used, rejected/modified outputs, and verification
- `SUBMISSION.md` — This submission inventory
- `LIVE_URL.txt` — Live deployment URL (to be filled after deployment)
- `WALKTHROUGH_URL.txt` — 3–5 minute walkthrough video URL (to be filled after recording)

## Demo Credentials
| Account | Email | Password |
| --- | --- | --- |
| Alex | `alex@example.com` | `Alex-demo-42` |
| Maya | `maya@example.com` | `Maya-demo-42` |
| Sam | `sam@example.com` | `Sam-demo-42` |

## Local Run & Test Commands
1. Start MongoDB: `mkdir -p .data && mongod --dbpath .data --bind_ip 127.0.0.1 --port 27019`
2. Install & run: `npm ci && npm run dev` (opens on `http://127.0.0.1:3000`)
3. Run tests: `npm test` (12 passing tests against local MongoDB on port `27019`)
4. Production build & start: `npm run build && npm start`

## Status Summary
- **Working:** Seeded login + lightweight signup, document CRUD + owner delete, TipTap rich-text editing (visible block/history bar + selection-only inline toolbar), 5s/30s autosave with OCC `409` conflict protection (**Save as copy** / **Reload latest**), `.txt`/`.md`/`.markdown`/`.csv`/`.docx` import, `.docx` export, owner/editor/viewer sharing + revocation, real-time typing/comments via SSE, and 12 automated tests.
- **Incomplete / Pending User Action:** Live cloud deployment (`LIVE_URL.txt`), 3–5 min walkthrough video (`WALKTHROUGH_URL.txt`), and manual browser click-through (headless Chrome DevTools was unavailable in this environment).
