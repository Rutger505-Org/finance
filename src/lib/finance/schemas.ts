import { z } from "zod";
import { daysInMonth, isValidIsoDate } from "./dates";

/**
 * Validation for everything that goes into the database: the REST API, the
 * forms and `PUT /api/v1/config` all use these schemas. Amounts are euros here;
 * the database stores cents.
 */

export const isoDate = z
  .string()
  .refine(isValidIsoDate, { message: "Expected a date as YYYY-MM-DD" });

/** HH:MM, 24h. */
export const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: "Expected a time as HH:MM" });

export const euros = z
  .number()
  .min(0)
  .max(1_000_000)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
    message: "At most 2 decimals",
  });

/** Like {@link euros}, but a balance can be negative. */
export const signedEuros = z
  .number()
  .min(-1_000_000)
  .max(1_000_000)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
    message: "At most 2 decimals",
  });

export const cycleSchema = z.discriminatedUnion("type", [
  /** Every month on `day`, moved to the last day in shorter months. */
  z.strictObject({
    type: z.literal("monthly"),
    day: z.int().min(1).max(31),
  }),
  /** Every year on `month`-`day` (29 February becomes the 28th in other years). */
  z
    .strictObject({
      type: z.literal("yearly"),
      month: z.int().min(1).max(12),
      day: z.int().min(1).max(31),
    })
    .refine((cycle) => cycle.day <= daysInMonth(2024, cycle.month), {
      message: "Day does not exist in that month",
      path: ["day"],
    }),
  /** Every `days` days, counted from `anchor` (any known occurrence). */
  z.strictObject({
    type: z.literal("interval"),
    days: z.int().min(1).max(366),
    anchor: isoDate,
  }),
]);
export type Cycle = z.infer<typeof cycleSchema>;

/**
 * - fixed: direct debit from the fixed-costs account.
 * - current: paid from the current account; the day before the due date the
 *   reserved money moves back from the fixed-costs account to the current account.
 */
export const accountSchema = z.enum(["fixed", "current"]);
export type Account = z.infer<typeof accountSchema>;

const name = z.string().trim().min(1).max(100);
const note = z.string().max(1000).nullable();
const id = z.int().positive();

/** The scenarios an income or expense belongs to; null = all of them. */
export const scenarioIdsSchema = z
  .array(id)
  .min(1)
  .max(50)
  .refine((ids) => new Set(ids).size === ids.length, { message: "Dubbele situatie" })
  .nullable();

/**
 * Amount timeline: the amount changes from a date, never retroactively. The first entry has `from` null (from the
 * beginning), later ones strictly later dates. Each occurrence takes the amount valid on its own day.
 */
export const amountsSchema = z
  .array(
    z.strictObject({
      from: isoDate.nullable().describe("First day this amount is valid; null on the first entry only."),
      amount: euros,
    }),
  )
  .min(1)
  .max(100)
  .superRefine((entries, ctx) =>
    entries.forEach((entry, index) => {
      if (index === 0 ? entry.from !== null : entry.from === null) {
        ctx.addIssue({
          code: "custom",
          message: index === 0 ? "De eerste wijziging heeft geen datum" : "Wijziging zonder datum",
          path: [index, "from"],
        });
      } else if (index > 1 && entry.from! <= entries[index - 1].from!) {
        ctx.addIssue({ code: "custom", message: "Wijzigingen op volgorde van datum, elke datum één keer", path: [index, "from"] });
      }
    }),
  );
export type AmountsInput = z.infer<typeof amountsSchema>;

const amountShortcut = euros.describe("Shortcut for `amounts` with one entry: this amount from the beginning.");
const amountChange = euros.describe(
  "Shortcut: change the amount from `amountFrom` (default today) on; earlier occurrences keep their amount. An entry on that exact date is replaced, later entries stay.",
);
const amountFrom = isoDate.describe("Day the changed `amount` takes effect; default today.");

/** Create: `amounts`, or the one-amount shortcut under `key`; exactly one of them. */
const oneAmount =
  (key: "amount" | "amountPerTerm") => (value: { amounts?: unknown } & Record<string, unknown>, ctx: z.RefinementCtx) => {
    if ((value.amounts === undefined) === (value[key] === undefined)) {
      ctx.addIssue({ code: "custom", message: `Give either \`amounts\` or \`${key}\``, path: ["amounts"] });
    }
  };

/** Patch: `amounts` replaces the timeline, the shortcut under `key` (with `amountFrom`) adds a change; not both. */
const amountPatch =
  (key: "amount" | "amountPerTerm") =>
  (value: { amounts?: unknown; amountFrom?: unknown } & Record<string, unknown>, ctx: z.RefinementCtx) => {
    if (value.amounts !== undefined && value[key] !== undefined) {
      ctx.addIssue({ code: "custom", message: `Give either \`amounts\` or \`${key}\``, path: ["amounts"] });
    }
    if (value.amountFrom !== undefined && value[key] === undefined) {
      ctx.addIssue({ code: "custom", message: `\`amountFrom\` needs \`${key}\``, path: ["amountFrom"] });
    }
  };

const incomeFields = {
  name,
  amounts: amountsSchema,
  cycle: cycleSchema,
  /** The main income sets the spending period: until its next payment. */
  main: z.boolean(),
  active: z.boolean(),
  scenarioIds: scenarioIdsSchema,
  note,
};

const expenseFields = {
  name,
  amounts: amountsSchema,
  cycle: cycleSchema,
  account: accountSchema,
  from: isoDate
    .nullable()
    .describe(
      "First day (inclusive) the expense runs; null = unbounded. Every planned movement whose own day is before it is left out: for an expense paid from the current account the refund the day before `from` is out, the payment on `from` in.",
    ),
  until: isoDate
    .nullable()
    .describe(
      "Last day (inclusive) the expense runs; null = unbounded. Movements after it are left out; once it is before today the expense no longer counts in the monthly costs and auto transfers.",
    ),
  active: z.boolean(),
  scenarioIds: scenarioIdsSchema,
  note,
};

const incomeCreateFields = {
  ...incomeFields,
  amounts: amountsSchema.optional(),
  amount: amountShortcut.optional(),
  main: incomeFields.main.optional(),
  active: incomeFields.active.optional(),
  scenarioIds: scenarioIdsSchema.optional(),
  note: note.optional(),
};
export const incomeCreate = z.strictObject(incomeCreateFields).superRefine(oneAmount("amount"));
export const incomePatch = z
  .strictObject({ ...incomeFields, amount: amountChange, amountFrom })
  .partial()
  .superRefine(amountPatch("amount"));
export const incomeDto = z.strictObject({ id, ...incomeFields });
export type IncomeCreate = z.infer<typeof incomeCreate>;
export type IncomePatch = z.infer<typeof incomePatch>;
export type IncomeDto = z.infer<typeof incomeDto>;

/** `from` must not be after `until` (ISO dates compare as strings). */
const boundsInOrder = (value: { from?: string | null; until?: string | null }, ctx: z.RefinementCtx) => {
  if (value.from && value.until && value.from > value.until) {
    ctx.addIssue({ code: "custom", message: "Vanaf moet op of voor tot en met liggen", path: ["until"] });
  }
};

const expenseCreateFields = {
  ...expenseFields,
  amounts: amountsSchema.optional(),
  amount: amountShortcut.optional(),
  from: expenseFields.from.optional(),
  until: expenseFields.until.optional(),
  active: expenseFields.active.optional(),
  scenarioIds: scenarioIdsSchema.optional(),
  note: note.optional(),
};
export const expenseCreate = z
  .strictObject(expenseCreateFields)
  .superRefine(boundsInOrder)
  .superRefine(oneAmount("amount"));
export const expensePatch = z
  .strictObject({ ...expenseFields, amount: amountChange, amountFrom })
  .partial()
  .superRefine(boundsInOrder)
  .superRefine(amountPatch("amount"));
export const expenseDto = z.strictObject({ id, ...expenseFields });
export type ExpenseCreate = z.infer<typeof expenseCreate>;
export type ExpensePatch = z.infer<typeof expensePatch>;
export type ExpenseDto = z.infer<typeof expenseDto>;

/** A situation to compare. The real one is what the overview and transfers use; there is always exactly one. */
const scenarioFields = {
  name: z.string().trim().min(1).max(50),
  real: z.boolean(),
  /** From when it applies (e.g. a move); null = now. Savings are spread from then on. */
  startDate: isoDate.nullable(),
};
export const scenarioCreate = z.strictObject({
  ...scenarioFields,
  real: scenarioFields.real.optional(),
  startDate: scenarioFields.startDate.optional(),
});
/** `real: true` makes this the real scenario; the real flag can't be switched off directly. */
export const scenarioPatch = z.strictObject(scenarioFields).partial();
export const scenarioDto = z.strictObject({ id, ...scenarioFields });
export type ScenarioCreate = z.infer<typeof scenarioCreate>;
export type ScenarioPatch = z.infer<typeof scenarioPatch>;
export type ScenarioDto = z.infer<typeof scenarioDto>;

/** YYYY-MM */
export const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { message: "Expected a month as YYYY-MM" });

/** Uppercase without spaces; Dutch and other IBANs, checked with the mod-97 checksum. */
export const iban = z
  .string()
  .transform((value) => value.replace(/\s+/g, "").toUpperCase())
  .refine(isValidIban, { message: "Geen geldig IBAN" });

export function isValidIban(value: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(value)) return false;
  const digits = (value.slice(4) + value.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let remainder = 0;
  for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1;
}

/** A one-off payment the savings must still cover (e.g. a yearly fee). */
export const savingsWithdrawal = z.strictObject({ name, amount: euros, date: isoDate, note: note.optional() });
export type SavingsWithdrawal = z.infer<typeof savingsWithdrawal>;

/**
 * A savings account. What's free after the planned withdrawals is spread over the months through `until`
 * (inclusive); without `until` it isn't (a buffer). Its balance is its latest checkpoint.
 */
const savingsAccountFields = {
  name,
  /** Its own IBAN, to recognise transfers in the current account's statement. */
  iban: iban.nullable(),
  until: yearMonth.nullable(),
  withdrawals: z.array(savingsWithdrawal).max(100),
  /** Scenarios whose monthly budget the spread counts in; null for all. */
  scenarioIds: scenarioIdsSchema,
  note,
};
export const savingsAccountCreate = z.strictObject({
  ...savingsAccountFields,
  iban: savingsAccountFields.iban.optional(),
  until: savingsAccountFields.until.optional(),
  withdrawals: savingsAccountFields.withdrawals.optional(),
  scenarioIds: scenarioIdsSchema.optional(),
  note: note.optional(),
  /** First checkpoint. */
  balance: z.strictObject({ amount: signedEuros, date: isoDate }).optional(),
});
export const savingsAccountPatch = z.strictObject(savingsAccountFields).partial();
export type SavingsAccountCreate = z.infer<typeof savingsAccountCreate>;
export type SavingsAccountPatch = z.infer<typeof savingsAccountPatch>;

/** A savings account by id, name (case-insensitive) or IBAN. */
export const savingsAccountRef = z.union([id, z.string().trim().min(1).max(100)]);
export type SavingsAccountRef = z.infer<typeof savingsAccountRef>;

const transferDescription = z.string().trim().min(1).max(200);
/** Positive: savings → current, negative: current → savings. */
const transferAmount = signedEuros.refine((value) => value !== 0, { message: "Bedrag mag geen 0 zijn" });

/** Real money moved between a savings account and the current account, as on the current account's statement. */
const savingsTransferFields = {
  savingsAccountId: id,
  date: isoDate,
  /** Time on `date`, null when unknown; ordered against checkpoints like a spending's. */
  time: clockTime.nullable(),
  amount: transferAmount,
  description: transferDescription,
  note,
};
export const savingsTransferCreate = z.strictObject({
  ...savingsTransferFields,
  /** Defaults to today. */
  date: isoDate.optional(),
  time: clockTime.nullable().optional(),
  note: note.optional(),
});
export const savingsTransferDto = z.strictObject({ id, ...savingsTransferFields });
export const savingsTransferFilter = z.strictObject({
  savingsAccountId: z.coerce.number().pipe(id).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
export type SavingsTransferCreate = z.infer<typeof savingsTransferCreate>;
export type SavingsTransferDto = z.infer<typeof savingsTransferDto>;
export type SavingsTransferFilter = z.infer<typeof savingsTransferFilter>;

/** What the summary of a savings account needs: its current balance, the withdrawals and `until`. */
export interface Savings {
  balance: number;
  until: string;
  withdrawals: SavingsWithdrawal[];
}

/**
 * How much a transfer moves:
 * - "auto": what the fixed amounts and incomes don't cover yet, spread over
 *   the auto transfers, rounded up to the cent per transfer.
 * - euros: always this amount.
 * - amount timeline (`[{ from, amount }]`): a fixed amount that changes from a date; one entry is stored as euros.
 * - { income }: the whole amount of that income, e.g. the day after it arrives (its own timeline applies).
 */
export const transferAmountSchema = z.union([
  z.literal("auto"),
  euros,
  amountsSchema,
  z.strictObject({ income: id }),
]);
export type TransferAmount = z.infer<typeof transferAmountSchema>;

/** The income a transfer takes its amount from, if any. */
export const linkedIncome = (amount: TransferAmount): number | null =>
  typeof amount === "object" && !Array.isArray(amount) ? amount.income : null;

/** Where a transfer from the current account goes: the fixed-costs account or the buffer account (pots). */
export const transferAccountSchema = z.enum(["fixed", "buffer"]);
export type TransferAccount = z.infer<typeof transferAccountSchema>;

/** Recurring transfer from the current account to the fixed-costs account (default) or the buffer account. */
export const transferSchema = z.strictObject({
  name,
  cycle: cycleSchema,
  amount: transferAmountSchema,
  account: transferAccountSchema
    .optional()
    .describe(
      'Destination; omitted = "fixed". For a buffer transfer "auto" is the active pots\' contributions per termijn, spread over the auto buffer transfers.',
    ),
});
export type Transfer = z.infer<typeof transferSchema>;

/** A transfer's destination; old settings without `account` go to the fixed-costs account. */
export const transferAccount = (transfer: { account?: TransferAccount }): TransferAccount => transfer.account ?? "fixed";

export const settingsSchema = z.strictObject({
  /** Names are unique: booked lines link a transfer by name. */
  transfers: z
    .array(transferSchema)
    .min(1)
    .max(10)
    .superRefine((transfers, ctx) => uniqueValues(transfers.map((transfer) => transfer.name), ctx)),
  bufferIban: iban
    .nullable()
    .optional()
    .describe("IBAN of the buffer account (pots), to recognise its lines; omitted on PUT = keep the saved one."),
  potsFrom: isoDate
    .nullable()
    .optional()
    .describe(
      "From this date every spending gets a pot; spendings without one from it are listed as Zonder potje (GET /spendings?withoutPot=true). null = no warnings; omitted on PUT = keep the saved one.",
    ),
  leftoverAccountId: id
    .nullable()
    .optional()
    .describe(
      "Savings account that what's over on the current account goes to (overview `current.leftover`); null = none chosen; omitted on PUT = keep the saved one.",
    ),
});
export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  transfers: [{ name: "Overboeking naar vaste lasten", cycle: { type: "monthly", day: 1 }, amount: "auto" }],
  bufferIban: null,
  potsFrom: null,
  leftoverAccountId: null,
};

/** Income ids the transfers take their amount from. */
export function linkedIncomeIds(settings: Settings): number[] {
  return settings.transfers.flatMap((transfer) => linkedIncome(transfer.amount) ?? []);
}

/** Accounts with checkpoints: the two of `accountSchema`, the buffer account (pots) and the savings accounts. */
export const balanceAccountSchema = z.enum(["current", "fixed", "buffer", "savings"]);
export type BalanceAccount = z.infer<typeof balanceAccountSchema>;

/** A checkpoint: the real balance at the end of `date`, or at `time` that day. */
export const balanceCreate = z
  .strictObject({
    account: balanceAccountSchema,
    /** Required for, and only for, account "savings". */
    savingsAccountId: id.optional(),
    amount: signedEuros,
    /** Defaults to today. */
    date: isoDate.optional(),
    /** HH:MM; spendings later that day come after it. Default: end of the day. */
    time: clockTime.optional(),
  })
  .refine((value) => (value.account === "savings") === (value.savingsAccountId !== undefined), {
    message: "savingsAccountId is required for, and only for, account savings",
    path: ["savingsAccountId"],
  });
export const balanceDto = z.strictObject({
  id,
  account: balanceAccountSchema,
  savingsAccountId: id.nullable(),
  amount: signedEuros,
  date: isoDate,
  time: clockTime.nullable(),
});
export type BalanceCreate = z.infer<typeof balanceCreate>;
export type BalanceDto = z.infer<typeof balanceDto>;

export const savingsAccountDto = z.strictObject({
  id,
  ...savingsAccountFields,
  /** Latest checkpoint, null without one. */
  balance: z.strictObject({ amount: signedEuros, date: isoDate, time: clockTime.nullable() }).nullable(),
  /** All its transfers, newest first. */
  transfers: z.array(savingsTransferDto),
});
export type SavingsAccountDto = z.infer<typeof savingsAccountDto>;

/** `saving`: part of the buffer account, carries over. `running`: a budget per termijn from the current account. */
export const potKind = z.enum(["running", "saving"]);
export type PotKind = z.infer<typeof potKind>;

/**
 * A pot for irregular purchases (clothes, a bike) or a budget per termijn (groceries). Every termijn from `from` on
 * it gets the amount of `amounts` valid on the termijn's first day; spendings linked to it (`potId`) come off it.
 * No cap.
 */
const potFields = {
  name,
  kind: potKind.describe(
    '"saving": a virtual part of the buffer account; its balance carries over, the auto buffer transfers move its contributions and its spendings come back from the buffer. "running": a budget per termijn paid from the current account; its balance is this termijn\'s budget minus this termijn\'s spendings, nothing carries over. Can\'t change once spendings or top-ups are linked.',
  ),
  /** Contribution per termijn (pay period of the main income), valid on the termijn's first day. */
  amounts: amountsSchema.describe(
    "Contribution per termijn as an amount timeline; a termijn takes the amount valid on its first day, so a change counts from the first termijn starting on or after its date.",
  ),
  from: isoDate.describe(
    "First day it gets contributions: the termijn containing it counts in full, then one per termijn.",
  ),
  until: isoDate
    .nullable()
    .describe("Last day it gets contributions (the termijn containing it counts); null = no end. The pot keeps its balance."),
  /** Inactive or not in the real scenario: no contributions at all (paused); its spendings still come off it. */
  active: z.boolean(),
  /** Scenarios it belongs to; null for all. Only the real scenario's active pots get contributions. */
  scenarioIds: scenarioIdsSchema,
  note,
};
const potCreateFields = {
  ...potFields,
  amounts: potFields.amounts.optional(),
  amountPerTerm: amountShortcut.optional(),
  /** Defaults to "saving". */
  kind: potKind.optional(),
  /** Defaults to today. */
  from: potFields.from.optional(),
  until: potFields.until.optional(),
  active: potFields.active.optional(),
  scenarioIds: scenarioIdsSchema.optional(),
  note: note.optional(),
};
export const potCreate = z
  .strictObject(potCreateFields)
  .superRefine(boundsInOrder)
  .superRefine(oneAmount("amountPerTerm"));
export const potPatch = z
  .strictObject({ ...potFields, amountPerTerm: amountChange, amountFrom })
  .partial()
  .superRefine(boundsInOrder)
  .superRefine(amountPatch("amountPerTerm"));
export const potDto = z.strictObject({ id, ...potFields });
export type PotCreate = z.infer<typeof potCreate>;
export type PotPatch = z.infer<typeof potPatch>;
export type PotDto = z.infer<typeof potDto>;

/**
 * A calendar week (Monday–Sunday) of a running pot, cut to its termijn (edge weeks partial). `budget` = termijn budget
 * × days of the week inside the termijn ÷ days in the termijn.
 */
export const potWeekDto = z.strictObject({
  start: isoDate,
  end: isoDate,
  budget: euros,
  /** Spendings counting in the week (counting day). */
  spent: signedEuros,
  /** budget − spent of this week alone. */
  difference: signedEuros,
  /** Rolls over within the termijn: budgets of weeks 1..N − spent in weeks 1..N. */
  available: signedEuros,
});
/** What a pot was planned to get, had and spent in a termijn. */
export const potTermDto = z.strictObject({
  /** First and last day of the termijn, inclusive. */
  start: isoDate,
  end: isoDate,
  /** Planned: the amount valid on the termijn's first day; for a running pot its budget for the termijn. */
  contributed: euros,
  /** Manual top-ups (saving pots only). */
  toppedUp: euros,
  /** Spendings counting in the termijn (saving: by payment date; running: by `countingDate`), paid through today. */
  spent: signedEuros,
  /** contributed + toppedUp − spent. */
  difference: signedEuros,
  /** Saving pots: part of `spent` the pot couldn't pay, paid by "Over" of this termijn; running: 0. */
  fromLeftover: euros,
  /** Saving: the pot's balance at the termijn's end (carried over; below 0 only when paused). Running: `difference`. */
  balance: signedEuros,
  /** Running pots: the calendar weeks of the termijn, with rollover; saving pots: empty. */
  weeks: z.array(potWeekDto),
});
export const potSummaryDto = z.strictObject({
  ...potDto.shape,
  /** Contribution in the current termijn: the amount of `amounts` valid on its first day. */
  amountPerTerm: euros,
  /** Contributions from `from` through the current termijn (or `until`'s); 0 when inactive or not in the real scenario. */
  contributed: euros,
  /** Manual top-ups through today (saving pots only). */
  toppedUp: euros,
  /** Linked spendings paid through today (negative ones, money back, lower it), also those counting in a later termijn, and open debts. */
  spent: signedEuros,
  /** Running pots: part of `spent` that counts after the current termijn (paid already for a later outing); saving: 0. */
  prepaid: signedEuros,
  /** Saving pots: part of `spent` that "Over" paid, all termijnen; running: 0. */
  fromLeftover: euros,
  /** Saving: contributed + toppedUp − spent + fromLeftover. Running: what is left this termijn, `current.balance`. */
  balance: signedEuros,
  /** The current termijn. */
  current: potTermDto,
  /** The termijn picked by `?date=` (default the current one); a later termijn shows its plan and what is paid for it. */
  selected: potTermDto,
  /** Oldest first, from the termijn of `from` (or the first spending, if earlier) through the current one. */
  perTerm: z.array(potTermDto),
  /** Spent per termijn in `perTerm` on average; null without any. */
  averageSpentPerTerm: signedEuros.nullable(),
});
export const potsSummaryDto = z.strictObject({
  pots: z.array(potSummaryDto),
  buffer: z.strictObject({
    /** Sum of the saving pots' balances; open debts stay in, that money is still on the account. */
    pots: signedEuros,
    /**
     * Saving-pot spendings not yet moved back to the current account: Σ what saving pots paid (spendings without the part "Over"
     * paid) − Σ buffer withdrawals, all time.
     */
    toWithdraw: signedEuros,
    /** Still to be moved from the current to the buffer account: what the pots miss there and no planned transfer brings. */
    toTransfer: signedEuros,
    /** Expected balance of the buffer account today from its latest checkpoint; null without one. */
    expected: signedEuros.nullable(),
    /** Its latest checkpoint, null without one. */
    balance: z.strictObject({ amount: signedEuros, date: isoDate, time: clockTime.nullable() }).nullable(),
    /** Planned contribution of the active saving pots of the real scenario per termijn. */
    perTerm: euros,
  }),
});
export const potsSummaryFilter = z.strictObject({
  /** Any day in the termijn for `selected`; default today. */
  date: isoDate.optional(),
});
export type PotWeekDto = z.infer<typeof potWeekDto>;
export type PotTermDto = z.infer<typeof potTermDto>;
export type PotsSummaryFilter = z.infer<typeof potsSummaryFilter>;
export type PotSummaryDto = z.infer<typeof potSummaryDto>;
export type PotsSummaryDto = z.infer<typeof potsSummaryDto>;

const periodTotalDto = z.strictObject({ start: isoDate, end: isoDate, spent: signedEuros });
/** A termijn or calendar week so far against earlier ones up to the same point. */
export const trendComparisonDto = z.strictObject({
  start: isoDate,
  end: isoDate,
  /** Last day counted: today, or the end when it's over. */
  through: isoDate,
  /** Spent from `start` through `through`. */
  soFar: signedEuros,
  /** The earlier termijnen or weeks, oldest first, in full; none before the first data. */
  earlier: z.array(periodTotalDto),
  /** The earlier ones on average up to the same day of the termijn / weekday (in full when this one is over). */
  average: signedEuros.nullable(),
  /** soFar − average: positive = more than before. */
  difference: signedEuros.nullable(),
});
export const trendDto = z.strictObject({ term: trendComparisonDto, week: trendComparisonDto });
export const potEstimateDto = z.strictObject({
  /** The complete termijnen it is based on (the last two), oldest first, with what was spent in each. */
  basis: z.array(periodTotalDto),
  /** Spent per termijn on average over `basis`, to the cent. */
  average: signedEuros,
  /** The average rounded up to whole euros: suggested amount per termijn. */
  suggested: euros,
  perWeek: signedEuros,
  /** First day of the next termijn: apply with `PATCH /pots/{id}` `{ amountPerTerm, amountFrom }`. */
  from: isoDate,
});
export const trendsDto = z.strictObject({
  /** All spending as Uitgaven counts it (counting rule, excluded categories out). */
  total: trendDto,
  /** `total` without saving-pot spendings: the day-to-day picture. */
  daily: trendDto,
  pots: z.array(
    z.strictObject({
      id,
      name: z.string(),
      kind: potKind,
      /** Amount for the current termijn. */
      amountPerTerm: euros,
      /** Every linked spending, also history paid before the pot's `from`. */
      trend: trendDto,
      /** Null without a complete termijn of history. */
      estimate: potEstimateDto.nullable(),
    }),
  ),
});
export const trendsFilter = z.strictObject({
  /** Any day in the termijn to compare; default today. */
  date: isoDate.optional(),
  /** Earlier termijnen to compare with, default 6. */
  terms: z.coerce.number().pipe(z.int().min(1).max(24)).optional(),
  /** Earlier weeks to compare with, default 8. */
  weeks: z.coerce.number().pipe(z.int().min(1).max(52)).optional(),
});
export type TrendComparisonDto = z.infer<typeof trendComparisonDto>;
export type TrendDto = z.infer<typeof trendDto>;
export type PotEstimateDto = z.infer<typeof potEstimateDto>;
export type TrendsDto = z.infer<typeof trendsDto>;
export type TrendsFilter = z.infer<typeof trendsFilter>;

const withdrawalAmount = euros.refine((value) => value > 0, { message: "Bedrag moet groter dan 0 zijn" });

/** Money moved from the buffer account back to the current account (pot purchases paid from current). Not per pot. */
const bufferWithdrawalFields = {
  date: isoDate,
  /** Time on `date`, null when unknown; ordered against checkpoints like a spending's. */
  time: clockTime.nullable(),
  amount: withdrawalAmount,
  description: transferDescription,
  note,
};
export const bufferWithdrawalCreate = z.strictObject({
  ...bufferWithdrawalFields,
  /** Defaults to today. */
  date: isoDate.optional(),
  time: clockTime.nullable().optional(),
  note: note.optional(),
});
export const bufferWithdrawalDto = z.strictObject({ id, ...bufferWithdrawalFields });
export const bufferWithdrawalFilter = z.strictObject({ from: isoDate.optional(), to: isoDate.optional() });
export type BufferWithdrawalCreate = z.infer<typeof bufferWithdrawalCreate>;
export type BufferWithdrawalDto = z.infer<typeof bufferWithdrawalDto>;
export type BufferWithdrawalFilter = z.infer<typeof bufferWithdrawalFilter>;

/**
 * Cash (contant). `withdrawal`: money from the current account into cash (ATM, or cash received for something paid
 * by card), amount > 0, counts on the current account. `deposit`: cash put back on the current account (e.g. someone
 * transferred money for cash they got), amount > 0, counts on the current account. `set`: a correction, the absolute
 * cash amount at that moment (>= 0); it doesn't touch the current account.
 */
export const cashMovementKind = z.enum(["withdrawal", "deposit", "set"]);
export type CashMovementKind = z.infer<typeof cashMovementKind>;
const cashMovementFields = {
  date: isoDate,
  /** Time on `date`, null when unknown. */
  time: clockTime.nullable(),
  amount: euros,
  kind: cashMovementKind,
  description: transferDescription,
  note,
};
const positiveAmount = (value: { kind: CashMovementKind; amount: number }, ctx: z.RefinementCtx) => {
  if (value.kind !== "set" && value.amount <= 0) {
    ctx.addIssue({ code: "custom", path: ["amount"], message: "Bedrag moet groter dan 0 zijn" });
  }
};
export const cashMovementCreate = z
  .strictObject({
    ...cashMovementFields,
    /** Defaults to today. */
    date: isoDate.optional(),
    time: clockTime.nullable().optional(),
    note: note.optional(),
  })
  .superRefine(positiveAmount);
export const cashMovementDto = z.strictObject({ id, ...cashMovementFields });
export const cashMovementFilter = z.strictObject({
  from: isoDate.optional(),
  to: isoDate.optional(),
  kind: cashMovementKind.optional(),
});
export type CashMovementCreate = z.infer<typeof cashMovementCreate>;
export type CashMovementDto = z.infer<typeof cashMovementDto>;
export type CashMovementFilter = z.infer<typeof cashMovementFilter>;

/** Real money from the current account into the buffer account for a saving pot, outside the plan. */
const potTopUpFields = {
  potId: id,
  date: isoDate,
  /** Time on `date`, null when unknown; ordered against checkpoints like a spending's. */
  time: clockTime.nullable(),
  amount: withdrawalAmount,
  description: transferDescription,
  note,
};
export const potTopUpCreate = z.strictObject({
  ...potTopUpFields,
  /** Defaults to today. */
  date: isoDate.optional(),
  time: clockTime.nullable().optional(),
  note: note.optional(),
});
export const potTopUpPatch = z.strictObject(potTopUpFields).partial();
export const potTopUpDto = z.strictObject({ id, ...potTopUpFields });
export const potTopUpFilter = z.strictObject({
  potId: z.coerce.number().pipe(id).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
export type PotTopUpCreate = z.infer<typeof potTopUpCreate>;
export type PotTopUpPatch = z.infer<typeof potTopUpPatch>;
export type PotTopUpDto = z.infer<typeof potTopUpDto>;
export type PotTopUpFilter = z.infer<typeof potTopUpFilter>;

const optionalId = id.nullable();

const categoryFields = {
  name: z.string().trim().min(1).max(50),
  /** Its spendings don't count in spending insights, charts and totals; balances keep them. */
  excluded: z.boolean(),
};
export const categoryCreate = z.strictObject({
  ...categoryFields,
  excluded: categoryFields.excluded.optional(),
});
export const categoryPatch = z.strictObject(categoryFields).partial();
export const categoryDto = z.strictObject({ id, ...categoryFields });
export type CategoryCreate = z.infer<typeof categoryCreate>;
export type CategoryPatch = z.infer<typeof categoryPatch>;
export type CategoryDto = z.infer<typeof categoryDto>;

const outingFields = {
  name,
  date: isoDate
    .nullable()
    .describe(
      "The day it happens, the first day of a multi-day outing; null = no date. Spendings on other days (the ticket) can still belong to it.",
    ),
  endDate: isoDate
    .nullable()
    .describe(
      "Last day (inclusive) of a multi-day outing (a trip, a camp); null = a single day. Needs `date` and must be after it; equal to `date` is stored as null. Clearing `date` needs `endDate` cleared too.",
    ),
  note,
};

/**
 * `endDate` needs a `date` on or before it (ISO dates compare as strings). `requireDate`: a missing `date` counts as
 * none (create); on PATCH the repository checks the merge with the stored row.
 */
const outingRangeInOrder =
  (requireDate: boolean) => (value: { date?: string | null; endDate?: string | null }, ctx: z.RefinementCtx) => {
    if (!value.endDate) return;
    if (value.date === null || (requireDate && value.date === undefined)) {
      ctx.addIssue({ code: "custom", message: "T/m kan alleen met een datum", path: ["endDate"] });
    } else if (value.date && value.endDate < value.date) {
      ctx.addIssue({ code: "custom", message: "T/m mag niet voor de datum liggen", path: ["endDate"] });
    }
  };

export const outingCreate = z
  .strictObject({
    ...outingFields,
    date: outingFields.date.optional(),
    endDate: outingFields.endDate.optional(),
    note: note.optional(),
  })
  .superRefine(outingRangeInOrder(true));
export const outingPatch = z.strictObject(outingFields).partial().superRefine(outingRangeInOrder(false));
export const outingDto = z.strictObject({ id, ...outingFields });
export type OutingCreate = z.infer<typeof outingCreate>;
export type OutingPatch = z.infer<typeof outingPatch>;
export type OutingDto = z.infer<typeof outingDto>;

/**
 * What a counterparty's statement lines usually are: `spending` (always a spending, default category),
 * `income` (a one-off income: a second-hand buyer, family), `plan` (plan items: regular income, fixed costs paid
 * from the current account, transfers to and from the fixed-costs account) or `ask` (depends on the line: Tikkies).
 */
export const counterpartyHandling = z.enum(["spending", "income", "plan", "ask"]);
export type CounterpartyHandling = z.infer<typeof counterpartyHandling>;

/** Case-insensitive part of the name on a statement line ("albert heijn" matches "Albert Heijn 1178"). */
const nameAlias = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .transform((value) => value.toLowerCase());

function uniqueValues(values: string[], ctx: z.RefinementCtx) {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (seen.has(value)) ctx.addIssue({ code: "custom", path: [index], message: `Dubbel: ${value}` });
    seen.add(value);
  });
}

const counterpartyFields = {
  name,
  /** Default category for spendings to this counterparty. */
  categoryId: optionalId,
  handling: counterpartyHandling,
  /** Recognised by any of these IBANs ... */
  ibans: z.array(iban).max(50).superRefine(uniqueValues),
  /** ... or names on the line. */
  names: z.array(nameAlias).max(50).superRefine(uniqueValues),
  note,
};
export const counterpartyCreate = z.strictObject({
  ...counterpartyFields,
  categoryId: optionalId.optional(),
  handling: counterpartyHandling.optional(),
  ibans: counterpartyFields.ibans.optional(),
  names: counterpartyFields.names.optional(),
  note: note.optional(),
});
/** `ibans` and `names` replace the saved ones. */
export const counterpartyPatch = z.strictObject(counterpartyFields).partial();
export const counterpartyDto = z.strictObject({ id, ...counterpartyFields, ibans: z.array(z.string()), names: z.array(z.string()) });
export type CounterpartyCreate = z.infer<typeof counterpartyCreate>;
export type CounterpartyPatch = z.infer<typeof counterpartyPatch>;
export type CounterpartyDto = z.infer<typeof counterpartyDto>;

const spendingFields = {
  date: isoDate,
  /** Payment time on `date`, null when unknown. */
  time: clockTime.nullable(),
  /** Negative is money back, e.g. a Tikkie from a friend. */
  amount: signedEuros.refine((value) => value !== 0, { message: "Bedrag mag niet 0 zijn" }),
  description: z.string().trim().min(1).max(200),
  categoryId: optionalId,
  outingId: optionalId,
  counterpartyId: optionalId,
  /**
   * Paid for from this pot: it comes off the pot. A saving pot's spendings come back from the buffer, so they don't
   * lower free to spend.
   */
  potId: optionalId,
  /** Paid with cash: comes off the cash balance and doesn't count on the current account. */
  cash: z.boolean(),
  note,
};
export const spendingCreate = z.strictObject({
  ...spendingFields,
  /** Defaults to today. */
  date: isoDate.optional(),
  time: clockTime.nullable().optional(),
  /** Omitted: the counterparty's default category. */
  categoryId: optionalId.optional(),
  outingId: optionalId.optional(),
  counterpartyId: optionalId.optional(),
  potId: optionalId.optional(),
  /** Defaults to false. */
  cash: z.boolean().optional(),
  note: note.optional(),
  /** Open debts this spending pays back: they are settled with it. */
  debtIds: z.array(id).max(100).optional(),
});
export const spendingPatch = z.strictObject(spendingFields).partial();
export const spendingDto = z.strictObject({ id, ...spendingFields });
export const spendingFilter = z.strictObject({
  from: isoDate.optional(),
  to: isoDate.optional(),
  categoryId: z.coerce.number().pipe(id).optional(),
  outingId: z.coerce.number().pipe(id).optional(),
  counterpartyId: z.coerce.number().pipe(id).optional(),
  potId: z.coerce.number().pipe(id).optional(),
  cash: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  /** true: only spendings without a pot paid on or after the settings' `potsFrom` (none when it is null). */
  withoutPot: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});
export type SpendingCreate = z.infer<typeof spendingCreate>;
export type SpendingPatch = z.infer<typeof spendingPatch>;
export type SpendingDto = z.infer<typeof spendingDto>;
export type SpendingFilter = z.infer<typeof spendingFilter>;

/**
 * Owed: someone advanced it and there is no bank line yet (a tikkie to come). Open, it counts as spent for free to
 * spend and its pot, not in spending totals; the spending that pays it back settles it.
 */
const debtFields = {
  /** When it was spent. */
  date: isoDate,
  amount: euros.refine((value) => value > 0, { message: "Bedrag moet groter dan 0 zijn" }),
  description: z.string().trim().min(1).max(200),
  /** Who advanced it. */
  creditor: z.string().trim().min(1).max(100).nullable(),
  categoryId: optionalId,
  outingId: optionalId,
  potId: optionalId,
  note,
};
export const debtCreate = z.strictObject({
  ...debtFields,
  /** Defaults to today. */
  date: isoDate.optional(),
  creditor: debtFields.creditor.optional(),
  categoryId: optionalId.optional(),
  outingId: optionalId.optional(),
  potId: optionalId.optional(),
  note: note.optional(),
});
/** The spending that paid it back; null = open. */
const settledBy = { spendingId: optionalId };
export const debtPatch = z.strictObject({ ...debtFields, ...settledBy }).partial();
export const debtDto = z.strictObject({ id, ...debtFields, ...settledBy });
export const debtFilter = z.strictObject({
  /** true: not paid back yet; false: only settled ones. */
  open: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  potId: z.coerce.number().pipe(id).optional(),
  spendingId: z.coerce.number().pipe(id).optional(),
});
export type DebtCreate = z.infer<typeof debtCreate>;
export type DebtPatch = z.infer<typeof debtPatch>;
export type DebtDto = z.infer<typeof debtDto>;
export type DebtFilter = z.infer<typeof debtFilter>;

/**
 * Bulk assign old spendings without a pot to one pot: those matching every given filter (category, outing, payment date
 * from/to; at least one). `apply: false` (default) only previews.
 */
export const potAssign = z
  .strictObject({
    potId: id,
    categoryId: id.optional(),
    outingId: id.optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    apply: z.boolean().default(false),
  })
  .refine((input) => input.categoryId ?? input.outingId ?? input.from ?? input.to, {
    message: "Kies een categorie, uitje of periode",
  });
export const potAssignResult = z.strictObject({
  potId: id,
  /** true: the spendings now have the pot; false: a preview. */
  applied: z.boolean(),
  count: z.int().nonnegative(),
  total: signedEuros,
  /** The matching spendings without a pot (before applying), newest first. */
  spendings: z.array(spendingDto),
});
export type PotAssign = z.infer<typeof potAssign>;
export type PotAssignResult = z.infer<typeof potAssignResult>;

/** Money in that isn't a regular income or a refund (those are negative spendings): something sold, a gift. */
const oneOffIncomeFields = {
  date: isoDate,
  /** Time on `date`, null when unknown; ordered against checkpoints like a spending's. */
  time: clockTime.nullable(),
  amount: euros.refine((value) => value > 0, { message: "Bedrag moet groter dan 0 zijn" }),
  description: z.string().trim().min(1).max(200),
  counterpartyId: optionalId,
  note,
};
export const oneOffIncomeCreate = z.strictObject({
  ...oneOffIncomeFields,
  /** Defaults to today. */
  date: isoDate.optional(),
  time: clockTime.nullable().optional(),
  counterpartyId: optionalId.optional(),
  note: note.optional(),
});
export const oneOffIncomePatch = z.strictObject(oneOffIncomeFields).partial();
export const oneOffIncomeDto = z.strictObject({ id, ...oneOffIncomeFields });
export const oneOffIncomeFilter = z.strictObject({
  from: isoDate.optional(),
  to: isoDate.optional(),
  counterpartyId: z.coerce.number().pipe(id).optional(),
});
export type OneOffIncomeCreate = z.infer<typeof oneOffIncomeCreate>;
export type OneOffIncomePatch = z.infer<typeof oneOffIncomePatch>;
export type OneOffIncomeDto = z.infer<typeof oneOffIncomeDto>;
export type OneOffIncomeFilter = z.infer<typeof oneOffIncomeFilter>;

/** A statement line as the booking client sends it: key from the export, booking date, bank sign. */
const bookedLineInput = z.strictObject({
  key: z.string().min(1).max(2000),
  date: isoDate,
  amount: signedEuros,
});

/**
 * Current-account lines that are a transfer to or from a savings account. `amount` defaults to the sum of the
 * lines (bank sign: money in = from savings), `date` to the first line's.
 */
export const savingsBooking = z.strictObject({
  account: savingsAccountRef,
  description: transferDescription,
  note: note.optional(),
  date: isoDate.optional(),
  time: clockTime.nullable().optional(),
  amount: transferAmount.optional(),
});
export type SavingsBooking = z.infer<typeof savingsBooking>;

/**
 * Current-account lines that are money back from the buffer account (a buffer withdrawal). `amount` defaults to
 * the sum of the lines, `date` to the first line's.
 */
export const bufferBooking = z.strictObject({
  description: transferDescription,
  note: note.optional(),
  date: isoDate.optional(),
  time: clockTime.nullable().optional(),
  amount: withdrawalAmount.optional(),
});
export type BufferBooking = z.infer<typeof bufferBooking>;

/**
 * Current-account lines that are cash: all money out (ATM) becomes a cash withdrawal of minus the lines' sum, all money
 * in (cash from the wallet put back, e.g. transferred for cash given) a cash deposit of the sum; on the first line's
 * date.
 */
export const cashBooking = z.strictObject({
  description: transferDescription,
  note: note.optional(),
});
export type CashBooking = z.infer<typeof cashBooking>;

/**
 * Current-account lines that are money to the buffer account for a saving pot (a top-up). `amount` defaults to minus
 * the sum of the lines (they are money out), `date` to the first line's.
 */
export const potTopUpBooking = z.strictObject({
  potId: id,
  description: transferDescription,
  note: note.optional(),
  date: isoDate.optional(),
  time: clockTime.nullable().optional(),
  amount: withdrawalAmount.optional(),
});
export type PotTopUpBooking = z.infer<typeof potTopUpBooking>;

export const planLinkKind = z.enum(["income", "expense", "refund", "transfer", "fixed"]);
export type PlanLinkKind = z.infer<typeof planLinkKind>;

/**
 * Lines that are a plan item, linked to one occurrence: an income or an expense paid from the current account
 * (`date` = its due day), the refund of such an expense from the fixed-costs account (`date` = the refund day,
 * the day before the due day), a transfer to the fixed-costs account from the settings, by name (`date` = its
 * day), or `fixed`: money between the current and fixed-costs account outside the plan.
 */
export const planBooking = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("income"), incomeId: id, date: isoDate }),
  z.strictObject({ kind: z.literal("expense"), expenseId: id, date: isoDate }),
  z.strictObject({ kind: z.literal("refund"), expenseId: id, date: isoDate }),
  z.strictObject({
    kind: z.literal("transfer"),
    transfer: name,
    date: isoDate,
  }),
  z.strictObject({ kind: z.literal("fixed") }),
]);
export type PlanBooking = z.infer<typeof planBooking>;

/** Old bookings could skip lines; new ones get a 400 that names the alternatives. */
const skipBooking = z.string().max(200);

const lines = z.array(bookedLineInput).min(1);
/** One or more statement lines that become one spending, one-off income or savings transfer, or a plan item. */
export const booking = z.union([
  z.strictObject({ lines, spending: spendingCreate }),
  z.strictObject({ lines, income: oneOffIncomeCreate }),
  z.strictObject({ lines, savings: savingsBooking }),
  z.strictObject({ lines, buffer: bufferBooking }),
  z.strictObject({ lines, cash: cashBooking }),
  z.strictObject({ lines, potTopUp: potTopUpBooking }),
  z.strictObject({ lines, plan: planBooking }),
  z.strictObject({ lines, skip: skipBooking }),
]);
/** A booking item without `lines`, for rebooking. */
const bookingTarget = z.union([
  z.strictObject({ spending: spendingCreate }),
  z.strictObject({ income: oneOffIncomeCreate }),
  z.strictObject({ savings: savingsBooking }),
  z.strictObject({ buffer: bufferBooking }),
  z.strictObject({ cash: cashBooking }),
  z.strictObject({ potTopUp: potTopUpBooking }),
  z.strictObject({ plan: planBooking }),
]);
export const bookings = z
  .array(booking)
  .min(1)
  .max(1000)
  .superRefine((items, ctx) =>
    uniqueValues(
      items.flatMap((item) => item.lines.map((line) => line.key)),
      ctx,
    ),
  );

const lineKey = z.string().min(1).max(2000);
/**
 * Book already booked lines anew, atomically: their current booking is removed (its spending, one-off income or
 * savings transfer deleted) and `booking` (a booking item without `lines`) is made from their key, date and amount.
 */
export const rebook = z.strictObject({
  keys: z.array(lineKey).min(1).max(1000).superRefine(uniqueValues),
  booking: bookingTarget,
});
export type Rebook = z.infer<typeof rebook>;

export const bookedLineDto = z.strictObject({
  key: z.string(),
  date: isoDate,
  amount: signedEuros,
  spendingId: id.nullable(),
  oneOffIncomeId: id.nullable(),
  savingsTransferId: id.nullable(),
  bufferWithdrawalId: id.nullable(),
  cashMovementId: id.nullable(),
  potTopUpId: id.nullable(),
  plan: planBooking.nullable(),
  /** Old bookings only. */
  skip: z.string().nullable(),
});
export const bookedLineFilter = z.strictObject({
  from: isoDate.optional(),
  to: isoDate.optional(),
  /** Lines of this spending. */
  spendingId: z.coerce.number().pipe(id).optional(),
  /** Lines linked to an occurrence of this income. */
  incomeId: z.coerce.number().pipe(id).optional(),
  /** Lines linked to an occurrence (payment or refund) of this expense. */
  expenseId: z.coerce.number().pipe(id).optional(),
  /** Lines linked to this transfer (name in the settings). */
  transfer: z.string().min(1).optional(),
});
export type Booking = z.infer<typeof booking>;
export type BookedLineDto = z.infer<typeof bookedLineDto>;
export type BookedLineFilter = z.infer<typeof bookedLineFilter>;

function uniqueIds(items: { id?: number }[], ctx: z.RefinementCtx, key: string) {
  const seen = new Set<number>();
  items.forEach((item, index) => {
    if (item.id === undefined) return;
    if (seen.has(item.id)) {
      ctx.addIssue({ code: "custom", message: `Duplicate id ${item.id}`, path: [key, index, "id"] });
    }
    seen.add(item.id);
  });
}

/**
 * Everything you define (not the balance history), as one document. Items
 * with an `id` update that record, items without one are created, and
 * records missing from the document are deleted.
 */
export const configSchema = z
  .strictObject({
    settings: settingsSchema,
    incomes: z.array(z.strictObject({ id: id.optional(), ...incomeCreateFields }).superRefine(oneAmount("amount"))),
    expenses: z.array(
      z
        .strictObject({ id: id.optional(), ...expenseCreateFields })
        .superRefine(boundsInOrder)
        .superRefine(oneAmount("amount")),
    ),
    /** Omitted: the pots stay as they are. */
    pots: z
      .array(
        z
          .strictObject({ id: id.optional(), ...potCreateFields })
          .superRefine(boundsInOrder)
          .superRefine(oneAmount("amountPerTerm")),
      )
      .optional(),
  })
  .superRefine((config, ctx) => {
    uniqueIds(config.incomes, ctx, "incomes");
    uniqueIds(config.expenses, ctx, "expenses");
    if (config.pots) uniqueIds(config.pots, ctx, "pots");
    const incomeIds = new Set(config.incomes.flatMap((income) => income.id ?? []));
    config.settings.transfers.forEach((transfer, index) => {
      const income = linkedIncome(transfer.amount);
      if (income !== null && !incomeIds.has(income)) {
        ctx.addIssue({
          code: "custom",
          message: `Income ${income} is not in this config`,
          path: ["settings", "transfers", index, "amount", "income"],
        });
      }
    });
    if (config.incomes.filter((income) => income.main).length > 1) {
      ctx.addIssue({ code: "custom", message: "At most one income can be main", path: ["incomes"] });
    }
  });
export type Config = z.infer<typeof configSchema>;

export interface Issue {
  path: string;
  message: string;
}

export function formatIssues(error: z.ZodError): Issue[] {
  return error.issues.map((issue) => ({
    path: issue.path
      .map((part, index) =>
        typeof part === "number" ? `[${part}]` : `${index === 0 ? "" : "."}${String(part)}`,
      )
      .join(""),
    message: issue.message,
  }));
}
