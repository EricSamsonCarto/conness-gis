import type { Map as MapLibreMap, LngLatBoundsLike, StyleSpecification } from 'maplibre-gl'
import type { FeatureService } from 'esri-gl'
import type {
  EsriLayer,
  EsriFeatureLayer,
  EsriDynamicLayer,
  EsriTiledLayer,
  EsriVectorTileLayer,
  LayerFilterHandler,
} from '../../types'
import { addSublayers } from './sublayers'
import { addLabelLayer } from '../labels'
import { withLayerOpacity } from '../opacity'
import { recordStyleLayers } from '../layerOps'
import { boundsFromEsriExtent, isWebMercator } from '../esriExtent'
import {
  narrowZooms,
  serviceRoot,
  serviceStyleLayers,
  serviceStyleUrl,
  vectorSourceOptions,
  type VectorTileServiceInfo,
} from '../esriVectorTile'
import type { RegisteredLayer } from './geojson'
import { andWhere, toWhere } from '../../filters/compile'
import { cachedValues, sortDistinct } from '../../filters/values'
import { useStore } from '../../store'
import { startOpacity } from '../recordLayer'
import { scaleToZoom } from '../scaleZoom'

// esri-gl types its own MapLibre Map, the same object at runtime
// lazy, so apps without esri never download it
type EsriMap = ConstructorParameters<typeof FeatureService>[1]
const asEsriMap = (m: MapLibreMap): EsriMap => m as unknown as EsriMap

function addEsriFeatureLayer(
  map: MapLibreMap,
  layer: EsriFeatureLayer,
): RegisteredLayer {
  const sourceId = `src-${layer.id}`

  const sublayerIds: string[] = []
  // set on teardown, a late result can land after the next registration
  let stale = false

  // the service's scale range unless the layer sets zooms, as ArcGIS does
  // a big layer's minScale stops tile-by-tile queries zoomed out
  let minZoom = layer.minZoom
  let maxZoom = layer.maxZoom
  const range = fetch(`${layer.url}?f=json`)
    .then((res) => res.json() as Promise<{ minScale?: unknown; maxScale?: unknown }>)
    .then(
      (info) => {
        minZoom ??= scaleToZoom(info.minScale)
        maxZoom ??= scaleToZoom(info.maxScale)
      },
      () => undefined,
    )

  let service: FeatureService | undefined
  const created = Promise.all([import('esri-gl'), range]).then(([{ FeatureService }]) => {
    if (stale) return undefined
    service = new FeatureService(sourceId, asEsriMap(map), {
      url: layer.url,
      ...(layer.where ? { where: layer.where } : {}),
      ...(minZoom !== undefined ? { minZoom } : {}),
    })
    return service
  }, esriLoadFailed(layer.id))

  void created.then(async (service) => {
    if (!service) return
    await service.sourceReady
    if (stale || !map.getSource(sourceId)) return
    // read now, the user may have toggled it meanwhile
    const visible = useStore.getState().layerMetadata[layer.id]?.visible ?? layer.visible ?? true
    const visibility: 'visible' | 'none' = visible ? 'visible' : 'none'
    const opacity = startOpacity(layer)
    if (layer.symbology) {
      sublayerIds.push(
        ...addSublayers(map, {
          layerId: layer.id,
          sourceId,
          symbology: layer.symbology,
          geometryType: layer.geometryType,
          visibility,
          opacity,
          minZoom,
          maxZoom,
          label: layer.label,
        }),
      )
    } else {
      // no symbology means the service's ArcGIS renderer
      const style = await service.getStyle()
      if (stale) return
      const id = `${layer.id}-${suffixForEsriType(style.type)}`
      const type = style.type as 'circle' | 'line' | 'fill'
      map.addLayer({
        id,
        type,
        source: sourceId,
        paint: withLayerOpacity(id, type, (style.paint ?? {}) as Record<string, unknown>, opacity),
        layout: { ...(style.layout ?? {}), visibility },
        ...(minZoom !== undefined ? { minzoom: minZoom } : {}),
        ...(maxZoom !== undefined ? { maxzoom: maxZoom } : {}),
      } as Parameters<MapLibreMap['addLayer']>[0])
      sublayerIds.push(id)
      if (layer.label) {
        const labelId = addLabelLayer(map, {
          layerId: layer.id,
          sourceId,
          label: layer.label,
          visibility,
          opacity,
          minZoom,
          maxZoom,
        })
        if (labelId) sublayerIds.push(labelId)
      }
    }
  })

  const currentWhere = (): string =>
    andWhere(layer.where, toWhere(useStore.getState().layerFilters[layer.id])) ?? '1=1'

  // the server reprojects (outSR), serviceMetadata.extent is often native
  // same where as the tiles, so it fits the filtered features
  const getBounds = async (): Promise<LngLatBoundsLike | undefined> => {
    try {
      const params = new URLSearchParams({
        where: currentWhere(),
        outSR: '4326',
        returnExtentOnly: 'true',
        f: 'json',
      })
      const res = await fetch(`${layer.url}/query?${params}`)
      const json = (await res.json()) as Record<string, unknown>
      return boundsFromEsriExtent(json.extent)
    } catch {
      return undefined
    }
  }

  // server-side through esri-gl's where, so default-styled layers filter
  // values query the layer's own `where`, not the user filter
  const filter: LayerFilterHandler | undefined = layer.filters?.length
    ? {
        apply: (state) => {
          const where = andWhere(layer.where, toWhere(state))
          void created.then(async (service) => {
            if (!service) return
            await service.sourceReady
            if (where) service.setWhere(where)
            else service.clearWhere()
          })
        },
        getValues: (column) =>
          cachedValues(layer.id, column, async () => {
            const params = new URLSearchParams({
              where: layer.where ?? '1=1',
              outFields: column,
              returnDistinctValues: 'true',
              returnGeometry: 'false',
              orderByFields: column,
              f: 'json',
            })
            const res = await fetch(`${layer.url}/query?${params}`)
            const json = (await res.json()) as {
              features?: { attributes?: Record<string, unknown> }[]
              error?: { message?: string }
            }
            if (json.error) {
              throw new Error(json.error.message ?? 'ArcGIS query failed')
            }
            return sortDistinct((json.features ?? []).map((f) => f.attributes?.[column]))
          }),
      }
    : undefined

  return {
    id: layer.id,
    sourceId,
    sublayerIds,
    teardown: () => {
      stale = true
      removeLayers(map, sublayerIds)
      service?.remove()
    },
    getBounds,
    filter,
  }
}

function esriLoadFailed(layerId: string) {
  return (err: unknown): undefined => {
    console.warn(
      `[conness-gis] Layer "${layerId}": couldn't load esri-gl: ${err instanceof Error ? err.message : String(err)}`,
    )
    return undefined
  }
}

// must run before service.remove(): MapLibre won't drop a source in use
function removeLayers(map: MapLibreMap, ids: string[]): void {
  for (const id of ids) if (map.getLayer(id)) map.removeLayer(id)
}

function suffixForEsriType(t: string): 'fill' | 'line' | 'point' {
  if (t === 'fill') return 'fill'
  if (t === 'line') return 'line'
  return 'point'
}

function addEsriRasterLayer(
  map: MapLibreMap,
  layer: EsriDynamicLayer | EsriTiledLayer,
): RegisteredLayer {
  const sourceId = `src-${layer.id}`
  const rasterId = `${layer.id}-raster`
  // holds the stack slot (rasters register first) until esri-gl loads
  const slotId = `${layer.id}-slot`
  map.addLayer({ id: slotId, type: 'background', layout: { visibility: 'none' } })

  const zoomRange: { minzoom?: number; maxzoom?: number } = {}
  if (layer.minZoom !== undefined) zoomRange.minzoom = layer.minZoom
  if (layer.maxZoom !== undefined) zoomRange.maxzoom = layer.maxZoom

  let stale = false
  let service: { remove: () => void; getMetadata: () => Promise<unknown> } | undefined
  const created = import('esri-gl').then(({ DynamicMapService, TiledMapService }) => {
    if (stale) return undefined
    service =
      layer.service === 'dynamic'
        ? new DynamicMapService(sourceId, asEsriMap(map), {
            url: layer.url,
            ...(layer.layers ? { layers: layer.layers } : {}),
          })
        : new TiledMapService(sourceId, asEsriMap(map), { url: layer.url })
    // read now, the user may have toggled it meanwhile
    const visible = useStore.getState().layerMetadata[layer.id]?.visible ?? layer.visible ?? true
    map.addLayer(
      {
        id: rasterId,
        type: 'raster',
        source: sourceId,
        paint: { 'raster-opacity': startOpacity(layer) },
        layout: { visibility: visible ? 'visible' : 'none' },
        ...zoomRange,
      },
      slotId,
    )
    return service
  }, esriLoadFailed(layer.id))

  // map-service JSON uses `fullExtent`, sometimes `extent`
  const getBounds = async (): Promise<LngLatBoundsLike | undefined> => {
    try {
      const service = await created
      if (!service) return undefined
      const metadata = (await service.getMetadata()) as Record<string, unknown>
      return boundsFromEsriExtent(metadata.fullExtent ?? metadata.extent)
    } catch {
      return undefined
    }
  }

  return {
    id: layer.id,
    sourceId,
    sublayerIds: [rasterId],
    teardown: () => {
      stale = true
      removeLayers(map, [rasterId, slotId])
      service?.remove()
    },
    getBounds,
  }
}

// ArcGIS answers an error with a 200
async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  const json = (await res.json()) as T & { error?: { message?: string } }
  if (json.error) throw new Error(json.error.message ?? 'ArcGIS error')
  return json
}

function addEsriVectorTileLayer(map: MapLibreMap, layer: EsriVectorTileLayer): RegisteredLayer {
  const sourceId = `src-${layer.id}`
  const url = serviceRoot(layer.url)
  // holds the stack slot until the service's style arrives, and moves with it
  const slotId = `${layer.id}-slot`
  map.addLayer({ id: slotId, type: 'background', layout: { visibility: 'none' } })
  const sublayerIds = [slotId]

  let stale = false
  let service: { remove: () => void } | undefined
  // without it the source still works, it only asks for tiles that aren't there
  const info = getJson<VectorTileServiceInfo>(`${url}?f=json`).catch(() => undefined)
  const style = getJson<StyleSpecification>(serviceStyleUrl(url))

  const draw = async () => {
    // the source goes on even if the style fails, the loading overlay waits for it
    const [{ VectorTileService }, about, loaded] = await Promise.all([
      import('esri-gl'),
      info,
      style.catch((err: unknown) => (err instanceof Error ? err : new Error(String(err)))),
    ])
    if (stale) return
    service = new VectorTileService(sourceId, asEsriMap(map), { url }, vectorSourceOptions(about))
    if (loaded instanceof Error) throw loaded
    if (about?.tileInfo && !isWebMercator(about.tileInfo.spatialReference)) {
      throw new Error("its tiles aren't in Web Mercator, the only projection the map draws")
    }
    const { layers, sprite } = serviceStyleLayers(loaded, { layerId: layer.id, sourceId, url })
    if (sprite && !map.getSprite().some((s) => s.id === sourceId)) map.addSprite(sourceId, sprite)
    // read now, the user may have toggled it meanwhile
    const visible = useStore.getState().layerMetadata[layer.id]?.visible ?? layer.visible ?? true
    const opacity = startOpacity(layer)
    for (const l of layers) {
      const [minzoom, maxzoom] = narrowZooms(l, layer.minZoom, layer.maxZoom)
      map.addLayer(
        {
          ...l,
          minzoom,
          maxzoom,
          paint: withLayerOpacity(l.id, l.type, (l.paint ?? {}) as Record<string, unknown>, opacity),
          layout: { ...l.layout, visibility: visible ? 'visible' : 'none' },
        } as Parameters<MapLibreMap['addLayer']>[0],
        slotId,
      )
      sublayerIds.push(l.id)
    }
    recordStyleLayers(layer.id, layers)
  }

  return {
    id: layer.id,
    sourceId,
    sublayerIds,
    ready: draw().catch((err: unknown) => {
      console.warn(
        `[conness-gis] Layer "${layer.id}": couldn't draw its vector tile service: ${err instanceof Error ? err.message : String(err)}`,
      )
    }),
    teardown: () => {
      stale = true
      recordStyleLayers(layer.id, [])
      // no slot when the map itself is already gone, and getSprite throws then
      // a basemap switch drops the sprite from the list but keeps its images
      if (map.getLayer(slotId) && map.getSprite().some((s) => s.id === sourceId)) map.removeSprite(sourceId)
      removeLayers(map, sublayerIds)
      service?.remove()
    },
    getBounds: async () => boundsFromEsriExtent((await info)?.fullExtent),
  }
}

export function addEsriLayer(map: MapLibreMap, layer: EsriLayer): RegisteredLayer {
  switch (layer.service) {
    case 'feature':
      return addEsriFeatureLayer(map, layer)
    case 'dynamic':
    case 'tiled':
      return addEsriRasterLayer(map, layer)
    case 'vector-tile':
      return addEsriVectorTileLayer(map, layer)
    default: {
      const exhaustive: never = layer
      throw new Error(`Unknown esri service: ${JSON.stringify(exhaustive)}`)
    }
  }
}

export function isEsriRaster(layer: EsriLayer): boolean {
  return layer.service === 'dynamic' || layer.service === 'tiled'
}
