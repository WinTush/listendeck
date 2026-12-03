// Apply database migrations: DATABASE_URL=... npm run db:migrate
import { getPool, migrate } from "../server/db/index.js";

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!url) {
  console.error("Set DATABASE_URL first.");
  process.exit(1);
}
const db = await getPool(url);
await migrate(db);
console.log("Migrations applied.");
await /** @type {any} */ (db).end();
