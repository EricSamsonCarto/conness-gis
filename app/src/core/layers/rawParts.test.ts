import { test } from 'node:test'
import assert from 'node:assert/strict'
import { geometryFromRawPaint, lacksPart, ownProps, partProblems, rawParts, requirePart, sublayerPlan } from './rawParts.ts'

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

test('geometryFromRawPaint: one geometry from the prefixes, parts leave it open', () => {
  assert.equal(geometryFromRawPaint({ paint: mixed.point }), 'point')
  assert.equal(geometryFromRawPaint({ paint: outlined.polygon }), 'polygon')
  assert.equal(geometryFromRawPaint({ paint: { ...mixed.point, ...mixed.line } }), null)
  assert.equal(geometryFromRawPaint({}), null)
  assert.equal(geometryFromRawPaint({ paint: outlined }), null)
  assert.equal(geometryFromRawPaint({ paint: mixed }), null)
})

test('lacksPart: only per-geometry paint can leave one out', () => {
  assert.equal(lacksPart({ paint: outlined }, 'line'), true)
  assert.equal(lacksPart({ paint: outlined }, 'polygon'), false)
  // an empty part is still a part
  assert.equal(lacksPart({ paint: { line: {} } }, 'line'), false)
  assert.equal(lacksPart({ paint: mixed.point }, 'line'), false)
  assert.equal(lacksPart({}, 'line'), false)
})

test('requirePart: a layer set to a geometry the paint leaves out is an error', () => {
  const check = (geometryType?: 'point' | 'line' | 'polygon') => () =>
    requirePart('settings.layers["roads"]', { paint: outlined }, geometryType, 'mixed.paint in symbology.json')
  assert.throws(check('line'), {
    message:
      '[conness-gis] settings.layers["roads"]: geometryType is \'line\', but its raw paint has no line part. ' +
      'Add "line" to mixed.paint in symbology.json, or change geometryType',
  })
  check('polygon')()
  // without geometryType it draws in the default look
  check()()
})

const plan = { fill: false, line: null, outline: false, point: false }

test('sublayerPlan: simple and one-object paint', () => {
  assert.deepEqual(sublayerPlan(undefined, null), { ...plan, fill: true, line: 'lines', point: true })
  assert.deepEqual(sublayerPlan('polygon', null), { ...plan, fill: true, line: 'outline' })
  assert.deepEqual(sublayerPlan('point', null), { ...plan, point: true })
  assert.deepEqual(sublayerPlan('polygon', { paint: mixed.polygon }), { ...plan, fill: true })
  assert.deepEqual(sublayerPlan('polygon', { paint: outlined.polygon }), { ...plan, fill: true, line: 'outline' })
  assert.deepEqual(sublayerPlan('line', { paint: mixed.line }), { ...plan, line: 'lines' })
})

test('sublayerPlan: per-geometry paint draws all three, whatever it leaves out', () => {
  const all = { ...plan, fill: true, line: 'lines', point: true }
  assert.deepEqual(sublayerPlan(undefined, { paint: mixed }), all)
  assert.deepEqual(sublayerPlan(undefined, { paint: { point: mixed.point } }), all)
  // an outline gets its own sublayer, so lines still draw
  assert.deepEqual(sublayerPlan(undefined, { paint: outlined }), { ...all, outline: true })
  assert.deepEqual(sublayerPlan('line', { paint: mixed }), { ...plan, line: 'lines' })
  assert.deepEqual(sublayerPlan('polygon', { paint: outlined }), { ...plan, fill: true, line: 'outline' })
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
