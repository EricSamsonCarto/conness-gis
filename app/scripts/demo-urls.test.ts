import { test } from 'node:test'
import assert from 'node:assert/strict'
import { overtureUrl, releasesNewestFirst, remoteDataUrls, withOvertureRelease } from './demo-urls.ts'

const link = (release: string) => ({ rel: 'child', href: `https://stac.overturemaps.org/${release}/catalog.json` })

test('releases come newest first, whatever order the catalog lists them in', () => {
  const catalog = { links: [{ rel: 'root', href: 'https://stac.overturemaps.org/catalog.json' }, link('2026-11-18.0'), link('2026-12-16.0'), link('2026-12-16.1'), { rel: 'alternate', href: './latest.ddb' }] }
  assert.deepEqual(releasesNewestFirst(catalog), ['2026-12-16.1', '2026-12-16.0', '2026-11-18.0'])
})

test('the places file lives under the release date', () => {
  assert.equal(overtureUrl('2026-12-16.0'), 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-12-16.0/places.pmtiles')
})

test('only the date in the Overture URL changes', () => {
  const text = '{ "url": "https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-09-23.0/places.pmtiles", "visible": false }'
  assert.equal(
    withOvertureRelease(text, '2026-12-16.0'),
    '{ "url": "https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-12-16.0/places.pmtiles", "visible": false }',
  )
})

test('no Overture URL means nothing to update', () => {
  assert.equal(withOvertureRelease('{ "url": "./layers/a.geojson" }', '2026-12-16.0'), null)
})

test('remote data files are listed once, without templates, services or local files', () => {
  const layers = [
    { url: 'https://example.com/a.pmtiles' },
    { url: 'https://example.com/a.pmtiles' },
    { url: 'https://example.com/b.geojson?x=1' },
    { url: './layers/c.geojson' },
    { url: 'https://example.com/tiles/{z}/{x}/{y}.pbf' },
    { url: 'https://services.arcgis.com/x/rest/services/Y/FeatureServer/0' },
    { sourceLayers: [{ url: 'https://example.com/d.fgb' }] },
  ]
  assert.deepEqual(remoteDataUrls(layers), ['https://example.com/a.pmtiles', 'https://example.com/b.geojson?x=1', 'https://example.com/d.fgb'])
})
