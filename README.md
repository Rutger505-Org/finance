# finance

Overview of fixed costs, the transfers to the fixed-costs account and what's free to spend on the current account, plus one-off spendings. Next.js + SQLite (Drizzle), no authentication: there is one user and the app is only reachable on the LAN and tailnet, at https://finance.homelab.rutgerpronk.com.

## What it calculates

- **Fixed-costs account, required balance:** every expense is an envelope that gets its share of each transfer. "Reserved" is the least it must hold today so it never runs short in the next two years; the target is the sum. A 28-day gym can need more than one charge, because it sometimes falls twice between two transfers.
- **Expense account:** `fixed` is a direct debit from the fixed-costs account. `current` is paid from the current account; the day before the due date the reserved money moves back to the current account.
- **Expense bounds:** optional `from` and `until` (YYYY-MM-DD, inclusive; null = unbounded). Every planned movement of the expense whose own day falls outside is left out, so for a `current` expense the refund is checked on its refund day and the payment on its due day: with `from` on a due day that payment counts, the refund the day before doesn't (a cost added mid-way). Once `until` is before today the expense no longer counts in the monthly costs, the auto transfers or the required balance (it shows as "gestopt"); a future `from` does count, the money is saved up in advance.
- **Transfers:** a list, each with its own cycle (e.g. the day after each income). Amount: euros (fixed), `{ "income": <id> }` (that whole income; it can't be deleted while linked, inactive gives 0) or `auto`. Fixed and income amounts count first; the auto transfers split the rest of the average need, rounded up to the cent per transfer. Anything above the need builds a buffer. Each transfer carries every expense in proportion to its share of all transferred money.
- **Termijn (pay period):** from a payment of the main income (the income marked main, else the first active one of the real scenario) up to and including the day before its next payment, e.g. the 15th through the 14th. The UI groups spendings per termijn instead of per calendar month; without any income it falls back to calendar months.
- **Free to spend:** latest current-account balance + incomes until the next payment of the main income − transfers in that period. Refunds don't count, that money is already spent on its expense. Spendings and one-off incomes don't count either: they show up in the next balance.
- **Balances (checkpoints):** the real balance of an account (current, fixed-costs or a savings account) at the end of a day, or at a time that day (spendings and one-off incomes later that day come after it; one without a time goes before or after it, whichever makes the checkpoint match, else before). The expected balance is the checkpoint before plus what happened since: the real scenario's incomes, transfers, money moved back and expenses, the spendings and one-off incomes (current account), savings transfers (both sides) and planned withdrawals after today (savings). A planned occurrence with bank lines linked to it counts as those lines (real date and amount) instead; the rest counts as planned. Each checkpoint shows how far it is off and, when it is, what changed since the one before (planned ones without a bank line marked, linked ones with their deviation from the plan). With every line of the export booked, a difference of 0 means everything is in. The overview uses the latest balance per account up to that day.
- **Savings accounts:** several, each with an optional IBAN (unique), a balance (latest checkpoint plus the transfers after it), planned withdrawals and optionally a last month: what's free after the withdrawals is spread over the months until then and counts in the monthly budget of the account's scenarios. Only planned withdrawals after today count; earlier ones are history, what really happened is a transfer. Withdrawals belong to the account, not to a scenario: they count in every scenario.
- **Scenario start date:** optional `startDate` (null = now), e.g. a move. The spread of the savings in that scenario starts at the first whole month on or after it (never before next month: this month's budget is running); before it the account only loses its planned withdrawals. Posten and Spaargeld both use `summarizeSavings` for this.
- **Savings transfers:** a savings account can only move money to or from the current account, so every real movement is a line on the current account's statement. A transfer has a date, optional time, amount (positive = savings → current, negative = current → savings) and description; it changes both accounts' expected balance. Booked from the statement like a spending, or added by hand on Spaargeld.

- **One-off spendings:** date, time (`HH:MM`, optional: payment time from the statement line), amount (negative = money back, e.g. a Tikkie), description. Category = what it was on (Drinken, Eten, ...; editable, seeded by the migration). Outing = what it was for (a party); spendings on other days, like a ticket bought months earlier, belong to it too. An outing has a date and optionally `endDate`, the inclusive last day of a multi-day one (a trip): it needs a date, lies after it (equal = a single day, stored as null) and must be cleared together with the date (400 otherwise, also on PATCH merged with the stored row). Per day, a multi-day outing counts the spendings dated that day; ones before its first day count on the first day, after its last day on the last.
- **One-off incomes:** money in on the current account that isn't a regular income: something sold second-hand, a contribution from family. Same fields as a spending without category and outing, amount always positive. Kept apart from spendings; money back for a spending (Tikkie) stays a negative spending.
- **Counting rule:** every spending total, aggregate and chart (Overzicht, Uitgaven) counts a spending of a dated outing on the outing's date, whatever day it was paid (a ticket bought months before, a Tikkie after pay day); other spendings on their payment date (`countingDate` in `src/lib/finance/spending.ts`). Lists still show payment dates.
- **Categories:** a category can be excluded (`excluded`, "Niet meetellen"): its spendings stay out of the spending insights, charts and totals (Overzicht, Uitgaven), but count in the balances and free to spend. Outings keep them.
- **Counterparties:** what is known about who is behind a bank statement line: real name, IBANs and parts of the name on the line (aliases, each belongs to one counterparty), default category, handling (`spending`; `income` for one-off incomes; `plan` when its lines are plan items: regular income, fixed costs, transfers to and from the fixed-costs account; `ask` when it depends on the line) and a note. A new spending to a counterparty without a category gets its default.
- **Bookings:** the app doesn't import statements. An agent reads the export and books every current-account line through the API: each booking turns one or more statement lines into one spending, one-off income or savings transfer, or links them to a plan occurrence: an income or an expense paid from the current account (its due day), the refund of such an expense (the day before), a transfer to the fixed-costs account (by name, its day) or `fixed` (money between the current and fixed-costs account outside the plan). A link is checked: active item of the real scenario, a real occurrence (the error lists the nearest; for an expense within its bounds), money in for income and refund, out for expense and transfer. Several lines may link to one occurrence. Only the line key (account|date|balance before|balance after|description), date and amount are kept, so an overlapping export never books a line twice. Deleting a spending, one-off income or savings transfer frees its lines; a linked income, expense or transfer name can't be deleted (deactivate it), and an expense's bounds can't change so that a linked occurrence falls outside (409, lists the dates). Lines can no longer be skipped; old skipped lines count nowhere (Saldo shows how many) and can be rebooked.

Cycles: `monthly` (`day`, moved to the last day of shorter months), `yearly` (`month`, `day`), `interval` (`days` + an `anchor` date of any known occurrence).

## Using it

- **UI:** Overzicht (dashboard per termijn, `?termijn=YYYY-MM-DD` (any day in it, normally its first; none = the current one): free to spend and balances (now), spent in the termijn against the one before, with its one-off incomes and net, per category, per week, top categories and counterparties, outings, fun facts), Posten (incomes, fixed costs and the transfers to the fixed-costs account, per scenario (`?scenario=<id>`, else the last chosen one from a cookie, else the real one); for the real one also the required balance of the fixed-costs account per expense, any day via `?datum=YYYY-MM-DD`, keeping `?scenario=`), Saldo (account in `?rekening=lopend|vast|spaar-<id>`: expected balance per account, chart of the last two termijnen, checkpoint form, checkpoints), Spaargeld (savings accounts per scenario, `?scenario=` as on Posten: a chart per account plus the total, real up to today from checkpoints and transfers, dashed after it with the planned withdrawals and, for accounts counting in the scenario, the monthly spread, through the latest last month; accounts not in the scenario grey), Uitgaven with subpages, all per termijn (`?termijn=`): Overzicht (buckets of the termijn: loose spendings per category, each recurring outing (same name, at least two dated), the other outings together, with one-off incomes and net; recurring outings per termijn), Losse inkomsten (per termijn, then the list), Uitjes (the termijn's outing spending as a pie of each recurring outing against the other outings together, outing spending per termijn, then an agenda: Mon–Sun weeks with the days outside the termijn muted, day totals tinted green by amount, a multi-day outing on every day of its range with that day's amount; or a list of the termijn's outings, `?weergave=lijst`; `/uitgaven/uitjes/overzicht` redirects to Uitgaven; each outing has its own page with a pie per category and, for a recurring name, how it compares to the average and its trend), Tegenrekeningen, Categorieën.
- **Page layout:** every page has the same order: pickers on top (termijn, scenario, account, view; their state always in the URL), then charts for the overview, then the page's own tables, lists and edit forms. Charts (`@/components/charts`), pickers (`@/components/pickers`), colors (`src/lib/colors.ts`) and the counting rule are shared; no one-off versions.
- **API:** `/api/v1`, spec at `/api/v1/openapi.json`. Amounts are euros (max 2 decimals), dates `YYYY-MM-DD`, times `HH:MM`.
  - `GET /overview?date=&days=`
  - `GET|PUT /config`: settings + incomes + expenses. Items with an `id` are updated, without one created, missing ones deleted. Balances are not touched.
  - `GET|POST /incomes`, `GET|PATCH|DELETE /incomes/{id}`, same for `/expenses`
  - `GET|PUT /settings`: transfers
  - `GET|POST /spendings` (`?from=&to=&categoryId=&outingId=&counterpartyId=`), `GET|PATCH|DELETE /spendings/{id}`, same for `/outings` and `/counterparties` (`ibans`, `names` replace the saved aliases)
  - `GET|POST /one-off-incomes` (`?from=&to=&counterpartyId=`), `GET|PATCH|DELETE /one-off-incomes/{id}`
  - `POST /bookings` (`[{ lines: [{ key, date, amount }], spending: {...} }`, or `income: {...}` (as `POST /one-off-incomes`), `savings: { account, description, note?, date?, time?, amount? }` (`account`: id, name or IBAN; amount defaults to the lines' sum, bank sign, date to the first line's) or `plan: { kind: "income", incomeId, date } | { kind: "expense" | "refund", expenseId, date } | { kind: "transfer", transfer, date } | { kind: "fixed" }` instead of `spending`), all or nothing, 409 if a line is already booked, 400 for `skip`; `GET /booked-lines?from=&to=` (with `plan`); `DELETE /booked-lines?key=` (unbook a plan-linked or skipped line)
  - `POST /booked-lines/rebook` (`{ keys, booking }`, `booking` = a booking item without `lines`): atomically removes the current booking of those lines (deletes its spending, one-off income or savings transfer; 400 when another line not in `keys` belongs to it) and books them anew with their saved date and amount
  - `GET|POST /savings-transfers` (`?savingsAccountId=&from=&to=`; POST `{ savingsAccountId, amount, description, date?, time?, note? }`, not in the future), `DELETE /savings-transfers/{id}` (frees its lines)
  - `GET|POST /categories` (`{ name, excluded? }`), `PATCH|DELETE /categories/{id}`. Deleting a category, outing or counterparty keeps its spendings (and one-off incomes), unlinked.
  - `GET|POST /balances` (`?account=current|fixed|savings&savingsAccountId=&limit=`; POST `{ account, savingsAccountId?, amount, date?, time? }`, not in the future), `DELETE /balances/{id}`
  - `GET /reconciliation?account=&savingsAccountId=&from=&to=`: expected balance, checkpoints with expected + difference + `changes` since the one before, changes since the last one (`since`), balance per day, `skippedLines`. A change: `{ date, time, name, amount, kind, planned, plan }`; `planned`: planned occurrence without a bank line; `plan: { date, amount, real }` on a linked line: planned date and amount, real amount of all its lines
  - `GET|POST /scenarios` (`{ name, real?, startDate? }`), `PATCH|DELETE /scenarios/{id}`
  - `GET|POST /savings-accounts`, `GET|PATCH|DELETE /savings-accounts/{id}` (POST may include the first checkpoint as `balance: { amount, date }`)

```sh
curl -s https://finance.homelab.rutgerpronk.com/api/v1/overview | jq
curl -s -X POST -H 'content-type: application/json' \
  -d '{"account":"current","amount":450}' https://finance.homelab.rutgerpronk.com/api/v1/balances
```

## Running with Docker

```sh
docker compose up -d --build   # http://localhost:3000, migrates on every start
git pull && docker compose up -d --build   # update
```

Data lives in the `finance-data` volume (`docker compose down -v` deletes it). The app restarts with Docker; enable "Start Docker Desktop when you sign in" to have it running after boot. `PORT`, `TIME_ZONE` and `LOG_LEVEL` (debug, info, warn, error; default info) can be overridden in a `.env` next to `compose.yaml`. There is no auth: keep it local.

Update banner: compose passes `.git` to the build (`git-dir` context), the image keeps the commit in `commit.txt`, and `/api/update` compares it hourly with `main` on GitHub (`src/server/update.ts`). Behind → a banner above the header with the update command. Images built without it (CI, plain `docker build`) have no commit and never show it. Needs BuildKit (buildx, part of Docker Desktop).

## Development

```sh
bun install
bun db:migrate      # creates ./data/db.sqlite
bun dev
bun test && bun run typecheck && bun run lint
bun db:generate     # after changing src/server/db/schema.ts
```

Pure calculation code is in `src/lib/finance`, database access in `src/server/finance/repository.ts`. Validation (zod, `src/lib/finance/schemas.ts`) is shared by the API, the forms and the JSON editor.

## Deploy

Work happens on `main`; every push deploys production through the shared workflow in `kubernetes-infrastructure`. There are no PR previews.

- The service is a MetalLB LoadBalancer on `192.168.178.234`, no ingress. The homelab Caddy (`caddy_routes` in `homelab-infrastructure`) proxies `finance.homelab.rutgerpronk.com` to it.
- The SQLite database lives on a `local-path` PVC. There are no backups.
- Repo variables: `APPLICATION_NAME=finance`, `BASE_DOMAIN=finance.homelab.rutgerpronk.com`. `TIME_ZONE` (default `Europe/Amsterdam`) can be set as `DEPLOYMENT_TIME_ZONE`.

## Checking automatic surplus transfers

The user periodically exports bank-statement transactions for both the current and fixed-costs accounts. Compare those transactions with the configured incomes, expenses and automatic transfer amount in the config (`GET /api/v1/config`) to validate that surplus transfers are set up correctly. The final balance of an export can be saved as a checkpoint (`POST /balances`) to see whether everything is booked. Treat statement exports as sensitive financial data and only use them for the requested check.
