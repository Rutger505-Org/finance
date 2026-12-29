import {
  AmountTimelineCard,
  BackLink,
  Badge,
  BookedLinesCard,
  FactList,
  UpcomingCard,
  type Fact,
} from "@/app/_components/detail/detail-parts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { amountsHint } from "@/lib/amount-timeline";
import { parseAmounts } from "@/lib/finance/amounts";
import { perTerm } from "@/lib/finance/budget";
import { isoDay, parseDay } from "@/lib/finance/dates";
import { upcomingOccurrences } from "@/lib/finance/occurrences";
import type { ExpenseDto, IncomeDto } from "@/lib/finance/schemas";
import { dateYear, moneyEuros } from "@/lib/format";
import { today as getToday, repository } from "@/server/finance";
import { expenseItem, incomeItem } from "@/server/finance/budget";
import { itemRow } from "./rows";
import { ItemEdit } from "./item-edit";

const UPCOMING = 6;

const accountText = { fixed: "Incasso van de vaste lastenrekening", current: "Van de lopende rekening, de dag ervoor terug" };

/**
 * Detail page of an income or expense: what it is (cycle, bounds, amount per keer, per month and per termijn), its
 * amount timeline, the next occurrences and the bank lines booked on it.
 */
export async function ItemDetail(props: { kind: "income"; item: IncomeDto } | { kind: "expense"; item: ExpenseDto }) {
  const { kind, item } = props;
  const today = getToday();
  const row = itemRow(item, today);
  const scenarios = await repository.listScenarios();
  const real = scenarios.find((s) => s.real) ?? scenarios[0];
  const budgetItem = props.kind === "income" ? incomeItem(props.item) : expenseItem(props.item);
  const termAmount = perTerm(budgetItem, await repository.periodCycle(), today);
  const lines = await repository.listBookedLines(kind === "income" ? { incomeId: item.id } : { expenseId: item.id });
  const scenarioNames = item.scenarioIds
    ? scenarios.filter((s) => item.scenarioIds!.includes(s.id)).map((s) => s.name).join(", ")
    : null;

  const facts: Fact[] = [
    { label: "Per keer", value: row.amount, hint: amountsHint(item.amounts, today) },
    { label: "Per maand, gemiddeld", value: row.monthly },
    { label: "Per termijn, gemiddeld", value: moneyEuros(termAmount) },
    { label: "Wanneer", value: row.cycle },
    { label: "Volgende keer", value: row.next },
  ];
  if (props.kind === "expense") {
    const { from, until, account } = props.item;
    if (from) facts.push({ label: "Vanaf", value: dateYear(parseDay(from)) });
    if (until) facts.push({ label: "Tot en met", value: dateYear(parseDay(until)) });
    facts.push({ label: "Betaald", value: accountText[account] });
  }
  if (scenarios.length > 1) facts.push({ label: "Situaties", value: scenarioNames ?? "Alle" });

  return (
    <>
      <BackLink
        href={kind === "income" ? "/posten#inkomsten" : "/posten#vaste-lasten"}
        label={kind === "income" ? "Inkomsten" : "Vaste lasten"}
      />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0 sm:flex-nowrap">
          <div className="space-y-1">
            <CardTitle className="text-xl">
              {item.name}
              {!item.active && <Badge tone="amber">inactief</Badge>}
              {"main" in item && item.main && <Badge tone="emerald">hoofdinkomen</Badge>}
              {scenarioNames && scenarios.length > 1 && <Badge>alleen {scenarioNames}</Badge>}
            </CardTitle>
            <CardDescription>{kind === "income" ? "Inkomen" : "Vaste last"}</CardDescription>
            {item.note && <p className="text-sm">{item.note}</p>}
          </div>
          <div className="text-right">
            <p className="text-3xl font-semibold tabular-nums">{row.amount}</p>
            <p className="text-muted-foreground text-sm">per keer</p>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FactList facts={facts} />
          <ItemEdit kind={kind} item={item} scenarios={scenarios} selected={real} today={isoDay(today)} />
        </CardContent>
      </Card>
      <div className="grid gap-6 md:grid-cols-2">
        <AmountTimelineCard amounts={parseAmounts(item.amounts)} today={today} format={moneyEuros} />
        <UpcomingCard occurrences={upcomingOccurrences(budgetItem, today, UPCOMING)} today={today} format={moneyEuros} />
      </div>
      <BookedLinesCard lines={lines} />
    </>
  );
}

/** The id in a detail route, or null when it isn't a positive integer. */
export const routeId = (id: string): number | null => (/^\d+$/.test(id) ? Number(id) : null);
