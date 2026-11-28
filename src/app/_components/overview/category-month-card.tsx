"use client";

import { MonthChart, MonthDifference } from "@/app/_components/overview/month-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import type { MonthComparison } from "@/lib/finance/insights";
import { money } from "@/lib/format";
import { useState } from "react";

export interface NamedComparison {
  /** Category id as string, "none" for spendings without one. */
  key: string;
  name: string;
  comparison: MonthComparison;
}

/** The month card for one category, picked from a list (biggest this month first). */
export function CategoryMonthCard({ categories }: { categories: NamedComparison[] }) {
  const [key, setKey] = useState(categories[0]?.key);
  if (categories.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Per categorie</CardTitle>
          <CardDescription>Nog geen uitgaven deze of vorige maand.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  const selected = categories.find((c) => c.key === key) ?? categories[0];
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardDescription>Deze maand per categorie</CardDescription>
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
          <MonthDifference comparison={selected.comparison} />
        </CardDescription>
      </CardHeader>
      <CardContent>
        <MonthChart comparison={selected.comparison} />
      </CardContent>
    </Card>
  );
}
