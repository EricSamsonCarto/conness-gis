import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { inlineRefs, type Node } from '../editor/settings/schemaNodes.ts'
import { fillPage, objectAt, projectSchemas, settingsTable, staleMessage, typeText, updateDocs } from './settings-reference.ts'

const node = (schema: z.ZodType) =>
  inlineRefs(z.toJSONSchema(schema, { target: 'draft-7', io: 'input', unrepresentable: 'any' }) as Node)
const type = (schema: z.ZodType) => typeText(node(schema))

const shape = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('dot'), radius: z.number() }),
  z.strictObject({ kind: z.literal('line'), width: z.number() }),
])
const schemas = {
  settings: node(
    z.strictObject({
      box: z.strictObject({
        size: z.union([z.number(), z.literal('auto')]).optional().meta({ description: 'How big. `a|b` too.', default: 3 }),
        side: z.enum(['left', 'right']).meta({ description: 'Which side.', see: 'https://conness-gis.com/widgets/box/#side' }),
        color: z.string().optional().meta({ defaultText: 'theme.color' }),
        inner: z.strictObject({ deep: z.boolean() }).optional().meta({ description: 'Nested.' }),
      }),
      popup: z.union([z.literal(false), z.strictObject({ title: z.string() })]).optional(),
      groups: z.record(z.string(), z.strictObject({ open: z.boolean() })),
      shapes: shape.array(),
      loose: z.strictObject({ what: z.custom<object>(() => true) }),
    }),
  ),
}

test('typeText writes a type the way the docs do', () => {
  assert.equal(type(z.enum(['click', 'hover'])), '"click" | "hover"')
  assert.equal(type(z.union([z.number(), z.literal('auto')])), 'number | "auto"')
  assert.equal(type(z.union([z.string(), z.number()])), 'string | number')
  assert.equal(type(z.union([z.literal(256), z.literal(512)])), '256 | 512')
  assert.equal(type(z.union([z.string(), z.string().array()])), 'string | string[]')
  assert.equal(type(z.enum(['a', 'b']).array()), '("a" | "b")[]')
  assert.equal(type(z.number().int()), 'number')
  assert.equal(type(z.tuple([z.number(), z.number()])), '[number, number]')
  assert.equal(type(z.record(z.string(), z.string())), '{ [key]: string }')
  assert.equal(type(z.record(z.string(), z.unknown())), 'object')
  assert.equal(type(shape), 'object')
  assert.equal(type(z.custom(() => true)), undefined)
})

test('settingsTable: required, default and defaultText, pipes, links and nested objects', () => {
  const table = settingsTable(objectAt(schemas, 'settings:box'), 'settings:box', 'configuration/page.md')
  assert.equal(
    table,
    [
      '| Field | Type | Default | Description |',
      '|---|---|---|---|',
      '| `size` | <code>number &#124; "auto"</code> | `3` | How big. <code>a&#124;b</code> too |',
      '| `side` | <code>"left" &#124; "right"</code> | required | Which side ([more](../widgets/box.md#side)) |',
      '| `color` | `string` | `theme.color` |  |',
      '| `inner` | `object` | none | Nested |',
    ].join('\n'),
  )
  // on the page it points at, only the anchor
  assert.match(settingsTable(objectAt(schemas, 'settings:box'), 'settings:box', 'widgets/box.md'), /\(\[more\]\(#side\)\)/)
  assert.throws(() => settingsTable(objectAt(schemas, 'settings:loose'), 'settings:loose', 'a.md'), /settings:loose.*what/)
})

test('settingsTable: a pipe never splits a cell or brings a backslash, and the code around it stays as written', () => {
  const table = settingsTable(
    node(
      z.strictObject({
        kind: z.enum(['a_b', '*', '<x>&', 'c|d']).meta({ description: 'Plain | pipe, `x|y` and `no_pipe`.', default: 'c|d' }),
        mode: z.enum(['a', 'b']).array().optional().meta({ defaultText: 'a | b' }),
      }),
    ),
    'settings:x',
    'a.md',
  )
  assert.ok(!table.includes('\\|'), table)
  for (const row of table.split('\n')) assert.equal(row.split('|').length, 6, row)
  assert.ok(table.includes('<code>"a&#95;b" &#124; "&#42;" &#124; "&lt;x&gt;&amp;" &#124; "c&#124;d"</code>'), table)
  assert.ok(table.includes('Plain &#124; pipe, <code>x&#124;y</code> and `no_pipe`'), table)
  assert.ok(table.includes('| <code>("a" &#124; "b")[]</code> | a &#124; b |'), table)
})

test('settingsTable: rows follow the order the schema lists its fields in', () => {
  const rows = (schema: z.ZodType) =>
    [...settingsTable(node(schema), 'settings:x', 'a.md').matchAll(/^\| `(\w+)`/gm)].map((m) => m[1])
  const [b, a, c] = [z.number().optional(), z.string(), z.boolean().optional()]
  assert.deepEqual(rows(z.strictObject({ b, a, c })), ['b', 'a', 'c'])
  assert.deepEqual(rows(z.strictObject({ c, b, a })), ['c', 'b', 'a'])
})

test('objectAt goes through optional unions, records and lists, and picks a variant', () => {
  const keys = (target: string) => Object.keys(objectAt(schemas, target).properties!)
  assert.deepEqual(keys('settings:popup'), ['title'])
  assert.deepEqual(keys('settings:groups'), ['open'])
  assert.deepEqual(keys('settings:shapes[kind=line]'), ['kind', 'width'])
  assert.throws(() => objectAt(schemas, 'settings:shapes'), /several variants/)
  assert.throws(() => objectAt(schemas, 'settings:shapes[knd=line]'), /several variants/)
  assert.throws(() => objectAt(schemas, 'settings:box.nope'), /isn't an object/)
  assert.throws(() => objectAt(schemas, 'nope:box'), /isn't an object/)
})

test('fillPage rewrites only what sits between a pair of markers', () => {
  const page = 'Before\n\n<!-- settings:begin settings:popup -->\nold\n<!-- settings:end settings:popup -->\n\nAfter `<!-- settings:begin x -->`\n'
  const { text, stale } = fillPage(page, 'a.md', schemas)
  assert.deepEqual(stale, ['settings:popup'])
  assert.ok(text.startsWith('Before\n\n<!-- settings:begin settings:popup -->\n\n| Field |'))
  assert.ok(text.endsWith('|\n\n<!-- settings:end settings:popup -->\n\nAfter `<!-- settings:begin x -->`\n'))
  assert.deepEqual(fillPage(text, 'a.md', schemas), { text, stale: [] })
  assert.throws(() => fillPage('<!-- settings:begin settings:popup -->\n', 'a.md', schemas), /no partner/)
})

test('updateDocs: check names the page and the command and leaves the file alone', () => {
  const docsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-'))
  const file = path.join(docsDir, 'widgets', 'box.md')
  const old = '<!-- settings:begin settings:box -->\n<!-- settings:end settings:box -->\n'
  fs.mkdirSync(path.dirname(file))
  fs.writeFileSync(file, old)
  const message = staleMessage(updateDocs(schemas, { check: true, docsDir }))
  assert.equal(message, 'docs/docs/widgets/box.md: settings:box out of date. Run npm run docs:settings in app/')
  assert.equal(fs.readFileSync(file, 'utf8'), old)
  updateDocs(schemas, { docsDir })
  assert.deepEqual(updateDocs(schemas, { check: true, docsDir }), [])
  fs.writeFileSync(file, '<!-- settings:begin settings:nope -->\n<!-- settings:end settings:nope -->\n')
  assert.throws(() => updateDocs(schemas, { docsDir }), /widgets\/box\.md: settings:nope/)
  fs.rmSync(docsDir, { recursive: true })
})

test("the docs' settings tables match the schemas", () => {
  const stale = updateDocs(projectSchemas(), { check: true })
  assert.equal(stale.length, 0, staleMessage(stale))
})

test('no table in the docs has a \\|, which the site would show with its backslash', () => {
  const docs = path.resolve(import.meta.dirname, '../../docs/docs')
  const pages = fs.readdirSync(docs, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md'))
  const found = pages.flatMap((page) =>
    fs.readFileSync(path.join(docs, page), 'utf8').split('\n').flatMap((line, i) => (/^\s*\|.*\\\|/.test(line) ? [`${page}:${i + 1}`] : [])),
  )
  assert.deepEqual(found, [], 'write it as <code>"a" &#124; "b"</code>')
})

test('every setting has a type a table can show', () => {
  const untyped: string[] = []
  const visit = (at: Node, trail: string) => {
    for (const [key, field] of Object.entries(at.properties ?? {})) {
      if (!typeText(field)) untyped.push(`${trail}.${key}`)
      visit(field, `${trail}.${key}`)
    }
    for (const variant of [...(at.anyOf ?? []), ...(at.oneOf ?? [])]) visit(variant, trail)
    if (at.items && !Array.isArray(at.items)) visit(at.items, trail)
    if (at.additionalProperties) visit(at.additionalProperties, trail)
  }
  for (const [file, root] of Object.entries(projectSchemas())) visit(root, file)
  assert.deepEqual(untyped, [])
})
