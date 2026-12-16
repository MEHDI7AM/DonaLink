import { Pool, types, type PoolClient, type QueryResultRow } from "pg";
import { env } from "./env";

// Type parsers: keep DATE as a plain 'YYYY-MM-DD' string (no timezone surprises),
// and return bigint counts / numeric values as JS numbers.
types.setTypeParser(1082, (v: string) => v);
types.setTypeParser(20, (v: string) => Number.parseInt(v, 10));
types.setTypeParser(1700, (v: string) => Number.parseFloat(v));

const globalForPg = globalThis as unknown as { __donalinkPool?: Pool };

function createPool(): Pool {
  const pool = new Pool({
    connectionString: env.databaseUrl,
    ssl: env.databaseSsl ? { rejectUnauthorized: false } : undefined,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on("error", (err) => console.error("[db] idle client error", err));
  return pool;
}

export const pool: Pool = globalForPg.__donalinkPool ?? createPool();
if (!env.isProd) globalForPg.__donalinkPool = pool;

type Queryable = Pick<Pool | PoolClient, "query">;

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client: Queryable = pool,
): Promise<T[]> {
  const res = await client.query<T>(text, params as unknown[]);
  return res.rows;
}

export async function one<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client: Queryable = pool,
): Promise<T> {
  const rows = await query<T>(text, params, client);
  if (rows.length === 0) throw new Error("Expected one row, got none");
  return rows[0];
}

export async function maybeOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
  client: Queryable = pool,
): Promise<T | null> {
  const rows = await query<T>(text, params, client);
  return rows[0] ?? null;
}

/** Run `fn` in a transaction. Rolls back on any thrown error. */
export async function tx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* connection already broken */
    }
    throw err;
  } finally {
    client.release();
  }
}

export type Tx = PoolClient;

/** Postgres error helpers */
export function pgCode(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : undefined;
}
export const PG = {
  uniqueViolation: "23505",
  checkViolation: "23514",
  foreignKeyViolation: "23503",
} as const;
