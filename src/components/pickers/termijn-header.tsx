import type { Day } from "@/lib/finance/dates";
import type { Period } from "@/lib/finance/period";
import type { Cycle } from "@/lib/finance/schemas";
import { periodLabel } from "@/lib/format";
import { TermijnPicker } from "./termijn-picker";

/** Top of a termijn page: the chosen termijn as heading with the TermijnPicker (`?termijn=`) next to it. */
export function TermijnHeader({
  cycle,
  period,
  current,
  today,
}: {
  cycle: Cycle | undefined;
  period: Period;
  current: Period;
  today: Day;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <h2 className="text-xl font-semibold first-letter:uppercase">{periodLabel(period, today)}</h2>
      <TermijnPicker cycle={cycle} period={period} current={current} />
    </div>
  );
}
