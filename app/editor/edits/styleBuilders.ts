// the By category and By number styles: colors, breaks and the MapLibre
// expression they become. only plain modules here, so tests run it in node
import { classesFromStep, breakLabels, classLabels } from '../../src/core/legend/steps.ts'
import type { CategoryValue, ColumnSummary } from '../../src/core/layers/columnSummary.ts'
import { rawParts } from '../../src/core/layers/rawParts.ts'
import { PALETTE } from '../../src/core/theme/palette.ts'
import { freeSlug } from './listEdits.ts'

export type Mode = 'category' | 'number'
export type Method = 'equal' | 'quantile'
export type StyleGeometry = 'point' | 'line' | 'polygon'
export type RawEntry = {
  kind: 'raw'
  description?: string
  paint: Record<string, unknown>
  layout?: Record<string, unknown>
  legend?: { kind: string; entries?: { label: string; color: string }[]; stops?: { value: number; label?: string; color: string }[] }
}
type Expr = unknown[]

// Other and No data
export const OTHER_COLOR = '#a8a29e'
export const DEFAULT_CATEGORIES = 12
export const CLASS_COUNTS = [2, 3, 4, 5, 6, 7, 8, 9]
export const DEFAULT_CLASSES = 5

// low to high, colors between these are mixed
export const RAMPS: Record<string, string[]> = {
  Blue: ['#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a'],
  Green: ['#bbf7d0', '#4ade80', '#16a34a', '#14532d'],
  Orange: ['#fed7aa', '#fb923c', '#ea580c', '#7c2d12'],
  Purple: ['#ddd6fe', '#a78bfa', '#7c3aed', '#4c1d95'],
  Gray: ['#d4d4d8', '#71717a', '#18181b'],
  'Yellow to red': ['#fef08a', '#fb923c', '#dc2626', '#7f1d1d'],
  Viridis: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'],
  'Blue to red': ['#2563eb', '#93c5fd', '#f1f5f9', '#fca5a5', '#dc2626'],
}
export const DEFAULT_RAMP = 'Blue'

function mix(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return `#${[0, 1, 2]
    .map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t).toString(16).padStart(2, '0'))
    .join('')}`
}

export function rampColors(name: string, n: number): string[] {
  const anchors = RAMPS[name] ?? RAMPS[DEFAULT_RAMP]
  return Array.from({ length: n }, (_, i) => {
    const at = n === 1 ? 0 : (i / (n - 1)) * (anchors.length - 1)
    const from = Math.min(Math.floor(at), anchors.length - 2)
    return mix(anchors[from], anchors[from + 1], at - from)
  })
}

// none once a color was changed by hand
export function rampOf(colors: string[]): string | undefined {
  return Object.keys(RAMPS).find((name) => rampColors(name, colors.length).join() === colors.join())
}

// the app's palette, five more, then all of them lighter and darker
const BASE = [...PALETTE, '#ec4899', '#84cc16', '#92400e', '#1e3a8a', '#0f766e']
export const CATEGORY_COLORS = [...BASE, ...BASE.map((c) => mix(c, '#ffffff', 0.5)), ...BASE.map((c) => mix(c, '#000000', 0.4))]

const COLOR_KEY: Record<StyleGeometry, string> = { point: 'circle-color', line: 'line-color', polygon: 'fill-color' }
const PREFIXES: Record<StyleGeometry, string[]> = { point: ['circle-'], line: ['line-'], polygon: ['fill-', 'line-'] }

type Style = { kind?: string; paint?: unknown; layout?: unknown } & Record<string, unknown>
type Look = { paint: Record<string, unknown>; layout?: Record<string, unknown> }

// the sizes, borders and opacity of the style being replaced, not its color
export function lookOf(style: Style | undefined, geometry: StyleGeometry): Look {
  if (style?.kind === 'raw') {
    const own = (written: unknown) => {
      const props = (written ?? {}) as Record<string, unknown>
      // per-geometry paint keeps them in the geometry's part
      return Object.fromEntries(
        Object.entries(rawParts(props)?.[geometry] ?? props).filter(
          ([key]) => key !== COLOR_KEY[geometry] && PREFIXES[geometry].some((p) => key.startsWith(p)),
        ),
      )
    }
    const layout = own(style.layout)
    return { paint: own(style.paint), ...(Object.keys(layout).length > 0 ? { layout } : {}) }
  }
  // the same defaults a simple style draws with
  const s = style ?? {}
  if (geometry === 'line') return { paint: { 'line-width': s.width ?? 2, 'line-opacity': s.opacity ?? 1 } }
  if (geometry === 'polygon') {
    const border = Number(s.strokeWidth ?? 0) > 0
    return {
      paint: {
        // see-through when there was no style, so the basemap still shows
        'fill-opacity': s.opacity ?? (style ? 1 : 0.7),
        ...(border
          ? { 'line-color': s.strokeColor ?? '#ffffff', 'line-width': s.strokeWidth, 'line-opacity': s.strokeOpacity ?? 1 }
          : {}),
      },
    }
  }
  return {
    paint: {
      'circle-radius': s.radius ?? 5,
      'circle-opacity': s.opacity ?? 1,
      'circle-stroke-color': s.strokeColor ?? '#ffffff',
      'circle-stroke-width': s.strokeWidth ?? 1,
      'circle-stroke-opacity': s.strokeOpacity ?? 1,
    },
  }
}

const asText = (value: CategoryValue) => (typeof value === 'string' ? value : JSON.stringify(value))

export type CategoryChoice = {
  column: string
  summary: Pick<ColumnSummary, 'top' | 'distinct' | 'missing' | 'note'>
  geometry: StyleGeometry
  look: Look
  count?: number
  // colors already chosen, by value
  keep?: Map<string, string>
  other?: string
}

export function categoryEntry({ column, summary, geometry, look, count = DEFAULT_CATEGORIES, keep, other = OTHER_COLOR }: CategoryChoice): RawEntry {
  const values = summary.top.slice(0, count)
  // numbers read best in order, words by how common they are
  if (values.every((v) => typeof v === 'number')) values.sort((a, b) => Number(a) - Number(b))
  // MapLibre matches text or whole numbers, all of one kind
  const asIs = values.every((v) => typeof v === 'string') || values.every((v) => Number.isSafeInteger(v))
  const input = asIs ? ['get', column] : ['to-string', ['get', column]]

  const kept = values.map((v) => keep?.get(asText(v)))
  const free = CATEGORY_COLORS.filter((c) => !kept.includes(c))
  const colors = kept.map((c) => c ?? free.shift() ?? OTHER_COLOR)
  const labels = values.map(asText)
  // the legend can't tell from a match whether its last color is in use
  const rest = summary.distinct > values.length || summary.missing > 0
  return {
    kind: 'raw',
    description: column,
    paint: { [COLOR_KEY[geometry]]: ['match', input, ...values.flatMap((v, i) => [asIs ? v : labels[i], colors[i]]), other], ...look.paint },
    ...(look.layout ? { layout: look.layout } : {}),
    ...(rest
      ? { legend: { kind: 'categories', entries: [...labels.map((label, i) => ({ label, color: colors[i] })), { label: 'Other', color: other }] } }
      : {}),
  }
}

// to 2 digits of a class's width, so breaks aren't 1234567.89
function tidy(n: number, width: number): number {
  const places = 1 - Math.floor(Math.log10(width))
  return places >= 0 ? Number(n.toFixed(Math.min(places, 100))) : Math.round(n / 10 ** -places) * 10 ** -places
}

const ascending = (list: number[]) => list.filter((n, i) => i === 0 || n > list[i - 1])

// where each class after the first starts. repeated values can leave
// quantiles with fewer classes than asked for
export function classBreaks(sorted: number[], classes: number, method: Method): number[] {
  const min = sorted[0]
  const max = sorted.at(-1)!
  if (!(max > min)) return []
  const inner = Array.from({ length: classes - 1 }, (_, i) => i + 1)
  if (method === 'quantile') {
    return ascending(inner.map((i) => sorted[Math.floor((i * sorted.length) / classes)])).filter((b) => b > min)
  }
  const width = (max - min) / classes
  return inner.map((i) => tidy(min + i * width, width))
}

// the values a smooth ramp's colors sit at, from min to max
export function smoothStops(sorted: number[], colors: number, method: Method): number[] {
  const min = sorted[0]
  const max = sorted.at(-1)!
  if (!(max > min)) return []
  const all = Array.from({ length: colors }, (_, i) => i / (colors - 1))
  if (method === 'quantile') return ascending(all.map((t) => sorted[Math.round(t * (sorted.length - 1))]))
  const width = (max - min) / (colors - 1)
  return all.map((t) => tidy(min + t * (max - min), width))
}

const stopsFor = (sorted: number[], classes: number, method: Method, smooth: boolean) =>
  smooth ? smoothStops(sorted, classes, method) : classBreaks(sorted, classes, method)

export type NumberChoice = {
  column: string
  summary: Pick<ColumnSummary, 'numbers' | 'missing' | 'text'>
  geometry: StyleGeometry
  look: Look
  classes?: number
  method?: Method
  smooth?: boolean
  ramp?: string
  noData?: string
}

// null when there's nothing to split, every value being the same
export function numberEntry({
  column,
  summary,
  geometry,
  look,
  classes = DEFAULT_CLASSES,
  method = 'equal',
  smooth = false,
  ramp = DEFAULT_RAMP,
  noData = OTHER_COLOR,
}: NumberChoice): RawEntry | null {
  const stops = stopsFor(summary.numbers, classes, method, smooth)
  if (stops.length < (smooth ? 2 : 1)) return null
  const input = ['get', column]
  const colors = rampColors(ramp, smooth ? stops.length : stops.length + 1)
  const scale: Expr = smooth
    ? ['interpolate', ['linear'], input, ...stops.flatMap((s, i) => [s, colors[i]])]
    : ['step', input, colors[0], ...stops.flatMap((s, i) => [s, colors[i + 1]])]
  // a feature without a number would draw black
  const gaps = summary.missing > 0 || summary.text > 0
  const ends = breakLabels(stops)
  const legend: RawEntry['legend'] = smooth
    ? {
        kind: 'gradient',
        stops: stops.map((value, i) => ({ value, ...(i === 0 || i === stops.length - 1 ? { label: ends[i] } : {}), color: colors[i] })),
      }
    : {
        kind: 'categories',
        entries: [...classLabels(stops).map((label, i) => ({ label, color: colors[i] })), { label: 'No data', color: noData }],
      }
  return {
    kind: 'raw',
    description: column,
    paint: { [COLOR_KEY[geometry]]: gaps ? ['case', isNumber(column), scale, noData] : scale, ...look.paint },
    ...(look.layout ? { layout: look.layout } : {}),
    // the legend can't read inside a case
    ...(gaps ? { legend } : {}),
  }
}

const isNumber = (column: string): Expr => ['==', ['typeof', ['get', column]], 'number']

export type BuiltStyle = {
  mode: Mode
  column: string
  // one per color. a category's `values` can be several, grouped by hand
  rows: { label: string; color: string; values?: CategoryValue[] }[]
  // Other's color, or No data's
  rest?: string
  // number styles only
  stops: number[]
  smooth: boolean
}

// where an entry keeps its color expression and each color in it
function locate(entry: unknown): { scale: Expr; wrapper?: Expr; at: number[] } | null {
  const paint = (entry as RawEntry | undefined)?.kind === 'raw' ? (entry as RawEntry).paint : undefined
  const expr = Object.values(COLOR_KEY).map((key) => paint?.[key]).find(Array.isArray) as Expr | undefined
  if (!expr) return null
  const wrapper = expr[0] === 'case' && expr.length === 4 && Array.isArray(expr[2]) ? expr : undefined
  const scale = wrapper ? (wrapper[2] as Expr) : expr
  // match and step start with 2 items, then every other one is a color
  const first = scale[0] === 'interpolate' ? 4 : scale[0] === 'match' ? 3 : 2
  const end = scale[0] === 'match' ? scale.length - 1 : scale.length
  return { scale, wrapper, at: scale.flatMap((_, i) => (i >= first && i < end && (i - first) % 2 === 0 ? [i] : [])) }
}

// null for anything the builders couldn't have written
export function readStyle(entry: unknown): BuiltStyle | null {
  const found = locate(entry)
  if (!found) return null
  const { scale, wrapper, at } = found
  const input = (scale[0] === 'interpolate' ? scale[2] : scale[1]) as Expr
  const get = Array.isArray(input) && input[0] === 'to-string' ? (input[1] as Expr) : input
  if (!Array.isArray(get) || get[0] !== 'get' || get.length !== 2 || typeof get[1] !== 'string') return null
  const column = get[1]
  const colors = at.map((i) => scale[i])
  if (!colors.every((c) => typeof c === 'string')) return null

  if (scale[0] === 'match') {
    if (wrapper || scale.length < 5 || scale.length % 2 !== 1 || typeof scale.at(-1) !== 'string') return null
    const rows = at.map((i) => {
      const values = [scale[i - 1]].flat() as CategoryValue[]
      return { label: values.join(' / '), color: scale[i] as string, values }
    })
    return { mode: 'category', column, rows, rest: scale.at(-1) as string, stops: [], smooth: false }
  }

  if (wrapper && (JSON.stringify(wrapper[1]) !== JSON.stringify(isNumber(column)) || typeof wrapper[3] !== 'string')) return null
  const rest = wrapper?.[3] as string | undefined
  if (scale[0] === 'step') {
    const classes = classesFromStep(scale)
    return classes && { mode: 'number', column, rows: classes, rest, stops: at.slice(1).map((i) => scale[i - 1] as number), smooth: false }
  }
  if (scale[0] === 'interpolate') {
    const stops = at.map((i) => scale[i - 1])
    if (JSON.stringify(scale[1]) !== '["linear"]' || stops.length < 2 || !stops.every((s) => typeof s === 'number')) return null
    const labels = breakLabels(stops as number[])
    return { mode: 'number', column, rows: labels.map((label, i) => ({ label, color: colors[i] as string })), rest, stops: stops as number[], smooth: true }
  }
  return null
}

// a copy with one color changed, `row` past the last is Other or No data
export function withColor(entry: RawEntry, row: number, color: string): RawEntry {
  const next = structuredClone(entry)
  const found = locate(next)
  if (!found) return next
  const { scale, wrapper, at } = found
  const [list, i] = row < at.length ? [scale, at[row]] : wrapper ? [wrapper, 3] : [scale, scale.length - 1]
  // a legend written beside the paint follows, unless it was changed by hand
  const swatch = (next.legend?.entries ?? next.legend?.stops)?.[row]
  if (swatch && swatch.color === list[i]) swatch.color = color
  list[i] = color
  return next
}

// how the breaks were made, undefined once they're changed by hand
export function methodOf({ stops, smooth }: BuiltStyle, sorted: number[]): Method | undefined {
  const written = JSON.stringify(stops)
  return (['equal', 'quantile'] as const).find((method) =>
    CLASS_COUNTS.some((n) => JSON.stringify(stopsFor(sorted, n, method, smooth)) === written),
  )
}

// one name per layer and kind, so building again replaces the same entry
// an entry of that name the builders can't read is somebody's own
export function entryName(layerId: string, sourceLayer: string | undefined, mode: Mode, registry: Record<string, unknown>): string {
  const taken = Object.keys(registry).filter((name) => readStyle(registry[name])?.mode !== mode)
  return freeSlug([layerId, sourceLayer, 'by', mode].filter(Boolean).join(' '), taken, `by-${mode}`)
}
