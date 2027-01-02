import { LeftoverAccountSelect } from "@/app/_components/overview/leftover-account-select";
import { PlanCard } from "@/app/_components/overview/plan-card";
import { TodoCard, type Todo } from "@/app/_components/overview/todo-card";
import { TopicCard, type TopicRow } from "@/app/_components/overview/topic-card";
import { weekOf } from "@/app/potjes/pot-weeks";
import { ACCOUNT_PARAM, CASH_KEY, accountKey } from "@/app/saldo/_components/types";
import { ScenarioPicker, TermijnHeader } from "@/components/pickers";
import { Card, CardDescription, CardHeader } from "@/components/ui/card";
import { TooltipRows } from "@/components/ui/tooltip";
import { potColors } from "@/lib/colors";
import { accountLabel } from "@/lib/finance/balances";
import { isoDay, parseDay, type Day } from "@/lib/finance/dates";
import { nextOccurrences } from "@/lib/finance/occurrences";
import { outingHref } from "@/lib/finance/outing-calendar";
import { periodHref, periodRange, selectedPeriod, TERMIJN_PARAM, type Period } from "@/lib/finance/period";
import { savingsBalance } from "@/lib/finance/savings";
import type { DebtDto, OutingDto, PotsSummaryDto, PotSummaryDto, SavingsAccountDto, ScenarioDto, SpendingDto } from "@/lib/finance/schemas";
import { termijnSpendings, type TermijnSpendings } from "@/lib/finance/spending-overview";
import { date, lastTerms, money, moneyEuros, relativeDate } from "@/lib/format";
import { debtHref, DEBTS_PATH, expenseHref, potHref, spendingHref } from "@/lib/routes";
import { SCENARIO_PARAM } from "@/lib/scenario";
import { param, type SearchParams } from "@/lib/url";
import { hasBufferAccount, today as getToday, repository } from "@/server/finance";
import { expenseItem, leftoverPlan, scenarioBudget, scenarioCycle, type ScenarioBudget } from "@/server/finance/budget";
import type { IncomeTransferShortage } from "@/server/finance/repository";
import { logger } from "@/server/log";
import { selectedScenario } from "@/server/scenario";
import type { Metadata } from "next";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: { absolute: "Overzicht · Financiën" } };

const log = logger("overview");

const cents = (euros: number) => Math.round(euros * 100);

/**
 * Overzicht, level 1 of Overzicht → Posten/Potjes/Uitgaven/Spaargeld/Saldo → detail. What there is to do, then every
 * topic of the app in a card of the same shape and weight (no topic takes over; more detail goes on its own page). Real numbers only for the real scenario; another scenario shows its plan.
 */
export default async function OverviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const today = getToday();
  const { scenarios, selected } = await selectedScenario(param(params, SCENARIO_PARAM));
  const real = scenarios.find((s) => s.real);
  const cycle = await repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(params, TERMIJN_PARAM), today);
  const colors = potColors(await repository.listPots());
  const potColor = (id: number) => colors.get(id) ?? "#a3a3a3";

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold">Overzicht</h1>
        {scenarios.length > 1 && <ScenarioPicker scenarios={scenarios} selected={selected} />}
      </div>
      <TermijnHeader cycle={cycle} period={period} current={current} today={today} />
      {selected.real ? (
        <RealOverview selected={selected} period={period} current={current} today={today} potColor={potColor} />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardDescription>
                {selected.name} is een vergelijking: alleen het plan. Potjes, uitgaven en saldo horen bij{" "}
                {real?.name ?? "de echte situatie"}.{" "}
                <Link href="/posten" className="underline">
                  Scenario bewerken in Posten
                </Link>
              </CardDescription>
            </CardHeader>
          </Card>
          <div className="max-w-xl">
            <OtherPlan scenario={selected} real={real} today={today} potColor={potColor} />
          </div>
        </>
      )}
    </>
  );
}

async function OtherPlan({ scenario, real, today, potColor }: { scenario: ScenarioDto; real?: ScenarioDto; today: Day; potColor: (id: number) => string }) {
  // Both in the shown scenario's termijnen, so the difference compares like with like.
  const cycle = await scenarioCycle(scenario.id);
  const budget = await scenarioBudget(scenario, today, cycle);
  const difference = real ? budget.spendable - (await scenarioBudget(real, today, cycle)).spendable : null;
  return <PlanCard budget={budget} potColor={potColor} title={`Plan per termijn · ${scenario.name}`} difference={difference} />;
}

async function RealOverview({
  selected,
  period,
  current,
  today,
  potColor,
}: {
  selected: ScenarioDto;
  period: Period;
  current: Period;
  today: Day;
  potColor: (id: number) => string;
}) {
  const isCurrent = period.start === current.start;
  const href = (path: string) => periodHref(path, period, current);
  const summary = await repository.potsSummary(today, period.start);
  const overview = await repository.overview(today);
  const budget = await scenarioBudget(selected, today);
  const over = isCurrent ? (await repository.leftoverTerm(today, period.start, leftoverPlan(budget))).now : null;
  const settings = await repository.getSettings();
  const savingsAccounts = await repository.listSavingsAccounts();
  const checks = await checkpointDifferences(today);
  const outings = await repository.listOutings();
  const spent = termijnSpendings(await repository.listSpendings(), { categories: await repository.listCategories(), outings }, periodRange(period));

  log.debug("overview", {
    termStart: isoDay(period.start),
    isCurrent,
    spendings: spent.lines.length,
    pots: summary.pots.length,
    checks: checks.length,
  });

  return (
    <>
      {isCurrent && (
        <TodoCard
          todos={todos({
            today,
            // A current balance that's off (e.g. income in but not booked yet) makes the leftover wrong: no advice then.
            toSave:
              overview.current && !checks.some((c) => c.key === accountKey("current", null) && Math.abs(c.difference) >= 100)
                ? await repository.leftoverToSave(today, overview.current.leftover, cents(budget.toDivide))
                : 0,
            leftoverAccount: savingsAccounts.find((a) => a.id === settings.leftoverAccountId) ?? null,
            savingsAccounts: savingsAccounts.map((a) => ({ id: a.id, name: a.name })),
            buffer: summary.buffer,
            incomeTransfers: await repository.incomeTransferShortages(today),
            debts: await repository.listDebts({ open: true }),
            toDivide: budget.toDivide,
            checks,
          })}
        />
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <SpendingTopic spent={spent} period={period} today={today} href={href("/uitgaven")} />
        <FixedCostsTopic budget={budget} today={today} />
        <PotsTopic
          pots={summary.pots.filter((pot) => parseDay(pot.from) <= period.end)}
          isCurrent={isCurrent}
          over={over && (over.shortfall > 0 ? -over.shortfall : Math.max(0, Math.min(over.balance, over.covered)))}
          today={today}
          potColor={potColor}
          href={href}
        />
        <OutingsTopic outings={outings} spent={spent} isCurrent={isCurrent} today={today} href={href("/uitgaven/uitjes")} />
        <SavingsTopic accounts={savingsAccounts} checks={checks} period={current} today={today} />
        <BalancesTopic accounts={await balances(today, checks)} />
      </div>
    </>
  );
}

const ROWS = 4;

async function SpendingTopic({ spent, period, today, href }: { spent: TermijnSpendings<SpendingDto>; period: Period; today: Day; href: string }) {
  const { average, difference, earlier } = (await repository.trends(today, { date: isoDay(period.start) })).total.term;
  const day = Math.min(today, period.end) - period.start + 1;
  const latest = spent.lines
    .toSorted((a, b) => b.date.localeCompare(a.date) || (b.time ?? "").localeCompare(a.time ?? "") || b.id - a.id)
    .slice(0, ROWS);
  return (
    <TopicCard
      title="Uitgaven"
      href={href}
      amount={money(spent.overview.total)}
      description={
        average === null || difference === null ? (
          "uitgegeven"
        ) : (
          <>
            uitgegeven,{" "}
            <span className={difference <= 0 ? "text-green-400" : "text-amber-400"}>
              {moneyEuros(Math.abs(difference))} {difference <= 0 ? "minder" : "meer"}
            </span>{" "}
            dan {lastTerms(earlier.length)} {today >= period.end ? "gemiddeld" : `op dag ${day}`}
          </>
        )
      }
      rowsTitle="Laatste"
      rows={latest.map((s) => ({ key: String(s.id), label: s.description, href: spendingHref(s.id), meta: date(parseDay(s.date)), value: money(s.amount) }))}
      empty="Nog geen uitgaven."
    />
  );
}

function FixedCostsTopic({ budget, today }: { budget: ScenarioBudget; today: Day }) {
  const next = nextOccurrences(
    budget.expenseItems.map(({ item }) => ({ item, recurring: expenseItem(item) })),
    today,
    ROWS,
  );
  return (
    <TopicCard
      title="Vaste lasten"
      href="/posten"
      amount={moneyEuros(budget.fixedCosts)}
      description={
        <>
          per termijn, van {moneyEuros(budget.incomes)} inkomsten blijft{" "}
          <span className={budget.available < 0 ? "text-red-400" : "text-foreground"}>{moneyEuros(budget.available)}</span>
        </>
      }
      rowsTitle="Volgende"
      rows={next.map(({ item, day, amount }) => ({
        key: `${item.id}-${day}`,
        label: item.name,
        href: expenseHref(item.id),
        meta: relativeDate(day, today),
        value: moneyEuros(amount),
      }))}
      empty="Nog geen vaste lasten."
    />
  );
}

const sumEuros = (values: number[]) => values.reduce((total, value) => total + cents(value), 0) / 100;

function PotsTopic({
  pots,
  isCurrent,
  over,
  today,
  potColor,
  href,
}: {
  pots: PotSummaryDto[];
  isCurrent: boolean;
  /** Cents left of Over that the account holds, negative = what it misses for the running pots; null when unknown. */
  over: number | null;
  today: Day;
  potColor: (id: number) => string;
  href: (path: string) => string;
}) {
  const running = pots.filter((pot) => pot.kind === "running" && (pot.active || pot.selected.spent !== 0));
  const week = (pot: PotSummaryDto) => weekOf(pot.current.weeks, today)?.available ?? 0;
  const weekLeft = sumEuros(running.map(week));
  const termLeft = sumEuros(running.map((pot) => pot.selected.balance));
  const shown = isCurrent ? weekLeft : termLeft;
  return (
    <TopicCard
      title="Potjes"
      href={href("/potjes")}
      amount={running.length > 0 ? moneyEuros(shown) : "–"}
      negative={shown < 0}
      description={
        isCurrent ? (
          <>
            nog deze week, {moneyEuros(termLeft)} deze termijn
            {over !== null && (over < 0 ? <span className="text-red-400"> · {money(-over)} tekort op lopend</span> : ` · ${money(over)} over`)}
          </>
        ) : (
          "over in de lopende potjes"
        )
      }
      rowsTitle={isCurrent ? "Nog deze week" : undefined}
      rows={running.slice(0, ROWS).map((pot) => {
        const left = isCurrent ? week(pot) : pot.selected.balance;
        return { key: String(pot.id), label: pot.name, href: href(potHref(pot.id)), color: potColor(pot.id), value: moneyEuros(left), negative: left < 0 };
      })}
      empty={
        <>
          Geen lopende potjes.{" "}
          <Link href="/potjes?nieuw#potje-toevoegen" className="underline">
            Potje toevoegen
          </Link>
        </>
      }
    />
  );
}

/** Upcoming outings first (current termijn only), then the ones money went to in the shown termijn. */
function OutingsTopic({
  outings,
  spent,
  isCurrent,
  today,
  href,
}: {
  outings: OutingDto[];
  spent: TermijnSpendings<SpendingDto>;
  isCurrent: boolean;
  today: Day;
  href: string;
}) {
  const buckets = spent.overview.outings.filter((bucket) => bucket.known);
  const upcoming = isCurrent
    ? outings.filter((o) => o.date !== null && parseDay(o.endDate ?? o.date) >= today).sort((a, b) => a.date!.localeCompare(b.date!))
    : [];
  const ahead = new Set(upcoming.map((o) => o.id));
  const rows: TopicRow[] = [
    ...upcoming.map((o) => {
      const amount = buckets.find((bucket) => bucket.id === o.id)?.amount;
      return {
        key: String(o.id),
        label: o.name,
        href: outingHref(o.id),
        meta: relativeDate(parseDay(o.date!), today),
        value: amount === undefined ? undefined : money(amount),
      };
    }),
    ...buckets
      .filter((bucket) => !ahead.has(bucket.id))
      .map((bucket) => ({
        key: String(bucket.id),
        label: bucket.name,
        href: outingHref(bucket.id),
        meta: bucket.date === null ? undefined : date(parseDay(bucket.date)),
        value: money(bucket.amount),
      })),
  ];
  return (
    <TopicCard
      title="Uitjes"
      href={href}
      amount={money(spent.overview.outingTotal)}
      description={buckets.length === 0 ? "nog niets uitgegeven aan uitjes" : `uitgegeven aan ${buckets.length} ${buckets.length === 1 ? "uitje" : "uitjes"}`}
      rows={rows.slice(0, ROWS)}
      empty="Geen uitjes."
    />
  );
}

function checkNote(difference: number | null | undefined): TopicRow["note"] {
  if (difference === null || difference === undefined) return undefined;
  return Math.abs(difference) < 1 ? { text: "klopt", tone: "good" } : { text: `${difference > 0 ? "+" : "−"} ${money(Math.abs(difference))}`, tone: "warn" };
}

function SavingsTopic({ accounts, checks, period, today }: { accounts: SavingsAccountDto[]; checks: CheckpointCheck[]; period: Period; today: Day }) {
  // A transfer's amount is what came off the savings account; negative = put in.
  const saved = -sumEuros(
    accounts.flatMap((a) => a.transfers.filter((t) => parseDay(t.date) >= period.start && parseDay(t.date) <= today).map((t) => t.amount)),
  );
  return (
    <TopicCard
      title="Spaargeld"
      href="/spaargeld"
      amount={moneyEuros(sumEuros(accounts.map((a) => savingsBalance(a) ?? 0)))}
      description={saved === 0 ? "nu, deze termijn niets veranderd" : `nu, deze termijn ${moneyEuros(Math.abs(saved))} ${saved > 0 ? "erbij" : "eraf"}`}
      rows={accounts.slice(0, ROWS).map((account) => {
        const balance = savingsBalance(account);
        const key = accountKey("savings", account.id);
        return {
          key,
          label: account.name,
          href: saldoHref(key),
          value: balance === null ? "–" : moneyEuros(balance),
          note: checkNote(checks.find((c) => c.key === key)?.difference),
        };
      })}
      empty="Nog geen spaarrekening."
    />
  );
}

function BalancesTopic({ accounts }: { accounts: AccountBalance[] }) {
  const known = accounts.filter((a) => a.amount !== null);
  return (
    <TopicCard
      title="Saldo"
      href="/saldo"
      amount={known.length > 0 ? money(known.reduce((total, a) => total + a.amount!, 0)) : "–"}
      description="laatst ingevoerd, zonder spaargeld"
      rows={known.map((a) => ({
        key: a.key,
        label: a.label,
        href: a.href,
        meta: a.day === null ? undefined : date(a.day),
        value: money(a.amount!),
        note: checkNote(a.difference),
      }))}
      empty="Nog geen saldo ingevoerd."
    />
  );
}

interface CheckpointCheck {
  key: string;
  label: string;
  href: string;
  date: Day;
  /** Cents: the checkpoint minus what the bookings before it said. */
  amount: number;
  difference: number;
}

const saldoHref = (key: string) => `/saldo?${ACCOUNT_PARAM}=${key}`;

/** The latest checkpoint of every account with a check (one before it to compare with). */
async function checkpointDifferences(today: Day): Promise<CheckpointCheck[]> {
  const accounts: { account: "current" | "fixed" | "buffer" | "savings"; id: number | null; label: string }[] = [
    { account: "current", id: null, label: accountLabel.current },
    { account: "fixed", id: null, label: accountLabel.fixed },
    ...(await hasBufferAccount() ? [{ account: "buffer" as const, id: null, label: accountLabel.buffer }] : []),
    ...(await repository.listSavingsAccounts()).map((a) => ({ account: "savings" as const, id: a.id, label: a.name })),
  ];
  const checks = await Promise.all(accounts.map(async ({ account, id, label }): Promise<CheckpointCheck[]> => {
    const last = (await repository.reconcile(account, id, today, today, today)).checkpoints.at(-1);
    if (last?.difference == null) return [];
    return [{ key: accountKey(account, id), label, href: saldoHref(accountKey(account, id)), date: last.day, amount: last.amount, difference: last.difference }];
  }));
  return checks.flat();
}

function todos(input: {
  today: Day;
  toSave: number;
  leftoverAccount: { id: number; name: string } | null;
  savingsAccounts: { id: number; name: string }[];
  buffer: PotsSummaryDto["buffer"];
  incomeTransfers: IncomeTransferShortage[];
  debts: DebtDto[];
  toDivide: number;
  checks: CheckpointCheck[];
}): Todo[] {
  const list: Todo[] = [];

  const { buffer } = input;
  if (buffer.toTransfer >= 1) {
    list.push({
      key: "to-buffer",
      text: `${moneyEuros(buffer.toTransfer)} overboeken naar de bufferrekening`,
      action: "Overboeken",
      body: (
        <div className="space-y-2">
          <TooltipRows
            rows={[
              { label: "Hoort op de buffer (spaarpotjes)", value: moneyEuros(buffer.pots + buffer.toWithdraw) },
              { label: "Staat er volgens de boekingen", value: moneyEuros(buffer.expected ?? 0) },
              { label: "Over te boeken", value: moneyEuros(buffer.toTransfer), strong: true },
            ]}
          />
          <p className="text-muted-foreground">
            Geplande overboekingen deze termijn zijn er al af. Boek het over in je bank-app; zodra de regel bij de
            bufferoverboeking geboekt is, gaat dit weg.{" "}
            <Link href="/potjes#buffer" className="text-foreground underline">
              Naar de bufferrekening
            </Link>
          </p>
        </div>
      ),
    });
  }

  for (const transfer of input.incomeTransfers) {
    const account = accountLabel[transfer.account].toLowerCase();
    list.push({
      key: `income-transfer-${transfer.name}`,
      text: `${money(transfer.missing)} overboeken naar de ${account} (${transfer.name})`,
      action: "Overboeken",
      body: (
        <div className="space-y-2">
          <TooltipRows
            rows={[
              { label: "Binnengekomen", value: money(transfer.received) },
              { label: `Overgeboekt rond ${date(transfer.day)}`, value: money(transfer.moved) },
              { label: "Over te boeken", value: money(transfer.missing), strong: true },
            ]}
          />
          <p className="text-muted-foreground">Uit je geboekte bankregels. Zodra de rest geboekt is, gaat dit weg.</p>
        </div>
      ),
    });
  }

  if (input.toSave >= 100) {
    const account = input.leftoverAccount;
    list.push({
      key: "leftover",
      text: account ? `${money(input.toSave)} van vorige termijn overboeken naar ${account.name}` : `${money(input.toSave)} over van vorige termijn: kies een spaarrekening`,
      action: account ? "Overboeken" : "Kiezen",
      body: (
        <div className="space-y-2">
          <p className="text-muted-foreground">
            Wat er vorige termijn overbleef op je lopende rekening. Wat deze termijn over is, mag blijven staan.
            {account && " Boek het over in je bank-app; zodra de regel als spaargeld geboekt is, gaat dit weg."}
          </p>
          {!account &&
            (input.savingsAccounts.length > 0 ? (
              <LeftoverAccountSelect accounts={input.savingsAccounts} selected={null} />
            ) : (
              <p>
                Eerst een spaarrekening toevoegen bij{" "}
                <Link href="/spaargeld" className="underline">
                  Spaargeld
                </Link>
                .
              </p>
            ))}
        </div>
      ),
    });
  }

  if (buffer.toWithdraw > 0) {
    list.push({
      key: "buffer",
      text: `${moneyEuros(buffer.toWithdraw)} terugboeken van buffer naar lopend`,
      action: "Terugboeken",
      body: (
        <p className="text-muted-foreground">
          Aankopen uit spaarpotjes, betaald van je lopende rekening. Boek ze in één keer over van de bufferrekening naar
          lopend.{" "}
          <Link href="/potjes#buffer" className="text-foreground underline">
            Naar de bufferrekening
          </Link>
        </p>
      ),
    });
  }

  if (input.debts.length > 0) {
    list.push({
      key: "debts",
      text: `${moneyEuros(sumEuros(input.debts.map((debt) => debt.amount)))} schuldig`,
      action: "Betalen",
      body: (
        <div className="space-y-2">
          <ul>
            {input.debts.map((debt) => (
              <li key={debt.id} className="flex justify-between gap-3">
                <Link href={debtHref(debt.id)} className="min-w-0 truncate hover:underline">
                  {debt.description}
                  <span className="text-muted-foreground">
                    {" "}
                    · {date(parseDay(debt.date))}
                    {debt.creditor && ` · aan ${debt.creditor}`}
                  </span>
                </Link>
                <span>{moneyEuros(debt.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">
            Is al van je vrij te besteden af. Zodra de betaling geboekt is, gaat dit weg.{" "}
            <Link href={DEBTS_PATH} className="text-foreground underline">
              Naar Schuldig
            </Link>
          </p>
        </div>
      ),
    });
  }

  for (const check of input.checks.filter((c) => Math.abs(c.difference) >= 1)) {
    list.push({
      key: `check-${check.key}`,
      text: `Saldo ${check.label.toLowerCase()} wijkt ${money(Math.abs(check.difference))} af`,
      action: "Bekijken",
      body: (
        <div className="space-y-2">
          <TooltipRows
            rows={[
              { label: `Saldo ${date(check.date)}`, value: money(check.amount) },
              { label: "Verwacht uit boekingen", value: money(check.amount - check.difference) },
              { label: "Verschil", value: `${check.difference > 0 ? "+" : "−"} ${money(Math.abs(check.difference))}`, strong: true },
            ]}
          />
          <p className="text-muted-foreground">
            Vaak een boeking die nog ontbreekt.{" "}
            <Link href={check.href} className="text-foreground underline">
              Naar Saldo
            </Link>
          </p>
        </div>
      ),
    });
  }

  if (input.toDivide <= -0.01) {
    list.push({
      key: "to-divide",
      text: `${moneyEuros(-input.toDivide)} per termijn te veel verdeeld`,
      action: "Bijstellen",
      body: (
        <p className="text-muted-foreground">
          Vaste lasten en potjes zijn samen meer dan je inkomsten: verlaag een potje of een vaste last.{" "}
          <Link href="/potjes" className="text-foreground underline">
            Potjes
          </Link>{" "}
          ·{" "}
          <Link href="/posten" className="text-foreground underline">
            Posten
          </Link>
        </p>
      ),
    });
  }
  return list;
}

interface AccountBalance {
  key: string;
  label: string;
  href: string;
  /** Cents, null without a checkpoint. */
  amount: number | null;
  day: Day | null;
  /** Latest checkpoint minus what the bookings said it should be (cents); null without a check. */
  difference?: number | null;
}

/** Cash, only once there is a cash movement or cash spending; dated by the latest of them through `today`. */
async function cashBalance(today: Day): Promise<AccountBalance[]> {
  const cash = await repository.cashSummary(today);
  if (!cash.any) return [];
  const last = cash.entries.filter((entry) => entry.date <= isoDay(today)).at(-1);
  return [
    {
      key: "cash",
      label: "Contant",
      href: saldoHref(CASH_KEY),
      amount: cents(cash.balance),
      day: last ? parseDay(last.date) : null,
    },
  ];
}

/** Latest checkpoint per account with its check, and cash; savings accounts have their own topic. */
async function balances(today: Day, checks: CheckpointCheck[]): Promise<AccountBalance[]> {
  const difference = (key: string) => checks.find((c) => c.key === key)?.difference ?? null;
  const latest = async (account: "current" | "fixed" | "buffer"): Promise<AccountBalance> => {
    const row = (await repository.listBalances({ account, limit: 1 }))[0];
    const key = accountKey(account, null);
    return {
      key: account,
      label: accountLabel[account],
      href: saldoHref(key),
      amount: row ? cents(row.amount) : null,
      day: row ? parseDay(row.date) : null,
      difference: difference(key),
    };
  };
  return [
    await latest("current"),
    await latest("fixed"),
    ...(await hasBufferAccount() ? [await latest("buffer")] : []),
    ...await cashBalance(today),
  ];
}
