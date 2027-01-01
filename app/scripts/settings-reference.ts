import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { inlineRefs, resolve, walk, type Node } from '../editor/settings/schemaNodes.ts'
import { projectFiles, type ProjectFile } from '../src/core/schema/settings.ts'
import { widgetSchemas } from './widget-settings.ts'

// npm run docs:settings writes the settings tables in the docs from the schemas.
// a page marks where one goes, everything outside the markers is left alone:
//   <!-- settings:begin settings:ui.popups -->
//   <!-- settings:end settings:ui.popups -->

const DOCS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/docs')
const SITE = 'https://conness-gis.com/'
const COMMAND = 'npm run docs:settings'
const BLOCK = /^<!-- settings:begin (\S+) -->$[\s\S]*?^<!-- settings:end \1 -->$/gm

export type Schemas = Record<string, Node>

export function projectSchemas(): Schemas {
  const files = projectFiles(widgetSchemas())
  return Object.fromEntries(
    (Object.keys(files) as ProjectFile[]).map((name) => [
      name,
      inlineRefs(z.toJSONSchema(files[name], { target: 'draft-7', io: 'input', unrepresentable: 'any' }) as Node),
    ]),
  )
}

const unionOf = (node: Node) => [...(node.anyOf ?? []), ...(node.oneOf ?? [])]

// how a value is written, undefined when the schema doesn't say (z.custom)
export function typeText(node: Node): string | undefined {
  if (node.enum) return node.enum.map((v) => JSON.stringify(v)).join(' | ')
  if ('const' in node) return JSON.stringify(node.const)
  const variants = unionOf(node).map(typeText)
  if (variants.length > 0) return variants.includes(undefined) ? undefined : [...new Set(variants)].join(' | ')
  if (Array.isArray(node.items)) {
    const items = node.items.map(typeText)
    return items.includes(undefined) ? undefined : `[${items.join(', ')}]`
  }
  if (Array.isArray(node.type)) return node.type.join(' | ')
  if (node.type === 'array') {
    if (!node.items) return 'array'
    const item = typeText(node.items)
    return item && (item.includes(' | ') ? `(${item})[]` : `${item}[]`)
  }
  if (node.type === 'object') {
    const value = !node.properties && node.additionalProperties ? typeText(node.additionalProperties) : undefined
    return value ? `{ [key]: ${value} }` : 'object'
  }
  return node.type === 'integer' ? 'number' : node.type
}

// "settings:ui.popups", the paths settingsMap.ts uses without list indexes: a list or a keyed
// object means its entries. "layers:layers[type=esri,service=feature]" picks a union's variant
export function objectAt(schemas: Schemas, target: string): Node {
  const [, file, keys, picks] = /^(\w+):([\w.-]*)(?:\[(.+)\])?$/.exec(target) ?? []
  let node = file in schemas ? walk(schemas[file], keys.split('.').filter(Boolean), undefined) : undefined
  while (node && !node.properties) {
    const variants = unionOf(node).filter((v) => v.properties || unionOf(v).length > 0)
    if (picks) {
      const data = Object.fromEntries(
        picks.split(',').map((pick) => {
          const [key, value] = pick.split('=')
          return [key, value === 'true' || value === 'false' ? value === 'true' : value]
        }),
      )
      const found = resolve(node, data)
      if (found.properties && Object.entries(data).every(([k, v]) => found.properties![k]?.const === v)) return found
    }
    if (variants.length > 1) throw new Error(`${target} has several variants, pick one by a fixed field, like layers:layers[type=geojson]`)
    node = variants[0] ?? (Array.isArray(node.items) ? undefined : node.items) ?? (node.additionalProperties || undefined)
  }
  if (!node) throw new Error(`${target} isn't an object in the schemas`)
  return node
}

// a setting's `see`, as a link from `page` ("configuration/popups.md")
function moreLink(see: string | undefined, page: string): string {
  if (!see) return ''
  if (!see.startsWith(SITE)) return ` ([more](${see}))`
  const [route, anchor] = see.slice(SITE.length).split('#')
  const to = `${route.replace(/\/$/, '')}.md`
  if (to === page && !anchor) return ''
  const file = to === page ? '' : path.posix.relative(path.posix.dirname(page), to)
  return ` ([more](${file}${anchor ? `#${anchor}` : ''}))`
}

function defaultText(node: Node, required: boolean): string {
  if (required) return 'required'
  if (node.default !== undefined) return `\`${JSON.stringify(node.default)}\``
  // a default that is another setting's path reads as code
  if (/^\w+(\.\w+|\["[\w-]+"\])+$/.test(node.defaultText ?? '')) return `\`${node.defaultText}\``
  return node.defaultText ?? 'none'
}

// a | would end the table cell. GitHub reads \| in backticks as a pipe but the docs site shows the
// backslash, and neither decodes &#124; there, so code with a pipe is written as <code>
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '|': '&#124;', '*': '&#42;', _: '&#95;' }
const cellText = (text: string) =>
  text
    .replace(/`([^`]*\|[^`]*)`/g, (_, code: string) => `<code>${code.replace(/[&<>|*_]/g, (c) => ENTITIES[c])}</code>`)
    .replaceAll('|', ENTITIES['|'])

// one row per field, in the schema's order. a nested object is one row too, its own fields go in a table of their own
export function settingsTable(object: Node, target: string, page: string): string {
  const rows = Object.entries(object.properties ?? {}).map(([key, node]) => {
    const type = typeText(node)
    if (!type) throw new Error(`${target}: the schema doesn't say what type ${key} is. Add one to its .meta(), like type: 'object'`)
    const description = (node.description ?? '').replace(/\s+/g, ' ').replace(/(?<!\.)\.$/, '')
    return [`\`${key}\``, `\`${type}\``, defaultText(node, !!object.required?.includes(key)), description + moreLink(node.see, page)]
  })
  const line = (cells: string[]) => `| ${cells.map(cellText).join(' | ')} |`
  return [line(['Field', 'Type', 'Default', 'Description']), '|---|---|---|---|', ...rows.map(line)].join('\n')
}

// the page with its tables written again, and which of them changed
export function fillPage(text: string, page: string, schemas: Schemas): { text: string; stale: string[] } {
  const stale: string[] = []
  let blocks = 0
  const out = text.replace(BLOCK, (block, target: string) => {
    blocks++
    const table = settingsTable(objectAt(schemas, target), target, page)
    const next = `<!-- settings:begin ${target} -->\n\n${table}\n\n<!-- settings:end ${target} -->`
    if (next !== block) stale.push(target)
    return next
  })
  const markers = text.match(/^<!-- settings:(begin|end)\b/gm)?.length ?? 0
  if (markers !== blocks * 2) throw new Error('a settings:begin or settings:end marker has no partner')
  return { text: out, stale }
}

// every page's stale tables. they're written too, unless `check`
export function updateDocs(schemas: Schemas, { check = false, docsDir = DOCS_DIR } = {}): { page: string; stale: string[] }[] {
  const pages = fs.readdirSync(docsDir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md'))
  return pages.sort().flatMap((name) => {
    const page = name.split(path.sep).join('/')
    const file = path.join(docsDir, name)
    const text = fs.readFileSync(file, 'utf8')
    try {
      const filled = fillPage(text, page, schemas)
      if (filled.stale.length === 0) return []
      if (!check) fs.writeFileSync(file, filled.text)
      return [{ page, stale: filled.stale }]
    } catch (err) {
      throw new Error(`docs/docs/${page}: ${err instanceof Error ? err.message : err}`, { cause: err })
    }
  })
}

export const staleMessage = (pages: { page: string; stale: string[] }[]) =>
  pages.map(({ page, stale }) => `docs/docs/${page}: ${stale.join(', ')} out of date. Run ${COMMAND} in app/`).join('\n')

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check')
  try {
    const pages = updateDocs(projectSchemas(), { check })
    if (pages.length === 0) console.log('The settings tables in the docs are up to date.')
    else if (check) throw new Error(staleMessage(pages))
    else for (const { page, stale } of pages) console.log(`docs/docs/${page}: wrote ${stale.join(', ')}`)
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  }
}
