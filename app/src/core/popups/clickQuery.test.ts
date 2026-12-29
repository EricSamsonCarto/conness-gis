import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { queryClick, toleranceGroups } from './clickQuery.ts'

const all = () => true

test('tolerance 0 adds no box query', () => {
  const groups = toleranceGroups([{ sublayerIds: ['a-line'], clickTolerance: 0 }], all)
  assert.equal(groups.size, 0)
})

test('layers with the same tolerance share one query, others get their own', () => {
  const groups = toleranceGroups(
    [
      { sublayerIds: ['a-line'], clickTolerance: 10 },
      { sublayerIds: ['b-point'], clickTolerance: 10 },
      { sublayerIds: ['c-fill'], clickTolerance: 4 },
    ],
    all,
  )
  assert.deepEqual([...groups], [
    [10, ['a-line', 'b-point']],
    [4, ['c-fill']],
  ])
})

test('sublayers the map does not have yet are skipped', () => {
  const groups = toleranceGroups(
    [{ sublayerIds: ['a-line', 'a-point'], clickTolerance: 8 }],
    (id) => id === 'a-line',
  )
  assert.deepEqual([...groups], [[8, ['a-line']]])
})

function fakeMap(existing: string[]) {
  const calls: Array<{ geometry: unknown; layers: string[] }> = []
  const map = {
    getLayer: (id: string) => (existing.includes(id) ? {} : undefined),
    queryRenderedFeatures: (geometry: unknown, opts: { layers: string[] }) => {
      calls.push({ geometry, layers: opts.layers })
      return [{ id: calls.length }]
    },
  }
  return { map: map as unknown as MapLibreMap, calls }
}

test('at tolerance 0 the click is one point query, as before', () => {
  const { map, calls } = fakeMap(['a-line'])
  const hits = queryClick(map, { x: 50, y: 60 }, [{ sublayerIds: ['a-line'], clickTolerance: 0 }])
  assert.equal(hits?.length, 1)
  assert.deepEqual(calls, [{ geometry: { x: 50, y: 60 }, layers: ['a-line'] }])
})

test('with a tolerance the exact pixel comes first, then a box around it', () => {
  const { map, calls } = fakeMap(['a-line', 'b-fill'])
  const hits = queryClick(map, { x: 50, y: 60 }, [
    { sublayerIds: ['a-line'], clickTolerance: 10 },
    { sublayerIds: ['b-fill'], clickTolerance: 0 },
  ])
  assert.equal(hits?.length, 2)
  assert.deepEqual(calls[0], { geometry: { x: 50, y: 60 }, layers: ['a-line', 'b-fill'] })
  // the box covers only the layer that asked for a tolerance
  assert.deepEqual(calls[1], { geometry: [[40, 50], [60, 70]], layers: ['a-line'] })
})

test('no click sublayer on the map means the click is not ours', () => {
  const { map, calls } = fakeMap([])
  assert.equal(queryClick(map, { x: 1, y: 1 }, [{ sublayerIds: ['a-line'], clickTolerance: 5 }]), null)
  assert.equal(calls.length, 0)
})
