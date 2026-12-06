import { buttonVariants } from "@/components/ui/button";
import { periodHref, shiftPeriod, type Period } from "@/lib/finance/period";
import type { Cycle } from "@/lib/finance/schemas";
import Link from "next/link";

/** Previous/next termijn; the current one is the bare path. */
export function PeriodNav({
  path,
  cycle,
  period,
  current,
}: {
  path: string;
  cycle: Cycle | undefined;
  period: Period;
  current: Period;
}) {
  const href = (delta: number) => periodHref(path, shiftPeriod(cycle, period, delta), current);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={href(-1)} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Vorige termijn">
        ‹
      </Link>
      <Link href={href(1)} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Volgende termijn">
        ›
      </Link>
      {period.start !== current.start && (
        <Link href={path} className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Deze termijn
        </Link>
      )}
    </div>
  );
}
