/** Filters for Uitgaven's spending list from the URL: `?categorie=`, `?tegenrekening=`, `?potje=` (an id or "geen"). */
export const CATEGORY_PARAM = "categorie";
export const COUNTERPARTY_PARAM = "tegenrekening";
export const POT_PARAM = "potje";
/** Value for "without one" (no category, counterparty or pot). */
export const NONE = "geen";

/** Per field: an id, null for "without one", undefined for no filter. */
export interface SpendingListFilter {
  categoryId?: number | null;
  counterpartyId?: number | null;
  potId?: number | null;
}

type Field = keyof SpendingListFilter;

const params: Record<Field, string> = {
  categoryId: CATEGORY_PARAM,
  counterpartyId: COUNTERPARTY_PARAM,
  potId: POT_PARAM,
};

const parseValue = (value: string | undefined): number | null | undefined => {
  if (value === NONE) return null;
  return value !== undefined && /^\d+$/.test(value) ? Number(value) : undefined;
};

/** The filter in the search params; unknown values are ignored. */
export function parseSpendingFilter(get: (name: string) => string | undefined): SpendingListFilter {
  const filter: SpendingListFilter = {};
  for (const field of Object.keys(params) as Field[]) {
    const value = parseValue(get(params[field]));
    if (value !== undefined) filter[field] = value;
  }
  return filter;
}

/** The search params for a filter (null fields as "geen"), e.g. for `withParams`. */
export function spendingFilterParams(filter: SpendingListFilter): Record<string, string> {
  const result: Record<string, string> = {};
  for (const field of Object.keys(params) as Field[]) {
    const value = filter[field];
    if (value !== undefined) result[params[field]] = value === null ? NONE : String(value);
  }
  return result;
}

export const hasSpendingFilter = (filter: SpendingListFilter): boolean => Object.keys(filter).length > 0;

/** Lines matching every set field of the filter, in input order. */
export function filterSpendings<T extends Record<Field, number | null>>(lines: T[], filter: SpendingListFilter): T[] {
  const fields = (Object.keys(params) as Field[]).filter((field) => filter[field] !== undefined);
  return lines.filter((line) => fields.every((field) => line[field] === filter[field]));
}
