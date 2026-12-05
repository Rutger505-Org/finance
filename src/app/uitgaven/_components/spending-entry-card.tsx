"use client";

import { patchSettings, type ActionResult } from "@/app/actions";
import { AddToggleHeader } from "@/components/add-card";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isoDay, type Day } from "@/lib/finance/dates";
import type { SpendingEntryMode } from "@/lib/finance/schemas";
import { date } from "@/lib/format";
import { useId, useState, useTransition, type FormEvent, type ReactNode } from "react";

/** "Toevoegen" on Uitgaven: open the bank's statement download page, or enter a spending by hand (`children`). */
export function SpendingEntryCard({
  mode: savedMode,
  bankExportUrl,
  exportPeriod,
  children,
}: {
  mode: SpendingEntryMode;
  bankExportUrl: string | null;
  /** Dates to pick on the bank's page; null when nothing is booked yet. */
  exportPeriod: { from: Day; to: Day } | null;
  children: ReactNode;
}) {
  // Optimistic: the tab switches right away, goes back if saving fails.
  const [mode, setMode] = useState(savedMode);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [, startTransition] = useTransition();

  function change(value: string) {
    if ((value !== "download" && value !== "manual") || value === mode) return;
    const previous = mode;
    setMode(value);
    setResult(null);
    startTransition(async () => {
      const saved = await patchSettings({ spendingEntryMode: value });
      if (!saved.ok) {
        setMode(previous);
        setResult(saved);
      }
    });
  }

  return (
    <Card>
      <Tabs value={mode} onValueChange={change} className="gap-0">
        <CardHeader className="space-y-3">
          <AddToggleHeader title="Nieuwe uitgave" open={open} onToggle={() => setOpen(!open)} />
          {open && (
            <TabsList>
              <TabsTrigger value="download">Afschriften downloaden</TabsTrigger>
              <TabsTrigger value="manual">Handmatig invoeren</TabsTrigger>
            </TabsList>
          )}
          <ResultMessage result={result} />
        </CardHeader>
        {open && (
          <CardContent>
            <TabsContent value="download">
              <div className="space-y-3">
                <BankExportLink url={bankExportUrl} />
                {exportPeriod && <ExportPeriod {...exportPeriod} />}
              </div>
            </TabsContent>
            <TabsContent value="manual">{children}</TabsContent>
          </CardContent>
        )}
      </Tabs>
    </Card>
  );
}

function BankExportLink({ url }: { url: string | null }) {
  const [editing, setEditing] = useState(false);

  if (url && !editing) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild>
          <a href={url} target="_blank" rel="noreferrer">
            Open afschriften downloadpagina ↗
          </a>
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
          Link wijzigen
        </Button>
      </div>
    );
  }
  return <BankExportUrlForm url={url} onDone={url ? () => setEditing(false) : undefined} />;
}

/** Dates to fill in on the bank's page: dd-mm-jjjj like its date fields, weekday to check at a glance. */
function ExportPeriod({ from, to }: { from: Day; to: Day }) {
  return (
    <div className="space-y-1 text-sm">
      <p className="tabular-nums">
        Kies van <span className="font-medium">{numeric(from)}</span> ({date(from)}) t/m{" "}
        <span className="font-medium">{numeric(to)}</span> ({date(to)}).
      </p>
      <p className="text-muted-foreground text-xs">
        Van = laatste dag met geboekte regels, die zit er weer in; regels die al geboekt zijn worden overgeslagen.
      </p>
    </div>
  );
}

/** "29-11-2026", as typed in a bank's date field. */
function numeric(day: Day): string {
  const [year, month, dayOfMonth] = isoDay(day).split("-");
  return `${dayOfMonth}-${month}-${year}`;
}

function BankExportUrlForm({ url, onDone }: { url: string | null; onDone?: () => void }) {
  const id = useId();
  const [value, setValue] = useState(url ?? "");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      // Empty clears the link.
      const saved = await patchSettings({ bankExportUrl: value.trim() || null });
      setResult(saved);
      if (saved.ok) onDone?.();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor={`${id}-url`}>Link naar de downloadpagina van je bank</Label>
        <Input
          id={`${id}-url`}
          type="url"
          inputMode="url"
          value={value}
          placeholder="https://bank.example/export"
          onChange={(event) => setValue(event.target.value)}
        />
        {!url && (
          <p className="text-muted-foreground text-xs">
            Nog geen link: plak de pagina waar je bij je bank afschriften downloadt, dan staat hier een knop.
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          Opslaan
        </Button>
        {onDone && (
          <Button type="button" variant="outline" onClick={onDone}>
            Annuleren
          </Button>
        )}
      </div>
      <ResultMessage result={result} />
    </form>
  );
}
