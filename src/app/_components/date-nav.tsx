import { buttonVariants } from "@/components/ui/button";
import { isoDay, type Day } from "@/lib/finance/dates";
import { withParams } from "@/lib/url";
import Link from "next/link";

const DATE_PARAM = "datum";

/**
 * Previous/next day and a date picker; links to `path` with `?datum=` (none for today), keeping the other params in
 * `search` (e.g. `?scenario=`); `anchor` keeps the section in view.
 */
export function DateNav({
  day,
  today,
  path = "/",
  search = "",
  anchor,
}: {
  day: Day;
  today: Day;
  path?: string;
  search?: string;
  anchor?: string;
}) {
  const hash = anchor ? `#${anchor}` : "";
  const href = (target: Day) =>
    withParams(path, search, { [DATE_PARAM]: target === today ? null : isoDay(target) }) + hash;
  // The form submits only its own fields: carry the other params along.
  const kept = [...new URLSearchParams(search)].filter(([name]) => name !== DATE_PARAM);
  return (
    <form action={path + hash} className="flex flex-wrap items-center gap-2">
      {kept.map(([name, value], index) => (
        <input key={`${name}-${index}`} type="hidden" name={name} value={value} />
      ))}
      <Link href={href(day - 1)} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Vorige dag">
        ‹
      </Link>
      <input
        type="date"
        name={DATE_PARAM}
        defaultValue={isoDay(day)}
        key={day}
        className="h-8 rounded-md border border-input bg-background px-2 text-sm"
      />
      <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>
        Toon
      </button>
      <Link href={href(day + 1)} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label="Volgende dag">
        ›
      </Link>
      {day !== today && (
        <Link href={href(today)} className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Vandaag
        </Link>
      )}
    </form>
  );
}
