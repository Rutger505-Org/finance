"use client";

import { PeriodChart, PeriodDifference } from "@/app/_components/overview/period-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import type { PeriodComparison } from "@/lib/finance/insights";
import { money } from "@/lib/format";
import { useState } from "react";

export interface NamedComparison {
  /** Category id as string, "none" for spendings without one. */
  key: string;
  name: string;
  comparison: PeriodComparison;
}

/** The termijn card for one category, picked from a list (biggest this termijn first). */
export function CategoryPeriodCard({ categories }: { categories: NamedComparison[] }) {
  const [key, setKey] = useState(categories[0]?.key);
  if (categories.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Per categorie</CardTitle>
          <CardDescription>Nog geen uitgaven deze of vorige termijn.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  const selected = categories.find((c) => c.key === key) ?? categories[0];
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardDescription>Deze termijn per categorie</CardDescription>
          <Select
            aria-label="Categorie"
            className="w-auto max-w-[60%]"
            value={selected.key}
            onChange={(e) => setKey(e.target.value)}
          >
            {categories.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
        <CardTitle className="text-2xl tabular-nums">{money(selected.comparison.total)}</CardTitle>
        <CardDescription>
          <PeriodDifference comparison={selected.comparison} />
        </CardDescription>
      </CardHeader>
      <CardContent>
        <PeriodChart comparison={selected.comparison} />
      </CardContent>
    </Card>
  );
}
