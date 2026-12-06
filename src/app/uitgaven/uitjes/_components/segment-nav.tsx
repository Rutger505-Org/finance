import { cn } from "@/lib/utils";
import Link from "next/link";

export interface Segment {
  href: string;
  label: string;
  active: boolean;
}

/** Pill-style toggle of links, e.g. Agenda/Lijst/Overzicht. */
export function SegmentNav({ label, segments }: { label: string; segments: Segment[] }) {
  return (
    <nav aria-label={label} className="bg-muted inline-flex flex-wrap rounded-lg p-1 text-sm">
      {segments.map((segment) => (
        <Link
          key={segment.label}
          href={segment.href}
          aria-current={segment.active ? "page" : undefined}
          className={cn(
            "text-muted-foreground hover:text-foreground rounded-md px-3 py-1",
            segment.active && "bg-background text-foreground font-medium shadow-sm",
          )}
        >
          {segment.label}
        </Link>
      ))}
    </nav>
  );
}

const views = [
  { view: "agenda", href: "/uitgaven/uitjes", label: "Agenda" },
  { view: "lijst", href: "/uitgaven/uitjes?weergave=lijst", label: "Lijst" },
  { view: "overzicht", href: "/uitgaven/uitjes/overzicht", label: "Overzicht" },
] as const;

export type OutingView = (typeof views)[number]["view"];

/** Agenda / Lijst / Overzicht of the outings. */
export function OutingViewNav({ active }: { active: OutingView }) {
  return (
    <SegmentNav
      label="Weergave"
      segments={views.map(({ view, href, label }) => ({
        href,
        label,
        active: view === active,
      }))}
    />
  );
}
