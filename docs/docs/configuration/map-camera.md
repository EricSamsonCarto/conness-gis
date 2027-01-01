---
icon: lucide/map-pinned
---

# Map & Camera

The `map` block in your project's `settings.json` sets the starting view, camera limits and the optional globe.

!!! tip "In the editor"
    These are under **Map**: Starting View (center, zoom, bearing and pitch, then the basemap, with the zoom limits, max bounds and background color (with a color picker) under its Advanced), Globe, and Navigation for scroll to zoom. **Use current view**, under Pitch, copies the preview's center, zoom, bearing and pitch into the starting view, so you can tilt and turn the preview into a 3D view and keep it. A bearing or pitch of 0 is left out of `settings.json`, since 0 is the default. **Load only visible layers** (`onlyVisibleOnLoad`) is under **Layers**.

```json
"map": {
  "style": "https://tiles.openfreemap.org/styles/positron",
  "center": [-98.5, 39.5],
  "zoom": 4
}
```

## Fields

<!-- settings:begin settings:map -->

| Field | Type | Default | Description |
|---|---|---|---|
| `style` | <code>string &#124; object</code> | required | The starting basemap: a URL to a MapLibre style JSON, or an inline style object |
| `center` | `[number, number]` | required | Starting map center, `[lng, lat]` |
| `zoom` | `number` | required | Starting zoom level |
| `pitch` | `number` | `0` | Starting tilt in degrees. 0 looks straight down. Use it for 3D or oblique views |
| `bearing` | `number` | `0` | Starting rotation in degrees |
| `backgroundColor` | `string` | `"#000000"` | Fill behind the map. Shows past the globe's edge, past a flat map's edges, before tiles load, and everywhere when the Basemap widget's No Basemap is picked ([more](../widgets/basemap.md#no-basemap)) |
| `minZoom` | `number` | `1.5` | How far out the camera can zoom. Not a layer's `minZoom` |
| `maxZoom` | `number` | `16` | How far in the camera can zoom |
| `maxBounds` | `[[number, number], [number, number]]` | none | Keep panning inside `[[west, south], [east, north]]`. For a world box, use ±179.9999 longitude. An exact ±180 crashes MapLibre |
| `globe` | `object` | none | Globe projection, starry background and auto-spin. Omit for a flat map ([more](#globe-projection)) |
| `onlyVisibleOnLoad` | `boolean` | `false` | Load only the layers visible at startup. Hidden GeoJSON, GeoParquet and FlatGeobuf layers load the first time they're turned on (a spinner shows in the layer list meanwhile), so startup is faster. Tiled and Esri layers already load only what's in view ([more](#load-only-visible-layers)) |
| `scrollZoom` | `boolean` | `true` | Zoom with the mouse wheel or trackpad scroll. Pinch zoom on touch screens isn't affected ([more](#scroll-zoom)) |
| `urlPosition` | `boolean` | `false` | Keep the map's position in the page's URL (`#zoom/lat/lng/bearing/pitch`), so a shared link opens on the same view. A position in the URL wins over `center`, `zoom`, `bearing` and `pitch` on load ([more](#url-position)) |

<!-- settings:end settings:map -->

!!! note "Camera limits vs. layer zoom range"
    `map.minZoom` and `map.maxZoom` limit the camera (how far the user can zoom the whole map). A layer's own `minZoom` and `maxZoom` set the zooms at which that layer draws (see [Adding Layers](adding-layers.md)).

!!! warning "World-wide `maxBounds`"
    Don't use exactly `-180` / `180` for longitude; MapLibre crashes on load. Pull it in slightly, e.g. `[[-179.9999, -85], [179.9999, 85]]`.

### Example with camera limits

A camera held to the San Francisco Bay Area:

```json
"map": {
  "style": "https://tiles.openfreemap.org/styles/liberty",
  "center": [-122.4, 37.8],
  "zoom": 11,
  "pitch": 45,
  "minZoom": 9,
  "maxZoom": 18,
  "maxBounds": [[-123.2, 37.2], [-121.6, 38.3]]
}
```

## Scroll zoom { #scroll-zoom }

`"scrollZoom": false` stops the mouse wheel and trackpad scroll from zooming the map, which helps when the map is embedded in a longer page that people scroll past. The zoom buttons, double-click and keyboard still zoom, and pinch zoom on touch screens isn't affected.

## Position in the URL { #url-position }

Set `"urlPosition": true` in `map` and the page's URL follows the map: `https://example.com/#12.5/37.98/-119.3`, which is zoom, latitude and longitude. A rotated or tilted view adds bearing and pitch at the end (`#12.5/37.98/-119.3/-155.2/60`). Copy the address bar and anyone who opens it lands on the same view.

- **The URL wins on load.** A valid position in the URL replaces `center`, `zoom`, `bearing` and `pitch`. Without one, or with anything else in the hash (`#about`), the app starts from the settings. Camera limits still apply, so a link outside `maxBounds` or past `maxZoom` is held to them.
- **It updates when the camera stops**, not while it moves, and it replaces the current history entry, so Back doesn't step through every pan. Bookmarks, search results and zoom-to-feature move the camera, so they update it too.
- **Editing the hash** and pressing Enter moves the map there without a reload.
- **Only the camera is saved.** Visible layers, the basemap, globe on or off, filters and open popups aren't in the URL.
- **With a globe spin**, the spin doesn't rewrite the URL while it turns, and a page opened from a link with a position starts with the spin paused, so the view doesn't drift away from what was shared. The play button starts it.
- **It takes over the page's hash.** Don't turn it on when the page uses the hash for anything else. The editor's Preview Pane ignores it.

## Load only visible layers { #load-only-visible-layers }

By default every layer loads at startup, hidden ones included, and the [loading overlay](ui-layout.md#loading-overlay-uiloader) waits for all of them, so everything is ready when it fades. With many or large hidden layers that makes startup slow. Set `"onlyVisibleOnLoad": true` in `map` to load only the layers visible at startup.

- Hidden `geojson` (by URL or with `duckdb`), `geoparquet` and `flatgeobuf` layers load the first time they're turned on. Until their data is drawn, a small spinner takes the place of their eye in the [Layer List](../widgets/layer-list.md). After that, toggling is instant.
- The loading overlay doesn't wait for them, so startup is faster.
- PMTiles, tile servers, raster layers and Esri services aren't affected: they only ever fetch what's in view, hidden or not.

## Basemaps

`map.style` is the starting basemap. The full list users can switch between is in your project's `basemaps.json`, used by the [Basemap widget](../widgets/basemap.md):

```json
{
  "$schema": "../../schema/basemaps.schema.json",
  "basemaps": [
    { "id": "positron-openfreemap", "name": "Positron (OpenFreeMap)", "style": "https://tiles.openfreemap.org/styles/positron" },
    { "id": "liberty-openfreemap", "name": "Liberty (OpenFreeMap)", "style": "https://tiles.openfreemap.org/styles/liberty" }
  ]
}
```

A `style` can also be an inline MapLibre style object instead of a URL (the demo's Satellite (ESRI) entry is one).

| Field | Type | Description |
|---|---|---|
| `id` | `string` | Unique id, by convention `<name>-<source>` in kebab case (e.g. `positron-openfreemap`). Also the thumbnail filename (see [Basemap widget](../widgets/basemap.md#thumbnails)) |
| `name` | `string` | Name in the switcher, by convention `Name (Source)` |
| `style` | <code>string &#124; object</code> | Style URL or inline style object |
| `thumbnail` | `string` | Optional: an image's name in the project's `basemap-images/` folder (or the catalog's), or an image URL. Omit to use the image named after `id` (see [Basemap widget](../widgets/basemap.md#thumbnails)) |
| `license` | <code>"commercial-safe" &#124; "restricted"</code> | Omit for commercial-safe, the default. See [Commercial Use](commercial-use.md) |

A basemap only provides the map's look. If its style declares a `projection` or a `sky` (VersaTiles styles declare a globe projection), the kit ignores them, so switching basemaps never turns the globe on or off. The projection comes only from the `globe` block below and the [Globe control](map-controls.md).

## Default catalog

The Basemap widget's catalog (`app/widgets/basemap/catalog.json`) has 17 basemaps: [Esri](https://www.esri.com/) World Imagery, five [OpenFreeMap](https://openfreemap.org/) styles and eleven [VersaTiles](https://versatiles.org/) themes. None needs an API key. A new project (and the demo) starts with five of them: Satellite (ESRI), Positron, Liberty, Dark and Natural (VersaTiles). Add others from the catalog in the Conness editor (Basemap → Basemaps → Add basemap), or copy their entries from `catalog.json` into your `basemaps.json`.

| Name | Source | Commercial use |
|---|---|---|
| Satellite (ESRI) | Esri World Imagery | Restricted. See [Commercial Use](commercial-use.md) |
| Positron (OpenFreeMap) | OpenFreeMap | ✅ |
| Liberty (OpenFreeMap) | OpenFreeMap | ✅ |
| Bright (OpenFreeMap) | OpenFreeMap | ✅ |
| Dark (OpenFreeMap) | OpenFreeMap | ✅ |
| Fiord (OpenFreeMap) | OpenFreeMap | ✅ |
| Satellite (VersaTiles) | VersaTiles | ✅ |
| Colorful (VersaTiles) | VersaTiles | ✅ |
| Colorful Dark (VersaTiles) | VersaTiles | ✅ |
| Natural (VersaTiles) | VersaTiles | ✅ |
| Natural Dark (VersaTiles) | VersaTiles | ✅ |
| Muted (VersaTiles) | VersaTiles | ✅ |
| Muted Dark (VersaTiles) | VersaTiles | ✅ |
| Gray (VersaTiles) | VersaTiles | ✅ |
| Gray Dark (VersaTiles) | VersaTiles | ✅ |
| Toner (VersaTiles) | VersaTiles | ✅ |
| Toner Dark (VersaTiles) | VersaTiles | ✅ |

## Globe projection

Add a `globe` block to start the map as a 3D globe, with optional stars, comets, a glow around the edge and an auto-spin. Leave it out for a flat (mercator) map.

```json
"globe": {
  "enabled": true,
  "stars": true,
  "comets": true,
  "atmosphere": true,
  "spin": { "direction": "east", "speed": 6, "continuous": false }
}
```

It goes inside `map`. A speed of 6 degrees per second is about one turn a minute.

| Field | Type | Default | Description |
|---|---|---|---|
| `enabled` | `boolean` | `false` | Start on the globe. The [Globe control](map-controls.md) can still switch it at runtime |
| `stars` | `boolean` | `false` | A parallax starfield over `map.backgroundColor` |
| `comets` | `boolean` | `false` | Occasional shooting stars. Needs `"stars": true` |
| `atmosphere` | `boolean` | `true` | A soft glow around the globe's edge |
| `starsZoomCutoff` | `number` | `7.3` | Zoom above which stars and comets hide |
| `spin` | object | none | Auto-spin, starting once the map has finished its first load. Leave it out for no spin |
| `spin.direction` | <code>"east" &#124; "west"</code> | `"east"` | `"east"` matches Earth's real rotation |
| `spin.speed` | `number` | `6` | Degrees of longitude per second |
| `spin.continuous` | `boolean` | `false` | `false` pauses the spin on the first interaction or camera move, and it stays paused until the [`spin` button](map-controls.md#spin) plays it again. `true` pauses it while the user interacts and resumes a moment later. |

!!! note "`atmosphere` defaults to on"
    `atmosphere` is the only field here that defaults to `true`, so a bare `"globe": { "enabled": true }` already shows the glow. Set it to `false` to turn it off.

!!! note "Reduced motion"
    When the device asks for reduced motion, the spin starts paused and comets don't show. The [`spin` button](map-controls.md#spin) still starts it.

!!! note "Zoom cutoff"
    Stars and comets hide above `starsZoomCutoff`. The glow hides earlier, around zoom 3.3, and that isn't configurable.

The stars, comets and glow are adapted from [Leonel J. Dias's globe atmosphere, halo and comets technique](https://leoneljdias.github.io/posts/globe-atmosphere-halo-comets/).
