"use client";

import { deletePot, type ActionResult } from "@/app/actions";
import { ResultMessage } from "@/components/issues";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { PotDto, ScenarioDto } from "@/lib/finance/schemas";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { PotForm } from "./pot-form";

/** A pot's card on its page: the server-rendered body, swapped for the form while editing; deleting goes back to Potjes. */
export function PotCard({
  pot,
  kindLocked,
  title,
  scenarios,
  today,
  children,
}: {
  pot: PotDto;
  /** Spendings or top-ups are linked: its kind can't change. */
  kindLocked: boolean;
  /** Name plus badges. */
  title: ReactNode;
  scenarios: ScenarioDto[];
  today: string;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function remove() {
    if (
      !confirm(
        `Potje "${pot.name}" verwijderen? De uitgaven blijven, zonder potje.`,
      )
    )
      return;
    startTransition(async () => {
      const deleted = await deletePot(pot.id);
      if (deleted.ok) router.push("/potjes");
      else setResult(deleted);
    });
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <CardTitle>{title}</CardTitle>
        {!editing && (
          <div className="flex shrink-0 gap-1">
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              Bewerken
            </Button>
            <Button size="sm" variant="ghost" onClick={remove} disabled={pending}>
              Verwijderen
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <ResultMessage result={result} />
        {editing ? (
          <PotForm
            pot={pot}
            kindLocked={kindLocked}
            scenarios={scenarios}
            today={today}
            onDone={() => setEditing(false)}
          />
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}

export function NewPot({
  scenarios,
  today,
}: {
  scenarios: ScenarioDto[];
  today: string;
}) {
  const [adding, setAdding] = useState(false);
  if (!adding)
    return (
      <div>
        <Button onClick={() => setAdding(true)}>Potje toevoegen</Button>
      </div>
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Nieuw potje</CardTitle>
      </CardHeader>
      <CardContent>
        <PotForm
          scenarios={scenarios}
          today={today}
          onDone={() => setAdding(false)}
        />
      </CardContent>
    </Card>
  );
}
