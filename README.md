# finance

Overview of fixed costs, the transfers to the fixed-costs account and what's free to spend on the current account, plus one-off spendings. Next.js + SQLite (Drizzle), no authentication: there is one user and the app is only reachable on the LAN and tailnet, at https://finance.homelab.rutgerpronk.com.

## What it calculates

- **Fixed-costs account, required balance:** every expense is an envelope that gets its share of each transfer. "Reserved" is the least it must hold today so it never runs short in the next two years; the target is the sum. A 28-day gym can need more than one charge, because it sometimes falls twice between two transfers.
- **Expense account:** `fixed` is a direct debit from the fixed-costs account. `current` is paid from the current account; the day before the due date the reserved money moves back to the current account.
- **Expense bounds:** optional `from` and `until` (YYYY-MM-DD, inclusive; null = unbounded). Every planned movement of the expense whose own day falls outside is left out, so for a `current` expense the refund is checked on its refund day and the payment on its due day: with `from` on a due day that payment counts, the refund the day before doesn't (a cost added mid-way). Once `until` is before today the expense no longer counts in the monthly costs, the auto transfers or the required balance (it shows as "gestopt"); a future `from` does count, the money is saved up in advance.
- **Transfers:** a list, each with its own cycle (e.g. the day after each income). Amount: euros (fixed), `{ "income": <id> }` (that whole income; it can't be deleted while linked, inactive gives 0) or `auto`. Fixed and income amounts count first; the auto transfers split the rest of the average need, rounded up to the cent per transfer. Anything above the need builds a buffer. Each transfer carries every expense in proportion to its share of all transferred money. A transfer with `account: "buffer"` goes to the buffer account instead (default `fixed`): it carries no expenses, and `auto` there is the pots' contributions per termijn (scaled to the transfer's own cycle), after the fixed and income amounts of the other buffer transfers.
- **Termijn (pay period):** from a payment of the main income (the income marked main, else the first active one of the real scenario) up to and including the day before its next payment, e.g. the 15th through the 14th. The UI groups spendings per termijn instead of per calendar month; without any income it falls back to calendar months.
- **Free to spend:** latest current-account balance + incomes until the next payment of the main income − transfers (fixed-costs and buffer) in that period + what is still to be withdrawn from the buffer account as of that balance (pot spendings − buffer withdrawals up to it), so a pot purchase never eats into it. Refunds don't count, that money is already spent on its expense. Spendings and one-off incomes don't count either: they show up in the next balance.
- **Balances (checkpoints):** the real balance of an account (current, fixed-costs, buffer or a savings account) at the end of a day, or at a time that day (spendings and one-off incomes later that day come after it; one without a time goes before or after it, whichever makes the checkpoint match, else before). The expected balance is the checkpoint before plus what happened since: the real scenario's incomes, transfers, money moved back and expenses, the spendings and one-off incomes (current account), savings transfers and buffer withdrawals (both sides), buffer transfers (current and buffer account) and planned withdrawals after today (savings). A planned occurrence with bank lines linked to it counts as those lines (real date and amount) instead; the rest counts as planned. Each checkpoint shows how far it is off and, when it is, what changed since the one before (planned ones without a bank line marked, linked ones with their deviation from the plan). With every line of the export booked, a difference of 0 means everything is in. The overview uses the latest balance per account up to that day.
- **Savings accounts:** several, each with an optional IBAN (unique), a balance (latest checkpoint plus the transfers after it), planned withdrawals and optionally a last month: what's free after the withdrawals is spread over the months until then and counts in the monthly budget of the account's scenarios. Only planned withdrawals after today count; earlier ones are history, what really happened is a transfer.
- **Buffer account and pots:** a real account next to the fixed-costs account (IBAN in the settings, `bufferIban`) for irregular purchases, split into pots that only exist in the app. Each termijn that overlaps a pot's `from` through today (and its `until`, if set) gives it `amountPerTerm`; inactive pots or pots outside the real scenario get nothing (paused). A spending can be paid from a pot (`potId`): it is paid from the current account and comes off the pot. Pot balance = contributions − its spendings, no cap; it doesn't depend on when the money is moved back. A buffer withdrawal (buffer → current, positive, not per pot) brings money back; "to withdraw" = all pot spendings − all withdrawals. Per pot: contributed vs spent, spent per termijn and the average. Pot spendings are listed but don't count in spending insights, charts and totals (like an excluded category); deleting a pot keeps its spendings, without pot.
- **Savings transfers:** a savings account can only move money to or from the current account, so every real movement is a line on the current account's statement. A transfer has a date, optional time, amount (positive = savings → current, negative = current → savings) and description; it changes both accounts' expected balance. Booked from the statement like a spending, or added by hand on Spaargeld.

- **One-off spendings:** date, time (`HH:MM`, optional: payment time from the statement line), amount (negative = money back, e.g. a Tikkie), description. Category = what it was on (Drinken, Eten, ...; editable, seeded by the migration). Outing = what it was for (a party); spendings on other days, like a ticket bought months earlier, belong to it too. An outing has a date and optionally `endDate`, the inclusive last day of a multi-day one (a trip): it needs a date, lies after it (equal = a single day, stored as null) and must be cleared together with the date (400 otherwise, also on PATCH merged with the stored row). Per day, a multi-day outing counts the spendings dated that day; ones before its first day count on the first day, after its last day on the last.
- **One-off incomes:** money in on the current account that isn't a regular income: something sold second-hand, a contribution from family. Same fields as a spending without category and outing, amount always positive. Kept apart from spendings; money back for a spending (Tikkie) stays a negative spending.
- **Categories:** a category can be excluded (`excluded`, "Niet meetellen"): its spendings stay out of the spending insights, charts and totals (Overzicht, Uitgaven), but count in the balances and free to spend. Pot spendings stay out the same way. Outings keep them.
- **Counterparties:** what is known about who is behind a bank statement line: real name, IBANs and parts of the name on the line (aliases, each belongs to one counterparty), default category, handling (`spending`; `income` for one-off incomes; `plan` when its lines are plan items: regular income, fixed costs, transfers to and from the fixed-costs account; `ask` when it depends on the line) and a note. A new spending to a counterparty without a category gets its default.
- **Bookings:** the app doesn't import statements. An agent reads the export and books every current-account line through the API: each booking turns one or more statement lines into one spending (optionally paid from a pot), one-off income, savings transfer or buffer withdrawal (money back from the buffer account), or links them to a plan occurrence: an income or an expense paid from the current account (its due day), the refund of such an expense (the day before), a transfer to the fixed-costs or buffer account (by name, its day) or `fixed` (money between the current and fixed-costs account outside the plan). A link is checked: active item of the real scenario, a real occurrence (the error lists the nearest; for an expense within its bounds), money in for income and refund, out for expense and transfer. Several lines may link to one occurrence. Only the line key (account|date|balance before|balance after|description), date and amount are kept, so an overlapping export never books a line twice. Deleting a spending, one-off income, savings transfer or buffer withdrawal frees its lines; a linked income, expense or transfer name can't be deleted (deactivate it), and an expense's bounds can't change so that a linked occurrence falls outside (409, lists the dates). Lines can no longer be skipped; old skipped lines count nowhere (Saldo shows how many) and can be rebooked.

Cycles: `monthly` (`day`, moved to the last day of shorter months), `yearly` (`month`, `day`), `interval` (`days` + an `anchor` date of any known occurrence).

## Using it

- **UI:** Overzicht (dashboard: free to spend, this termijn vs the previous one, per week, top categories and counterparties, outings, balances, fun facts), Posten (incomes, fixed costs and the transfers to the fixed-costs account, per scenario; for the real one also the required balance of the fixed-costs account per expense, any day via `?datum=YYYY-MM-DD`), Saldo (checkpoints, expected balance per account, chart of the last two termijnen), Spaargeld (savings accounts), Uitgaven with subpages: per termijn (`?termijn=YYYY-MM-DD`, any day in it, normally its first; with the termijn's one-off incomes and net), Losse inkomsten (`?termijn=`), Uitjes (outings: an agenda per termijn, `?termijn=`, Mon–Sun weeks with the days outside the termijn muted, with day totals tinted green by amount, a multi-day outing on every day of its range with that day's amount, or a list, `?weergave=lijst`, or Overzicht, `/uitgaven/uitjes/overzicht`: total, count and average per recurring outing (same name, at least two dated) against the one-off rest, a pie of the shares, for all outings or the last 1, 3, 6 or 12 termijnen (`?periode=alles|termijn|3|6|12`), and a chart of each recurring outing's total per termijn over the last 12 with data; each outing has its own page with totals per category and, for a recurring name, how it compares to the average), Tegenrekeningen, Categorieën.
- **API:** `/api/v1`, spec at `/api/v1/openapi.json`. Amounts are euros (max 2 decimals), dates `YYYY-MM-DD`, times `HH:MM`.
  - `GET /overview?date=&days=`
  - `GET|PUT /config`: settings + incomes + expenses + pots. Items with an `id` are updated, without one created, missing ones deleted; without `pots` the pots stay, without `settings.bufferIban` the saved IBAN stays. Balances are not touched.
  - `GET|POST /incomes`, `GET|PATCH|DELETE /incomes/{id}`, same for `/expenses`
  - `GET|PUT /settings`: transfers (`account: fixed|buffer`), `bufferIban`
  - `GET|POST /spendings` (`?from=&to=&categoryId=&outingId=&counterpartyId=&potId=`), `GET|PATCH|DELETE /spendings/{id}`, same for `/outings` and `/counterparties` (`ibans`, `names` replace the saved aliases)
  - `GET|POST /one-off-incomes` (`?from=&to=&counterpartyId=`), `GET|PATCH|DELETE /one-off-incomes/{id}`
  - `POST /bookings` (`[{ lines: [{ key, date, amount }], spending: {...} }`, or `income: {...}` (as `POST /one-off-incomes`), `savings: { account, description, note?, date?, time?, amount? }` (`account`: id, name or IBAN; amount defaults to the lines' sum, bank sign, date to the first line's), `buffer: { description, note?, date?, time?, amount? }` (money in from the buffer account, amount positive, defaults to the lines' sum) or `plan: { kind: "income", incomeId, date } | { kind: "expense" | "refund", expenseId, date } | { kind: "transfer", transfer, date } | { kind: "fixed" }` instead of `spending`), all or nothing, 409 if a line is already booked, 400 for `skip`; `GET /booked-lines?from=&to=` (with `plan`); `DELETE /booked-lines?key=` (unbook a plan-linked or skipped line)
  - `POST /booked-lines/rebook` (`{ keys, booking }`, `booking` = a booking item without `lines`): atomically removes the current booking of those lines (deletes its spending, one-off income, savings transfer or buffer withdrawal; 400 when another line not in `keys` belongs to it) and books them anew with their saved date and amount
  - `GET|POST /savings-transfers` (`?savingsAccountId=&from=&to=`; POST `{ savingsAccountId, amount, description, date?, time?, note? }`, not in the future), `DELETE /savings-transfers/{id}` (frees its lines)
  - `GET|POST /pots` (`{ name, amountPerTerm, from?, until?, active?, scenarioIds?, note? }`), `GET|PATCH|DELETE /pots/{id}`; `GET /pots/summary`: per pot contributed, spent, balance, `perTerm` and `averageSpentPerTerm`, and `buffer`: pots together, `toWithdraw`, `expected` (from its latest checkpoint), `balance`, `perTerm`
  - `GET|POST /buffer-withdrawals` (`?from=&to=`; POST `{ amount, description, date?, time?, note? }`, not in the future), `DELETE /buffer-withdrawals/{id}` (frees its lines)
  - `GET|POST /categories` (`{ name, excluded? }`), `PATCH|DELETE /categories/{id}`. Deleting a category, outing or counterparty keeps its spendings (and one-off incomes), unlinked.
  - `GET|POST /balances` (`?account=current|fixed|buffer|savings&savingsAccountId=&limit=`; POST `{ account, savingsAccountId?, amount, date?, time? }`, not in the future), `DELETE /balances/{id}`
  - `GET /reconciliation?account=&savingsAccountId=&from=&to=`: expected balance, checkpoints with expected + difference + `changes` since the one before, changes since the last one (`since`), balance per day, `skippedLines`. A change: `{ date, time, name, amount, kind, planned, plan }`; `planned`: planned occurrence without a bank line; `plan: { date, amount, real }` on a linked line: planned date and amount, real amount of all its lines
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

Data lives in the `finance-data` volume (`docker compose down -v` deletes it). The app restarts with Docker; enable "Start Docker Desktop when you sign in" to have it running after boot. `PORT` and `TIME_ZONE` can be overridden in a `.env` next to `compose.yaml`. There is no auth: keep it local.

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
