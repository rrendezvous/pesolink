// ============================================================
// Sort by preferred work location (panel revision, Dec 2026)
// A plain sort chosen by the user: items whose location matches one of the preferred places come first,
// everything else keeps its normal order below. Nothing is hidden, scored or ranked.
// A place matches when its words appear in the other one, ignoring capitals, accents, punctuation and the
// words "City", "Municipality" and "of" (so "CAGAYAN DE ORO CITY" matches "Brgy. Carmen, Cagayan de Oro").
// ============================================================
const IGNORED = new Set(['CITY', 'OF', 'MUNICIPALITY', 'THE']);

export function placeWords(value: string): string {
  return String(value || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !IGNORED.has(w))
    .join(' ');
}

const containsWords = (outer: string, inner: string) => !!inner && ` ${outer} `.includes(` ${inner} `);

/** True when `location` and one of `preferred` name the same place. */
export function matchesPreferred(location: string, preferred: string[]): boolean {
  const loc = placeWords(location);
  if (!loc) return false;
  // A place needs at least 3 letters, so a short word like "DE" does not match every Cagayan de Oro.
  const usable = (w: string) => w.replace(/ /g, '').length >= 3;
  return usable(loc) && preferred.some((p) => {
    const want = placeWords(p);
    return usable(want) && (containsWords(loc, want) || containsWords(want, loc));
  });
}

/** Stable sort: matching items first, the rest in their original order. */
export function sortByPreferred<T>(items: T[], locationOf: (item: T) => string[], preferred: string[]): T[] {
  if (!preferred.length) return items;
  const hit = (item: T) => locationOf(item).some((l) => matchesPreferred(l, preferred));
  return [...items.filter(hit), ...items.filter((i) => !hit(i))];
}

/** A job seeker's preferred places from their NSRP data (Section II, local and overseas lists). */
export function preferredPlacesFromNsrp(full: any): string[] {
  let data = full || {};
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = {}; } }
  const listOf = (arr: any, legacy: any) => (Array.isArray(arr) && arr.some((v: any) => String(v || '').trim())
    ? arr : String(legacy || '').split('\n'));
  return [
    ...listOf(data.local_location_list, data.preferred_local_locations),
    ...listOf(data.overseas_location_list, data.preferred_overseas_locations),
  ].map((v: any) => String(v || '').trim()).filter(Boolean);
}
