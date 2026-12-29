"use client";

import { saveOuting, type ActionResult } from "@/app/actions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { CategoryDto, OutingDto, PotDto, PotKind } from "@/lib/finance/schemas";
import { potKindLabels } from "@/lib/format";
import { useId, useState } from "react";

/** Fields shared by the forms of a spending and a debt. */

const NEW_OUTING = "new";

/** Select value ("" = none) as an id or null. */
export const idOrNull = (value: string) => (value === "" ? null : Number(value));
export const text = (id: number | null | undefined) => (id == null ? "" : String(id));

export function CategoryField({ categories, value, onChange }: { categories: CategoryDto[]; value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Categorie</Label>
      <Select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Geen</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
    </div>
  );
}

export function PotField({ pots, value, onChange }: { pots: PotDto[]; value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Potje</Label>
      <Select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Geen</option>
        {(Object.entries(potKindLabels) as [PotKind, string][]).map(([kind, label]) => {
          const own = pots.filter((p) => p.kind === kind);
          return (
            own.length > 0 && (
              <optgroup key={kind} label={label}>
                {own.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )
          );
        })}
      </Select>
    </div>
  );
}

/** The chosen outing, or a new one that `resolve` creates on submit. */
export function useOutingChoice(initial: number | null | undefined, initialDate: string) {
  const [value, setValue] = useState(text(initial));
  const [name, setName] = useState("");
  const [date, setDate] = useState(initialDate);

  async function resolve(): Promise<{ ok: true; outingId: number | null } | Extract<ActionResult, { ok: false }>> {
    if (value !== NEW_OUTING) return { ok: true, outingId: idOrNull(value) };
    const created = await saveOuting(null, { name, date: date || null });
    if (!created.ok) return created;
    const outingId = created.id ?? null;
    setValue(text(outingId));
    setName("");
    return { ok: true, outingId };
  }

  return { value, setValue, name, setName, date, setDate, resolve };
}
type OutingChoice = ReturnType<typeof useOutingChoice>;

export function OutingField({ outings, choice }: { outings: OutingDto[]; choice: OutingChoice }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Uitje</Label>
      <Select id={id} value={choice.value} onChange={(event) => choice.setValue(event.target.value)}>
        <option value="">Geen</option>
        <option value={NEW_OUTING}>+ Nieuw uitje…</option>
        {outings.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
            {o.date && ` (${o.date}${o.endDate ? ` t/m ${o.endDate}` : ""})`}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** Name and date of a new outing; nothing while an existing one is chosen. */
export function NewOutingFields({ choice }: { choice: OutingChoice }) {
  const id = useId();
  if (choice.value !== NEW_OUTING) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
      <div className="space-y-1">
        <Label htmlFor={`${id}-name`}>Naam nieuw uitje</Label>
        <Input id={`${id}-name`} value={choice.name} onChange={(event) => choice.setName(event.target.value)} placeholder="Verjaardag" required />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-date`}>Datum uitje</Label>
        <Input id={`${id}-date`} type="date" value={choice.date} onChange={(event) => choice.setDate(event.target.value)} />
      </div>
    </div>
  );
}
