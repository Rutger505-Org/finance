"use client";

import { withParams } from "@/lib/url";
import { usePathname, useSearchParams } from "next/navigation";
import { Segmented } from "./segmented";

export interface PickerOption {
  /** Param value; null = the default (param left out of the URL). */
  value: string | null;
  label: string;
}

/**
 * Segmented selector for one search param on the current page: each option links to the same URL with only `param`
 * changed, so it combines with the other pickers. The page reads the param and passes the active `value`.
 */
export function ParamPicker({
  param,
  label,
  options,
  value,
  className,
}: {
  param: string;
  /** Accessible name, e.g. "Rekening". */
  label: string;
  options: PickerOption[];
  /** Active option's value (null = default). */
  value: string | null;
  className?: string;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  return (
    <Segmented
      label={label}
      className={className}
      items={options.map((option) => ({
        key: option.value ?? "",
        label: option.label,
        href: withParams(pathname, search.toString(), { [param]: option.value }),
        active: option.value === value,
      }))}
    />
  );
}
