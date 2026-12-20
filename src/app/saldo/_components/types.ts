import type { ChangeKind } from "@/lib/finance/balances";
import type { BalanceAccount } from "@/lib/finance/schemas";
import type { BalanceCheckpoint, BalancePoint } from "@/components/charts";

/** Search param of the account shown on Saldo; left out for the current account. */
export const ACCOUNT_PARAM = "rekening";

const ACCOUNT_KEYS: Record<Exclude<BalanceAccount, "savings">, string> = {
  current: "lopend",
  fixed: "vast",
  buffer: "buffer",
};

/** `?rekening=` value of the cash (wallet) view: not a checkpoint account, movements instead. */
export const CASH_KEY = "contant";

/** URL value of an account: "lopend", "vast", "buffer" or "spaar-<id>". */
export const accountKey = (account: BalanceAccount, savingsAccountId: number | null): string =>
  account === "savings" ? `spaar-${savingsAccountId}` : ACCOUNT_KEYS[account];

/** One change of an account's balance; amounts in cents. */
export interface ChangeItem {
  date: string;
  time: string | null;
  name: string;
  amount: number;
  /** What kind of change, in words. */
  label: string;
  /** A planned occurrence without a linked bank line. */
  planned: boolean;
  /** A bank line linked to a planned occurrence: planned date and amount, and all its lines together. */
  plan: { date: string; amount: number | null; real: number } | null;
}

/** Everything the Saldo page shows of one account; amounts in cents. */
export interface AccountView {
  /** `?rekening=` value: "lopend", "vast", "buffer" or "spaar-<id>" (see accountKey). */
  key: string;
  label: string;
  account: BalanceAccount;
  savingsAccountId: number | null;
  /** Expected balance at the end of today. */
  expected: number | null;
  /** Expected balance at the end of each day in the chart window, by date. */
  points: BalancePoint[];
  /** All checkpoints, newest first, with what changed since the one before. */
  checkpoints: (BalanceCheckpoint & {
    id: number;
    expected: number | null;
    changes: ChangeItem[];
  })[];
  /** Changes since the last checkpoint, per kind. */
  since: {
    kind: ChangeKind;
    label: string;
    total: number;
    items: ChangeItem[];
  }[];
}
