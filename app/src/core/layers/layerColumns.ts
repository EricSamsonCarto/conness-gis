import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import type { LayerConfig } from '../types'
import { pmtilesMetadata } from './pmtilesProtocol'
import { resolveLayerUrl } from './resolveLayerUrl'

type TileFields = { vector_layers?: { id: string; fields?: Record<string, string> }[] }

// a layer's columns for the editor's pickers, read however its type can tell
export async function layerColumns(map: MapLibreMap, layerId: string, sourceLayer: string | undefined, layers: LayerConfig[]): Promise<string[]> {
  const layer = layers.find((l) => l.id === layerId)
  if (!layer) throw new Error("the preview doesn't have this layer yet. Click Refresh Settings first")
  const sorted = (names: Iterable<string>) => [...new Set(names)].sort((a, b) => a.localeCompare(b))

  if (layer.type === 'geojson') {
    const { layerColumns: geojsonColumns } = await import('../search/featureSearch')
    return geojsonColumns(layerId, layers)
  }
  if (layer.type === 'geoparquet') {
    const { describeGeoParquet } = await import('../duckdb/readGeo')
    // DuckDB runs in a worker, needs an absolute url
    const url = new URL(resolveLayerUrl(layer.url), location.href).href
    return sorted((await describeGeoParquet(url)).attrs.map((c) => c.name))
  }
  if (layer.type === 'esri') {
    if (layer.service !== 'feature') throw new Error('a map service has no columns to pick')
    const info = (await (await fetch(`${layer.url}?f=json`)).json()) as { fields?: { name: string }[] }
    return sorted((info.fields ?? []).map((f) => f.name))
  }
  if (layer.type === 'pmtiles' || layer.type === 'tiles') {
    if (layer.raster) throw new Error('image tiles have no columns')
    const metadata = (
      layer.type === 'pmtiles'
        ? await pmtilesMetadata(resolveLayerUrl(layer.url))
        : layer.url.includes('{z}')
          ? {}
          : await (await fetch(layer.url)).json()
    ) as TileFields
    const listed = metadata.vector_layers ?? []
    const own = sourceLayer ? listed.filter((v) => v.id === sourceLayer) : listed
    const names = own.flatMap((v) => Object.keys(v.fields ?? {}))
    if (names.length === 0) throw new Error("the tiles don't list their columns")
    return sorted(names)
  }
  // FlatGeobuf only knows what's loaded so far
  const names = (await loadedFeatures(map, layer.id)).flatMap((f) => Object.keys(f.properties ?? {}))
  if (names.length === 0) throw new Error(NOT_LOADED)
  return sorted(names)
}

export const NOT_LOADED = 'none of its features are loaded. Turn the layer on and move the preview to where it has some'

// what a GeoJSON source holds now, drawn at this zoom or not
export async function loadedFeatures(map: MapLibreMap, layerId: string): Promise<GeoJSON.Feature[]> {
  const data = await (map.getSource(`src-${layerId}`) as GeoJSONSource | undefined)?.getData()
  return data?.type === 'FeatureCollection' ? data.features : []
}
