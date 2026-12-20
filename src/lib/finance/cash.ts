/**
 * Cash (contant): what is in the wallet. Amounts in cents.
 *
 * - A `set` movement is the absolute cash amount at its moment (a manual correction).
 * - A `withdrawal` adds its (positive) amount: money from the current account into cash.
 * - A `deposit` subtracts its (positive) amount: cash put back on the current account.
 * - A cash spending subtracts its amount; a negative one (cash received back) adds.
 *
 * Balance at a moment = the latest set at or before it (0 without one) + withdrawals after it − cash spendings after
 * it. Order: by date, then time, where a missing time counts as the start of the day (00:00); on the same moment a
 * set comes first, then withdrawals, then spendings, then by id. So a set and a spending on the same day without
 * times: the set first, the spending comes off it.
 */

export type CashMovementKind = "withdrawal" | "deposit" | "set";

export type CashMovementInput = {
  id: number;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM, null when unknown. */
  time: string | null;
  amount: number;
  kind: CashMovementKind;
  description: string;
};

export type CashSpendingInput = {
  id: number;
  date: string;
  time: string | null;
  /** Negative is cash received back. */
  amount: number;
  description: string;
};

export type CashEntry =
  | { type: "movement"; kind: CashMovementKind; id: number; date: string; time: string | null; description: string; amount: number; change: number; balance: number }
  | { type: "spending"; id: number; date: string; time: string | null; description: string; amount: number; change: number; balance: number };

const rank = { set: 0, withdrawal: 1, deposit: 2, spending: 3 } as const;

type Sortable = { date: string; time: string | null; rank: number; id: number };

function compare(a: Sortable, b: Sortable): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const at = a.time ?? "00:00";
  const bt = b.time ?? "00:00";
  if (at !== bt) return at < bt ? -1 : 1;
  return a.rank - b.rank || a.id - b.id;
}

/**
 * Every movement and cash spending in chronological order (see the module comment), each with what it changed
 * (`change`; for a set: the correction against the balance before it) and the balance after it.
 */
export function cashTimeline(movements: CashMovementInput[], spendings: CashSpendingInput[]): CashEntry[] {
  const items = [
    ...movements.map((m) => ({ ...m, rank: rank[m.kind], source: "movement" as const })),
    ...spendings.map((s) => ({ ...s, rank: rank.spending, source: "spending" as const })),
  ].sort(compare);
  let balance = 0;
  return items.map((item): CashEntry => {
    const before = balance;
    if (item.source === "spending") {
      balance -= item.amount;
      const { id, date, time, description, amount } = item;
      return { type: "spending", id, date, time, description, amount, change: balance - before, balance };
    }
    if (item.kind === "set") balance = item.amount;
    else balance += item.kind === "deposit" ? -item.amount : item.amount;
    const { id, kind, date, time, description, amount } = item;
    return { type: "movement", kind, id, date, time, description, amount, change: balance - before, balance };
  });
}

/**
 * The cash balance at the end of `date`, or at `time` that day (entries without a time count as 00:00, so they're
 * in). Without `at`: after everything.
 */
export function cashBalanceAt(
  movements: CashMovementInput[],
  spendings: CashSpendingInput[],
  at?: { date: string; time?: string | null },
): number {
  const moment = at && { date: at.date, time: at.time ?? "23:59", rank: Infinity, id: Infinity };
  const entries = cashTimeline(movements, spendings).filter(
    (entry) => !moment || compare({ ...entry, rank: 0, id: 0 }, moment) <= 0,
  );
  return entries.at(-1)?.balance ?? 0;
}
