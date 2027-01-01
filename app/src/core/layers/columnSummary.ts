// what the editor's style builders need to know about one column
// no imports, so tests run it in node

export type CategoryValue = string | number | boolean
export type Geometry = 'point' | 'line' | 'polygon' | 'mixed'

export interface ColumnSummary {
  // how many different values there are, `top` lists the most common
  distinct: number
  top: CategoryValue[]
  // features with no value
  missing: number
  // sorted, a long column is thinned evenly and keeps its min and max
  numbers: number[]
  // features whose value isn't a number
  text: number
  geometry?: Geometry
  // set when only part of the data was read
  note?: string
}

export const TOP_VALUES = 30
const SAMPLE = 2001
// one collator, localeCompare makes its own for every pair
const byName = new Intl.Collator(undefined, { numeric: true })

// each value with how many features have it, the same one may come twice
export function summarize(pairs: Iterable<[unknown, number]>): ColumnSummary {
  const counts = new Map<CategoryValue, number>()
  let missing = 0
  for (const [raw, n] of pairs) {
    // DuckDB's 64-bit integers
    const value = typeof raw === 'bigint' ? Number(raw) : raw
    const usable =
      typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.trim() !== '')
    if (usable) counts.set(value, (counts.get(value) ?? 0) + n)
    else missing += n
  }
  const all = [...counts]
  const numeric = all.filter((p): p is [number, number] => typeof p[0] === 'number').sort((a, b) => a[0] - b[0])
  return {
    distinct: all.length,
    top: all
      .sort(([a, m], [b, n]) => n - m || byName.compare(String(a), String(b)))
      .slice(0, TOP_VALUES)
      .map(([value]) => value),
    missing,
    numbers: spread(numeric),
    text: all.reduce((sum, [value, n]) => (typeof value === 'number' ? sum : sum + n), 0),
  }
}

// the sorted column, or evenly spaced ranks of it when it's long
function spread(sorted: [number, number][]): number[] {
  const total = sorted.reduce((sum, [, n]) => sum + n, 0)
  const size = Math.min(total, SAMPLE)
  const out: number[] = []
  let i = 0
  let seen = sorted[0]?.[1] ?? 0
  for (let k = 0; k < size; k++) {
    const rank = size === 1 ? 0 : Math.round((k * (total - 1)) / (size - 1))
    while (rank >= seen) seen += sorted[++i][1]
    out.push(sorted[i][0])
  }
  return out
}

export function geometryOf(types: Iterable<string | undefined>): Geometry | undefined {
  const kinds = new Set<Geometry>()
  for (const type of types) {
    const kind = type?.replace('Multi', '')
    if (kind === 'Point') kinds.add('point')
    if (kind === 'LineString') kinds.add('line')
    if (kind === 'Polygon') kinds.add('polygon')
  }
  return kinds.size > 1 ? 'mixed' : [...kinds][0]
}
