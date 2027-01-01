import type { LngLatBoundsLike } from 'maplibre-gl'

const WEB_MERCATOR_WKIDS = new Set([3857, 102100, 102113, 900913, 3785])
const EARTH_RADIUS_M = 6378137

type SpatialReference = { wkid?: number; latestWkid?: number }

export function isWebMercator(sr: SpatialReference | undefined): boolean {
  return WEB_MERCATOR_WKIDS.has(sr?.latestWkid ?? sr?.wkid ?? 0)
}

// Web Mercator extents are converted, other projected CRSs are left
// for isValidLngLatBounds to reject
export function boundsFromEsriExtent(value: unknown): LngLatBoundsLike | undefined {
  if (!value || typeof value !== 'object') return undefined
  const e = value as Record<string, unknown>
  if (
    typeof e.xmin === 'number' &&
    typeof e.ymin === 'number' &&
    typeof e.xmax === 'number' &&
    typeof e.ymax === 'number'
  ) {
    if (!isWebMercator(e.spatialReference as SpatialReference | undefined)) {
      return [e.xmin, e.ymin, e.xmax, e.ymax]
    }
    const [west, south] = mercatorToLngLat(e.xmin, e.ymin)
    const [east, north] = mercatorToLngLat(e.xmax, e.ymax)
    return [west, south, east, north]
  }
  return undefined
}

// clamped, world extents land a hair past ±180
function mercatorToLngLat(x: number, y: number): [number, number] {
  const lng = Math.max(-180, Math.min(180, (x / EARTH_RADIUS_M) * (180 / Math.PI)))
  const lat = (2 * Math.atan(Math.exp(y / EARTH_RADIUS_M)) - Math.PI / 2) * (180 / Math.PI)
  return [lng, lat]
}
