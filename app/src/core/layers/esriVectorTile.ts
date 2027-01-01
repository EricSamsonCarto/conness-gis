import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { boundsFromEsriExtent } from './esriExtent.ts'
import { isValidLngLatBounds } from './bounds.ts'
import { serviceFont } from './serviceFonts.ts'

// an Esri VectorTileServer's answers, as MapLibre source options and layers

export interface VectorTileServiceInfo {
  copyrightText?: string
  fullExtent?: unknown
  minScale?: number
  maxzoom?: number
  tileInfo?: {
    spatialReference?: { wkid?: number; latestWkid?: number }
    lods?: { level: number; scale: number }[]
  }
}

export interface ZoomRange {
  minzoom?: number
  maxzoom?: number
}

export const serviceRoot = (url: string): string => url.replace(/\/+$/, '')
export const serviceStyleUrl = (url: string): string => `${serviceRoot(url)}/resources/styles/root.json`

// what esri-gl's VectorTileService passes on to the source. without them
// MapLibre asks for tiles the service doesn't have
export function vectorSourceOptions(info: VectorTileServiceInfo | undefined): {
  attribution?: string
  bounds?: [number, number, number, number]
  minzoom?: number
  maxzoom?: number
} {
  const lods = info?.tileInfo?.lods ?? []
  const minScale = info?.minScale
  // a hair over, the two are rounded differently
  const minzoom = minScale ? lods.find((l) => l.scale <= minScale * 1.001)?.level : undefined
  const maxzoom = info?.maxzoom ?? lods.at(-1)?.level
  const bounds = boundsFromEsriExtent(info?.fullExtent)
  return {
    ...(info?.copyrightText ? { attribution: info.copyrightText } : {}),
    ...(isValidLngLatBounds(bounds) ? { bounds: bounds as [number, number, number, number] } : {}),
    ...(minzoom !== undefined ? { minzoom } : {}),
    ...(maxzoom !== undefined ? { maxzoom } : {}),
  }
}

// a style layer's own zooms, narrowed to the ones set on the kit's layer
export function narrowZooms(own: ZoomRange, min: number | undefined, max: number | undefined): [number, number] {
  return [Math.max(own.minzoom ?? 0, min ?? 0), Math.min(own.maxzoom ?? 24, max ?? 24)]
}

// Esri writes a plain value, or { stops } that change with zoom
function eachValue(value: unknown, change: (v: unknown) => unknown): unknown {
  if (value && typeof value === 'object' && 'stops' in value) {
    return { ...value, stops: (value.stops as [number, unknown][]).map(([zoom, v]) => [zoom, change(v)]) }
  }
  return change(value)
}

const IMAGE_PROPS = ['icon-image', 'fill-pattern', 'line-pattern']

// every layer of the service's style, on our source and under our ids, with
// its icons and fonts pointed at the service's. esri-gl's getStyle only gives
// the first one, without its filter
export function serviceStyleLayers(
  style: StyleSpecification,
  { layerId, sourceId, url }: { layerId: string; sourceId: string; url: string },
): { layers: LayerSpecification[]; sprite?: string } {
  const absolute = (path: string) => new URL(path, serviceStyleUrl(url)).href.replace(/%7B/gi, '{').replace(/%7D/gi, '}')
  const glyphs = style.glyphs ? absolute(style.glyphs) : undefined
  // the loader adds the service's sprite under the source's id
  const image = (v: unknown) => (typeof v === 'string' && v ? `${sourceId}:${v}` : v)
  // only the first font, ArcGIS answers a list of them with no glyphs
  const font = (v: unknown) =>
    glyphs && Array.isArray(v) && v.length > 0 && v.every((f) => typeof f === 'string') ? [serviceFont(glyphs, v[0])] : v
  const convert = (props: Record<string, unknown> | undefined) =>
    Object.fromEntries(
      Object.entries(props ?? {}).map(([key, value]) => [
        key,
        IMAGE_PROPS.includes(key) ? eachValue(value, image) : key === 'text-font' ? eachValue(value, font) : value,
      ]),
    )

  const own = Object.keys(style.sources ?? {}).find((id) => style.sources[id].type === 'vector')
  const layers = (style.layers ?? [])
    // no background, it would cover the basemap. hidden layers would show
    // with the first visibility toggle
    .filter((l) => 'source' in l && l.source === own && l.layout?.visibility !== 'none')
    .map(
      (l) =>
        ({
          ...l,
          id: `${layerId}/${l.id}`,
          source: sourceId,
          paint: convert(l.paint),
          layout: convert(l.layout),
        }) as LayerSpecification,
    )
  return { layers, ...(typeof style.sprite === 'string' ? { sprite: absolute(style.sprite) } : {}) }
}
