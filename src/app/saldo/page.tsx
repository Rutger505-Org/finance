import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  accountLabel,
  matches,
  type Change,
  type ChangeKind,
} from "@/lib/finance/balances";
import { isoDay } from "@/lib/finance/dates";
import { periodAt, shiftPeriod } from "@/lib/finance/period";
import type { BalanceAccount } from "@/lib/finance/schemas";
import { hasBufferAccount, today as getToday, repository } from "@/server/finance";
import { param, type SearchParams } from "@/lib/url";
import { logger } from "@/server/log";
import type { Metadata } from "next";
import { CashSection } from "./_components/cash-section";
import { CheckpointForm } from "./_components/checkpoint-form";
import { CheckpointList } from "./_components/checkpoint-list";
import { SaldoView } from "./_components/saldo-view";
import { ACCOUNT_PARAM, CASH_KEY, accountKey, type AccountView, type ChangeItem } from "./_components/types";

const log = logger("saldo");

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Saldo" };

const kindLabels: Record<
  BalanceAccount,
  Partial<Record<ChangeKind, string>>
> = {
  current: {
    income: "Inkomsten",
    transfer: "Naar vaste lastenrekening",
    refund: "Terug van vaste lastenrekening",
    expense: "Vaste lasten",
    spending: "Uitgaven",
    oneOffIncome: "Losse inkomsten",
    fromSavings: "Van spaarrekening",
    toSavings: "Naar spaarrekening",
    toBuffer: "Naar bufferrekening",
    fromBuffer: "Van bufferrekening",
    toCash: "Naar contant",
    fromCash: "Van contant",
    toPot: "Bijgestort in potjes",
    unplannedTransfer: "Vaste lastenrekening, buiten het plan",
  },
  fixed: {
    transfer: "Van lopende rekening",
    charge: "Incasso's",
    refund: "Terug naar lopende rekening",
    unplannedTransfer: "Lopende rekening, buiten het plan",
  },
  buffer: {
    fromCurrent: "Van lopende rekening",
    toCurrent: "Naar lopende rekening",
    potTopUp: "Bijstortingen potjes",
  },
  savings: {
    toCurrent: "Naar lopende rekening",
    fromCurrent: "Van lopende rekening",
    withdrawal: "Geplande uitgaven",
  },
};

function changeItem(account: BalanceAccount, change: Change): ChangeItem {
  return {
    date: isoDay(change.day),
    time: change.time,
    name: change.name,
    amount: change.amount,
    label: kindLabels[account][change.kind] ?? change.kind,
    planned: change.planned ?? false,
    plan: change.plan
      ? {
          date: isoDay(change.plan.day),
          amount: change.plan.amount,
          real: change.plan.real,
        }
      : null,
  };
}

function groupSince(
  account: BalanceAccount,
  changes: Change[],
): AccountView["since"] {
  const groups = new Map<ChangeKind, AccountView["since"][number]>();
  for (const change of changes) {
    const item = changeItem(account, change);
    const group = groups.get(change.kind) ?? {
      kind: change.kind,
      label: item.label,
      total: 0,
      items: [],
    };
    group.total += change.amount;
    group.items.push(item);
    groups.set(change.kind, group);
  }
  return [...groups.values()];
}

export default async function SaldoPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const requested = param(await searchParams, ACCOUNT_PARAM);
  const today = getToday();
  // The last two termijnen: from the start of the previous one.
  const cycle = await repository.periodCycle();
  const from = shiftPeriod(cycle, periodAt(cycle, today), -1).start;
  const accounts: {
    key: string;
    label: string;
    account: BalanceAccount;
    savingsAccountId: number | null;
  }[] = [
    {
      key: accountKey("current", null),
      label: accountLabel.current,
      account: "current",
      savingsAccountId: null,
    },
    {
      key: accountKey("fixed", null),
      label: accountLabel.fixed,
      account: "fixed",
      savingsAccountId: null,
    },
    // Only once there is a buffer account to speak of: pots, its IBAN or a checkpoint.
    ...(await hasBufferAccount()
      ? [
          {
            key: accountKey("buffer", null),
            label: accountLabel.buffer,
            account: "buffer" as const,
            savingsAccountId: null,
          },
        ]
      : []),
    ...(await repository.listSavingsAccounts()).map((savings) => ({
      key: accountKey("savings", savings.id),
      label: savings.name,
      account: "savings" as const,
      savingsAccountId: savings.id,
    })),
  ];
  const views: AccountView[] = await Promise.all(accounts.map(async (account) => {
    const result = await repository.reconcile(
      account.account,
      account.savingsAccountId,
      from,
      today,
      today,
    );
    return {
      ...account,
      expected: result.expected,
      points: result.days.map((day) => ({
        date: isoDay(day.day),
        balance: day.balance,
      })),
      checkpoints: result.checkpoints
        .map((checkpoint) => ({
          id: checkpoint.id,
          date: isoDay(checkpoint.day),
          time: checkpoint.time,
          amount: checkpoint.amount,
          expected: checkpoint.expected,
          difference: checkpoint.difference,
          // Only where it's off: that's where you look for what's missing.
          changes:
            checkpoint.difference === null || checkpoint.difference === 0
              ? []
              : checkpoint.changes.map((change) =>
                  changeItem(account.account, change),
                ),
        }))
        .reverse(),
      since: groupSince(account.account, result.since),
    };
  }));
  const cashSelected = requested === CASH_KEY;
  const selected = views.find((view) => view.key === requested) ?? views[0];
  if (requested !== undefined && !cashSelected && selected.key !== requested) log.warn("unknown account param", { requested });
  const cash = await repository.cashSummary(today);
  const skipped = await repository.countSkippedLines();
  const off = views.filter((view) => {
    const last = view.checkpoints[0];
    return last?.difference != null && !matches(last.difference);
  });

  return (
    <>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Saldo</h1>
        <p className="text-muted-foreground text-sm">
          Wat er als het goed is op je rekeningen staat: het laatste checkpoint
          plus wat sindsdien gepland en geboekt is, en je contant geld. Klopt een nieuw checkpoint
          niet met het verwachte saldo, dan mist er iets of staat iets verkeerd.
        </p>
      </div>
      {off.length > 0 && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
          Laatste checkpoint wijkt af bij{" "}
          {off.map((view) => view.label).join(", ")}.
        </div>
      )}
      {skipped > 0 && (
        <p className="text-muted-foreground text-sm">
          {skipped} overgeslagen {skipped === 1 ? "bankregel" : "bankregels"}{" "}
          uit oudere boekingen: {skipped === 1 ? "telt" : "tellen"} niet mee.
          Boek ze opnieuw als uitgave, inkomst, spaaroverboeking of vaste post.
        </p>
      )}
      <SaldoView views={views} selected={cashSelected ? CASH_KEY : selected.key} cashBalance={cash.balance} />
      {cashSelected ? (
        <CashSection entries={cash.entries} today={isoDay(today)} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Checkpoint</CardTitle>
            <CardDescription>
              Vul het echte saldo in zoals je bank het toont. Met een tijd tellen
              uitgaven later die dag erna; zonder tijd geldt het einde van de dag.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CheckpointForm
              accounts={views.map((view) => ({
                key: view.key,
                label: view.label,
                account: view.account,
                savingsAccountId: view.savingsAccountId,
                expected: Object.fromEntries(
                  view.points.map((point) => [point.date, point.balance]),
                ),
              }))}
              key={selected.key}
              initialKey={selected.key}
              today={isoDay(today)}
            />
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Checkpoints</CardTitle>
          <CardDescription>
            Verwacht: het checkpoint ervoor plus alles wat er tussendoor gepland
            en geboekt is. Verschil = echt min verwacht.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CheckpointList
            rows={views
              .flatMap((view) =>
                view.checkpoints.map((checkpoint) => ({
                  ...checkpoint,
                  label: view.label,
                })),
              )
              .sort(
                (a, b) =>
                  b.date.localeCompare(a.date) ||
                  (b.time ?? "24").localeCompare(a.time ?? "24"),
              )}
          />
        </CardContent>
      </Card>
    </>
  );
}
