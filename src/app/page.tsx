import { AssignPotsForm } from "@/app/_components/overview/assign-pots-form";
import { BalancesCard, type AccountBalance } from "@/app/_components/overview/balances-card";
import { LeftoverAccountSelect } from "@/app/_components/overview/leftover-account-select";
import { LeftoverCard } from "@/app/_components/overview/leftover-card";
import { PlanCard } from "@/app/_components/overview/plan-card";
import { PotsCard, type PotRow } from "@/app/_components/overview/pots-card";
import { StandingOrderDone } from "@/app/_components/overview/standing-order-done";
import { TodoCard, type Todo } from "@/app/_components/overview/todo-card";
import { WeekRoomCard, type WeekRoom } from "@/app/_components/overview/week-room-card";
import { weekOf } from "@/app/potjes/pot-weeks";
import { ACCOUNT_PARAM, CASH_KEY, accountKey } from "@/app/saldo/_components/types";
import { ScenarioPicker, TermijnHeader } from "@/components/pickers";
import { Card, CardDescription, CardHeader } from "@/components/ui/card";
import { hintClass, Tooltip, TooltipRows } from "@/components/ui/tooltip";
import { potColors } from "@/lib/colors";
import { accountLabel } from "@/lib/finance/balances";
import { isoDay, parseDay, type Day } from "@/lib/finance/dates";
import { periodHref, selectedPeriod, TERMIJN_PARAM, type Period } from "@/lib/finance/period";
import { potSchedule, suggestPot, termShare } from "@/lib/finance/pots";
import { savingsBalance } from "@/lib/finance/savings";
import type { PotsSummaryDto, PotSummaryDto, ScenarioDto } from "@/lib/finance/schemas";
import { countingDate, outingDates } from "@/lib/finance/spending";
import { date, money, moneyEuros, periodLabel } from "@/lib/format";
import { potHref, spendingHref } from "@/lib/routes";
import { SCENARIO_PARAM } from "@/lib/scenario";
import { param, type SearchParams } from "@/lib/url";
import { hasBufferAccount, today as getToday, repository } from "@/server/finance";
import { scenarioBudget, scenarioCycle, usesSavings } from "@/server/finance/budget";
import type { IncomeTransferShortage, StandingOrderChange } from "@/server/finance/repository";
import { logger } from "@/server/log";
import { selectedScenario } from "@/server/scenario";
import type { Metadata } from "next";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: { absolute: "Overzicht · Financiën" } };

const log = logger("overview");

const cents = (euros: number) => Math.round(euros * 100);

/**
 * Overzicht, level 1 of Overzicht → Posten/Potjes/Uitgaven/Spaargeld/Saldo → detail. Answers, in order: is there
 * anything to do (Te doen, only when there is), how much can I still spend (running pots this week and termijn; "Over"
 * on the current account, which goes to savings), and do the plan and the accounts add up (pots against the schedule,
 * the plan per termijn, balances). Real numbers only for the real scenario; another scenario shows its plan.
 */
export default async function OverviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const today = getToday();
  const { scenarios, selected } = await selectedScenario(param(params, SCENARIO_PARAM));
  const real = scenarios.find((s) => s.real);
  const cycle = repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(params, TERMIJN_PARAM), today);
  const colors = potColors(repository.listPots());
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

function OtherPlan({ scenario, real, today, potColor }: { scenario: ScenarioDto; real?: ScenarioDto; today: Day; potColor: (id: number) => string }) {
  // Both in the shown scenario's termijnen, so the difference compares like with like.
  const cycle = scenarioCycle(scenario.id);
  const budget = scenarioBudget(scenario, today, cycle);
  const difference = real ? budget.spendable - scenarioBudget(real, today, cycle).spendable : null;
  return <PlanCard budget={budget} potColor={potColor} title={`Plan per termijn · ${scenario.name}`} difference={difference} />;
}

function RealOverview({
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
  const termLabel = isCurrent ? "deze termijn" : periodLabel(period, today);
  const href = (path: string) => periodHref(path, period, current);
  const asOf = Math.max(period.start, Math.min(today, period.end));
  const share = termShare(period, asOf);

  const summary = repository.potsSummary(today, period.start);
  const overview = repository.overview(today);
  const budget = scenarioBudget(selected, today);
  const settings = repository.getSettings();
  const savingsAccounts = repository.listSavingsAccounts().map((a) => ({ id: a.id, name: a.name }));
  const potName = (id: number) => summary.pots.find((p) => p.id === id)?.name ?? `#${id}`;
  const checks = checkpointDifferences(today);

  const running = isCurrent
    ? repository
        .potsSummary(today)
        .pots.filter((pot) => pot.kind === "running" && pot.current.weeks.length > 0)
        .flatMap((pot): WeekRoom[] => {
          const week = weekOf(pot.current.weeks, today);
          if (!week) return [];
          const planned = cents(pot.current.contributed + pot.current.toppedUp);
          return [
            {
              id: pot.id,
              name: pot.name,
              href: potHref(pot.id),
              color: potColor(pot.id),
              week: { budget: week.budget, spent: week.spent, available: week.available },
              weekNumber: pot.current.weeks.indexOf(week) + 1,
              weeks: pot.current.weeks.length,
              planned: pot.current.contributed + pot.current.toppedUp,
              spent: pot.current.spent,
              left: pot.current.balance,
              scheduled: potSchedule(planned, cents(pot.current.spent), current, today).scheduled / 100,
            },
          ];
        })
    : [];
  const firstRunning = running.length > 0 ? repository.potsSummary(today).pots.find((p) => p.id === running[0].id) : undefined;
  const week = firstRunning ? (weekOf(firstRunning.current.weeks, today) ?? null) : null;

  const trends = repository.trends(today, { date: isoDay(period.start) });
  const compared = trends.pots.filter((pot) => pot.trend.term.average !== null);
  const potsSpent = Math.round(compared.reduce((total, pot) => total + cents(pot.trend.term.soFar), 0));
  const earlier = Math.round(compared.reduce((total, pot) => total + cents(pot.trend.term.average!), 0));
  const day = asOf - period.start + 1;

  log.debug("overview", { termStart: isoDay(period.start), isCurrent, runningPots: running.length, checks: checks.length });

  return (
    <>
      {isCurrent && (
        <TodoCard
          todos={todos({
            today,
            leftover: overview.current?.leftover ?? null,
            leftoverAccount: savingsAccounts.find((a) => a.id === settings.leftoverAccountId) ?? null,
            savingsAccounts,
            buffer: repository.potsSummary(today).buffer,
            incomeTransfers: repository.incomeTransferShortages(today),
            standingOrders: repository.standingOrderChanges(today),
            toDivide: budget.toDivide,
            checks,
          })}
        />
      )}
      {isCurrent && (
        <div className="grid gap-6 md:grid-cols-2">
          <WeekRoomCard pots={running} week={week} share={termShare(current, today)} today={today} />
          <LeftoverCard current={overview.current} potName={potName} accounts={savingsAccounts} accountId={settings.leftoverAccountId ?? null} today={today} />
        </div>
      )}
      {summary.pots.length > 0 && (
        <PotsCard
          pots={potRows(summary.pots, period, asOf, share, potColor)}
          label={termLabel}
          summary={
            compared.length > 0 && (
              <Tooltip
                align="end"
                side="bottom"
                className="text-muted-foreground text-sm"
                content={
                  <>
                    <span className="block font-medium">Op dag {day} van eerdere termijnen</span>
                    <TooltipRows
                      rows={[
                        { label: termLabel === "deze termijn" ? "Deze termijn" : termLabel, value: money(potsSpent) },
                        { label: `Gemiddeld, ${Math.max(...compared.map((p) => p.trend.term.earlier.length))} termijnen`, value: money(earlier) },
                      ]}
                    />
                  </>
                }
              >
                <span className={hintClass}>
                  {money(potsSpent)} uitgegeven ·{" "}
                  <span className={potsSpent <= earlier ? "text-green-400" : "text-amber-400"}>
                    {money(Math.abs(potsSpent - earlier))} {potsSpent <= earlier ? "minder" : "meer"}
                  </span>{" "}
                  dan eerdere termijnen op dag {day}
                </span>
              </Tooltip>
            )
          }
          footer={
            <Link href={href("/potjes")} className="text-muted-foreground text-xs underline">
              Alle potjes
            </Link>
          }
        />
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <PlanCard budget={budget} potColor={potColor} />
        <BalancesCard accounts={balances(today, usesSavings(selected, today), checks)} savings={usesSavings(selected, today)} />
      </div>
    </>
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
function checkpointDifferences(today: Day): CheckpointCheck[] {
  const accounts: { account: "current" | "fixed" | "buffer" | "savings"; id: number | null; label: string }[] = [
    { account: "current", id: null, label: accountLabel.current },
    { account: "fixed", id: null, label: accountLabel.fixed },
    ...(hasBufferAccount() ? [{ account: "buffer" as const, id: null, label: accountLabel.buffer }] : []),
    ...repository.listSavingsAccounts().map((a) => ({ account: "savings" as const, id: a.id, label: a.name })),
  ];
  return accounts.flatMap(({ account, id, label }) => {
    const last = repository.reconcile(account, id, today, today, today).checkpoints.at(-1);
    if (last?.difference == null) return [];
    return [{ key: accountKey(account, id), label, href: saldoHref(accountKey(account, id)), date: last.day, amount: last.amount, difference: last.difference }];
  });
}

function todos(input: {
  today: Day;
  leftover: number | null;
  leftoverAccount: { id: number; name: string } | null;
  savingsAccounts: { id: number; name: string }[];
  buffer: PotsSummaryDto["buffer"];
  incomeTransfers: IncomeTransferShortage[];
  standingOrders: StandingOrderChange[];
  toDivide: number;
  checks: CheckpointCheck[];
}): Todo[] {
  const list: Todo[] = [];

  const without = repository.listSpendings({ withoutPot: true });
  if (without.length > 0) {
    const pots = repository.listPots().filter((pot) => pot.active);
    const all = repository.listSpendings();
    const ids = new Set(pots.map((pot) => pot.id));
    list.push({
      key: "without-pot",
      text: `${without.length} ${without.length === 1 ? "uitgave" : "uitgaven"} zonder potje`,
      action: "Toewijzen",
      body: (
        <AssignPotsForm
          pots={pots.map((pot) => ({ id: pot.id, name: pot.name }))}
          rows={without.map((s) => ({
            id: s.id,
            description: s.description,
            date: date(parseDay(s.date)),
            amount: moneyEuros(s.amount),
            suggested: suggestPot(s, all, ids),
          }))}
        />
      ),
    });
  }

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

  for (const order of input.standingOrders) {
    list.push({
      key: `standing-order-${order.name}`,
      text: `Automatische overboeking "${order.name}" op ${money(order.amount)} zetten`,
      action: "Aanpassen",
      body: (
        <div className="space-y-2">
          <TooltipRows
            rows={[
              { label: "Laatst automatisch overgeboekt", value: money(order.known) },
              { label: `Nodig vanaf ${date(order.next)}`, value: money(order.amount), strong: true },
            ]}
          />
          <p className="text-muted-foreground">
            Van lopend naar de {accountLabel[order.account].toLowerCase()}. Pas het bedrag aan in je bank-app.
          </p>
          <StandingOrderDone name={order.name} />
        </div>
      ),
    });
  }

  if (input.leftover !== null && input.leftover >= 100) {
    const account = input.leftoverAccount;
    list.push({
      key: "leftover",
      text: account ? `${money(input.leftover)} overboeken naar ${account.name}` : `${money(input.leftover)} over: kies een spaarrekening`,
      action: account ? "Overboeken" : "Kiezen",
      body: (
        <div className="space-y-2">
          <p className="text-muted-foreground">
            Geld op je lopende rekening zonder bestemming: geen vaste last, niet in een potje. Opbouw: zie Over hieronder.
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

  if (Math.abs(input.toDivide) >= 0.01) {
    list.push({
      key: "to-divide",
      text: input.toDivide > 0 ? `${moneyEuros(input.toDivide)} per termijn heeft nog geen bestemming` : `${moneyEuros(-input.toDivide)} per termijn te veel verdeeld`,
      action: input.toDivide > 0 ? "Verdelen" : "Bijstellen",
      body: (
        <p className="text-muted-foreground">
          Inkomsten − vaste lasten − potjes moet op € 0 uitkomen, zodat elke euro een bestemming heeft.{" "}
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

function potRows(pots: PotSummaryDto[], period: Period, asOf: Day, share: number, potColor: (id: number) => string): PotRow[] {
  const outings = repository.listOutings();
  const dates = outingDates(outings);
  const outingName = new Map(outings.map((o) => [o.id, o.name]));
  const inTerm = repository
    .listSpendings()
    .filter((s) => s.potId !== null)
    .map((s) => ({ ...s, day: parseDay(countingDate(s, dates)) }))
    .filter((s) => s.day >= period.start && s.day <= period.end && parseDay(s.date) <= asOf);
  const day = asOf - period.start + 1;
  const days = period.end - period.start + 1;
  return pots
    .filter((pot) => pot.active || pot.selected.spent !== 0)
    .map((pot) => {
      const term = pot.selected;
      const planned = term.contributed + term.toppedUp;
      let status: PotRow["status"] = null;
      if (pot.kind === "running") {
        const { scheduled, difference } = potSchedule(cents(planned), cents(term.spent), period, asOf);
        const tip = `Schema op dag ${day} van ${days}: ${money(scheduled)} · uitgegeven ${moneyEuros(term.spent)}`;
        status =
          Math.abs(difference) < 100
            ? { text: share >= 1 ? "precies op" : "op schema", tone: "muted", tip }
            : difference > 0
              ? { text: `${money(difference)} onder schema`, tone: "good", tip }
              : { text: `${money(-difference)} boven schema`, tone: "warn", tip };
      } else if (term.spent > planned) {
        status = {
          text: `${moneyEuros(term.spent - planned)} meer dan inleg`,
          tone: "warn",
          tip: `Inleg ${moneyEuros(planned)}, uitgegeven ${moneyEuros(term.spent)}: het saldo zakt deze termijn.`,
        };
      }
      return {
        id: pot.id,
        name: pot.name,
        kind: pot.kind,
        color: potColor(pot.id),
        href: periodHref(potHref(pot.id), period, period),
        planned,
        spent: term.spent,
        left: pot.kind === "running" ? term.balance : pot.balance,
        status,
        spendings: inTerm
          .filter((s) => s.potId === pot.id)
          .sort((a, b) => b.day - a.day)
          .map((s) => ({
            id: s.id,
            href: spendingHref(s.id),
            description: s.description,
            meta: [s.outingId === null ? null : outingName.get(s.outingId), date(s.day)].filter(Boolean).join(" · "),
            amount: s.amount,
          })),
      };
    });
}

/** Cash, only once there is a cash movement or cash spending; dated by the latest of them through `today`. */
function cashBalance(today: Day): AccountBalance[] {
  const cash = repository.cashSummary(today);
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

/** Latest checkpoint per account with its check; savings accounts only when the scenario uses them. */
function balances(today: Day, savings: boolean, checks: CheckpointCheck[]): AccountBalance[] {
  const difference = (key: string) => checks.find((c) => c.key === key)?.difference ?? null;
  const latest = (account: "current" | "fixed" | "buffer"): AccountBalance => {
    const row = repository.listBalances({ account, limit: 1 })[0];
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
    latest("current"),
    latest("fixed"),
    ...(hasBufferAccount() ? [latest("buffer")] : []),
    ...(savings
      ? repository.listSavingsAccounts().map((account): AccountBalance => {
          const amount = savingsBalance(account);
          const dates = [account.balance?.date, ...account.transfers.map((t) => t.date)].filter((d) => d !== undefined);
          return {
            key: `savings-${account.id}`,
            label: account.name,
            href: saldoHref(accountKey("savings", account.id)),
            amount: amount === null ? null : cents(amount),
            day: amount === null ? null : parseDay(dates.sort().at(-1)!),
            difference: difference(accountKey("savings", account.id)),
          };
        })
      : []),
    ...cashBalance(today),
  ];
}
