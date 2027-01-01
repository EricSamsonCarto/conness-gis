import { test } from 'node:test'
import assert from 'node:assert/strict'
import { breakLabels, classesFromStep } from './steps.ts'

test('classesFromStep: a row per class, open at both ends', () => {
  assert.deepEqual(classesFromStep(['step', ['get', 'pop'], '#a', 2_000_000, '#b', 12_500_000, '#c']), [
    { label: '< 2M', color: '#a' },
    { label: '2M – 12.5M', color: '#b' },
    { label: '≥ 12.5M', color: '#c' },
  ])
  assert.deepEqual(classesFromStep(['step', ['get', 'n'], '#a', 5, '#b']), [
    { label: '< 5', color: '#a' },
    { label: '≥ 5', color: '#b' },
  ])
})

test('classesFromStep: zoom steps, sizes and other expressions are left alone', () => {
  assert.equal(classesFromStep(['step', ['zoom'], '#a', 5, '#b']), null)
  assert.equal(classesFromStep(['step', ['get', 'n'], 2, 5, 4]), null)
  assert.equal(classesFromStep(['step', ['get', 'n'], '#a']), null)
  assert.equal(classesFromStep(['match', ['get', 'n'], 'a', '#a', '#b']), null)
})

test('breakLabels: years stay whole, close breaks are written out', () => {
  assert.deepEqual(breakLabels([1950, 1980]), ['1950', '1980'])
  assert.deepEqual(breakLabels([12_340_000, 12_341_000]), ['12,340,000', '12,341,000'])
  assert.deepEqual(breakLabels([-20_000, 0.5, 3e9]), ['-20k', '0.5', '3B'])
})
