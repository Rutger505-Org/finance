"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useState, type ReactNode } from "react";

function ToggleButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Button size="sm" variant={open ? "outline" : "default"} onClick={onToggle} aria-expanded={open}>
      {open ? "Sluiten" : "Toevoegen"}
    </Button>
  );
}

/** List card with a "Toevoegen" button in its header, like Posten: the add `form` only takes space once opened. */
export function ListCard({
  title,
  description,
  help,
  form,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** Shown above the form while it's open. */
  help?: ReactNode;
  form: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        <ToggleButton open={open} onToggle={() => setOpen(!open)} />
      </CardHeader>
      <CardContent className="space-y-4">
        {open && (
          <div className="space-y-3 border-b pb-4">
            {help && <p className="text-muted-foreground text-sm">{help}</p>}
            {form}
          </div>
        )}
        {children}
      </CardContent>
    </Card>
  );
}

/** "Toevoegen" button next to a page's `toolbar` (no list card to put it in); the form opens in a card below. */
export function AddToggle({ toolbar, title, form }: { toolbar: ReactNode; title: string; form: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        {toolbar}
        <ToggleButton open={open} onToggle={() => setOpen(!open)} />
      </div>
      {open && (
        <Card>
          <CardHeader>
            <CardTitle>{title}</CardTitle>
          </CardHeader>
          <CardContent>{form}</CardContent>
        </Card>
      )}
    </>
  );
}
