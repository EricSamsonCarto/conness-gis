// a map has one glyphs URL, its basemap's. fonts another service hosts are
// asked for under a marked name, and MapView sends those requests to it

const glyphUrls: string[] = []

// marks a font name. a plain word, so MapLibre can still use the name as a
// CSS font when a glyph has to be drawn locally
export function serviceFont(glyphsUrl: string, font: string): string {
  let i = glyphUrls.indexOf(glyphsUrl)
  if (i < 0) i = glyphUrls.push(glyphsUrl) - 1
  return `service-${i}_${font}`
}

// a map's transformRequest, every other request is left as it is
export function serviceGlyphsRequest(url: string, resourceType?: string): { url: string } | undefined {
  const marked = resourceType === 'Glyphs' ? /service-(\d+)_([^/]+)\/(\d+-\d+)/.exec(url) : null
  const glyphs = marked && glyphUrls[Number(marked[1])]
  if (!glyphs) return undefined
  return { url: glyphs.replace('{fontstack}', encodeURIComponent(marked[2])).replace('{range}', marked[3]) }
}
