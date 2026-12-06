import { balanceLine, checkpointX, niceTicks, type BalanceCheckpoint, type BalancePoint } from "@/lib/chart";
import { CHECKPOINT_COLORS, paletteColor } from "@/lib/colors";
import { matches } from "@/lib/finance/balances";
import { parseDay } from "@/lib/finance/dates";
import { date, dateCompact, money } from "@/lib/format";
import { ChartEmpty } from "./parts";
import { XYChart } from "./xy-chart";

export type { BalanceCheckpoint, BalancePoint } from "@/lib/chart";

const statusColor = (checkpoint: BalanceCheckpoint) =>
  checkpoint.difference === null
    ? CHECKPOINT_COLORS.first
    : matches(checkpoint.difference)
      ? CHECKPOINT_COLORS.match
      : CHECKPOINT_COLORS.off;

/**
 * Step chart of an account's expected balance (cents) at the end of each day, with the checkpoints as dots at their
 * time of day; the line steps through every checkpoint (expected → counted). Hover shows the day.
 */
export function BalanceChart({
  points,
  checkpoints,
  title = "Saldo per dag",
  color = paletteColor(0),
}: {
  /** Every day of the window, in order. */
  points: BalancePoint[];
  checkpoints: BalanceCheckpoint[];
  title?: string;
  color?: string;
}) {
  const line = balanceLine(points, checkpoints);
  if (line.length === 0) return <ChartEmpty>Nog geen checkpoint in deze periode.</ChartEmpty>;

  const dates = new Set(points.map((p) => p.date));
  const inRange = checkpoints.filter((c) => dates.has(c.date));
  const days = points.map((p) => parseDay(p.date));

  return (
    <XYChart
      title={title}
      lines={[{ key: "balance", color, points: line, area: true }]}
      markers={inRange.map((c, i) => ({ key: String(i), x: checkpointX(c), y: c.amount, color: statusColor(c) }))}
      hovers={points.map((point, i) => ({
        x: days[i],
        title: date(days[i]),
        rows: [
          { key: "balance", label: "Verwacht eind van de dag", value: point.balance === null ? "–" : money(point.balance) },
          ...inRange
            .filter((c) => c.date === point.date)
            .map((c, j) => ({
              key: `checkpoint-${j}`,
              label: `Checkpoint${c.time ? ` ${c.time}` : ""}`,
              value: money(c.amount),
              color: statusColor(c),
              shape: "dot" as const,
              tone: c.difference !== null && !matches(c.difference) ? ("warning" as const) : ("muted" as const),
              note:
                c.difference !== null && !matches(c.difference)
                  ? `(${c.difference > 0 ? "+" : "−"}${money(Math.abs(c.difference))})`
                  : undefined,
            })),
        ],
        dots: point.balance === null ? [] : [{ key: "balance", y: point.balance, color }],
      }))}
      xTicks={days.map((day) => ({ x: day, label: dateCompact(day) }))}
      xDomain={[Math.min(days[0], line[0].x), days.at(-1)!]}
      yTicks={niceTicks([...line.map((p) => p.y), ...inRange.map((c) => c.amount)], 4, false)}
      legend={[
        { key: "line", label: "Verwacht saldo", color },
        { key: "match", label: "Checkpoint klopt", color: CHECKPOINT_COLORS.match, shape: "dot" },
        { key: "off", label: "Checkpoint wijkt af", color: CHECKPOINT_COLORS.off, shape: "dot" },
      ]}
    />
  );
}
