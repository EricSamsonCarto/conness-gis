import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EMPTY, GROUP_MS, MAX_STEPS, docReducer, undoKey, type Doc } from '../editor/edits/draftHistory.ts'

const files = () => ({ settings: { color: 'red' }, layers: { layers: [] as string[] } })
const set = (name: string) => (json: Record<string, unknown>) => void (json.color = name)
const run = (doc: Doc, ...actions: Parameters<typeof docReducer>[1][]) => actions.reduce(docReducer, doc)
const color = (doc: Doc) => doc.draft!.settings.color

const loaded = () => docReducer(EMPTY, { type: 'load', files: files() })

test('an edit can be undone and redone', () => {
  const doc = run(loaded(), { type: 'edit', file: 'settings', change: set('blue'), at: 0 })
  assert.equal(color(doc), 'blue')
  const back = docReducer(doc, { type: 'undo' })
  assert.equal(color(back), 'red')
  assert.equal(color(docReducer(back, { type: 'redo' })), 'blue')
})

test('an edit never changes the draft it started from', () => {
  const first = loaded()
  docReducer(first, { type: 'edit', file: 'settings', change: set('blue'), at: 0 })
  assert.equal(color(first), 'red')
})

test('undo and redo with nothing to step to leave the document alone', () => {
  const doc = loaded()
  assert.equal(docReducer(doc, { type: 'undo' }), doc)
  assert.equal(docReducer(doc, { type: 'redo' }), doc)
})

test('edits to different settings are separate steps', () => {
  const doc = run(
    loaded(),
    { type: 'edit', file: 'settings', change: set('a'), key: 'settings:one', at: 0 },
    { type: 'edit', file: 'settings', change: set('b'), key: 'settings:two', at: 10 },
  )
  assert.equal(doc.past.length, 2)
})

test('edits to one setting close together are one step, and undo goes back to before the first', () => {
  let doc = loaded()
  for (const [i, name] of ['b', 'bl', 'blu', 'blue'].entries()) {
    doc = docReducer(doc, { type: 'edit', file: 'settings', change: set(name), key: 'settings:color', at: i * 300 })
  }
  assert.equal(doc.past.length, 1)
  assert.equal(color(docReducer(doc, { type: 'undo' })), 'red')
})

test('a pause longer than the grouping time starts a new step', () => {
  let doc = loaded()
  doc = docReducer(doc, { type: 'edit', file: 'settings', change: set('a'), key: 'settings:color', at: 0 })
  doc = docReducer(doc, { type: 'edit', file: 'settings', change: set('b'), key: 'settings:color', at: GROUP_MS + 1 })
  assert.equal(doc.past.length, 2)
})

test('the grouping window moves with each edit, so a long drag stays one step', () => {
  let doc = loaded()
  for (let i = 0; i < 10; i++) {
    doc = docReducer(doc, { type: 'edit', file: 'settings', change: set(`c${i}`), key: 'settings:color', at: i * (GROUP_MS - 100) })
  }
  assert.equal(doc.past.length, 1)
})

test('edits with no key are never joined', () => {
  const doc = run(
    loaded(),
    { type: 'edit', file: 'settings', change: set('a'), at: 0 },
    { type: 'edit', file: 'settings', change: set('b'), at: 1 },
  )
  assert.equal(doc.past.length, 2)
})

test('undoing ends a group, so the next edit to that setting is a new step', () => {
  let doc = loaded()
  doc = docReducer(doc, { type: 'edit', file: 'settings', change: set('a'), key: 'settings:color', at: 0 })
  doc = docReducer(doc, { type: 'edit', file: 'settings', change: set('b'), key: 'settings:color', at: 5000 })
  doc = docReducer(doc, { type: 'undo' })
  doc = docReducer(doc, { type: 'edit', file: 'settings', change: set('c'), key: 'settings:color', at: 5100 })
  assert.equal(doc.past.length, 2)
  assert.equal(doc.future.length, 0)
})

test('a new edit drops the redo steps', () => {
  let doc = run(loaded(), { type: 'edit', file: 'settings', change: set('a'), at: 0 }, { type: 'undo' })
  assert.equal(doc.future.length, 1)
  doc = docReducer(doc, { type: 'edit', file: 'settings', change: set('b'), at: 1 })
  assert.equal(doc.future.length, 0)
})

test('only the last 30 steps are kept, the oldest go first', () => {
  let doc = loaded()
  for (let i = 1; i <= MAX_STEPS + 5; i++) doc = docReducer(doc, { type: 'edit', file: 'settings', change: set(`c${i}`), at: i })
  assert.equal(doc.past.length, MAX_STEPS)
  for (let i = 0; i < MAX_STEPS; i++) doc = docReducer(doc, { type: 'undo' })
  assert.equal(color(doc), 'c5')
})

test('undo brings back the files queued for deletion too', () => {
  let doc = loaded()
  doc = docReducer(doc, { type: 'edit', file: 'layers', change: (json) => void (json.layers = ['kept']), at: 0 })
  doc = docReducer(doc, { type: 'trash', file: 'a.geojson' })
  assert.deepEqual(doc.trash, ['a.geojson'])
  // a layer removed: the edit comes after the file is queued, as the snapshot has to hold the old queue
  doc = docReducer(doc, { type: 'edit', file: 'layers', change: (json) => void (json.layers = []), at: 1 })
  doc = docReducer(doc, { type: 'undo' })
  assert.deepEqual(doc.trash, ['a.geojson'])
  doc = docReducer(doc, { type: 'undo' })
  assert.deepEqual(doc.trash, [])
})

test('the same file is queued once', () => {
  const doc = run(loaded(), { type: 'trash', file: 'a' }, { type: 'trash', file: 'a' })
  assert.deepEqual(doc.trash, ['a'])
})

test('Save with nothing deleted keeps the history', () => {
  const doc = run(loaded(), { type: 'edit', file: 'settings', change: set('a'), at: 0 }, { type: 'saved' })
  assert.equal(doc.past.length, 1)
  assert.equal(color(docReducer(doc, { type: 'undo' })), 'red')
})

test('Save that deleted files clears the history, since a step could bring back a layer whose file is gone', () => {
  const doc = run(loaded(), { type: 'edit', file: 'settings', change: set('a'), at: 0 }, { type: 'trash', file: 'a' }, { type: 'saved' })
  assert.equal(doc.past.length, 0)
  assert.deepEqual(doc.trash, [])
  assert.equal(color(doc), 'a')
})

test('loading a project starts with no history', () => {
  const doc = run(loaded(), { type: 'edit', file: 'settings', change: set('a'), at: 0 })
  assert.equal(docReducer(doc, { type: 'load', files: files() }).past.length, 0)
})

const key = (key: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({
  key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods,
})

test('the shortcuts: Cmd or Ctrl+Z undoes, with Shift or Ctrl+Y redoes', () => {
  assert.equal(undoKey(key('z', { metaKey: true })), 'undo')
  assert.equal(undoKey(key('z', { ctrlKey: true })), 'undo')
  assert.equal(undoKey(key('Z', { metaKey: true, shiftKey: true })), 'redo')
  assert.equal(undoKey(key('z', { ctrlKey: true, shiftKey: true })), 'redo')
  assert.equal(undoKey(key('y', { ctrlKey: true })), 'redo')
})

test('other keys are left alone', () => {
  assert.equal(undoKey(key('z')), null)
  assert.equal(undoKey(key('y', { metaKey: true })), null)
  assert.equal(undoKey(key('z', { metaKey: true, altKey: true })), null)
  assert.equal(undoKey(key('s', { metaKey: true })), null)
})
