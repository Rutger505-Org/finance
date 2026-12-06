import { changePosition, checkpointPosition } from "./balances";
import { dayFromYMD, daysInMonth, isoDay, parseDay, type Day } from "./dates";
import { inScenario, monthOfDay, parseMonth, summarizeSavings, type SpreadScenario } from "./savings";
import type { SavingsAccountDto } from "./schemas";

/** A real balance of the account: euros at the end of `date`, or at `time` that day. */
export interface SavingsCheckpoint {
  amount: number;
  date: string;
  time: string | null;
}

export interface ProjectionPoint {
  day: Day;
  /** Cents. */
  value: number;
  /** After today: planned, not seen on the bank. */
  projected: boolean;
}

export interface ProjectionLine {
  accountId: number;
  name: string;
  /** Whether its spread counts in the scenario; otherwise only its planned withdrawals move it. */
  counts: boolean;
  points: ProjectionPoint[];
}

export interface SavingsProjection {
  /** Every x: the last day of each month, plus today. */
  days: Day[];
  today: Day;
  lines: ProjectionLine[];
  /** Sum of all lines. */
  total: ProjectionPoint[];
}

/** How far back the real part goes at most, in months before this one. */
export const PROJECTION_HISTORY_MONTHS = 24;

const cents = (euros: number) => Math.round(euros * 100);
const monthEnd = (index: number) => {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return dayFromYMD(year, month, daysInMonth(year, month));
};

/**
 * Real balance (cents) at the end of `day` from the checkpoints and transfers, ordered as `reconcile` does: the
 * latest checkpoint up to then plus the transfers after it; before the first checkpoint, that one minus the
 * transfers in between, counted back. Null without checkpoints.
 */
export function balanceAt(
  checkpoints: SavingsCheckpoint[],
  transfers: Pick<SavingsAccountDto["transfers"][number], "amount" | "date" | "time">[],
  day: Day,
): number | null {
  if (checkpoints.length === 0) return null;
  const end = day * 1441 + 1440;
  const positioned = checkpoints
    .map((c) => ({ amount: cents(c.amount), position: checkpointPosition({ day: parseDay(c.date), time: c.time }) }))
    .sort((a, b) => a.position - b.position);
  const moves = transfers.map((t) => ({ amount: cents(t.amount), position: changePosition({ day: parseDay(t.date), time: t.time }) }));
  const before = positioned.filter((c) => c.position <= end).at(-1);
  if (before) {
    const moved = moves.filter((m) => m.position > before.position && m.position <= end).reduce((sum, m) => sum + m.amount, 0);
    return before.amount - moved;
  }
  const first = positioned[0];
  const moved = moves.filter((m) => m.position > end && m.position <= first.position).reduce((sum, m) => sum + m.amount, 0);
  return first.amount + moved;
}

/**
 * Balance per savings account over the months, for a scenario: real up to today (checkpoints and transfers), then
 * planned: every account loses its planned withdrawals after today (they belong to the account, not to a
 * scenario); an account that counts in the scenario also loses its monthly spread (`summarizeAccount` with the
 * scenario's start date, so the same amount as Posten) from the first spread month through `until`, at the end of
 * each month. Accounts without a checkpoint are left out. Runs from the first checkpoint (at most
 * `PROJECTION_HISTORY_MONTHS` back) through the latest `until` or planned withdrawal.
 */
export function projectSavings(
  accounts: { account: SavingsAccountDto; checkpoints: SavingsCheckpoint[] }[],
  scenario: SpreadScenario,
  today: Day,
): SavingsProjection {
  const counting = new Set(inScenario(accounts.map((a) => a.account), scenario.id).map((a) => a.id));
  const shown = accounts.filter((a) => a.checkpoints.length > 0);
  const thisMonth = monthOfDay(today);
  const after = isoDay(today);
  if (shown.length === 0) return { days: [], today, lines: [], total: [] };

  const firstCheckpoint = Math.min(...shown.flatMap((a) => a.checkpoints.map((c) => monthOfDay(parseDay(c.date)))));
  const startMonth = Math.max(Math.min(firstCheckpoint, thisMonth), thisMonth - PROJECTION_HISTORY_MONTHS);
  const endMonth = Math.max(
    thisMonth,
    ...shown.flatMap(({ account }) => [
      ...(account.until ? [parseMonth(account.until)] : []),
      ...account.withdrawals.filter((w) => w.date > after).map((w) => monthOfDay(parseDay(w.date))),
    ]),
  );
  const days = [...new Set([...range(startMonth, endMonth).map(monthEnd), today])].sort((a, b) => a - b);

  const lines = shown.map(({ account, checkpoints }): ProjectionLine => {
    const counts = counting.has(account.id);
    const now = balanceAt(checkpoints, account.transfers, today)!;
    const summary =
      counts && account.until
        ? summarizeSavings({ balance: now / 100, until: account.until, withdrawals: account.withdrawals }, today, scenario.startDate)
        : null;
    const spread = summary?.firstMonth && summary.perMonth !== null
      ? { first: parseMonth(summary.firstMonth), last: parseMonth(account.until!), perMonth: cents(summary.perMonth) }
      : null;
    const points = days.map((day): ProjectionPoint => {
      if (day <= today) return { day, value: balanceAt(checkpoints, account.transfers, day)!, projected: false };
      const until = isoDay(day);
      const withdrawn = account.withdrawals
        .filter((w) => w.date > after && w.date <= until)
        .reduce((sum, w) => sum + cents(w.amount), 0);
      const spreadMonths = spread ? Math.max(0, Math.min(monthOfDay(day), spread.last) - spread.first + 1) : 0;
      return { day, value: now - withdrawn - spreadMonths * (spread?.perMonth ?? 0), projected: true };
    });
    return { accountId: account.id, name: account.name, counts, points };
  });

  const total = days.map((day, index) => ({
    day,
    value: lines.reduce((sum, line) => sum + line.points[index].value, 0),
    projected: day > today,
  }));
  return { days, today, lines, total };
}

function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
}
