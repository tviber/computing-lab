export const NARROW_QUERY = "(max-width: 1023px)";
export const COMPACT_QUERY = "(max-width: 767px)";

export function matchesQuery(query: string): boolean {
  return window.matchMedia?.(query).matches ?? false;
}
