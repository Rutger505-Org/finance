import { repository } from "@/server/finance";
import Link from "next/link";

/** "N uitgaven zonder potje" from settings `potsFrom` on, linking to the list on Potjes; nothing when there are none. */
export function WithoutPotWarning() {
  const count = repository.listSpendings({ withoutPot: true }).length;
  if (count === 0) return null;
  return (
    <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {count} {count === 1 ? "uitgave" : "uitgaven"} zonder potje.{" "}
      <Link href="/potjes#zonder-potje" className="underline">
        Bekijken bij Potjes
      </Link>
    </p>
  );
}
