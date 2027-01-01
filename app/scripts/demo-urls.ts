// node scripts/demo-urls.ts [--update]: checks the demo's remote data files still answer with CORS,
// and with --update first moves the Overture places layer to the newest release. The weekly
// "Demo URLs" Action runs it with --update and opens a PR when the layer's URL changed
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const LAYERS = new URL('../projects/demo/layers.json', import.meta.url)
const OVERTURE_BUCKET = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com'
// Overture's STAC catalog comes back empty on GitHub's runners
const OVERTURE_RELEASES = `${OVERTURE_BUCKET}/?list-type=2&prefix=tiles/&delimiter=/`
const OVERTURE_URL = /(overturemaps-extras-us-west-2\.s3\.us-west-2\.amazonaws\.com\/tiles\/)(\d{4}-\d{2}-\d{2}\.\d+)(\/places\.pmtiles)/
// data files only: Esri services and tile templates answer differently
const DATA_FILE = /\.(pmtiles|geojson|fgb|parquet|json)$/i
const ORIGIN = 'https://example.com'

// release names from the bucket's XML listing, newest first
export function releasesNewestFirst(listing: string): string[] {
  return [...listing.matchAll(/<Prefix>tiles\/(\d{4}-\d{2}-\d{2}\.\d+)\/<\/Prefix>/g)]
    .map((m) => m[1])
    .sort()
    .reverse()
}

export const overtureUrl = (release: string) => `${OVERTURE_BUCKET}/tiles/${release}/places.pmtiles`

// the layers file's text with the Overture date swapped, else null when it has no Overture URL
export function withOvertureRelease(text: string, release: string): string | null {
  return OVERTURE_URL.test(text) ? text.replace(OVERTURE_URL, `$1${release}$3`) : null
}

// the remote data files the demo loads, once each
export function remoteDataUrls(layers: unknown): string[] {
  const found = new Set<string>()
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if (key === 'url' && typeof value === 'string' && /^https:\/\//.test(value) && !value.includes('{') && DATA_FILE.test(new URL(value).pathname)) found.add(value)
      else walk(value)
    }
  }
  walk(layers)
  return [...found]
}

// why a URL doesn't work from a browser on another site, or null when it does
export async function problemWith(url: string): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { Range: 'bytes=0-15', Origin: ORIGIN }, signal: AbortSignal.timeout(20_000) })
      await res.body?.cancel()
      if (res.status !== 200 && res.status !== 206) {
        if (res.status >= 500 && attempt === 0) continue
        return `answers ${res.status}`
      }
      const allow = res.headers.get('access-control-allow-origin')
      return allow === '*' || allow === ORIGIN ? null : `has no CORS header (access-control-allow-origin: ${allow ?? 'missing'})`
    } catch (err) {
      if (attempt === 1) return `can't be reached (${err instanceof Error ? err.message : err})`
    }
  }
  return 'failed'
}

// the newest release that has a places file already, so a release still uploading doesn't break the demo
async function newestOvertureRelease(): Promise<string | null> {
  const res = await fetch(OVERTURE_RELEASES, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`Overture's release listing answers ${res.status}`)
  for (const release of releasesNewestFirst(await res.text())) {
    if ((await problemWith(overtureUrl(release))) === null) return release
    console.warn(`Overture ${release} is in the bucket but its places file isn't usable yet, trying the one before it`)
  }
  return null
}

async function main() {
  let text = fs.readFileSync(LAYERS, 'utf8')
  if (process.argv.includes('--update')) {
    const release = await newestOvertureRelease()
    const next = release && withOvertureRelease(text, release)
    if (!release) {
      console.error('No Overture release with a places file was found.')
      process.exitCode = 1
    } else if (next === null) console.error("The demo's layers.json has no Overture places URL to update.")
    else if (next !== text) {
      fs.writeFileSync(LAYERS, next)
      text = next
      console.log(`Overture places moved to release ${release}.`)
    } else console.log(`Overture places is already on the newest release, ${release}.`)
  }

  let failed = false
  for (const url of remoteDataUrls(JSON.parse(text))) {
    const problem = await problemWith(url)
    if (problem) failed = true
    console.log(`${problem ? '✗' : '✓'} ${url}${problem ? `\n    ${problem}` : ''}`)
  }
  if (failed) {
    console.error('\nA demo URL stopped working. Fix or replace it in app/projects/demo/layers.json.')
    process.exit(1)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
