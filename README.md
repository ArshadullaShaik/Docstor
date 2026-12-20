# Docstor

First milestone. Create a blank document and switch between Alex, Maya and Sam to check which documents each account can see. Refresh to confirm persistence. Demo identities are selectable by anyone. Use sample data only.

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

## Trace a create request

1. In src/main.tsx, Library sends a title and the tab's selected demo identity to POST /api/v1/documents.
2. server/index.ts mounts the Express router from server/api.ts. The router checks the identity against MongoDB and validates the body with Zod.
3. server/models.ts defines the document defaults. MongoDB stores the owner, blank editor tree, version and collaborators together.
4. GET /api/v1/documents filters by owner or collaborator and omits the editor tree.

Next implement opening one document with the same visibility filter, then editing and version-checked saves. Sharing controls and text import are pending.
