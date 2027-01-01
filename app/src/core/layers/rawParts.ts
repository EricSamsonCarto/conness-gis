import type { LayerGeometryType, SymbologyRaw, SymbologySimple } from '../types'
import { configError } from '../configError.ts'
import { PALETTE } from '../theme/palette.ts'

// a raw symbology's paint and layout, one object for one geometry
// or a part per geometry. no @user imports, so tests run it in node

type Props = Record<string, unknown>
export type RawParts = Partial<Record<LayerGeometryType, Props>>
type Raw = Pick<SymbologyRaw, 'paint' | 'layout'>
type Prefix = 'circle-' | 'line-' | 'fill-'

export const GEOMETRIES = ['point', 'line', 'polygon'] as const

// a polygon's line-* keys are its outline
const PREFIXES: Record<LayerGeometryType, Prefix[]> = {
  point: ['circle-'],
  line: ['line-'],
  polygon: ['fill-', 'line-'],
}

const isObject = (v: unknown): v is Props => typeof v === 'object' && v !== null && !Array.isArray(v)
const isGeometry = (key: string): key is LayerGeometryType => (GEOMETRIES as readonly string[]).includes(key)

// null for the one-object form
// a dashless key holding an object also counts, so a typo like `points` is caught
export function rawParts(props: Props | undefined): RawParts | null {
  const entries = Object.entries(props ?? {})
  return entries.some(([k, v]) => isGeometry(k) || (!k.includes('-') && isObject(v))) ? (props as RawParts) : null
}

// what one sublayer takes, MapLibre rejects keys for other layer types
export function ownProps(props: Props | undefined, geometry: LayerGeometryType, prefix: Prefix): Props {
  const parts = rawParts(props)
  const own = (parts ? parts[geometry] : props) ?? {}
  return Object.fromEntries(Object.entries(own).filter(([k]) => k.startsWith(prefix)))
}

function hasOutline(raw: Raw): boolean {
  return Object.keys(ownProps(raw.paint, 'polygon', 'line-')).length > 0
}

// what a geometry the paint has no part for gets, `simple` with only a color
export const DEFAULT_LOOK: SymbologySimple = { kind: 'simple', color: PALETTE[0] }

// true only for per-geometry paint
export function lacksPart(raw: Raw, geometry: LayerGeometryType): boolean {
  const parts = rawParts(raw.paint)
  return parts !== null && parts[geometry] === undefined
}

// a layer set to one geometry never draws the others, so a missing part there
// is a mistake. `paintAt` is where the paint is written
export function requirePart(where: string, raw: Raw, geometryType: LayerGeometryType | undefined, paintAt: string): void {
  if (!geometryType || !lacksPart(raw, geometryType)) return
  throw configError({
    where,
    why: `geometryType is '${geometryType}', but its raw paint has no ${geometryType} part`,
    fix: `add "${geometryType}" to ${paintAt}, or change geometryType`,
  })
}

// null when the paint is per geometry, or mixes them
export function geometryFromRawPaint(raw: Raw): LayerGeometryType | null {
  if (rawParts(raw.paint)) return null
  const kinds = new Set(
    Object.keys(raw.paint ?? {}).map((k) =>
      k.startsWith('circle-') ? 'point' : k.startsWith('fill-') ? 'polygon' : k.startsWith('line-') ? 'line' : null,
    ),
  )
  // fill and line make a polygon with a styled outline
  if (kinds.has('polygon')) kinds.delete('line')
  if (kinds.size === 1 && !kinds.has(null)) return [...kinds][0] as LayerGeometryType
  return null
}

export interface SublayerPlan {
  fill: boolean
  // -line draws lines, or the outlines when the layer is all polygons
  line: 'lines' | 'outline' | null
  // -outline, for a mixed layer whose polygon part has one
  outline: boolean
  point: boolean
}

// `raw` is null for simple symbology
export function sublayerPlan(geometryType: LayerGeometryType | undefined, raw: Raw | null): SublayerPlan {
  const draws = (g: LayerGeometryType) => (geometryType ?? g) === g
  // simple borders need a known polygon, tracing every mixed layer is heavy
  const bordered = raw ? hasOutline(raw) : geometryType === 'polygon'
  return {
    fill: draws('polygon'),
    line: draws('line') ? 'lines' : geometryType === 'polygon' && bordered ? 'outline' : null,
    outline: geometryType === undefined && bordered,
    point: draws('point'),
  }
}

export interface PartProblem {
  path: string[]
  message: string
}

const listed = (prefixes: string[]) => prefixes.map((p) => `${p}*`).join(' and ')

// the schema's checks on the per-geometry form
export function partProblems(props: Props | undefined): PartProblem[] {
  const parts = rawParts(props)
  if (!parts) return []
  const problems: PartProblem[] = []
  for (const [key, part] of Object.entries(parts as Props)) {
    if (!isGeometry(key)) {
      const message = key.includes('-')
        ? `"${key}" sits next to per-geometry parts. Move it into point, line or polygon`
        : `"${key}" isn't a geometry. Use point, line or polygon`
      problems.push({ path: [key], message })
      continue
    }
    if (!isObject(part)) {
      problems.push({ path: [key], message: `expected an object of ${listed(PREFIXES[key])} properties` })
      continue
    }
    for (const prop of Object.keys(part)) {
      if (PREFIXES[key].some((p) => prop.startsWith(p))) continue
      const home = GEOMETRIES.find((g) => prop.startsWith(PREFIXES[g][0]))
      problems.push({
        path: [key, prop],
        message: `"${prop}" doesn't fit ${key}, which takes ${listed(PREFIXES[key])} properties${home ? `. Move it to ${home}` : ''}`,
      })
    }
  }
  const outline = isObject(parts.polygon) && Object.keys(parts.polygon).find((k) => k.startsWith('line-'))
  if (parts.line && outline) {
    problems.push({
      path: ['polygon', outline],
      message: 'polygon outlines can\'t be drawn next to a line part. Remove the line-* properties from polygon, or the line part',
    })
  }
  return problems
}
