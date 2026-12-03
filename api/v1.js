// Vercel Function entry for the listendeck caching server.
// vercel.json rewrites /api/v1/* here; the Hono app in server/app.js routes it.

import { createApp, restoreRewrittenPath } from "../server/app.js";
import { createContextFactory } from "../server/runtime.js";

const app = createApp(createContextFactory());

export default {
  async fetch(request) {
    return app.fetch(await restoreRewrittenPath(request));
  },
};
