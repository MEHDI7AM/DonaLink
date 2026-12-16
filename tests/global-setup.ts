import { execFileSync } from "node:child_process";

/** Integration tests run against their own database, which is wiped and re-migrated before every run. */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5432/donalink_test";
  if (!/test/i.test(new URL(url).pathname)) throw new Error(`Refusing to reset a database that is not a test database: ${url}`);
  execFileSync("npx", ["tsx", "scripts/migrate.ts", "--reset"], { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
}
