import type {
  Map as MapLibreMap,
  ExpressionSpecification,
  FilterSpecification,
} from 'maplibre-gl'
import { baseFilterFor } from './loaders/sublayers'
import { narrowZooms, type ZoomRange } from './esriVectorTile'
import { getPaint, OPACITY_PROPS, opacityBasesFor, scaled, setPaint } from './opacity'

// -shadow is Draw's drop shadow, it hides with Drawings
const SUBLAYER_SUFFIXES = ['-fill', '-outline', '-line', '-point', '-label', '-raster', '-shadow'] as const

// layers whose service brings its own style, under the style's ids. their
// zooms are the style's, which a zoom range only narrows
const styleLayers = new Map<string, ({ id: string } & ZoomRange)[]>()

export function recordStyleLayers(layerId: string, layers: ({ id: string } & ZoomRange)[]): void {
  if (layers.length > 0) styleLayers.set(layerId, layers)
  else styleLayers.delete(layerId)
}

function sublayerIds(layerId: string): string[] {
  return [
    ...SUBLAYER_SUFFIXES.map((suffix) => `${layerId}${suffix}`),
    ...(styleLayers.get(layerId) ?? []).map((l) => l.id),
  ]
}

// labels toggle separately, includeLabel is for Draw's text drawings
export function setLayerVisibility(
  map: MapLibreMap,
  layerId: string,
  visible: boolean,
  includeLabel = false,
): void {
  const visibility = visible ? 'visible' : 'none'
  for (const id of sublayerIds(layerId)) {
    if (id.endsWith('-label') && !includeLabel) continue
    if (!map.getLayer(id)) continue
    map.setLayoutProperty(id, 'visibility', visibility)
  }
}

// 0 and 24 mean no limit. labelMin keeps a later label start
export function setLayerZoomRange(
  map: MapLibreMap,
  layerId: string,
  min: number | undefined,
  max: number | undefined,
  labelMin: number | undefined,
): void {
  const own = new Map(styleLayers.get(layerId)?.map((l) => [l.id, l]))
  for (const id of sublayerIds(layerId)) {
    if (!map.getLayer(id)) continue
    const zooms = own.get(id)
    if (zooms) {
      map.setLayerZoomRange(id, ...narrowZooms(zooms, min, max))
      continue
    }
    const from = id.endsWith('-label') ? Math.max(labelMin ?? 0, min ?? 0) : (min ?? 0)
    map.setLayerZoomRange(id, from, max ?? 24)
  }
}

export function setLabelVisibility(
  map: MapLibreMap,
  layerId: string,
  visible: boolean,
): void {
  const id = `${layerId}-label`
  if (!map.getLayer(id)) return
  map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
}

export function setLayerOpacity(
  map: MapLibreMap,
  layerId: string,
  opacity: number,
): void {
  for (const id of sublayerIds(layerId)) {
    const layer = map.getLayer(id)
    if (!layer) continue
    const props = OPACITY_PROPS[layer.type as keyof typeof OPACITY_PROPS]
    if (!props) continue
    const bases = opacityBasesFor(id)
    for (const prop of props) {
      if (bases && prop in bases) {
        setPaint(map, id, prop, scaled(bases[prop], opacity))
        continue
      }
      // raw expression paint is the user's, leave it
      if (Array.isArray(getPaint(map, id, prop))) continue
      setPaint(map, id, prop, opacity)
    }
  }
}

// base from baseFilterFor, not the map, so repeat calls don't stack
export function setGeoJsonLayerFilter(
  map: MapLibreMap,
  layerId: string,
  filter: ExpressionSpecification | null,
): void {
  const suffixes = ['-fill', '-outline', '-line', '-point', '-label'] as const
  for (const suffix of suffixes) {
    const id = `${layerId}${suffix}`
    if (!map.getLayer(id)) continue
    const base = suffix === '-label' ? undefined : baseFilterFor(id, suffix)
    let next: FilterSpecification | null
    if (base && filter) next = ['all', base, filter] as FilterSpecification
    else next = base ?? filter
    map.setFilter(id, next)
  }
}
