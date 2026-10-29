/**
 * Register filters, held entirely in the URL.
 *
 * A filtered register is a link somebody can send, bookmark or come back to,
 * and it costs no client state to do it that way: the page reads searchParams,
 * filters server-side and renders. This module only builds the hrefs the chips
 * point at — the filtering itself is one `.filter()` in the page, which is
 * always shorter than a predicate builder general enough to serve five
 * different registers.
 */

export type Params = Record<string, string | string[] | undefined>;

/** The single value of a param, ignoring a repeated key. */
export const one = (params: Params, key: string): string => {
  const v = params[key];
  return (Array.isArray(v) ? v[0] : v) ?? "";
};

/**
 * The href for a filter chip: sets `key` to `value`, or clears it when that
 * value is already on, so the same chip is both the filter and its own undo.
 */
export function chipHref(path: string, params: Params, key: string, value: string): string {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (k === key) continue;
    const s = Array.isArray(v) ? v[0] : v;
    if (s) next.set(k, s);
  }
  if (one(params, key) !== value) next.set(key, value);

  const qs = next.toString();
  return qs ? `${path}?${qs}` : path;
}

/** True when nothing is filtered — used to light the "All" chip. */
export const isClear = (params: Params, keys: string[]) => keys.every((k) => !one(params, k));

export const clearHref = (path: string, params: Params, keys: string[]): string => {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (keys.includes(k)) continue;
    const s = Array.isArray(v) ? v[0] : v;
    if (s) next.set(k, s);
  }
  const qs = next.toString();
  return qs ? `${path}?${qs}` : path;
};
