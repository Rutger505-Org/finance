/** Search params as pages get them from Next. */
export type SearchParams = Record<string, string | string[] | undefined>;

/** Opens the editor of the item with this id (e.g. a spending on Uitgaven). */
export const EDIT_PARAM = "bewerk";

/** A single search param value; repeated or missing → undefined. */
export const param = (params: SearchParams, name: string): string | undefined => {
  const value = params[name];
  return typeof value === "string" ? value : undefined;
};

/**
 * `pathname` with the current search params changed: a string sets a param, null removes it (its default). Other
 * params stay, so pickers don't reset each other.
 */
export function withParams(
  pathname: string,
  current: string | URLSearchParams,
  changes: Record<string, string | null>,
): string {
  const params = new URLSearchParams(current);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) params.delete(name);
    else params.set(name, value);
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** Page search params back as a query string (repeated values kept), e.g. as `current` for `withParams`. */
export function searchString(params: SearchParams): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) search.append(name, item);
  }
  return search.toString();
}
