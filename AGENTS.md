# finance: agent notes

Personal finance app: Next.js 16 (App Router) + PostgreSQL/Drizzle on bun, no auth, one user. README = domain spec (what every number means, every API route, pages, Docker, deploy), 9k tokens: `grep -n '<term>' README.md | cut -c1-300`, never read it whole; this file = where and how to change things.

## Commands

```bash
bun install --frozen-lockfile --silent
LOG_LEVEL=warn bun test --only-failures         # all tests (~1 s), prints failures + summary only
bun test src/lib/finance/cash.test.ts           # one file
bun test -t "only one main income"              # tests matching a name
bun run --silent typecheck                      # bun check
bun run --silent lint                           # bun lint, needs bun >= 1.5 (older: calls itself until E2BIG)
bun db:generate                                 # after changing src/server/db/schema.ts; commit SQL + drizzle/meta
docker compose up -d db                         # local PostgreSQL on localhost:5432
bun db:migrate                                  # applies drizzle/ to DATABASE_URL
bun dev                                         # http://localhost:3000; --port N for another
docker compose exec db createdb -U postgres tmp && export DATABASE_URL=postgres://postgres@localhost:5432/tmp && bun db:migrate && bun dev --port 3917   # throwaway DB
docker compose up -d --build                    # prod image + migrate service, http://localhost:3000
```

- CI (`.github/workflows/code-quality.yaml`) = lint + typecheck + test; then deploy on main.

## Map

- `src/server/db/schema.ts`: all drizzle tables (`scenario`, `income`, `expense`, `savingsAccount`, `savingsTransfer`, `pot` (`kind` running|saving), `potTopUp`, `bufferWithdrawal`, `cashMovement`, `balance` (checkpoints), `settings` (single row id 1, `potsFrom`), `category`, `outing`, `counterparty`, `counterpartyAlias`, `spending`, `debt` (owed, `spendingId` = settled), `oneOffIncome`, `bookedLine`). Amounts in cents, cycles JSON; income/expense/pot amounts are a JSON timeline `amounts` (`StoredAmounts`, cents, ISO `from`). `src/server/db/index.ts` `db` (postgres.js). `src/server/db/query.ts`: `first`/`one` row, `inOrder` (sequential writes), `binary`/`byName` ordering, `transactional` (helpers that use `db` join the running transaction; one at a time).
- `drizzle/NNNN_*.sql` + `drizzle/meta/`: generated migrations; run on every start (compose `migrate` service, k8s init container in `deploy/main.tf`).
- `src/lib/finance/schemas.ts`: zod for every input/output: `xCreate`, `xPatch` (partial), `xDto`, `xFilter`, `booking`/`bookings`/`rebook`, `configSchema`, `settingsSchema`, `formatIssues`. All `strictObject`; euros, `YYYY-MM-DD`, `HH:MM`.
- `src/server/finance/repository.ts` `createRepository(db)`: all DB access + DB-bound rules (2.8k lines: `grep -nE '^    (async )?\w+\(|^  (async )?function ' src/server/finance/repository.ts`, then `sed -n` that function); `xDto(row)` / `xValues(input)` convert cents↔euros; `list/get/create/update/deleteX`, `book`/`rebook`/`prepareBooking`, `reconcile` (= inner `reconcileAccount`: builds `changes` per account → lib `reconcile`), `planInput` → `overview`, `getConfig`/`replaceConfig`, `potsSummary(today, day?)` (pot spendings on their payment date), `trends(today, filter)` (total/daily/per pot + estimates), `assignPot` (bulk assign, preview/apply), `cashSummary`. Throws `HttpError` (404 `notFound`, 409 `conflict`, 400). `src/server/finance/index.ts`: app-wide `repository`, `today()` (TIME_ZONE), `hasBufferAccount`. `src/server/finance/budget.ts`: per scenario `scenarioItems`, `scenarioCycle`, `scenarioBudget` (termBudget + each pot's amount), `usesSavings`, `incomeItem`/`expenseItem` (DTO → `BudgetItem`). `listBookedLines` filters by `spendingId`/`incomeId`/`expenseId`/`transfer` (detail pages).
- `src/lib/finance/` pure calculations (no DB, "today" passed in, `Day` = day number from `dates.ts` `parseDay`/`isoDay`), each with `*.test.ts`:
  - `amounts.ts` amount timelines (`amountAt`, `highestFrom`, `changeFrom`, `parseAmounts`): every amount of an income/expense/fixed transfer/pot goes through it.
  - `plan.ts` reserve/required balance, `resolveTransfers` (auto/fixed/income), `buildOverview` (free to spend, `leftover` = free − running-pot `reserves`); `leftover.ts` `runningReserves`, `refundedToPay`, `earlyIncomes`, `leftoverToSave`; `leftover-term.ts` Over as a row on Potjes (`leftoverTerm` planned − overspent pots − used, apart from what the account covers; repository `leftoverTerm(today, day, planned)`); `schedule.ts` cycles (`occurrencesBetween`, `withinBounds`); `serialize.ts` overview → API JSON.
  - `balances.ts` `reconcile`, `planChanges`, `ChangeKind` (top-ups: `toPot`/`potTopUp`), `accountLabel`; `period.ts` termijn (`selectedPeriod`, `periodRange`, `mainIncome`, `TERMIJN_PARAM`).
  - `spending.ts` counting rule (`countingDate`, `inCountingRange`, `counted`, `fromPot`, `sum`); `spending-overview.ts` `termijnSpendings`; `weeks.ts` `startOfWeek`/`weekday`/`weekdayNames`.
  - `outing-calendar.ts` agenda/heat; `outing-overview.ts` per-kind totals, recurring rows; `outing-trend.ts` recurring names/trend/nights; `outing-trips.ts`.
  - `savings.ts` `summarizeSavings` (spread, start date); `savings-projection.ts` Spaargeld chart; `pots.ts` contributions/balance (running vs saving), planned vs actual per termijn (`potTerm`) and week (`termWeeks`, `potWeeks` rollover), `overspendings` (what an empty saving pot leaves to Over, per spending; repository `paidByLeftover`), `toWithdraw`/`savingPotStarts`/`withoutPot`, `termShare`/`potSchedule` (spent vs schedule), `suggestPot` (pot of the latest spending at the counterparty); `trends.ts` like-with-like `trend` (termijn vs earlier termijnen at the same day, week vs earlier weeks at the same weekday), `potEstimate` (suggested amount = average of the last `ESTIMATE_TERMS` (2) complete termijnen, with its `basis`); `budget.ts` `termBudget` (Per termijn), `potsThisTerm`, `perTerm`; `occurrences.ts` `upcomingOccurrences`, `nextOccurrences` (several items together), `bookedLineDescription` (from the line key); `cash.ts` `cashTimeline`, `cashBalanceAt`; `debts.ts` `settleCandidates`.
- `src/lib/`: `format.ts` (`money`, dates, `periodLabel`, `parseAmount`, `potKindLabels`), `colors.ts` (`PALETTE`, `assignColors`, `potColors`, outing color keys), `chart.ts` (ticks/scales), `url.ts` (`param`, `withParams`, `EDIT_PARAM` `?bewerk=` opens a spending's editor on Uitgaven), `scenario.ts` + `src/server/scenario.ts` `selectedScenario` (URL → cookie → real), `routes.ts` detail paths (`incomeHref`, `expenseHref`, `transferHref`, `potHref`, `spendingHref`, `debtHref`), `spending-filter.ts` Uitgaven list filter (`?categorie=`/`?tegenrekening=`/`?potje=`, id or `geen`).
- `src/app/api/v1/<resource>/route.ts` + `[id]/route.ts`: thin REST handlers; `src/server/http.ts` `handle(request, fn)` (ZodError→400, HttpError→status; `src/server/failure.ts` `logFailure` logs both, also for actions), `json`, `noContent`, `readJson`, `parseId`, `IdContext`. Spec: `src/server/openapi.ts` (`crud(tag, plural, item)`, `components.schemas` from zod) served at `/api/v1/openapi.json`. Also `api/health`, `api/update` (`src/server/update.ts`, banner `src/components/update-banner.tsx`).
- `src/app/actions.ts`: server actions for the forms (`saveX(id|null, input)`, `deleteX`, `addX`) via `run(name, fn)`: same schemas + repository, Dutch `ActionResult`, `revalidatePath("/", "layout")`. Field errors: `src/components/issues.tsx`.
- Pages (server components, read `repository` directly, `dynamic = "force-dynamic"`); nav in `src/app/layout.tsx` `links`, Uitgaven tabs in `src/app/uitgaven/layout.tsx`:
  - Hierarchy: Overzicht → Posten/Potjes/Uitgaven/Spaargeld/Saldo → detail page per item; every Overzicht block links down, every spending list ≤ 2 clicks from `/`. New list/entity → give it a detail page and link it.
  - `/` `page.tsx` Overzicht (`?termijn=`, `?scenario=`; real scenario: `todo-card` (`leftover-account-select` in it and in Potjes' Beheer), a same-shaped `topic-card` per topic of the app (`*Topic` in `page.tsx`; keep them equal, never let one topic take over, details go on its own page); other scenario: its `plan-card` only), cards in `src/app/_components/overview/`; `src/app/_components/term-budget-card.tsx` "Per termijn" on Posten; `/posten` incomes/expenses/transfers/scenarios, components in `src/app/_components/items/` (`item-form`, `items-section`, `transfers-card`, `settings-form`, `scenario-bar`, `fixed-account-card`, `item-detail` + `item-edit` for the detail pages).
  - Detail pages: `/posten/inkomsten/[id]`, `/posten/vaste-lasten/[id]` (`ItemDetail`), `/posten/overboekingen/[naam]` (by name, percent-encoded), `/potjes/[id]` (`?termijn=`), `/uitgaven/[id]` (spending); shared blocks in `src/app/_components/detail/detail-parts.tsx` (`BackLink`, `Badge`, `FactList`, `AmountTimelineCard`, `UpcomingCard`, `BookedLinesCard`). Trend blocks (`TrendLines`, `TrendDifference`, `TrendWeekChart`) in `src/app/_components/trend.tsx` (Potjes, pot page).
  - `/saldo` (`_components/saldo-view`, checkpoint form/list; cash as `?rekening=contant`: `cash-section`, `cash`), `/spaargeld`, `/potjes` (`?termijn=`; `money-pie-card` (after fixed costs per pot + Over), Lopend (last row Over: `leftover-row`)/Sparen tables, buffer, Zonder potje, Beheer folded; `pot-card` (`PotCard` = edit/delete on the pot page, `NewPot`) + `pot-form`, `pot-weeks` (`PotWeeks`, `weekOf`), `top-ups` (pot page), `pots-from-form`, `withdrawals`, `estimate` (`PotEstimate` on the pot page, `EstimateCell` in the tables, `EstimateInfo` the "i") + `estimate-apply`, `assign-pot-form` (bulk assign), `overview/assign-pots-form` for Zonder potje): page-local components next to `page.tsx`. `/contant` redirects (`next.config.ts`).
  - `/uitgaven` overview (total, per pot, list with pot chips/filter, outing kinds) + `_components/` (spending form/list, outing kinds; `spending-fields.tsx` shared with the debt form); subpages `schuldig` (+ `[id]`, debts), `losse-inkomsten`, `uitjes` (+ `[id]`, `verloop`, `_components/` calendar, recurring table, loose outings), `tegenrekeningen`, `categorieen`.
- `src/components/charts` (`PieChart`, `StackedBar`, `LineChart`, `MultiLineChart`, `EventLineChart`, `TermijnChart`, `BalanceChart`, `XYChart`, `ChartEmpty`), `src/components/pickers` (`TermijnPicker`, `TermijnHeader`, `ScenarioPicker`, `ParamPicker`, `Segmented`), `src/components/ui` shadcn + `tooltip.tsx` (CSS-only hover `Tooltip`, `hintClass`, `TooltipRows`; works in server components), `info-tip.tsx` (`InfoTip`, an "i" with a tooltip), `add-toggle.tsx` (Toevoegen collapse), `amount-timeline.tsx` (timeline editor for item/pot/transfer forms; pure row parsing + hints in `src/lib/amount-timeline.ts`).
- `src/server/log.ts` `logger(scope)`; `src/env.ts` env (`DATABASE_URL`, `TIME_ZONE`, `LOG_LEVEL`); `deploy/` OpenTofu (MetalLB, migrate init container); `Dockerfile` + `compose.yaml`.

## Data flow

- Read: page → `repository.listX()`/`overview()`/`reconcile()` → pure `src/lib/finance` fn (passed `today()`) → cards/charts. Selection (termijn, scenario, account, view) only from URL params via `param()`.
- Write (UI): client form → `actions.ts` `saveX` → `xCreate|xPatch.parse` → repository → `revalidatePath`.
- Write (API/agent): `route.ts` → `handle` → schema parse → repository → `json`. Bookings: `POST /bookings` → `book` → `prepareBooking` per target, all-or-nothing, line keys in `bookedLine`.
- Money: cents in DB, euros everywhere above the repository.

## Recipes

- **New field on an entity** (e.g. outing `endDate`, scenario `startDate`, spending `cash`): column in `schema.ts` → `bun db:generate` → field in the zod `xFields`/`xCreate` (`xPatch`/`xDto` follow if built from the same fields) → repository `xDto` + `xValues` (cents!) and any rule → form in the page's `_components/` (+ action if signature changes) → `openapi.ts` only if hand-written path docs mention it → README section. Income/expense/pot fields also flow through `configSchema`; check `replaceConfig`. Test: `repository.test.ts` (create/patch/round trip), `schemas.test.ts` for validation.
- **New entity + REST CRUD** (e.g. pots, pot top-ups, cash movements): table + migration → `xCreate/xPatch/xDto/xFilter` in schemas → repository `listX/getX/createX/updateX/deleteX` (+ `xDto`) → `src/app/api/v1/<plural>/route.ts` + `[id]/route.ts` copied from `pots/` → `openapi.ts`: `...crud(...)` or explicit paths + `components.schemas` entries → `actions.ts` `saveX`/`deleteX` → page/form → README "API" list. Test: `repository.test.ts`.
- **New money movement on an account** (like cash deposit, buffer withdrawal, savings transfer, pot top-up): entity as above → change in `reconcileAccount` with a `ChangeKind` (`balances.ts`) + label in `src/app/saldo/page.tsx` → free to spend / `toWithdrawAt` if it affects them → booking target: zod variant in `booking` + `bookingTarget`, `prepareX` + `insertBooking`, delete frees its lines → openapi `Bookings` + README "Bookings". Test: `repository.test.ts` (book, rebook, reconcile), lib test if `balances.ts`/`cash.ts` change.
- **New calculation**: pure fn in the matching `src/lib/finance/*.ts` (or new module + `*.test.ts`), dates as `Day`, today as a param; the page/repository calls it. Never compute in a component or route. Spending totals go through `counted`/`countingDate` (excluded categories out; pot spendings count). Test: sibling `*.test.ts` with `parseDay("…")` dates.
- **New page**: `src/app/<dutch-route>/page.tsx` (server, `force-dynamic`, `metadata.title`) → link in `layout.tsx` `links` (or `uitgaven/layout.tsx` tabs) → layout order pickers → charts → tables/forms; components next to it (`_components/` once several). README "Using it" UI list.
- **New chart / card**: use `@/components/charts` + `assignColors`/`PALETTE`; a missing chart type goes into `src/components/charts/` (export in `index.ts`), never page-local. Empty state `ChartEmpty`. Axis/scale math in `src/lib/chart.ts` (`chart.test.ts`).
- **New picker / URL state**: `ParamPicker`/`Segmented` with a `*_PARAM` const; page reads `param(await searchParams, X_PARAM)`; links via `withParams`/`periodHref` to keep other params.
- **New API query filter**: `xFilter` in schemas → route parses `Object.fromEntries(url.searchParams)` like `spendings/route.ts` → repository `listX(filter)` → openapi params (`spendingPaths` style) → README.

## Rules

- **Merge to main**: no PRs, never commit on `main` itself: branch in a worktree `../finance-<name>`, commit there, then in the main checkout `git pull --ff-only && git merge --no-ff <branch> && git push`. Every push to main deploys production (shared workflow in kubernetes-infrastructure, no PR previews, no path filters: docs pushes deploy too).
- **Public repo**: never real personal data (names, amounts, pay days, IBANs, places, outings) in code, tests, fixtures, placeholders or commit messages. Mock data only (Salaris 500, Telefoon 20, IBAN NL91ABNA0417164300). Check the diff before pushing.
- **No import feature** in the app: an agent reads bank exports and books lines through the API (`POST /api/v1/bookings`, README "Bookings"). No statement parsing here.
- **Compose must work from a fresh clone**: someone runs it on their own laptop (Docker Desktop, own empty DB, migrations on every start, update banner via `.git` build context). Test from a fresh `git clone` with the local `finance` image removed.
- **Page layout**: pickers (state in URL) → charts → tables/forms; shared charts/pickers/colors (`src/lib/colors.ts`)/counting rule only, no one-off versions.
- **Before committing**: `bun test && bun run typecheck && bun run lint`; `bun db:generate` after changing `schema.ts`.
- **Docs**: calculation, API or UI change → README section in the same change. Moving/renaming a file, component or key symbol → update the Map/Recipes here in the same change (a stale map is worse than none).
- UI text, routes and query params Dutch (`/uitgaven`, `?termijn=`, `?rekening=`); code, API, docs, commits English.
- Logs (`logger`): ids and decisions only, never amounts, descriptions, IBANs, line keys (hold balances) or `HttpError` messages.

## Testing

- `repository.test.ts` runs every `drizzle/` migration on an in-memory PostgreSQL (PGlite) and empties it before each test: a missing/broken migration fails there. Fixed `today = parseDay("2026-10-25")`.
- Lib tests: plain unit tests on `Day` values; no UI/e2e tests. Check UI on the dev server with a throwaway DB (Commands) and mock data; API via `curl -s localhost:<port>/api/v1/...`.
- Compose: `git clone` to `/tmp`, `docker compose -p <name> up -d --build`, `curl /api/health`, then `down -v` + `docker rmi finance`.

## Pitfalls

- Cents vs euros: schema columns are cents, everything else euros. Convert only in repository `xDto`/`xValues` (`toCents`/`toEuros`).
- Amount timelines: never read "the" amount of an income/expense/transfer/pot; take `amountAt` on the occurrence's day (pots: termijn start), `highestFrom` for forward-looking needs. Changes from a date must leave earlier numbers unchanged (tests in `plan`/`pots`/`repository`). API: `amounts`, shortcuts `amount`/`amountPerTerm` (+ `amountFrom` on PATCH) resolved in the repository (`createdAmounts`/`patchedAmounts`).
- zod `strictObject`: an unknown key is a 400, so a new field missing from the schema breaks the API and `PUT /config`.
- Parallel branches can both generate `NNNN_*.sql` with the same number (happened: pots vs scenario start date). After merging main: drop your migration + its snapshot/journal entry, `bun db:generate` again. Never edit a migration already on main.
- Migrations run on real data: read the SQL drizzle generates. A list without `orderBy` comes back in any order.
- Prod image installs its own pinned `drizzle-kit`, `drizzle-orm` and `postgres` for migrations (Dockerfile), not the package.json versions.
- `docker compose build` fails inside a git worktree (`.git` is a file, the `git-dir` context needs a directory): test compose from a real clone.
- "Today" = `today()` (TIME_ZONE calendar day); never `new Date()` in `src/lib/finance`.
- Pages/routes need `export const dynamic = "force-dynamic"` (build runs without DB, `SKIP_ENV_VALIDATION=1`).
- Excluded categories stay out of spending totals/charts but count in balances; pot spendings count everywhere; cash spendings count in stats but not on the current account.
- Debts: open = spent for free to spend (`owedAt`) and its pot, never in spending totals/trends/reconciliation/buffer. Anything that removes spendings must call `reopenDebts` (foreign keys are off).
- Pot history: a spending paid before its pot's `from` (bulk-assigned old ones) counts only in trends/estimates, never in pot balance, termijnen or `toWithdraw` (`ownRecords`, `toWithdraw` with `savingPotStarts`). Keep it that way: that money never went through the pot.
- Pot kinds: buffer auto transfer, `toWithdraw` and `potsSummary.buffer` are saving pots only (`isSaving`); a running pot's balance is the current termijn only; a saving pot never goes below 0, Over pays the rest: anything that treats a saving-pot spending as coming back from the buffer must leave out its `paidByLeftover` part. Every pot calculation (termijnen, weeks, trends, `toWithdraw`) goes by the payment date, never `countingDate` (that one is for spending totals and Over's pot-less spendings). Kind is locked (409) once spendings/top-ups are linked.
- Linked items: deleting an income/expense/transfer with booked lines or with a transfer taking its amount is a 409/400 by design; don't loosen. Every delete (single, `deleteScenario`, `replaceConfig`) goes through `removeIncomes`/`removeExpenses`/`removePots`: put new rules there.
- Prod: MetalLB `192.168.178.234`, behind homelab Caddy at https://finance.homelab.rutgerpronk.com (LAN + tailnet).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
