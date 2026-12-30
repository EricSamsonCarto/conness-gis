import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_LOOK } from '../layers/rawParts.ts'
import { fromSimple, legendForRaw } from './rawLegend.ts'

const match = (a: string, b: string) => ['match', ['get', 'kind'], 'a', a, 'b', b, '#999']
const ramp = ['interpolate', ['linear'], ['get', 'n'], 0, 'white', 10, 'black']

test('one-object paint reads as before', () => {
  assert.deepEqual(legendForRaw({ kind: 'raw', paint: { 'circle-color': match('red', 'blue') } }, undefined), {
    kind: 'categories',
    entries: [
      { label: 'a', color: 'red' },
      { label: 'b', color: 'blue' },
    ],
    geometryType: 'point',
    description: undefined,
    sizes: undefined,
  })
  assert.equal(legendForRaw({ kind: 'raw' }, 'point').kind, 'unknown')
})

test('geometries with the same categories share one list, with all their sizes', () => {
  const swatch = legendForRaw(
    {
      kind: 'raw',
      description: 'Kind',
      paint: {
        point: { 'circle-color': match('red', 'blue'), 'circle-radius': ['interpolate', ['linear'], ['get', 'n'], 0, 2, 10, 8] },
        line: { 'line-color': match('red', 'blue'), 'line-width': ['interpolate', ['linear'], ['get', 'n'], 0, 1, 10, 4] },
        polygon: { 'fill-color': match('red', 'blue') },
      },
    },
    undefined,
  )
  assert.ok(swatch.kind === 'categories')
  assert.equal(swatch.entries.length, 2)
  assert.equal(swatch.geometryType, undefined)
  assert.equal(swatch.mixed, true)
  assert.equal(swatch.description, 'Kind')
  assert.deepEqual(swatch.sizes?.map((s) => s.kind), ['dot', 'line'])
})

test('the same ramp is one bar, the same color one swatch', () => {
  const all = (color: unknown) =>
    legendForRaw({ kind: 'raw', paint: { point: { 'circle-color': color }, line: { 'line-color': color }, polygon: { 'fill-color': color } } }, undefined)
  assert.equal(all(ramp).kind, 'gradient')
  const single = all('red')
  assert.ok(single.kind === 'single')
  // no one geometry, so the swatch shows all three
  assert.equal(single.geometryType, undefined)
})

test('different colors give one block per geometry', () => {
  const paint = {
    polygon: { 'fill-color': ramp },
    point: { 'circle-color': match('red', 'blue') },
    line: { 'line-color': 'green' },
  }
  const swatch = legendForRaw({ kind: 'raw', description: 'Kind', paint }, undefined)
  assert.ok(swatch.kind === 'parts')
  assert.deepEqual(
    swatch.parts.map((p) => [p.geometry, p.swatch.kind]),
    [
      ['point', 'categories'],
      ['line', 'single'],
      ['polygon', 'gradient'],
    ],
  )
  assert.equal(swatch.description, 'Kind')
  // a known geometry shows only its own part
  assert.equal(legendForRaw({ kind: 'raw', paint }, 'polygon').kind, 'gradient')
})

test('a geometry without a part shows the default look', () => {
  const swatch = legendForRaw({ kind: 'raw', paint: { point: { 'circle-color': match('red', 'blue') } } }, undefined)
  assert.ok(swatch.kind === 'parts')
  assert.deepEqual(swatch.parts.map((p) => p.swatch.kind), ['categories', 'single', 'single'])
  const line = swatch.parts[1].swatch
  assert.deepEqual(line, fromSimple(DEFAULT_LOOK, 'line'))
  // tiles can turn out to hold only a geometry the paint leaves out
  assert.deepEqual(legendForRaw({ kind: 'raw', paint: { point: {} } }, 'line'), line)
})

test('an explicit legend wins, with all three shapes', () => {
  const swatch = legendForRaw(
    {
      kind: 'raw',
      paint: { point: { 'circle-color': 'red' }, line: { 'line-color': 'blue' } },
      legend: { kind: 'categories', entries: [{ label: 'x', color: 'red' }] },
    },
    undefined,
  )
  assert.ok(swatch.kind === 'categories')
  assert.equal(swatch.mixed, true)
})

test('a step is a swatch per class, in one-object paint and in a part', () => {
  const step = ['step', ['get', 'n'], 'white', 5, 'black']
  const entries = [
    { label: '< 5', color: 'white' },
    { label: '≥ 5', color: 'black' },
  ]
  const one = legendForRaw({ kind: 'raw', paint: { 'line-color': step } }, undefined)
  assert.ok(one.kind === 'categories')
  assert.deepEqual([one.entries, one.geometryType], [entries, 'line'])

  const paint = { point: { 'circle-color': step }, line: { 'line-color': step }, polygon: { 'fill-color': step } }
  const shared = legendForRaw({ kind: 'raw', paint }, undefined)
  assert.ok(shared.kind === 'categories')
  assert.deepEqual([shared.entries, shared.mixed], [entries, true])

  const split = legendForRaw({ kind: 'raw', paint: { ...paint, line: { 'line-color': 'green' } } }, undefined)
  assert.ok(split.kind === 'parts')
  assert.deepEqual(split.parts.map((p) => p.swatch.kind), ['categories', 'single', 'categories'])
  const point = legendForRaw({ kind: 'raw', paint }, 'point')
  assert.deepEqual(point.kind === 'categories' && point.entries, entries)
})
