import { test } from 'node:test'
import assert from 'node:assert/strict'
import { geometryFromRawPaint, ownProps, partProblems, rawParts, sublayerPlan } from './rawParts.ts'

const mixed = {
  point: { 'circle-color': 'red' },
  line: { 'line-color': 'green' },
  polygon: { 'fill-color': 'blue' },
}
const outlined = { polygon: { 'fill-color': 'blue', 'line-color': 'black' } }

test('rawParts: tells the per-geometry form from one paint object', () => {
  assert.equal(rawParts(undefined), null)
  assert.equal(rawParts({}), null)
  // an old-style function is an object too, but its key is a paint property
  assert.equal(rawParts({ 'circle-color': { stops: [[0, 'red']] }, visibility: 'none' }), null)
  assert.equal(rawParts(mixed), mixed)
  assert.ok(rawParts({ points: {} }))
})

test('ownProps: each sublayer gets its own part, or its own keys of one object', () => {
  assert.deepEqual(ownProps(mixed, 'point', 'circle-'), mixed.point)
  assert.deepEqual(ownProps(mixed, 'line', 'line-'), mixed.line)
  assert.deepEqual(ownProps(outlined, 'polygon', 'line-'), { 'line-color': 'black' })
  assert.deepEqual(ownProps(outlined, 'line', 'line-'), {})
  assert.deepEqual(ownProps(outlined.polygon, 'polygon', 'fill-'), { 'fill-color': 'blue' })
  assert.deepEqual(ownProps(undefined, 'point', 'circle-'), {})
})

test('geometryFromRawPaint: one geometry, from the prefixes or the parts', () => {
  assert.equal(geometryFromRawPaint({ paint: mixed.point }), 'point')
  assert.equal(geometryFromRawPaint({ paint: outlined.polygon }), 'polygon')
  assert.equal(geometryFromRawPaint({ paint: { ...mixed.point, ...mixed.line } }), null)
  assert.equal(geometryFromRawPaint({}), null)
  assert.equal(geometryFromRawPaint({ paint: outlined }), 'polygon')
  assert.equal(geometryFromRawPaint({ paint: mixed }), null)
})

test('sublayerPlan: simple and one-object paint', () => {
  assert.deepEqual(sublayerPlan(undefined, null), { fill: true, line: 'lines', point: true })
  assert.deepEqual(sublayerPlan('polygon', null), { fill: true, line: 'outline', point: false })
  assert.deepEqual(sublayerPlan('point', null), { fill: false, line: null, point: true })
  assert.deepEqual(sublayerPlan('polygon', { paint: mixed.polygon }), { fill: true, line: null, point: false })
  assert.deepEqual(sublayerPlan('polygon', { paint: outlined.polygon }), { fill: true, line: 'outline', point: false })
  assert.deepEqual(sublayerPlan('line', { paint: mixed.line }), { fill: false, line: 'lines', point: false })
})

test('sublayerPlan: only the geometries with a part are drawn', () => {
  assert.deepEqual(sublayerPlan(undefined, { paint: mixed }), { fill: true, line: 'lines', point: true })
  const { point, line } = mixed
  assert.deepEqual(sublayerPlan(undefined, { paint: { point, line } }), { fill: false, line: 'lines', point: true })
  assert.deepEqual(sublayerPlan('line', { paint: mixed }), { fill: false, line: 'lines', point: false })
  assert.deepEqual(sublayerPlan('polygon', { paint: { point, line } }), { fill: false, line: null, point: false })
  // with no line part, the line sublayer is free for the polygon's outline
  assert.deepEqual(sublayerPlan(undefined, { paint: { point, ...outlined } }), { fill: true, line: 'outline', point: true })
})

test('partProblems: names the bad key and where it belongs', () => {
  const messages = (props: Record<string, unknown>) => partProblems(props).map((p) => `${p.path.join('.')}: ${p.message}`)
  assert.deepEqual(messages(mixed), [])
  assert.deepEqual(messages(outlined), [])
  assert.deepEqual(messages({ 'circle-color': 'red', 'fill-color': 'blue' }), [])
  assert.deepEqual(messages({ point: { 'fill-color': 'red' } }), [
    'point.fill-color: "fill-color" doesn\'t fit point, which takes circle-* properties. Move it to polygon',
  ])
  assert.deepEqual(messages({ polygons: {} }), ['polygons: "polygons" isn\'t a geometry. Use point, line or polygon'])
  assert.match(messages({ point: {}, 'line-color': 'red' })[0], /sits next to per-geometry parts/)
  assert.match(messages({ point: 'red' })[0], /expected an object of circle-\* properties/)
  assert.match(messages({ line: {}, ...outlined })[0], /outlines can't be drawn next to a line part/)
})
