import { sql, type AnyColumn } from "drizzle-orm";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Db } from ".";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function first<T>(rows: PromiseLike<T[]>): Promise<T | undefined> {
  return (await rows)[0];
}

/** For queries that always return a row: `insert … returning`, an aggregate. */
export async function one<T>(rows: PromiseLike<T[]>): Promise<T> {
  const row = await first(rows);
  if (row === undefined) throw new Error("Query returned no row");
  return row;
}

/** `Promise.all` over a map, one item at a time: writes keep their order and a check sees the writes before it. */
export async function inOrder<T, R>(items: readonly T[], fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (const [index, item] of items.entries()) results.push(await fn(item, index));
  return results;
}

/** Text by its bytes: the database's own collation ignores case and punctuation. */
export const binary = (column: AnyColumn) => sql`${column} collate "C"`;
export const byName = (column: AnyColumn) => sql`lower(${column}) collate "C"`;

export function isUniqueViolation(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) if ("code" in e && e.code === "23505") return true;
  return false;
}

/** Any number, the same for every writer. */
const WRITE_LOCK = 1;

/**
 * Everything that runs inside a `transaction` callback uses that transaction, also helpers that query `db`
 * themselves: on another connection they would miss its writes. One transaction at a time, so what one checks
 * can't change before it writes.
 */
export function transactional(db: Db): Db {
  const current = new AsyncLocalStorage<Tx>();
  const transaction: Db["transaction"] = (fn, config) => {
    const outer = current.getStore();
    if (outer) return outer.transaction((tx) => current.run(tx, () => fn(tx)));
    return db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${WRITE_LOCK})`);
      return current.run(tx, () => fn(tx));
    }, config);
  };
  return new Proxy(db, {
    get(target, property) {
      if (property === "transaction") return transaction;
      const source: Db = current.getStore() ?? target;
      const value: unknown = Reflect.get(source, property, source);
      return typeof value === "function" ? (value.bind(source) as unknown) : value;
    },
  });
}
