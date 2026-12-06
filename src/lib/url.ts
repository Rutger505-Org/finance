/** Search params as pages get them from Next. */
export type SearchParams = Record<string, string | string[] | undefined>;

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
