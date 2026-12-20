# Docstor

Create, import, edit and share documents with three demo accounts. Use sample data only. These credentials are public.

| Account | Email | Password |
| --- | --- | --- |
| Alex | alex@example.com | Alex-demo-42 |
| Maya | maya@example.com | Maya-demo-42 |
| Sam | sam@example.com | Sam-demo-42 |

Sign out under Docstor or use separate fresh tabs for each account. Each tab keeps a bearer token in sessionStorage. MongoDB stores the token digest and an eight-hour expiration. Signing out revokes the token. You can also create new accounts via the **Sign up** toggle (`POST /api/v1/signup`, hashed with Node `crypto.scrypt`). The fixed demo passwords can be overridden using ALEX_PASSWORD, MAYA_PASSWORD and SAM_PASSWORD in .env.

## Run locally

Use Node 22.18+ and MongoDB Community Server. In one terminal from the project root run

```sh
mkdir -p .data
mongod --dbpath .data --bind_ip 127.0.0.1 --port 27019
```

In a second terminal run

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. The server seeds three users on startup. For a dedicated Atlas database set MONGODB_URI in .env using .env.example as a guide. Never commit that file.

- `npm test` runs an HTTP integration test against a disposable local database on port 27019 regardless of .env.
- `npm run build` type-checks the project and builds the browser bundle.
- `npm start` serves the built bundle and API with Node.

## Deploy on UpCloud (Docker Compose + Caddy)

On an UpCloud Ubuntu 24.04 server (ports `80` and `443` open in the UpCloud firewall):

```sh
curl -fsSL https://get.docker.com | sh
git clone <your-repo-url> docstor && cd docstor
docker compose up -d --build
```

Open `http://<UPCLOUD_VM_IP>`. To enable automatic HTTPS with a domain pointing at the VM, run `echo 'SITE_ADDRESS=docstor.yourdomain.com' > .env && docker compose up -d`.

## Trace a create request

1. In src/main.tsx, Library sends a title and the tab's session token to POST /api/v1/documents.
2. server/index.ts mounts the Express router from server/api.ts. The router checks the identity against MongoDB and validates the body with Zod.
3. server/models.ts defines the document defaults. MongoDB stores the owner, blank editor tree, version and collaborators together.
4. GET /api/v1/documents filters by owner or collaborator and omits the editor tree.

## Import a document

Select the upload icon next to **New Document**. The filename without its extension becomes the title (maximum 150 characters). The editor opens automatically. After refreshing, click the title to reopen it.

| Format | Limit | Imported content |
| --- | --- | --- |
| UTF-8 .txt, .md, .markdown, .csv | 100 KB | Literal text including Markdown syntax and CSV delimiters |
| .docx | 2 MB file, 2 MB body XML, 100 KB extracted text | Main body text, tabs and paragraph breaks. Images, styles, headers and layout are omitted. |

Try [notes.docx](server/fixtures/notes.docx). Empty, encrypted or unreadable files are rejected. The browser sends the file as raw bytes to `POST /api/v1/documents?filename=notes.docx`. Express converts each line into a TipTap paragraph. Only the converted document is stored. The editor uses `GET /api/v1/documents/:id` with the same visibility filter as the list.

## Editing

Click a document to rename it or edit its body. Use the block bar above the editor for headings, lists, checklists, callouts, tables, undo, and redo; select text to reveal the inline formatting toolbar (bold, italic, underline, code, link, comment, color). Save manually or pause typing for five seconds. Continuous edits trigger a checkpoint after 30 seconds. Unchanged drafts skip the request. Renames send only the title and version. Body edits still send the complete editor JSON. A failed save pauses automatic retries until you select Retry. Wait for **Saved** before leaving.

PATCH /api/v1/documents/:id validates TipTap JSON and checks access and version in one conditional update. If another tab saves first, you get a `409 Conflict` alert with **Save as copy** and **Reload latest** actions. Saves have a 1 MB JSON limit. Use the delete icon next to a document in the sidebar to permanently delete owned documents (`DELETE /api/v1/documents/:id`) or hide shared documents locally.

## Review sharing

1. As Alex, open a document and select **Share**. Set Maya to **Editor** and Sam to **Viewer**. Each selection saves immediately.
2. Select **Done**, then **Docstor**. Sign out, sign in as Maya and open the row marked **Shared · editor**. Edit and wait for **Saved**.
3. Sign out and sign in as Sam. The same document opens read-only. Only Alex can manage access.
4. As Alex, choose **Remove access** for Maya. Her next list refresh hides the document. Any new read or save is denied, even from an already open editor. Previously loaded text remains visible until closed.

Sharing uses the embedded collaborators array. Owner checks apply to every sharing change. Content saves require the selected user to be the owner or have their own editor grant. Changes across tabs appear on refresh or reopen.

## Export to Word

Select **Export .docx** in the editor’s three-dot menu. Anyone with the document open, including a viewer, can download their current local copy. Export includes unsaved edits and preserves headings, emphasis, lists and paragraph breaks. The title becomes the file name. Importing that file back into Docstor extracts text only.

## Workspace

Header avatars show collaborators currently viewing the document in real time, pulsing while someone types (`GET/POST /api/v1/documents/:id/presence` via SSE). Owners and editors can add, reply to, and resolve document comments, which stream live across open tabs. Press Enter to send a reply.

Use the three-dot menu for import, `.docx` export, account settings, and local trash. The search shortcut is Ctrl+K or Command+K. Favorites and trash stay local to the account on this browser. Page icons and covers are browser preferences. Trash hides a page without deleting it from MongoDB. Word export flattens table rows to text.
