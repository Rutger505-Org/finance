"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useState, type ReactNode } from "react";

/** Header row with a "Toevoegen"/"Sluiten" toggle; like the Posten sections, the form only takes space once opened. */
export function AddToggleHeader({ title, open, onToggle }: { title: string; open: boolean; onToggle: () => void }) {
  return (
    <div className="flex flex-row items-center justify-between gap-4">
      <CardTitle>{title}</CardTitle>
      <Button size="sm" variant={open ? "outline" : "default"} onClick={onToggle} aria-expanded={open}>
        {open ? "Sluiten" : "Toevoegen"}
      </Button>
    </div>
  );
}

/** Card whose add form (`children`) stays collapsed until "Toevoegen" is clicked. */
export function AddCard({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader className="space-y-3">
        <AddToggleHeader title={title} open={open} onToggle={() => setOpen(!open)} />
        {open && description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      {open && <CardContent>{children}</CardContent>}
    </Card>
  );
}
