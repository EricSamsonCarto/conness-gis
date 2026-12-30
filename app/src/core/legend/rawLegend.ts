// reads a raw paint as legend swatches. no @user imports, so tests run it in node
import type { LegendOverride, LayerGeometryType, SymbologyRaw, SymbologySimple } from '../types'
import { DEFAULT_LOOK, geometryFromRawPaint, GEOMETRIES, rawParts } from '../layers/rawParts.ts'
import { formatNumber, sizeStops, type SizeStops } from './sizes.ts'
import { classesFromStep } from './steps.ts'

export type LegendSwatch =
  | {
      kind: 'single'
      color: string
      strokeColor?: string
      strokeWidth?: number
      radius?: number
      width?: number
      // simple symbology only
      opacity?: number
      strokeOpacity?: number
      geometryType: LayerGeometryType | undefined
      // data-driven dot radii or line widths (raw paint), shown under the color
      sizes?: SizeStops[]
    }
  | {
      kind: 'categories'
      entries: { label: string; color: string; radius?: number; strokeColor?: string; strokeWidth?: number }[]
      geometryType: LayerGeometryType | undefined
      // per-geometry paint, so each entry shows all three shapes
      mixed?: boolean
      description?: string
      sizes?: SizeStops[]
    }
  | {
      kind: 'gradient'
      stops: { value: number | string; label?: string; color: string }[]
      description?: string
      sizes?: SizeStops[]
    }
  // per-geometry paint whose geometries look different
  | { kind: 'parts'; parts: { geometry: LayerGeometryType; swatch: LegendSwatch }[]; description?: string }
  | { kind: 'hidden' }
  | { kind: 'unknown' }

const COLOR_PAINT_KEYS = ['circle-color', 'fill-color', 'line-color'] as const

function findColorExpression(paint: Record<string, unknown>): unknown | null {
  for (const key of COLOR_PAINT_KEYS) {
    const value = paint[key]
    if (Array.isArray(value)) return value
  }
  return null
}

// ['match', input, v1, out1, v2, out2, ..., fallback]
function categoriesFromMatch(
  expr: unknown[],
): { entries: { label: string; color: string }[] } | null {
  if (expr[0] !== 'match') return null
  // length 3 + 2N, as op, input, N pairs, fallback
  if (expr.length < 5 || (expr.length - 3) % 2 !== 0) return null
  const entries: { label: string; color: string }[] = []
  for (let i = 2; i < expr.length - 1; i += 2) {
    const value = expr[i]
    const color = expr[i + 1]
    if (typeof color !== 'string') return null
    // match can group several values in one array
    const label = Array.isArray(value) ? value.join(' / ') : String(value)
    entries.push({ label, color })
  }
  if (entries.length === 0) return null
  return { entries }
}

// ['interpolate', interpolation, input, stop1, out1, stop2, out2, ...]
function gradientFromInterpolate(
  expr: unknown[],
): Extract<LegendSwatch, { kind: 'gradient' }> | null {
  if (expr[0] !== 'interpolate') return null
  if (expr.length < 6 || (expr.length - 3) % 2 !== 0) return null
  const stops: { value: number; color: string }[] = []
  for (let i = 3; i < expr.length; i += 2) {
    const value = expr[i]
    const color = expr[i + 1]
    if (typeof value !== 'number' || typeof color !== 'string') return null
    stops.push({ value, color })
  }
  if (stops.length < 2) return null
  // label endpoints only, keeps the bar clean
  const labeled = stops.map((s, i) => ({
    ...s,
    label: i === 0 || i === stops.length - 1 ? formatNumber(s.value) : undefined,
  }))
  return { kind: 'gradient', stops: labeled }
}

export function fromSimple(
  s: SymbologySimple,
  geometryType: LayerGeometryType | undefined,
): LegendSwatch {
  return {
    kind: 'single',
    color: s.color,
    radius: s.radius,
    width: s.width,
    strokeColor: s.strokeColor,
    strokeWidth: s.strokeWidth,
    opacity: s.opacity,
    strokeOpacity: s.strokeOpacity,
    geometryType,
  }
}

export function fromOverride(
  legend: LegendOverride,
  geometryType: LayerGeometryType | undefined,
  description?: string,
  mixed?: boolean,
): LegendSwatch {
  if (legend.kind === 'hidden') return { kind: 'hidden' }
  if (legend.kind === 'categories') {
    return { kind: 'categories', entries: legend.entries, geometryType, mixed, description }
  }
  return { ...legend, description }
}

function legendForPaint(
  paint: Record<string, unknown>,
  geometryType: LayerGeometryType | undefined,
  description?: string,
): LegendSwatch {
  const size = sizeStops(paint)
  const sizes = size ? [size] : undefined
  const expr = findColorExpression(paint)
  if (!expr || !Array.isArray(expr)) {
    for (const key of COLOR_PAINT_KEYS) {
      const v = paint[key]
      if (typeof v === 'string') return { kind: 'single', color: v, geometryType, sizes }
    }
    return { kind: 'unknown' }
  }
  const cats = categoriesFromMatch(expr)
  if (cats) return { kind: 'categories', entries: cats.entries, geometryType, description, sizes }
  const classes = classesFromStep(expr)
  if (classes) return { kind: 'categories', entries: classes, geometryType, description, sizes }
  const gradient = gradientFromInterpolate(expr)
  return gradient ? { ...gradient, description, sizes } : { kind: 'unknown' }
}

// what makes two geometries read as one legend, sizes aside
function colorsOf(swatch: LegendSwatch): string {
  if (swatch.kind === 'single') return JSON.stringify(swatch.color)
  if (swatch.kind === 'categories') return JSON.stringify(swatch.entries)
  if (swatch.kind === 'gradient') return JSON.stringify(swatch.stops)
  return swatch.kind
}

export function legendForRaw(raw: SymbologyRaw, geometryType: LayerGeometryType | undefined): LegendSwatch {
  const { paint, description, legend } = raw
  const parts = rawParts(paint)
  if (!parts) {
    // a one-object paint draws one geometry, never mixed
    const geometry = geometryType ?? geometryFromRawPaint(raw) ?? undefined
    if (legend) return fromOverride(legend, geometry, description)
    return paint ? legendForPaint(paint, geometry, description) : { kind: 'unknown' }
  }

  // as on the map, a geometry without a part has the default look
  const swatchFor = (g: LayerGeometryType, note?: string) => {
    const part = parts[g]
    return part ? legendForPaint(part, g, note) : fromSimple(DEFAULT_LOOK, g)
  }
  if (legend) return fromOverride(legend, geometryType, description, !geometryType)
  if (geometryType) return swatchFor(geometryType, description)

  const swatches = GEOMETRIES.map((geometry) => ({ geometry, swatch: swatchFor(geometry) }))
  const first = swatches[0].swatch
  if (swatches.some(({ swatch }) => colorsOf(swatch) !== colorsOf(first))) {
    return { kind: 'parts', parts: swatches, description }
  }
  // same colors, so one list, with every geometry's sizes under it
  const all = swatches.flatMap(({ swatch }) => ('sizes' in swatch && swatch.sizes) || [])
  const sizes = all.length > 0 ? all : undefined
  if (first.kind === 'single') return { ...first, geometryType: undefined, sizes }
  if (first.kind === 'categories') return { ...first, geometryType: undefined, mixed: true, description, sizes }
  return first.kind === 'gradient' ? { ...first, description, sizes } : first
}
