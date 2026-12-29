import type { Map as MapLibreMap } from 'maplibre-gl'

export interface UrlView {
  center: [number, number]
  zoom: number
  bearing: number
  pitch: number
}

const NUMBER = /^-?\d+(\.\d+)?$/
// MapLibre's own hash limits: a tilt past this isn't a real view
const MAX_PITCH = 85
const MAX_ZOOM = 24
// writes wait this long after the camera stops, Safari caps history updates
const WRITE_DELAY_MS = 300

// "#zoom/lat/lng", plus "/bearing" and "/pitch" when they're not 0. null for anything else
export function parseHash(hash: string): UrlView | null {
  const parts = hash.replace(/^#/, '').split('/')
  if (parts.length < 3 || parts.length > 5) return null
  if (!parts.every((p) => NUMBER.test(p))) return null
  const [zoom, lat, lng, bearing = 0, pitch = 0] = parts.map(Number)
  if (zoom < 0 || zoom > MAX_ZOOM) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  if (pitch < 0 || pitch > MAX_PITCH) return null
  return { center: [lng, lat], zoom, bearing, pitch }
}

const trim = (n: number, places: number) => String(Number(n.toFixed(places)))

export function formatHash({ center, zoom, bearing, pitch }: UrlView): string {
  const head = `#${trim(zoom, 2)}/${trim(center[1], 5)}/${trim(center[0], 5)}`
  if (bearing === 0 && pitch === 0) return head
  return `${head}/${trim(bearing, 1)}${pitch === 0 ? '' : `/${trim(pitch, 1)}`}`
}

// the view in the page's URL, null when there isn't a good one
export function readUrlView(): UrlView | null {
  return parseHash(location.hash)
}

function currentView(map: MapLibreMap): UrlView {
  const { lng, lat } = map.getCenter().wrap()
  return { center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }
}

// keeps the URL's hash on the map's view, and the map on the hash when it's edited.
// `ignoreMove` skips moves the app makes on its own (the globe's spin)
export function startUrlPosition(map: MapLibreMap, ignoreMove: () => boolean): () => void {
  let written = ''
  let timer: ReturnType<typeof setTimeout> | null = null

  const write = () => {
    timer = null
    const next = formatHash(currentView(map))
    if (next === written) return
    written = next
    try {
      history.replaceState(history.state, '', `${location.pathname}${location.search}${next}`)
    } catch {
      // some embeds block history updates
    }
  }
  const schedule = () => {
    if (ignoreMove()) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(write, WRITE_DELAY_MS)
  }
  const onHashChange = () => {
    if (location.hash === written) return
    const view = parseHash(location.hash)
    if (view) map.jumpTo(view)
  }

  map.on('moveend', schedule)
  window.addEventListener('hashchange', onHashChange)
  // so a link copied before any move still opens here
  if (map.loaded()) write()
  else map.once('load', write)

  return () => {
    map.off('moveend', schedule)
    window.removeEventListener('hashchange', onHashChange)
    if (timer) clearTimeout(timer)
  }
}
