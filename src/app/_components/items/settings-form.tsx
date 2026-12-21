"use client";

import { saveSettings, type ActionResult } from "@/app/actions";
import { AmountTimeline } from "@/components/amount-timeline";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { amountRows, emptyAmountRows, parseAmountRows, type AmountRow } from "@/lib/amount-timeline";
import { linkedIncome, transferAccount, type Settings, type TransferAccount } from "@/lib/finance/schemas";
import { useId, useState, useTransition } from "react";
import { CycleFields, cycleState, cycleValue, type CycleState } from "./cycle-fields";

interface TransferState {
  key: number;
  name: string;
  cycle: CycleState;
  mode: "auto" | "fixed" | "income";
  amounts: AmountRow[];
  income: string;
  account: TransferAccount;
}

let nextKey = 0;

function transferState(transfer?: Settings["transfers"][number]): TransferState {
  const amount = transfer?.amount ?? "auto";
  const income = linkedIncome(amount);
  const fixed = typeof amount === "number" ? [{ from: null, amount }] : Array.isArray(amount) ? amount : null;
  return {
    key: nextKey++,
    name: transfer?.name ?? "",
    cycle: cycleState(transfer?.cycle),
    mode: fixed ? "fixed" : income !== null ? "income" : "auto",
    amounts: fixed ? amountRows(fixed) : emptyAmountRows(),
    income: income === null ? "" : String(income),
    account: transfer ? transferAccount(transfer) : "fixed",
  };
}

export function SettingsForm({
  settings,
  incomes,
  amounts,
  today,
}: {
  settings: Settings;
  incomes: { id: number; name: string; active: boolean }[];
  /** Current amount per saved transfer, same order as `settings.transfers`. */
  amounts: string[];
  /** ISO date. */
  today: string;
}) {
  const formId = useId();
  const [transfers, setTransfers] = useState(() => settings.transfers.map((t) => transferState(t)));
  const [bufferIban, setBufferIban] = useState(settings.bufferIban ?? "");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const savedKeys = transfers.slice(0, settings.transfers.length).map((t) => t.key);

  const update = (key: number, patch: Partial<TransferState>) =>
    setTransfers((list) => list.map((t) => (t.key === key ? { ...t, ...patch } : t)));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const value: { name: string; cycle: unknown; amount: unknown; account?: TransferAccount }[] = [];
    for (const [index, t] of transfers.entries()) {
      let amount: unknown = "auto";
      if (t.mode === "fixed") {
        const parsed = parseAmountRows(t.amounts);
        if (!parsed.ok) {
          setResult({ ok: false, error: `Overboeking ${index + 1}: ${parsed.error}` });
          return;
        }
        amount = parsed.amounts.length === 1 ? parsed.amounts[0].amount : parsed.amounts;
      } else if (t.mode === "income") {
        if (!t.income) {
          setResult({ ok: false, error: `Overboeking ${index + 1}: kies een inkomen` });
          return;
        }
        amount = { income: Number(t.income) };
      }
      // Omitted = fixed, like settings saved before there was a buffer account.
      value.push({ name: t.name, cycle: cycleValue(t.cycle), amount, ...(t.account === "buffer" && { account: t.account }) });
    }
    startTransition(async () => {
      setResult(await saveSettings({ transfers: value, bufferIban: bufferIban.trim() || null }));
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {transfers.map((t, index) => {
        // Not the key: the module counter differs between server and browser.
        const id = `${formId}-transfer-${index}`;
        const savedIndex = savedKeys.indexOf(t.key);
        return (
          <fieldset key={t.key} className="space-y-3 rounded-md border p-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-48 flex-1 space-y-1">
                <Label htmlFor={`${id}-name`}>Naam</Label>
                <Input
                  id={`${id}-name`}
                  value={t.name}
                  placeholder={`Overboeking ${index + 1}`}
                  onChange={(event) => update(t.key, { name: event.target.value })}
                />
              </div>
              {savedIndex >= 0 && amounts[savedIndex] && (
                <p className="h-9 text-sm leading-9 tabular-nums">
                  Nu <strong>{amounts[savedIndex]}</strong> per keer
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={transfers.length === 1}
                onClick={() => setTransfers((list) => list.filter((other) => other.key !== t.key))}
              >
                Verwijderen
              </Button>
            </div>
            <CycleFields value={t.cycle} onChange={(cycle) => update(t.key, { cycle })} idPrefix={id} />
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor={`${id}-account`}>Naar</Label>
                <Select
                  id={`${id}-account`}
                  value={t.account}
                  onChange={(event) => update(t.key, { account: event.target.value as TransferAccount })}
                  className="w-48"
                >
                  <option value="fixed">Vaste lasten</option>
                  <option value="buffer">Buffer (spaarpotjes)</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${id}-mode`}>Bedrag</Label>
                <Select
                  id={`${id}-mode`}
                  value={t.mode}
                  onChange={(event) => update(t.key, { mode: event.target.value as TransferState["mode"] })}
                  className="w-56"
                >
                  <option value="auto">
                    {t.account === "buffer" ? "Automatisch (inleg spaarpotjes)" : "Automatisch (de rest)"}
                  </option>
                  <option value="fixed">Vast bedrag</option>
                  <option value="income">Heel inkomen</option>
                </Select>
              </div>
              {t.mode === "income" && (
                <div className="space-y-1">
                  <Label htmlFor={`${id}-income`}>Inkomen</Label>
                  <Select
                    id={`${id}-income`}
                    value={t.income}
                    onChange={(event) => update(t.key, { income: event.target.value })}
                    className="w-56"
                  >
                    <option value="">Kies…</option>
                    {incomes.map((income) => (
                      <option key={income.id} value={income.id}>
                        {income.name}
                        {income.active ? "" : " (inactief)"}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
            {t.mode === "fixed" && (
              <AmountTimeline
                value={t.amounts}
                onChange={(rows) => update(t.key, { amounts: rows })}
                today={today}
                label="Vast bedrag (€)"
              />
            )}
          </fieldset>
        );
      })}
      <div className="max-w-sm space-y-1">
        <Label htmlFor={`${formId}-buffer-iban`}>IBAN bufferrekening (optioneel)</Label>
        <Input
          id={`${formId}-buffer-iban`}
          value={bufferIban}
          onChange={(event) => setBufferIban(event.target.value)}
          placeholder="NL91 ABNA 0417 1643 00"
          className="font-mono"
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={transfers.length >= 10}
          onClick={() => setTransfers((list) => [...list, transferState()])}
        >
          Overboeking toevoegen
        </Button>
        <Button type="submit" disabled={pending}>
          Opslaan
        </Button>
      </div>
      <ResultMessage result={result} />
    </form>
  );
}
