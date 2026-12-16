/**
 * Minimal forward-only migration runner.
 *   npm run db:migrate            apply pending migrations in db/migrations/*.sql
 *   npm run db:migrate -- --reset drop the public schema first (DEV ONLY, refuses in production)
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pool } from "../src/lib/db";

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

export async function migrate({ reset = false }: { reset?: boolean } = {}) {
  const client = await pool.connect();
  try {
    if (reset) {
      if (process.env.NODE_ENV === "production") throw new Error("Refusing to --reset in production");
      await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
      console.log("schema reset");
    }
    await client.query("SELECT pg_advisory_lock(727001)");
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const done = new Set((await client.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    let applied = 0;
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
        console.log(`applied ${file}`);
        applied++;
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
    }
    if (applied === 0) console.log("database is up to date");
  } finally {
    await client.query("SELECT pg_advisory_unlock(727001)").catch(() => {});
    client.release();
  }
}

if (process.argv[1]?.endsWith("migrate.ts")) {
  migrate({ reset: process.argv.includes("--reset") })
    .then(() => pool.end())
    .catch(async (err) => {
      console.error(err.message);
      await pool.end();
      process.exit(1);
    });
}
