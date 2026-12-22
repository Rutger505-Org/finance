"use client";

import { Button } from "@/components/ui/button";
import type { ScenarioDto } from "@/lib/finance/schemas";
import { useState } from "react";
import { ItemForm, type Item, type ItemKind } from "./item-form";

/** "Bewerken" on an income's or expense's detail page: the same form as on Posten. */
export function ItemEdit({
  kind,
  item,
  scenarios,
  selected,
  today,
}: {
  kind: ItemKind;
  item: Item;
  scenarios: ScenarioDto[];
  selected: ScenarioDto;
  today: string;
}) {
  const [editing, setEditing] = useState(false);
  if (!editing)
    return (
      <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
        Bewerken
      </Button>
    );
  return (
    <div className="w-full">
      <ItemForm kind={kind} item={item} scenarios={scenarios} newIn={selected} today={today} onDone={() => setEditing(false)} />
    </div>
  );
}
