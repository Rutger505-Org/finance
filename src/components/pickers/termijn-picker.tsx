"use client";

import { isoDay } from "@/lib/finance/dates";
import { TERMIJN_PARAM, shiftPeriod, type Period } from "@/lib/finance/period";
import type { Cycle } from "@/lib/finance/schemas";
import { withParams } from "@/lib/url";
import { usePathname, useSearchParams } from "next/navigation";
import { Segmented } from "./segmented";

/**
 * Previous/next termijn (and back to the current one) on the current page via `?termijn=`, keeping other params.
 * Read it on the server with `selectedPeriod(cycle, param(params, TERMIJN_PARAM), today)`. `label` (e.g. from
 * `periodLabel`) shows the termijn between the arrows.
 */
export function TermijnPicker({
  cycle,
  period,
  current,
  label,
}: {
  cycle: Cycle | undefined;
  period: Period;
  current: Period;
  label?: string;
}) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const href = (target: Period) =>
    withParams(pathname, search, { [TERMIJN_PARAM]: target.start === current.start ? null : isoDay(target.start) });
  const isCurrent = period.start === current.start;
  return (
    <Segmented
      label="Termijn"
      items={[
        { key: "prev", label: "‹", ariaLabel: "Vorige termijn", href: href(shiftPeriod(cycle, period, -1)) },
        ...(label ? [{ key: "label", label: <span className="first-letter:uppercase">{label}</span>, href: href(period), active: true }] : []),
        { key: "next", label: "›", ariaLabel: "Volgende termijn", href: href(shiftPeriod(cycle, period, 1)) },
        ...(isCurrent ? [] : [{ key: "current", label: "Deze termijn", href: href(current) }]),
      ]}
    />
  );
}
