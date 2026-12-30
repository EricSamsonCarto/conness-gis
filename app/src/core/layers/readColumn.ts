import type { Map as MapLibreMap } from 'maplibre-gl'
import type { EsriFeatureLayer, LayerConfig, PMTilesVectorLayer, TilesVectorLayer } from '../types'
import { useStore } from '../store'
import { geometryOf, summarize, type ColumnSummary } from './columnSummary'
import { loadedFeatures, NOT_LOADED } from './layerColumns'
import { pmtilesMetadata } from './pmtilesProtocol'
import { resolveLayerUrl } from './resolveLayerUrl'

// written by tippecanoe, up to 100 of each attribute's values
type TileStats = {
  tilestats?: { layers?: { layer: string; geometry?: string; attributes?: { attribute: string; count?: number; values?: unknown[]; min?: number; max?: number }[] }[] }
}

// one column of a layer for the editor's style builders, with the values
// the map draws from
export async function readColumn(
  map: MapLibreMap,
  layerId: string,
  column: string,
  sourceLayer: string | undefined,
  layers: LayerConfig[],
): Promise<ColumnSummary> {
  const layer = layers.find((l) => l.id === layerId)
  if (!layer) throw new Error("the preview doesn't have this layer yet. Click Refresh Settings first")

  if (layer.type === 'esri') {
    if (layer.service !== 'feature') throw new Error('a map service has no columns to read')
    return readEsri(layer, column)
  }
  if (layer.type === 'pmtiles' || layer.type === 'tiles') {
    if (layer.raster) throw new Error('image tiles have no columns')
    return readTiles(map, layer, column, sourceLayer)
  }
  if (layer.type === 'flatgeobuf') {
    const features = await loadedFeatures(map, layerId)
    if (features.length === 0) throw new Error(NOT_LOADED)
    const summary = fromFeatures(features, column)
    if (layer.bbox === 'dynamic') summary.note = 'Read from the features in the preview’s view, so values elsewhere may be missing.'
    return summary
  }
  // GeoJSON and GeoParquet give every feature, as Export Data gets them
  const getFeatures = useStore.getState().layerFeatureGetters[layerId]
  if (!getFeatures) throw new Error("the preview couldn't load this layer")
  return fromFeatures(await getFeatures(), column)
}

const fromFeatures = (features: GeoJSON.Feature[], column: string): ColumnSummary => ({
  ...summarize(features.map((f) => [f.properties?.[column], 1])),
  geometry: geometryOf(features.map((f) => f.geometry?.type)),
})

// only the loaded tiles, plus what tippecanoe wrote about all of them
async function readTiles(
  map: MapLibreMap,
  layer: PMTilesVectorLayer | TilesVectorLayer,
  column: string,
  sourceLayer: string | undefined,
): Promise<ColumnSummary> {
  const metadata = (
    layer.type === 'pmtiles' ? await pmtilesMetadata(resolveLayerUrl(layer.url)).catch(() => null) : null
  ) as TileStats | null
  const tileset = metadata?.tilestats?.layers?.find((l) => l.layer === sourceLayer)
  const stats = tileset?.attributes?.find((a) => a.attribute === column)
  const features = map.querySourceFeatures(`src-${layer.id}`, sourceLayer ? { sourceLayer } : undefined)
  const listed = [...(stats?.values ?? []), stats?.min, stats?.max].filter((v) => v !== undefined)
  if (features.length === 0 && listed.length === 0) throw new Error(NOT_LOADED)
  const summary = summarize([
    ...features.map((f): [unknown, number] => [f.properties?.[column], 1]),
    ...[...new Set(listed)].map((v): [unknown, number] => [v, 1]),
  ])
  const complete = stats?.count !== undefined && stats.count <= (stats.values?.length ?? 0)
  return {
    ...summary,
    geometry: geometryOf([tileset?.geometry, ...features.map((f) => f.geometry.type)]),
    ...(complete ? {} : { note: 'Read from the tiles loaded in the preview, so values elsewhere may be missing.' }),
  }
}

async function readEsri(layer: EsriFeatureLayer, column: string): Promise<ColumnSummary> {
  const query = async (params: Record<string, unknown>) => {
    const search = new URLSearchParams({ where: layer.where ?? '1=1', f: 'json' })
    for (const [key, value] of Object.entries(params)) search.set(key, typeof value === 'string' ? value : JSON.stringify(value))
    const res = await fetch(`${layer.url}/query?${search}`)
    const json = (await res.json()) as {
      features?: { attributes: Record<string, unknown> }[]
      exceededTransferLimit?: boolean
      error?: { message?: string }
    }
    if (json.error) throw new Error(json.error.message || 'the service refused the query')
    return json
  }
  // some servers change the case of the names they send back
  const pick = (row: Record<string, unknown>, name: string) =>
    row[name] ?? Object.entries(row).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1]
  const stat = (statisticType: string, outStatisticFieldName: string) => ({
    statisticType,
    onStatisticField: column,
    outStatisticFieldName,
  })
  const groups = await query({
    groupByFieldsForStatistics: column,
    outStatistics: [stat('count', 'conness_n')],
    orderByFields: 'conness_n DESC',
  })
  const pairs = (groups.features ?? []).map(({ attributes }): [unknown, number] => [
    pick(attributes, column),
    // counting a column skips its nulls, so their group says 0
    Math.max(1, Number(pick(attributes, 'conness_n')) || 0),
  ])
  if (!groups.exceededTransferLimit) return summarize(pairs)
  // a cut-off list may miss the ends, which the ranges start from
  if (pairs.some(([value]) => typeof value === 'number')) {
    const ends = (await query({ outStatistics: [stat('min', 'conness_min'), stat('max', 'conness_max')] })).features?.[0]?.attributes ?? {}
    pairs.push([pick(ends, 'conness_min'), 1], [pick(ends, 'conness_max'), 1])
  }
  return { ...summarize(pairs), note: 'The service sent only its most common values, so quantile breaks are approximate.' }
}
