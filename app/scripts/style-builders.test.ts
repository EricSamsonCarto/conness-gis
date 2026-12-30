import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPropertyExpression, latest } from '@maplibre/maplibre-gl-style-spec'
import { summarize } from '../src/core/layers/columnSummary.ts'
import { geometryFromRawPaint, rawParts } from '../src/core/layers/rawParts.ts'
import {
  CATEGORY_COLORS,
  categoryEntry,
  classBreaks,
  entryName,
  lookOf,
  methodOf,
  numberEntry,
  OTHER_COLOR,
  rampColors,
  rampOf,
  readStyle,
  smoothStops,
  withColor,
} from '../editor/edits/styleBuilders.ts'

const counted = (...values: unknown[]) => summarize(values.map((v): [unknown, number] => [v, 1]))
const look = lookOf({ kind: 'simple', color: '#000000', radius: 7 }, 'point')
const point = { geometry: 'point' as const, look }

// the color MapLibre itself gives a feature
function colorOf(expression: unknown, properties: Record<string, unknown>): string {
  const made = createPropertyExpression(expression, 'circle-color', latest.paint_circle['circle-color'] as never)
  assert.equal(made.result, 'success', JSON.stringify(made.value))
  const { r, g, b } = (made.value as { evaluate: (...args: unknown[]) => { r: number; g: number; b: number } }).evaluate({ zoom: 5 }, { type: 1, properties })
  return `#${[r, g, b].map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('')}`
}

test('categoryEntry: a match with a color each, read back as rows', () => {
  const entry = categoryEntry({ ...point, column: 'kind', summary: counted('b', 'a', 'a') })
  const [a, b] = CATEGORY_COLORS
  assert.deepEqual(entry.paint['circle-color'], ['match', ['get', 'kind'], 'a', a, 'b', b, OTHER_COLOR])
  assert.equal(entry.paint['circle-radius'], 7)
  // every value has a color, so the legend reads the paint
  assert.equal(entry.legend, undefined)
  const built = readStyle(entry)!
  assert.equal(built.column, 'kind')
  assert.deepEqual(built.rows.map((r) => [r.label, r.color]), [['a', a], ['b', b]])
  assert.equal(built.rest, OTHER_COLOR)
})

test('categoryEntry: values past the count, or none at all, are Other in the legend', () => {
  const entry = categoryEntry({ ...point, column: 'kind', summary: counted('a', 'a', 'b', 'b', 'c'), count: 2 })
  assert.deepEqual(entry.legend?.entries?.map((e) => e.label), ['a', 'b', 'Other'])
  assert.equal(colorOf(entry.paint['circle-color'], { kind: 'c' }), OTHER_COLOR)
  assert.equal(categoryEntry({ ...point, column: 'kind', summary: counted('a', null) }).legend?.entries?.at(-1)?.label, 'Other')
})

test('categoryEntry: whole numbers, decimals and true/false all match in MapLibre', () => {
  for (const values of [[3, 1, 2], [1.5, 2], [true, false], ['a', 1]]) {
    const entry = categoryEntry({ ...point, column: 'v', summary: counted(...values) })
    const rows = readStyle(entry)!.rows
    for (const v of values) assert.equal(colorOf(entry.paint['circle-color'], { v }), rows.find((r) => r.label === String(v))!.color)
  }
  assert.deepEqual(readStyle(categoryEntry({ ...point, column: 'v', summary: counted(3, 1, 2) }))!.rows.map((r) => r.label), ['1', '2', '3'])
})

test('categoryEntry: kept colors stay with their values and are not given twice', () => {
  const entry = categoryEntry({ ...point, column: 'k', summary: counted('a', 'a', 'b'), keep: new Map([['b', CATEGORY_COLORS[0]]]) })
  assert.deepEqual(readStyle(entry)!.rows.map((r) => r.color), [CATEGORY_COLORS[1], CATEGORY_COLORS[0]])
})

test('category colors: one for each of the 30 values, no repeats', () => {
  assert.ok(new Set(CATEGORY_COLORS).size >= 30)
  assert.ok(CATEGORY_COLORS.every((c) => /^#[0-9a-f]{6}$/.test(c)))
})

test('classBreaks: equal intervals are even and tidy, quantiles hold as many features each', () => {
  assert.deepEqual(classBreaks([0, 3, 10], 5, 'equal'), [2, 4, 6, 8])
  assert.deepEqual(classBreaks([12.3456, 50_617_283], 5, 'equal'), [10_000_000, 20_000_000, 30_000_000, 40_000_000])
  assert.deepEqual(classBreaks([1, 2, 3, 4, 5, 6, 7, 1000], 4, 'quantile'), [3, 5, 7])
})

test('classBreaks: repeated values give fewer quantiles, one value gives none', () => {
  assert.deepEqual(classBreaks([0, 0, 0, 0, 0, 0, 5, 9], 4, 'quantile'), [5])
  assert.deepEqual(classBreaks([4, 4, 4], 5, 'equal'), [])
  assert.deepEqual(classBreaks([4, 4, 4], 5, 'quantile'), [])
  assert.deepEqual(classBreaks([], 5, 'equal'), [])
})

test('smoothStops: from the lowest value to the highest', () => {
  assert.deepEqual(smoothStops([0, 1, 10], 3, 'equal'), [0, 5, 10])
  assert.deepEqual(smoothStops([0, 1, 10], 3, 'quantile'), [0, 1, 10])
})

test('numberEntry: a step for ranges, a value on a break starts the next one', () => {
  const entry = numberEntry({ ...point, column: 'n', summary: counted(0, 5, 10), classes: 2 })!
  const [low, high] = rampColors('Blue', 2)
  assert.deepEqual(entry.paint['circle-color'], ['step', ['get', 'n'], low, 5, high])
  assert.equal(entry.legend, undefined)
  assert.equal(colorOf(entry.paint['circle-color'], { n: 4.9 }), low)
  assert.equal(colorOf(entry.paint['circle-color'], { n: 5 }), high)
})

test('numberEntry: smooth is an interpolate', () => {
  const entry = numberEntry({ ...point, column: 'n', summary: counted(0, 10), classes: 3, smooth: true, ramp: 'Viridis' })!
  const [a, b, c] = rampColors('Viridis', 3)
  assert.deepEqual(entry.paint['circle-color'], ['interpolate', ['linear'], ['get', 'n'], 0, a, 5, b, 10, c])
  assert.equal(colorOf(entry.paint['circle-color'], { n: 10 }), c)
})

test('numberEntry: features without a number get No data, in the legend too', () => {
  for (const smooth of [false, true]) {
    const entry = numberEntry({ ...point, column: 'n', summary: counted(0, 10, null, 'n/a'), classes: 2, smooth })!
    for (const n of [null, 'n/a', undefined]) assert.equal(colorOf(entry.paint['circle-color'], { n }), OTHER_COLOR)
    assert.equal(colorOf(entry.paint['circle-color'], { n: 0 }), rampColors('Blue', 2)[0])
    assert.equal(readStyle(entry)!.rest, OTHER_COLOR)
    if (!smooth) assert.deepEqual(entry.legend?.entries?.map((e) => e.label), ['< 5', '≥ 5', 'No data'])
  }
  assert.equal(numberEntry({ ...point, column: 'n', summary: counted(3, 3) }), null)
})

test('withColor: changes the paint and the legend beside it, on a copy', () => {
  const entry = numberEntry({ ...point, column: 'n', summary: counted(0, 10, null), classes: 2 })!
  const before = structuredClone(entry)
  const next = withColor(withColor(entry, 1, '#111111'), 2, '#222222')
  assert.deepEqual(entry, before)
  assert.deepEqual(readStyle(next)!.rows[1].color, '#111111')
  assert.equal(readStyle(next)!.rest, '#222222')
  assert.deepEqual(next.legend?.entries?.map((e) => e.color), [rampColors('Blue', 2)[0], '#111111', '#222222'])

  const other = withColor(categoryEntry({ ...point, column: 'k', summary: counted('a', 'b') }), 2, '#333333')
  assert.equal(readStyle(other)!.rest, '#333333')
})

test('methodOf and rampOf: read back from the entry until changed by hand', () => {
  const summary = counted(1, 2, 3, 4, 5, 6, 7, 1000)
  for (const method of ['equal', 'quantile'] as const) {
    const built = readStyle(numberEntry({ ...point, column: 'n', summary, classes: 4, method, ramp: 'Green' }))!
    assert.equal(methodOf(built, summary.numbers), method)
    assert.equal(rampOf(built.rows.map((r) => r.color)), 'Green')
    assert.equal(methodOf({ ...built, stops: [2, 4, 8] }, summary.numbers), undefined)
  }
})

test('readStyle: hand-written entries it can read, and none it cannot', () => {
  const raw = (color: unknown) => ({ kind: 'raw', paint: { 'fill-color': color } })
  assert.deepEqual(readStyle(raw(['match', ['get', 'k'], ['a', 'b'], '#111111', 'red']))!.rows, [{ label: 'a / b', color: '#111111', values: ['a', 'b'] }])
  assert.equal(readStyle(raw('#111111')), null)
  assert.equal(readStyle(raw(['interpolate', ['linear'], ['zoom'], 1, '#111111', 2, '#222222'])), null)
  assert.equal(readStyle(raw(['case', ['has', 'k'], '#111111', '#222222'])), null)
  assert.equal(readStyle({ kind: 'simple', color: '#111111' }), null)
  assert.equal(readStyle(undefined), null)
})

test('lookOf: keeps sizes and borders and drops the old color and other geometries', () => {
  const raw = { kind: 'raw', paint: { 'circle-color': 'red', 'circle-radius': 3, 'fill-color': 'blue' }, layout: { 'circle-sort-key': 1 } }
  assert.deepEqual(lookOf(raw, 'point'), { paint: { 'circle-radius': 3 }, layout: { 'circle-sort-key': 1 } })
  assert.deepEqual(lookOf({ kind: 'simple', color: 'red', strokeWidth: 2 }, 'polygon').paint, {
    'fill-opacity': 1,
    'line-color': '#ffffff',
    'line-width': 2,
    'line-opacity': 1,
  })
  assert.deepEqual(lookOf({ kind: 'simple', color: 'red', width: 4 }, 'line').paint, { 'line-width': 4, 'line-opacity': 1 })
})

test('a per-geometry style: its part gives the sizes, and the new entry is one object', () => {
  const style = {
    kind: 'raw',
    paint: {
      point: { 'circle-color': ['match', ['get', 'k'], 'a', 'red', 'blue'], 'circle-radius': 9 },
      polygon: { 'fill-color': 'red', 'line-width': 3 },
    },
    layout: { point: { 'circle-sort-key': 1 } },
  }
  assert.equal(readStyle(style), null)
  assert.deepEqual(lookOf(style, 'point'), { paint: { 'circle-radius': 9 }, layout: { 'circle-sort-key': 1 } })
  assert.deepEqual(lookOf(style, 'polygon'), { paint: { 'line-width': 3 } })
  assert.deepEqual(lookOf(style, 'line'), { paint: {} })
  const summary = counted(1, 2, null)
  for (const geometry of ['point', 'line', 'polygon'] as const) {
    const shared = { column: 'n', summary, geometry, look: lookOf(style, geometry) }
    for (const entry of [categoryEntry(shared), numberEntry(shared)!]) {
      assert.equal(rawParts(entry.paint), null)
      assert.equal(rawParts(entry.layout), null)
      assert.equal(geometryFromRawPaint(entry), geometry)
      assert.ok(readStyle(entry))
    }
  }
})

test('entryName: the same entry again, but never one written some other way', () => {
  const entry = categoryEntry({ ...point, column: 'k', summary: counted('a') })
  assert.equal(entryName('parks', undefined, 'category', {}), 'parks-by-category')
  assert.equal(entryName('parks', undefined, 'category', { 'parks-by-category': entry }), 'parks-by-category')
  assert.equal(entryName('parks', undefined, 'category', { 'parks-by-category': { kind: 'simple', color: 'red' } }), 'parks-by-category-2')
  assert.equal(entryName('tiles', 'roads', 'number', {}), 'tiles-roads-by-number')
})
