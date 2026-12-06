import { cn } from "@/lib/utils";
import Link from "next/link";
import type { ReactNode } from "react";

export interface SegmentItem {
  key: string;
  label: ReactNode;
  href: string;
  active?: boolean;
  /** Accessible name when the label is a symbol (‹ ›). */
  ariaLabel?: string;
}

/** The one look of every segmented selector: a muted pill with links, the active one raised. Keeps the scroll position. */
export function Segmented({ label, items, className }: { label: string; items: SegmentItem[]; className?: string }) {
  return (
    <nav aria-label={label} className={cn("bg-muted inline-flex flex-wrap items-center rounded-lg p-1 text-sm", className)}>
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          scroll={false}
          aria-label={item.ariaLabel}
          aria-current={item.active ? "page" : undefined}
          className={cn(
            "text-muted-foreground hover:text-foreground rounded-md px-3 py-1 whitespace-nowrap",
            item.active && "bg-background text-foreground font-medium shadow-sm",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
