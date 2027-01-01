import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { StyleSpecification } from 'maplibre-gl'
import { narrowZooms, serviceStyleLayers, serviceStyleUrl, vectorSourceOptions } from './esriVectorTile.ts'
import { serviceGlyphsRequest } from './serviceFonts.ts'
import { scaled } from './opacity.ts'
import { layerConfigSchema } from '../schema/layers.ts'

const URL = 'https://tiles.arcgis.com/tiles/x/arcgis/rest/services/Parcels/VectorTileServer'

test('schema: the URL ends in VectorTileServer, and fields it does not support are unknown', () => {
  const layer = { id: 'p', name: 'Parcels', type: 'esri', service: 'vector-tile', url: URL }
  const ok = (extra: object) => layerConfigSchema.safeParse({ ...layer, ...extra }).success
  assert.ok(ok({}))
  assert.ok(ok({ url: `${URL}/`, esriOpacity: 0.5, minZoom: 10, legend: { kind: 'hidden' } }))
  assert.ok(!ok({ url: URL.replace('VectorTileServer', 'MapServer') }))
  assert.ok(!ok({ url: `${URL}?f=json` }))
  assert.ok(!ok({ url: `${URL}/resources/styles/root.json` }))
  assert.ok(!ok({ service: 'vector-tiles' }))
  assert.ok(!ok({ symbology: { kind: 'simple', color: '#fff' } }))
  assert.ok(!ok({ popup: {} }))
  assert.ok(!ok({ filters: [] }))
})

test('vectorSourceOptions: zooms from the scales, bounds in degrees, attribution', () => {
  const lods = Array.from({ length: 23 }, (_, level) => ({ level, scale: 295828763.7957775 / 2 ** level }))
  const options = vectorSourceOptions({
    copyrightText: 'County',
    minScale: 144447.638572,
    maxzoom: 20,
    fullExtent: { xmin: -10052752.27, ymin: 4161579.67, xmax: -9088893.19, ymax: 4394331.92, spatialReference: { wkid: 102100, latestWkid: 3857 } },
    tileInfo: { lods },
  })
  assert.equal(options.minzoom, 11)
  assert.equal(options.maxzoom, 20)
  assert.equal(options.attribution, 'County')
  assert.deepEqual(options.bounds?.map((n) => Math.round(n * 10) / 10), [-90.3, 35, -81.6, 36.7])
  // no scale limit, and no answer at all
  assert.deepEqual(vectorSourceOptions({ minScale: 0, tileInfo: { lods } }), { maxzoom: 22 })
  assert.deepEqual(vectorSourceOptions(undefined), {})
})

const style = {
  version: 8,
  sprite: '../sprites/sprite',
  glyphs: '../fonts/{fontstack}/{range}.pbf',
  sources: { esri: { type: 'vector', url: '../../' } },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#fff' } },
    { id: 'off', type: 'line', source: 'esri', 'source-layer': 'a', layout: { visibility: 'none' } },
    { id: 'lots', type: 'fill', source: 'esri', 'source-layer': 'a', filter: ['==', '_symbol', 0], minzoom: 11, paint: { 'fill-pattern': 'a/1' } },
    {
      id: 'names',
      type: 'symbol',
      source: 'esri',
      'source-layer': 'a/label',
      layout: { 'icon-image': { stops: [[5, 'x'], [9, 'y']] }, 'text-font': { stops: [[5, ['Arial Bold', 'Arial Unicode MS Bold']]] } },
    },
  ],
} as unknown as StyleSpecification

test('serviceStyleLayers: every drawn layer, on our source, with the service icons and fonts', () => {
  const { layers, sprite } = serviceStyleLayers(style, { layerId: 'p', sourceId: 'src-p', url: `${URL}/` })
  assert.equal(sprite, `${URL}/resources/sprites/sprite`)
  assert.deepEqual(layers.map((l) => l.id), ['p/lots', 'p/names'])
  assert.deepEqual(layers[0], {
    id: 'p/lots',
    type: 'fill',
    source: 'src-p',
    'source-layer': 'a',
    filter: ['==', '_symbol', 0],
    minzoom: 11,
    paint: { 'fill-pattern': 'src-p:a/1' },
    layout: {},
  })
  const layout = layers[1].layout as Record<string, { stops: [number, unknown][] }>
  assert.deepEqual(layout['icon-image'].stops, [[5, 'src-p:x'], [9, 'src-p:y']])
  // the first font only, asked for from the service
  const [font, ...others] = layout['text-font'].stops[0][1] as string[]
  assert.deepEqual(others, [])
  assert.deepEqual(serviceGlyphsRequest(`https://basemap.org/fonts/${font}/0-255.pbf?key=k`, 'Glyphs'), {
    url: `${URL}/resources/fonts/Arial%20Bold/0-255.pbf`,
  })
})

test('serviceGlyphsRequest: leaves every other request alone', () => {
  assert.equal(serviceGlyphsRequest('https://basemap.org/fonts/Noto Sans Regular/0-255.pbf', 'Glyphs'), undefined)
  assert.equal(serviceGlyphsRequest('https://x.org/service-0_a/0-255', 'Tile'), undefined)
  assert.equal(serviceGlyphsRequest('https://x.org/fonts/service-99_a/0-255.pbf', 'Glyphs'), undefined)
})

test('serviceStyleUrl: a trailing slash makes no difference', () => {
  assert.equal(serviceStyleUrl(`${URL}/`), `${URL}/resources/styles/root.json`)
})

test('narrowZooms: a zoom range only narrows the zooms the style has', () => {
  assert.deepEqual(narrowZooms({ minzoom: 11, maxzoom: 20 }, undefined, undefined), [11, 20])
  assert.deepEqual(narrowZooms({ minzoom: 11 }, 5, 14), [11, 14])
  assert.deepEqual(narrowZooms({}, 5, undefined), [5, 24])
})

test('scaled: Esri { stops } are scaled stop by stop', () => {
  assert.deepEqual(scaled({ stops: [[9, 0.5], [12, 1]] }, 0.5), { stops: [[9, 0.25], [12, 0.5]] })
})
