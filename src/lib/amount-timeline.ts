import { amountAt, parseAmounts } from "@/lib/finance/amounts";
import { isValidIsoDate, type Day } from "@/lib/finance/dates";
import type { AmountsInput } from "@/lib/finance/schemas";
import { amountText, dateYear, moneyEuros, parseAmount } from "@/lib/format";

/** A form row of an amount timeline; `from` is ignored on the first row (from the beginning). */
export interface AmountRow {
  from: string;
  amount: string;
}

export const amountRows = (amounts: AmountsInput): AmountRow[] =>
  amounts.map((entry) => ({ from: entry.from ?? "", amount: amountText(entry.amount) }));

export const emptyAmountRows = (): AmountRow[] => [{ from: "", amount: "" }];

export type ParsedAmounts = { ok: true; amounts: AmountsInput } | { ok: false; error: string };

/** Form rows as an API timeline, later rows sorted by date; a Dutch error for the first invalid row. */
export function parseAmountRows(rows: AmountRow[], { allowNegative = true } = {}): ParsedAmounts {
  if (rows.length === 0) return { ok: false, error: "Vul een bedrag in" };
  const parsed: { from: string | null; amount: number }[] = [];
  for (const [index, row] of rows.entries()) {
    const amount = parseAmount(row.amount);
    if (amount === null || (!allowNegative && amount < 0)) {
      const where = index === 0 ? "" : ` (wijziging ${index})`;
      return { ok: false, error: `Vul een geldig bedrag in${where}, bijv. 19,49` };
    }
    if (index > 0 && !isValidIsoDate(row.from)) {
      return { ok: false, error: `Vul een datum in bij wijziging ${index}` };
    }
    parsed.push({ from: index === 0 ? null : row.from, amount });
  }
  const [first, ...later] = parsed;
  later.sort((a, b) => a.from!.localeCompare(b.from!));
  if (later.some((entry, index) => index > 0 && entry.from === later[index - 1].from)) {
    return { ok: false, error: "Elke datum mag maar één keer voorkomen" };
  }
  return { ok: true, amounts: [first, ...later] };
}

/** "→ € 550,00 vanaf 1 feb 2027" for the next change after today, else "sinds 1 feb 2027"; none for one amount. */
export function amountsHint(amounts: AmountsInput, today: Day): string | undefined {
  if (amounts.length < 2) return undefined;
  const timeline = parseAmounts(amounts);
  const next = timeline.find((entry) => entry.from !== null && entry.from > today);
  if (next) return `→ ${moneyEuros(next.amount)} vanaf ${dateYear(next.from!)}`;
  const latest = timeline.at(-1)!;
  return `sinds ${dateYear(latest.from!)}`;
}

/** The amount valid on `today`. */
export const currentAmount = (amounts: AmountsInput, today: Day): number => amountAt(parseAmounts(amounts), today);
