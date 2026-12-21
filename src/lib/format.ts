import { parseDay, toYMD, type Day } from "@/lib/finance/dates";
import type { Period } from "@/lib/finance/period";
import type { Cycle, PotKind } from "@/lib/finance/schemas";

const euro = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });
export const money = (cents: number): string => euro.format(Math.round(cents) / 100);
const euroRounded = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", minimumFractionDigits: 0, maximumFractionDigits: 0 });
/** Whole euros, for tight spots: 1250 → "€ 13". */
export const moneyRounded = (cents: number): string => euroRounded.format(Math.round(cents / 100));
export const moneyEuros = (euros: number): string => euro.format(euros);

const shortDate = new Intl.DateTimeFormat("nl-NL", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const longDate = new Intl.DateTimeFormat("nl-NL", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const compactDate = new Intl.DateTimeFormat("nl-NL", {
  day: "numeric",
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
});
const toDate = (day: Day) => new Date(day * 86_400_000);
export const date = (day: Day): string => shortDate.format(toDate(day));
/** "16 nov 26": short, with year, for chart axes. */
export const dateCompact = (day: Day): string => compactDate.format(toDate(day));
export const dateLong = (day: Day): string => longDate.format(toDate(day));
const yearDate = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** "1 feb 2027". */
export const dateYear = (day: Day): string => yearDate.format(toDate(day));

/**
 * An outing's name for a chart slice/row; with its date ("16 nov 26") when another one shown has the same name, so
 * same-named outings stay apart. Unknown ids (deleted outing) read "Onbekend uitje #<id>".
 */
export function outingLabel(outing: { id: number; name: string; date: string | null; known: boolean; sharedName: boolean }): string {
  if (!outing.known) return `Onbekend uitje #${outing.id}`;
  if (!outing.sharedName) return outing.name;
  return `${outing.name} · ${outing.date === null ? "zonder datum" : dateCompact(parseDay(outing.date))}`;
}
const compactMonth = new Intl.DateTimeFormat("nl-NL", { month: "short", year: "2-digit", timeZone: "UTC" });
/** "nov 26": the month of a day, for chart axes. */
export const monthCompact = (day: Day): string => compactMonth.format(toDate(day));

const rangeShort = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "UTC" });
const rangeLong = new Intl.DateTimeFormat("nl-NL", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
/** "17–21 okt", "31 okt – 3 nov"; one day: "17 okt". */
export const dateRange = (start: Day, end: Day): string => rangeShort.formatRange(toDate(start), toDate(end));
/** "za 17 – wo 21 okt 2026"; one day: "za 17 okt 2026". */
export const dateRangeLong = (start: Day, end: Day): string => rangeLong.formatRange(toDate(start), toDate(end));

const rangeYear = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** Days from start to end: "14–17 nov", "31 okt – 3 nov"; with the year when a day isn't in `today`'s year. */
export function dayRangeLabel(start: Day, end: Day, today: Day): string {
  const year = toYMD(today).year;
  const format = toYMD(start).year === year && toYMD(end).year === year ? rangeShort : rangeYear;
  return format.formatRange(toDate(start), toDate(end));
}

/**
 * A termijn: "15 nov – 14 dec", with the year when it isn't `today`'s ("15 dec 2026 – 14 jan 2027"); a whole calendar
 * month (no income) as "november 2026".
 */
export function periodLabel({ start, end }: Period, today: Day): string {
  const first = toYMD(start);
  const last = toYMD(end + 1);
  if (first.day === 1 && last.day === 1 && (last.month - first.month + 12) % 12 === 1) {
    return `${monthNames[first.month - 1]} ${first.year}`;
  }
  return dayRangeLabel(start, end, today);
}

/** For a per-termijn chart's description: "de laatste termijn", "de laatste 3 termijnen". */
export const lastTerms = (count: number): string => (count === 1 ? "de laatste termijn" : `de laatste ${count} termijnen`);

export function relativeDate(day: Day, today: Day): string {
  if (day === today) return "vandaag";
  if (day === today + 1) return "morgen";
  return date(day);
}

export const monthNames = [
  "januari", "februari", "maart", "april", "mei", "juni",
  "juli", "augustus", "september", "oktober", "november", "december",
];

/** In UI order: running pots first. */
export const potKindLabels: Record<PotKind, string> = { running: "Lopend", saving: "Sparen" };

export function cycleLabel(cycle: Cycle): string {
  switch (cycle.type) {
    case "monthly":
      return `elke maand op de ${cycle.day}e`;
    case "yearly":
      return `elk jaar op ${cycle.day} ${monthNames[cycle.month - 1]}`;
    case "interval":
      return `elke ${cycle.days} dagen (vanaf ${date(parseDay(cycle.anchor))})`;
  }
}

/** Accepts "19,49", "19.49", "1.234,56" and "-12". */
export function parseAmount(text: string): number | null {
  const trimmed = text.trim().replace(/^€\s*/, "");
  if (trimmed === "") return null;
  const normalized = trimmed.includes(",") ? trimmed.replaceAll(".", "").replace(",", ".") : trimmed;
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  return Number(normalized);
}

/** Euros as an editable string: 19.5 → "19,50". */
export const amountText = (euros: number): string => euros.toFixed(2).replace(".", ",");

/** "2026-11" → "november 2026". */
export function monthLabel(month: string): string {
  const [year, m] = month.split("-").map(Number) as [number, number];
  return `${monthNames[m - 1]} ${year}`;
}
