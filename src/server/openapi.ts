import {
  balanceCreate,
  balanceDto,
  bookedLineDto,
  bookings,
  bufferWithdrawalCreate,
  bufferWithdrawalDto,
  cashMovementCreate,
  cashMovementDto,
  categoryCreate,
  categoryDto,
  categoryPatch,
  configSchema,
  counterpartyCreate,
  counterpartyDto,
  counterpartyPatch,
  expenseCreate,
  expenseDto,
  expensePatch,
  incomeCreate,
  incomeDto,
  incomePatch,
  oneOffIncomeCreate,
  oneOffIncomeDto,
  oneOffIncomePatch,
  outingCreate,
  outingDto,
  outingPatch,
  potCreate,
  potDto,
  potPatch,
  potsSummaryDto,
  rebook,
  savingsAccountCreate,
  savingsAccountDto,
  savingsAccountPatch,
  savingsTransferCreate,
  savingsTransferDto,
  scenarioCreate,
  scenarioDto,
  scenarioPatch,
  settingsSchema,
  spendingCreate,
  spendingDto,
  spendingPatch,
} from "@/lib/finance/schemas";
import { z } from "zod";

const schema = (value: z.ZodType) => z.toJSONSchema(value, { io: "input", unrepresentable: "any" });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const body = (name: string) => ({
  required: true,
  content: { "application/json": { schema: ref(name) } },
});
const ok = (name: string, description = "OK") => ({
  description,
  content: { "application/json": { schema: ref(name) } },
});
const list = (name: string) => ({
  description: "OK",
  content: { "application/json": { schema: { type: "array", items: ref(name) } } },
});
const errors = {
  "400": ok("Error", "Invalid input"),
  "404": ok("Error", "Not found"),
};
const idParam = [{ name: "id", in: "path", required: true, schema: { type: "integer" } }];

function crud(tag: string, plural: string, item: string) {
  return {
    [`/api/v1/${plural}`]: {
      get: { tags: [tag], summary: `List ${plural}`, responses: { "200": list(item) } },
      post: {
        tags: [tag],
        summary: `Create a ${tag.toLowerCase()}`,
        requestBody: body(`${item}Create`),
        responses: { "201": ok(item, "Created"), ...errors },
      },
    },
    [`/api/v1/${plural}/{id}`]: {
      parameters: idParam,
      get: { tags: [tag], summary: `Get a ${tag.toLowerCase()}`, responses: { "200": ok(item), ...errors } },
      patch: {
        tags: [tag],
        summary: `Change some fields of a ${tag.toLowerCase()}`,
        requestBody: body(`${item}Patch`),
        responses: { "200": ok(item), ...errors },
      },
      delete: {
        tags: [tag],
        summary: `Delete a ${tag.toLowerCase()}`,
        responses: { "204": { description: "Deleted" }, ...errors },
      },
    },
  };
}

function spendingPaths() {
  const paths = crud("Spending", "spendings", "Spending");
  const date = (name: string, description: string) => ({ name, in: "query", schema: { type: "string", format: "date" }, description });
  const id = (name: string) => ({ name, in: "query", schema: { type: "integer" } });
  Object.assign(paths["/api/v1/spendings"].get, {
    summary: "List one-off spendings, newest first",
    parameters: [
      date("from", "Inclusive"),
      date("to", "Inclusive"),
      id("categoryId"),
      id("outingId"),
      id("counterpartyId"),
      id("potId"),
      {
        name: "cash",
        in: "query",
        schema: { type: "string", enum: ["true", "false"] },
        description: "Only spendings paid with cash (true) or not (false)",
      },
    ],
  });
  return paths;
}

function oneOffIncomePaths() {
  const paths = crud("One-off income", "one-off-incomes", "OneOffIncome");
  Object.assign(paths["/api/v1/one-off-incomes"].get, {
    summary:
      "List one-off incomes (money in that isn't a regular income or a refund: something sold, a contribution), newest first",
    parameters: [
      { name: "from", in: "query", schema: { type: "string", format: "date" }, description: "Inclusive" },
      { name: "to", in: "query", schema: { type: "string", format: "date" }, description: "Inclusive" },
      { name: "counterpartyId", in: "query", schema: { type: "integer" } },
    ],
  });
  const item = paths["/api/v1/one-off-incomes/{id}"] as unknown as Record<"delete", { summary: string }>;
  Object.assign(item.delete, {
    summary: "Delete a one-off income; its booked statement lines are freed",
  });
  return paths;
}

function savingsPaths() {
  const paths = crud("Savings account", "savings-accounts", "SavingsAccount");
  type Ops = Record<"get" | "post" | "delete", { summary: string }>;
  const list = paths["/api/v1/savings-accounts"] as unknown as Ops;
  const item = paths["/api/v1/savings-accounts/{id}"] as unknown as Ops;
  Object.assign(list.get, {
    summary:
      "List savings accounts with their latest checkpoint (`balance`), their transfers and summary: what's free after the planned withdrawals after today, per month from next month through `until` (null when not spread or without balance), without a scenario's startDate. The balance the summary uses is the checkpoint plus the transfers after it. `scenarioIds`: the scenarios whose monthly budget the spread counts in. `iban`: its own IBAN, unique.",
  });
  Object.assign(list.post, {
    summary: "Create a savings account; `balance` saves its first checkpoint",
  });
  Object.assign(item.delete, { summary: "Delete a savings account, its checkpoints and transfers; their statement lines are freed" });
  return paths;
}

function savingsTransferPaths() {
  const tags = ["Savings transfer"];
  return {
    "/api/v1/savings-transfers": {
      get: {
        tags,
        summary:
          "Real money moved between a savings account and the current account, newest first. amount > 0: savings → current, < 0: current → savings.",
        parameters: [
          { name: "savingsAccountId", in: "query", schema: { type: "integer" } },
          { name: "from", in: "query", schema: { type: "string", format: "date" }, description: "Inclusive" },
          { name: "to", in: "query", schema: { type: "string", format: "date" }, description: "Inclusive" },
        ],
        responses: { "200": list("SavingsTransfer"), ...errors },
      },
      post: {
        tags,
        summary: "Record a savings transfer by hand (statement lines are booked with POST /bookings). Not in the future.",
        requestBody: body("SavingsTransferCreate"),
        responses: { "201": ok("SavingsTransfer", "Created"), ...errors },
      },
    },
    "/api/v1/savings-transfers/{id}": {
      parameters: idParam,
      delete: {
        tags,
        summary: "Delete a savings transfer; its booked statement lines are freed",
        responses: { "204": { description: "Deleted" }, ...errors },
      },
    },
  };
}

function potPaths() {
  const paths = crud("Pot", "pots", "Pot");
  type Ops = Record<"get" | "post" | "delete", { summary: string }>;
  Object.assign((paths["/api/v1/pots"] as unknown as Ops).get, {
    summary:
      "List pots: virtual parts of the buffer account for irregular purchases. Every termijn (pay period of the main income) from `from` on a pot gets the amount of its `amounts` timeline valid on the termijn's first day; spendings with its `potId` come off it. Create takes `amounts` or `amountPerTerm` (one amount); PATCH takes `amounts` (replace) or `amountPerTerm` + `amountFrom` (a change from that date, default today).",
  });
  Object.assign((paths["/api/v1/pots/{id}"] as unknown as Ops).delete, {
    summary: "Delete a pot; its spendings stay, without pot (they count as normal spendings again)",
  });
  const tags = ["Pot"];
  return {
    ...paths,
    "/api/v1/pots/summary": {
      get: {
        tags,
        summary:
          "Every pot with contributed (through the current termijn), spent (linked spendings through today), balance, per termijn and average spent per termijn; and the buffer account: the pots together, `toWithdraw` (pot spendings − buffer withdrawals, all time), its expected balance from the latest checkpoint and the contribution per termijn of the real scenario's active pots.",
        responses: { "200": ok("PotsSummary") },
      },
    },
    "/api/v1/buffer-withdrawals": {
      get: {
        tags: ["Buffer withdrawal"],
        summary: "Real money moved from the buffer account back to the current account (for pot purchases), newest first",
        parameters: [
          { name: "from", in: "query", schema: { type: "string", format: "date" }, description: "Inclusive" },
          { name: "to", in: "query", schema: { type: "string", format: "date" }, description: "Inclusive" },
        ],
        responses: { "200": list("BufferWithdrawal"), ...errors },
      },
      post: {
        tags: ["Buffer withdrawal"],
        summary: "Record a buffer withdrawal by hand (statement lines are booked with POST /bookings, `buffer`). Not in the future.",
        requestBody: body("BufferWithdrawalCreate"),
        responses: { "201": ok("BufferWithdrawal", "Created"), ...errors },
      },
    },
    "/api/v1/buffer-withdrawals/{id}": {
      parameters: idParam,
      delete: {
        tags: ["Buffer withdrawal"],
        summary: "Delete a buffer withdrawal; its booked statement lines are freed",
        responses: { "204": { description: "Deleted" }, ...errors },
      },
    },
    "/api/v1/cash-movements": {
      get: {
        tags: ["Cash"],
        summary:
          "Cash movements, newest first. `withdrawal`: money from the current account into cash (positive, counts on the current account as `toCash`). `deposit`: cash put back on the current account, e.g. someone transferred money for cash they got (positive, counts on the current account as `fromCash`). `set`: a correction, the counted cash amount at that moment (>= 0), doesn't touch the current account. Cash balance = latest set (0 without one) + withdrawals − deposits − spendings with `cash: true` after it.",
        parameters: [
          { name: "from", in: "query", schema: { type: "string", format: "date" }, description: "Inclusive" },
          { name: "to", in: "query", schema: { type: "string", format: "date" }, description: "Inclusive" },
          { name: "kind", in: "query", schema: { type: "string", enum: ["withdrawal", "set"] } },
        ],
        responses: { "200": list("CashMovement"), ...errors },
      },
      post: {
        tags: ["Cash"],
        summary:
          "Record a cash movement by hand (ATM lines and cash put back on the account are booked with POST /bookings, `cash`). A withdrawal or deposit needs an amount > 0. Not in the future.",
        requestBody: body("CashMovementCreate"),
        responses: { "201": ok("CashMovement", "Created"), ...errors },
      },
    },
    "/api/v1/cash-movements/{id}": {
      parameters: idParam,
      delete: {
        tags: ["Cash"],
        summary: "Delete a cash movement; its booked statement lines are freed",
        responses: { "204": { description: "Deleted" }, ...errors },
      },
    },
  };
}

export function openApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Finance",
      version: "1",
      description:
        "Fixed costs, savings transfers and spending overview. No authentication: the app is only reachable on the LAN and tailnet. Amounts are euros with at most 2 decimals, dates are YYYY-MM-DD.",
    },
    paths: {
      "/api/v1/overview": {
        get: {
          tags: ["Overview"],
          summary: "Calculated overview for a day",
          parameters: [
            { name: "date", in: "query", schema: { type: "string", format: "date" }, description: "Defaults to today (Europe/Amsterdam)" },
            { name: "days", in: "query", schema: { type: "integer", default: 31 }, description: "How many days of upcoming movements" },
          ],
          responses: { "200": { description: "OK" }, ...errors },
        },
      },
      "/api/v1/config": {
        get: { tags: ["Config"], summary: "Settings, incomes, expenses and pots as one document", responses: { "200": ok("Config") } },
        put: {
          tags: ["Config"],
          summary: "Replace settings, incomes, expenses and pots",
          description:
            "Items with an id update that record, items without one are created, records missing from the document are deleted. Incomes, expenses and pots come with their `amounts` timeline; an item may give the one-amount shortcut (`amount`, pots `amountPerTerm`) instead. Without `pots` the pots stay as they are (a deleted pot's spendings lose it); without `settings.bufferIban` the saved one stays. Balances are not touched.",
          requestBody: body("Config"),
          responses: { "200": ok("Config"), ...errors },
        },
      },
      "/api/v1/settings": {
        get: { tags: ["Settings"], summary: "Transfer settings and the buffer account's IBAN", responses: { "200": ok("Settings") } },
        put: {
          tags: ["Settings"],
          summary:
            "Replace the transfer settings. A transfer's `amount` is `auto`, euros, an amount timeline (`[{ from, amount }]`, a fixed amount that changes from a date; one that never changes is stored as euros) or `{ income }`. Its `account` is `fixed` (default) or `buffer`; `auto` on a buffer transfer is the active pots' contributions per termijn, spread over the auto buffer transfers. `bufferIban` omitted keeps the saved one.",
          requestBody: body("Settings"),
          responses: { "200": ok("Settings"), ...errors },
        },
      },
      "/api/v1/scenarios": {
        get: {
          tags: ["Scenario"],
          summary:
            "Situations to compare, real one first. Exactly one is real: the overview and transfers use it. Incomes and expenses list their scenarioIds (null = all). `startDate` (YYYY-MM-DD, null = now): from when it applies; the savings accounts that count in it are spread from the first whole month on or after it (never before next month).",
          responses: { "200": list("Scenario") },
        },
        post: { tags: ["Scenario"], summary: "Create a scenario", requestBody: body("ScenarioCreate"), responses: { "201": ok("Scenario", "Created"), ...errors } },
      },
      "/api/v1/scenarios/{id}": {
        parameters: idParam,
        patch: {
          tags: ["Scenario"],
          summary: "Rename, set its startDate (null = now), or make it the real scenario (real: true)",
          requestBody: body("ScenarioPatch"),
          responses: { "200": ok("Scenario"), ...errors },
        },
        delete: {
          tags: ["Scenario"],
          summary: "Delete a scenario (not the real one). Items only in it are deleted, others lose it.",
          responses: { "204": { description: "Deleted" }, "409": ok("Error", "Real scenario or linked income"), ...errors },
        },
      },
      ...savingsPaths(),
      ...savingsTransferPaths(),
      ...potPaths(),
      ...crud("Income", "incomes", "Income"),
      ...crud("Expense", "expenses", "Expense"),
      ...spendingPaths(),
      ...oneOffIncomePaths(),
      ...crud("Outing", "outings", "Outing"),
      ...crud("Counterparty", "counterparties", "Counterparty"),
      "/api/v1/bookings": {
        post: {
          tags: ["Booking"],
          summary:
            'Book statement lines, all or nothing: each item turns its lines into one spending (`spending`), one one-off income (`income`), one savings transfer (`savings`: current-account lines to or from a savings account, `account` = id, name or IBAN; amount defaults to the lines\' sum, bank sign, date to the first line\'s), one buffer withdrawal (`buffer`: `{ description, note?, date?, time?, amount? }`, money back from the buffer account, positive; amount defaults to the lines\' sum, date to the first line\'s), one cash movement (`cash`: `{ description, note? }`, on the first line\'s date: lines all money out, cash taken out, e.g. an ATM, become a `withdrawal` of minus the lines\' sum; lines all money in, cash from the wallet put back on the account, e.g. someone transferred money for cash they got, become a `deposit` of the sum; mixed signs are a 400) or links them to a plan occurrence (`plan`): `{ kind: "income", incomeId, date }` (its day), `{ kind: "expense", expenseId, date }` (an expense paid from the current account, its due day), `{ kind: "refund", expenseId, date }` (fixed-costs → current, the refund day: the day before the due day), `{ kind: "transfer", transfer: <name in settings>, date }` (current → fixed-costs or buffer account, its day) or `{ kind: "fixed" }` (money between current and fixed-costs account outside the plan). The item must be active and in the real scenario and `date` a real occurrence (the error lists the nearest), for an expense within its `from`/`until`; income and refund lines are money in, expense and transfer lines money out. Several lines, also in separate bookings, may link to one occurrence; reconciliation then uses their real date and amount instead of the planned ones. `skip` is no longer accepted (400). An already booked line is a 409. Returns the created spending, one-off income, savings transfer, buffer withdrawal or cash movement per item (null for a plan item).',
          requestBody: body("Bookings"),
          responses: {
            "201": { description: "Booked", content: { "application/json": { schema: { type: "array", items: { anyOf: [ref("Spending"), ref("OneOffIncome"), ref("SavingsTransfer"), ref("BufferWithdrawal"), ref("CashMovement"), { type: "null" }] } } } } },
            "409": ok("Error", "A line is already booked"),
            ...errors,
          },
        },
      },
      "/api/v1/booked-lines": {
        get: {
          tags: ["Booking"],
          summary: "Booked statement lines by booking date, to leave them out of the next export",
          parameters: [
            { name: "from", in: "query", schema: { type: "string", format: "date" } },
            { name: "to", in: "query", schema: { type: "string", format: "date" } },
          ],
          responses: { "200": list("BookedLine"), ...errors },
        },
        delete: {
          tags: ["Booking"],
          summary:
            "Unbook a skipped (old) or plan-linked line. Lines of a spending, one-off income, savings transfer, buffer withdrawal or cash movement are freed by deleting that.",
          parameters: [
            {
              name: "key",
              in: "query",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            "204": { description: "Deleted" },
            "409": ok("Error", "Line belongs to a spending, one-off income, savings transfer, buffer withdrawal or cash movement"),
            ...errors,
          },
        },
      },
      "/api/v1/booked-lines/rebook": {
        post: {
          tags: ["Booking"],
          summary:
            "Book already booked lines anew, atomically: their current booking is removed (its spending, one-off income, savings transfer, buffer withdrawal or cash movement is deleted; 400 when another line not in `keys` belongs to it too) and `booking` (a booking item without `lines`) is made from the lines' saved date and amount, in the order of `keys`. Use it for old skipped lines too. Returns the created spending, one-off income, savings transfer, buffer withdrawal or cash movement (null for a plan item).",
          requestBody: body("Rebook"),
          responses: {
            "201": {
              description: "Rebooked",
              content: {
                "application/json": {
                  schema: {
                    anyOf: [
                      ref("Spending"),
                      ref("OneOffIncome"),
                      ref("SavingsTransfer"),
                      ref("BufferWithdrawal"),
                      ref("CashMovement"),
                      { type: "null" },
                    ],
                  },
                },
              },
            },
            ...errors,
          },
        },
      },
      "/api/v1/categories": {
        get: {
          tags: ["Category"],
          summary:
            "List categories. `excluded`: its spendings don't count in spending insights, charts and totals (balances keep them).",
          responses: { "200": list("Category") },
        },
        post: {
          tags: ["Category"],
          summary: "Create a category",
          requestBody: body("CategoryCreate"),
          responses: { "201": ok("Category", "Created"), ...errors },
        },
      },
      "/api/v1/categories/{id}": {
        parameters: idParam,
        patch: {
          tags: ["Category"],
          summary: "Rename a category or set `excluded`",
          requestBody: body("CategoryPatch"),
          responses: { "200": ok("Category"), ...errors },
        },
        delete: {
          tags: ["Category"],
          summary:
            "Delete a category; its spendings and counterparties lose it",
          responses: { "204": { description: "Deleted" }, ...errors },
        },
      },
      "/api/v1/balances": {
        get: {
          tags: ["Balance"],
          summary: "Checkpoints (real balances), newest first",
          parameters: [
            { name: "account", in: "query", schema: { type: "string", enum: ["current", "fixed", "buffer", "savings"] } },
            { name: "savingsAccountId", in: "query", schema: { type: "integer" } },
            { name: "limit", in: "query", schema: { type: "integer", default: 100 } },
          ],
          responses: { "200": list("Balance"), ...errors },
        },
        post: {
          tags: ["Balance"],
          summary: "Record a checkpoint: the real balance at the end of `date` (default today), or at `time`. Not in the future.",
          requestBody: body("BalanceCreate"),
          responses: { "201": ok("Balance", "Created"), ...errors },
        },
      },
      "/api/v1/balances/{id}": {
        parameters: idParam,
        delete: { tags: ["Balance"], summary: "Delete a checkpoint", responses: { "204": { description: "Deleted" }, ...errors } },
      },
      "/api/v1/reconciliation": {
        get: {
          tags: ["Balance"],
          summary:
            "Expected balance of an account: each checkpoint compared with the one before plus the planned incomes, expenses, transfers (real scenario), spendings not paid with cash, one-off incomes, cash withdrawals and deposits (current account, kinds `toCash` and `fromCash`), savings transfers and buffer withdrawals (both accounts) and planned withdrawals after today (savings) in between. The buffer account gets the transfers with account `buffer` and the buffer withdrawals. A planned occurrence with booked lines linked to it (see POST /bookings, `plan`) is replaced by those lines: real date and amount. Returns `expected` (end of `to`), `checkpoints` (with expected, difference = real − expected and `changes` since the checkpoint before), `since` (changes after the last checkpoint), `days` (expected balance per day from `from`) and `skippedLines` (old skipped lines, which count nowhere; 0 for savings). A change is `{ date, time, name, amount, kind, planned, plan }`: `planned` is true for a planned occurrence without a linked line (counted as planned); `plan` is set on a linked line: `{ date, amount, real }` = planned date and amount (null when the item is no longer in the plan) and the real amount of all lines linked to that occurrence.",
          parameters: [
            { name: "account", in: "query", required: true, schema: { type: "string", enum: ["current", "fixed", "buffer", "savings"] } },
            { name: "savingsAccountId", in: "query", schema: { type: "integer" }, description: "Required for savings" },
            { name: "from", in: "query", schema: { type: "string", format: "date" }, description: "Default: 30 days before `to`" },
            { name: "to", in: "query", schema: { type: "string", format: "date" }, description: "Default: today" },
          ],
          responses: { "200": { description: "OK" }, ...errors },
        },
      },
    },
    components: {
      schemas: {
        Income: schema(incomeDto),
        IncomeCreate: schema(incomeCreate),
        IncomePatch: schema(incomePatch),
        Expense: schema(expenseDto),
        ExpenseCreate: schema(expenseCreate),
        ExpensePatch: schema(expensePatch),
        Settings: schema(settingsSchema),
        Scenario: schema(scenarioDto),
        ScenarioCreate: schema(scenarioCreate),
        ScenarioPatch: schema(scenarioPatch),
        SavingsAccount: schema(savingsAccountDto),
        SavingsAccountCreate: schema(savingsAccountCreate),
        SavingsAccountPatch: schema(savingsAccountPatch),
        SavingsTransfer: schema(savingsTransferDto),
        SavingsTransferCreate: schema(savingsTransferCreate),
        Spending: schema(spendingDto),
        SpendingCreate: schema(spendingCreate),
        SpendingPatch: schema(spendingPatch),
        OneOffIncome: schema(oneOffIncomeDto),
        OneOffIncomeCreate: schema(oneOffIncomeCreate),
        OneOffIncomePatch: schema(oneOffIncomePatch),
        Outing: schema(outingDto),
        OutingCreate: schema(outingCreate),
        OutingPatch: schema(outingPatch),
        Counterparty: schema(counterpartyDto),
        CounterpartyCreate: schema(counterpartyCreate),
        CounterpartyPatch: schema(counterpartyPatch),
        Bookings: schema(bookings),
        BookedLine: schema(bookedLineDto),
        Rebook: schema(rebook),
        Category: schema(categoryDto),
        CategoryCreate: schema(categoryCreate),
        CategoryPatch: schema(categoryPatch),
        Balance: schema(balanceDto),
        BalanceCreate: schema(balanceCreate),
        Config: schema(configSchema),
        Pot: schema(potDto),
        PotCreate: schema(potCreate),
        PotPatch: schema(potPatch),
        PotsSummary: schema(potsSummaryDto),
        BufferWithdrawal: schema(bufferWithdrawalDto),
        BufferWithdrawalCreate: schema(bufferWithdrawalCreate),
        CashMovement: schema(cashMovementDto),
        CashMovementCreate: schema(cashMovementCreate),
        Error: {
          type: "object",
          properties: {
            error: { type: "string" },
            issues: {
              type: "array",
              items: { type: "object", properties: { path: { type: "string" }, message: { type: "string" } } },
            },
          },
          required: ["error"],
        },
      },
    },
  };
}
