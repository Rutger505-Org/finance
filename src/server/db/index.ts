import { env } from "@/env";
import { logger } from "@/server/log";
import { drizzle } from "drizzle-orm/postgres-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "./schema";

const log = logger("db");

/**
 * Cache the database connection in development. This avoids creating a new connection on every HMR
 * update.
 */
const globalForDb = globalThis as unknown as {
  client: postgres.Sql | undefined;
};

export const client =
  globalForDb.client ??
  postgres(env.DATABASE_URL, {
    onnotice: (notice) => log.debug("notice", { code: notice.code, message: notice.message }),
    onclose: () => log.debug("connection closed"),
  });
if (env.NODE_ENV !== "production") globalForDb.client = client;

export const db = drizzle(client, { schema });
/** Any Postgres driver: postgres.js in the app, PGlite in the tests. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
