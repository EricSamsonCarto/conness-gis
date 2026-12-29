import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatHash, parseHash } from './urlPosition.ts'

test('a zoom/lat/lng hash is a view with no rotation or tilt', () => {
  assert.deepEqual(parseHash('#12.5/37.98/-119.3'), { center: [-119.3, 37.98], zoom: 12.5, bearing: 0, pitch: 0 })
})

test('bearing and pitch are read when they come', () => {
  assert.deepEqual(parseHash('#12/38/-119/-155.2/60'), { center: [-119, 38], zoom: 12, bearing: -155.2, pitch: 60 })
  assert.deepEqual(parseHash('#12/38/-119/30'), { center: [-119, 38], zoom: 12, bearing: 30, pitch: 0 })
})

test('the # is optional', () => {
  assert.deepEqual(parseHash('4/10/20'), { center: [20, 10], zoom: 4, bearing: 0, pitch: 0 })
})

test('anything that is not a clean position is ignored', () => {
  for (const bad of ['', '#', '#about', '#4/10', '#4/10/20/30/40/50', '#a/b/c', '#4/ /20', '#4//20', '#4/91/20', '#4/10/181', '#99/10/20', '#-1/10/20', '#4/10/20/0/86', '#4/10/20/0/-1', '#4/NaN/20', '#4/1e3/20']) {
    assert.equal(parseHash(bad), null, JSON.stringify(bad))
  }
})

test('a view is written short: no bearing or pitch when both are 0', () => {
  assert.equal(formatHash({ center: [-119.29864, 37.97974], zoom: 12.53, bearing: 0, pitch: 0 }), '#12.53/37.97974/-119.29864')
})

test('a tilt keeps the bearing slot, a bearing alone does not need the tilt', () => {
  assert.equal(formatHash({ center: [-119, 38], zoom: 12, bearing: 0, pitch: 60 }), '#12/38/-119/0/60')
  assert.equal(formatHash({ center: [-119, 38], zoom: 12, bearing: -155.2, pitch: 0 }), '#12/38/-119/-155.2')
})

test('writing then reading gives the view back, rounded', () => {
  const view = { center: [-119.298641234, 37.979741234] as [number, number], zoom: 12.534567, bearing: -155.24, pitch: 60.04 }
  assert.deepEqual(parseHash(formatHash(view)), { center: [-119.29864, 37.97974], zoom: 12.53, bearing: -155.2, pitch: 60 })
})
