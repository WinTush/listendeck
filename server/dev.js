// Local API server for `npm run dev:api`. Uses DATABASE_URL when set, else an
// in-process Postgres (PGlite) stored in .data/pglite. Vite proxies /api/v1 here.

import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { createContextFactory } from "./runtime.js";
import { loadConfig } from "./config.js";

const port = Number(process.env.API_PORT || 8787);
const config = loadConfig();
let db;
if (!config.databaseUrl) {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite(process.env.PGLITE_DIR || ".data/pglite");
  console.log("[dev-api] No DATABASE_URL, using PGlite in .data/pglite");
}

const app = createApp(createContextFactory({ config, db }));
serve({ fetch: app.fetch, port }, () => {
  console.log(`[dev-api] listening on http://localhost:${port}/api/v1`);
});
