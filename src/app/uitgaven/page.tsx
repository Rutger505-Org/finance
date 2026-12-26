import { TermijnHeader } from "@/components/pickers";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip } from "@/components/ui/tooltip";
import { potColors } from "@/lib/colors";
import { isoDay } from "@/lib/finance/dates";
import { outingKindTotals, outingTermijnen } from "@/lib/finance/outing-overview";
import { periodHref, periodRange, selectedPeriod, TERMIJN_PARAM } from "@/lib/finance/period";
import { withoutPot } from "@/lib/finance/pots";
import { termijnSpendings } from "@/lib/finance/spending-overview";
import { money } from "@/lib/format";
import {
  filterSpendings,
  hasSpendingFilter,
  NONE,
  parseSpendingFilter,
  spendingFilterParams,
  type SpendingListFilter,
} from "@/lib/spending-filter";
import { cn } from "@/lib/utils";
import { EDIT_PARAM, param, withParams, type SearchParams } from "@/lib/url";
import { today as getToday, repository } from "@/server/finance";
import { logger } from "@/server/log";
import type { Metadata } from "next";
import Link from "next/link";
import { OutingKindsCard } from "./_components/outing-kinds-card";
import { SpendingList } from "./_components/spending-list";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Uitgaven" };

const log = logger("uitgaven");

const WITHOUT_POT_COLOR = "#fbbf24";

interface PotTotal {
  key: string;
  /** Filter value: a pot id or NONE. */
  value: string;
  name: string;
  color: string;
  amount: number;
  count: number;
  tip: string;
}

/**
 * Uitgaven: following the list. Per pot what went out this termijn (click = filter), then the list itself filtered on
 * pot (chips) and category (`?categorie=`, from elsewhere), then the outings per kind. Pot first: every spending has
 * one, so that's how the plan is followed.
 */
export default async function SpendingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const todayDay = getToday();
  const today = isoDay(todayDay);
  const cycle = repository.periodCycle();
  const { period, current } = selectedPeriod(cycle, param(params, TERMIJN_PARAM), todayDay);
  const range = periodRange(period);
  const lookups = {
    categories: repository.listCategories(),
    outings: repository.listOutings(),
    counterparties: repository.listCounterparties(),
    pots: repository.listPots(),
  };
  const allSpendings = repository.listSpendings();
  const { spendings, lines, overview } = termijnSpendings(allSpendings, lookups, range);
  const editId = Number(param(params, EDIT_PARAM)) || undefined;
  const filter = parseSpendingFilter((name) => param(params, name));
  const termijnParam = period.start === current.start ? null : isoDay(period.start);
  const listHref = (next: SpendingListFilter) =>
    `${withParams("/uitgaven", "", { [TERMIJN_PARAM]: termijnParam, ...spendingFilterParams(next) })}#lijst`;
  const colors = potColors(lookups.pots);
  const { potsFrom = null } = repository.getSettings();
  const missing = new Set(withoutPot(spendings, potsFrom).map((s) => s.id));

  const summary = repository.potsSummary(todayDay, period.start).pots;
  const totals: PotTotal[] = lookups.pots
    .map((pot) => {
      const own = lines.filter((line) => line.potId === pot.id);
      const term = summary.find((p) => p.id === pot.id)?.selected;
      const planned = term ? term.contributed + term.toppedUp : 0;
      return {
        key: `pot-${pot.id}`,
        value: String(pot.id),
        name: pot.name,
        color: colors.get(pot.id)!,
        amount: own.reduce((total, line) => total + line.amount, 0),
        count: own.length,
        tip: pot.kind === "running" ? `Gepland ${money(Math.round(planned * 100))}, over ${money(Math.round((term?.balance ?? 0) * 100))}` : `Saldo ${money(Math.round((summary.find((p) => p.id === pot.id)?.balance ?? 0) * 100))}`,
      };
    })
    .filter((total) => total.count > 0 || lookups.pots.find((pot) => String(pot.id) === total.value)?.active);
  const withoutLines = lines.filter((line) => line.potId === null);
  const withoutTotal: PotTotal = {
    key: "none",
    value: NONE,
    name: "Zonder potje",
    color: WITHOUT_POT_COLOR,
    amount: withoutLines.reduce((total, line) => total + line.amount, 0),
    count: withoutLines.length,
    tip: missing.size > 0 ? `${missing.size} horen een potje te hebben: klik en kies er per uitgave een` : "Van vóór de potjes",
  };
  const rows = [...totals, withoutTotal].filter((row) => row.count > 0 || row.value !== NONE).sort((a, b) => b.amount - a.amount);
  const max = Math.max(1, ...rows.map((row) => row.amount));
  const selectedPot = filter.potId === undefined ? undefined : filter.potId === null ? NONE : String(filter.potId);
  const [outingsNow, outingsBefore] = outingTermijnen(allSpendings, lookups, cycle, period, 2);
  log.debug("uitgaven", { termijn: range.from, pot: selectedPot ?? "alle", lines: lines.length });

  const chip = (label: string, value: string | undefined, warn = false) => {
    const active = selectedPot === value;
    return (
      <Link
        key={value ?? "all"}
        href={listHref({ ...filter, potId: value === undefined ? undefined : value === NONE ? null : Number(value) })}
        aria-current={active ? "true" : undefined}
        className={cn(
          "inline-flex h-8 items-center rounded-full border px-3 text-xs transition-colors",
          active ? "bg-foreground text-background border-foreground" : "hover:border-neutral-500",
          !active && warn && "text-amber-400",
        )}
      >
        {label}
      </Link>
    );
  };

  return (
    <>
      <TermijnHeader cycle={cycle} period={period} current={current} today={todayDay} />
      <p className="text-muted-foreground -mt-3 text-sm tabular-nums">
        {money(overview.total)} in {lines.length} {lines.length === 1 ? "uitgave" : "uitgaven"}
      </p>

      <Card>
        <CardHeader className="flex flex-row items-baseline justify-between space-y-0">
          <CardTitle className="text-base">Per potje</CardTitle>
          <span className="text-muted-foreground text-xs">klik = lijst filteren</span>
        </CardHeader>
        <CardContent className="space-y-0.5 text-sm tabular-nums">
          {rows.map((row) => {
            const active = selectedPot === row.value;
            const faded = selectedPot !== undefined && !active;
            return (
              <Tooltip key={row.key} content={<><span className="font-medium">{row.name}</span> <span className="text-muted-foreground">· {row.tip}</span></>} align="end" className="block">
                <Link
                  href={listHref({ ...filter, potId: active ? undefined : row.value === NONE ? null : Number(row.value) })}
                  className={cn("hover:bg-muted/50 -mx-2 grid grid-cols-[9rem_minmax(0,1fr)_6rem] items-center gap-3 rounded-md px-2 py-1.5 transition-colors", active && "bg-muted/60")}
                >
                  <span className={cn("flex min-w-0 items-center gap-2", row.value === NONE ? "text-amber-400" : row.amount === 0 && "text-muted-foreground")}>
                    <span className="size-2 shrink-0 rounded-sm" style={{ background: row.color }} />
                    <span className="truncate">{row.name}</span>
                  </span>
                  <span className="bg-muted h-2 overflow-hidden rounded-full">
                    <span className="block h-full transition-opacity" style={{ width: `${Math.max(0, (row.amount / max) * 100)}%`, background: row.color, opacity: faded ? 0.35 : 1 }} />
                  </span>
                  <span className="text-right">{money(row.amount)}</span>
                </Link>
              </Tooltip>
            );
          })}
        </CardContent>
      </Card>

      <SpendingList
        spendings={filterSpendings(spendings, filter)}
        lookups={lookups}
        today={today}
        editId={editId}
        title={selectedPot === undefined ? "Uitgaven" : `Uitgaven: ${rows.find((r) => r.value === selectedPot)?.name ?? "potje"}`}
        clearHref={hasSpendingFilter(filter) ? listHref({}) : undefined}
        potColors={Object.fromEntries(colors)}
        missingPot={[...missing]}
        toolbar={
          <div role="group" aria-label="Filter op potje" className="flex flex-wrap gap-1.5">
            {chip("Alle", undefined)}
            {totals.map((total) => chip(total.name, total.value))}
            {withoutTotal.count > 0 && chip(`Zonder potje · ${withoutTotal.count}`, NONE, missing.size > 0)}
          </div>
        }
      />

      <OutingKindsCard totals={outingKindTotals(outingsNow, outingsBefore)} href={periodHref("/uitgaven/uitjes", period, current)} />
    </>
  );
}

