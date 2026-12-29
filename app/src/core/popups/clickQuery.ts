import type { Map as MapLibreMap, MapGeoJSONFeature, PointLike } from 'maplibre-gl'

interface ToleranceEntry {
  sublayerIds: string[]
  clickTolerance: number
}

// sublayers that exist now, grouped by tolerance. 0 is left out: the exact-pixel query covers it
export function toleranceGroups(
  entries: ToleranceEntry[],
  hasLayer: (id: string) => boolean,
): Map<number, string[]> {
  const groups = new Map<number, string[]>()
  for (const entry of entries) {
    if (entry.clickTolerance <= 0) continue
    const ids = entry.sublayerIds.filter(hasLayer)
    if (ids.length === 0) continue
    groups.set(entry.clickTolerance, [...(groups.get(entry.clickTolerance) ?? []), ...ids])
  }
  return groups
}

// the pixel under the click first, then whatever lies within each layer's tolerance.
// Always limited to the click sublayers, else the box also hits basemap fills
export function queryClick(
  map: MapLibreMap,
  point: { x: number; y: number },
  entries: ToleranceEntry[],
): MapGeoJSONFeature[] | null {
  const hasLayer = (id: string) => !!map.getLayer(id)
  const all = entries.flatMap((entry) => entry.sublayerIds).filter(hasLayer)
  // null when no click sublayer exists yet, so the click isn't ours
  if (all.length === 0) return null

  const found = map.queryRenderedFeatures(point as PointLike, { layers: all })
  for (const [tolerance, layers] of toleranceGroups(entries, hasLayer)) {
    const box: [PointLike, PointLike] = [
      [point.x - tolerance, point.y - tolerance],
      [point.x + tolerance, point.y + tolerance],
    ]
    found.push(...map.queryRenderedFeatures(box, { layers }))
  }
  return found
}
