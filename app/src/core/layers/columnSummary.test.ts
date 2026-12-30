import { test } from 'node:test'
import assert from 'node:assert/strict'
import { geometryOf, summarize, TOP_VALUES } from './columnSummary.ts'

test('summarize: most common first, blanks and nulls are missing', () => {
  const s = summarize([['b', 1], ['a', 3], [null, 2], ['  ', 1], ['b', 1], ['c', 2]])
  assert.deepEqual(s.top, ['a', 'b', 'c'])
  assert.equal(s.distinct, 3)
  assert.equal(s.missing, 3)
  assert.equal(s.text, 7)
  assert.deepEqual(s.numbers, [])
})

test('summarize: a column with many values lists only the most common', () => {
  const s = summarize(Array.from({ length: 100 }, (_, i): [string, number] => [`v${i}`, i]))
  assert.equal(s.distinct, 100)
  assert.equal(s.top.length, TOP_VALUES)
  assert.equal(s.top[0], 'v99')
})

test('summarize: numbers come sorted, one per feature, text is counted apart', () => {
  const s = summarize([[10, 2], [2n, 1], [NaN, 1], ['n/a', 1], [-1, 1]])
  assert.deepEqual(s.numbers, [-1, 2, 10, 10])
  assert.equal(s.text, 1)
  assert.equal(s.missing, 1)
})

test('summarize: a long column is thinned and keeps its ends and middle', () => {
  const s = summarize(Array.from({ length: 100_001 }, (_, i): [number, number] => [i, 1]))
  assert.equal(s.numbers.length, 2001)
  assert.equal(s.numbers[0], 0)
  assert.equal(s.numbers[1000], 50_000)
  assert.equal(s.numbers.at(-1), 100_000)
})

test('geometryOf: multi-part counts as its single kind, two kinds are mixed', () => {
  assert.equal(geometryOf(['MultiPolygon', 'Polygon', undefined]), 'polygon')
  assert.equal(geometryOf(['Point', 'LineString']), 'mixed')
  assert.equal(geometryOf([]), undefined)
})
