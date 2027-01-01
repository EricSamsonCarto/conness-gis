# Changelog

Every release of Conness GIS, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/), and releases use [semantic versioning](https://semver.org/). Each release groups its changes under Added, Changed, Removed and Fixed. A change marked ⚠️ needs something from you when you update, like a setting that moved.

## [Unreleased]

### Added

- Esri vector tile services: `"service": "vector-tile"` on an `esri` layer draws a `VectorTileServer` with the service's own style, icons and fonts. Add layer picks it when the URL ends in `VectorTileServer`.
- Undo and Redo in the editor, beside Preview Changes and on Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z (Ctrl+Y). It steps back through the last 30 changes. Quick edits to one setting, like a word typed or a slider dragged, are one step, and Reset all is one step. A text field keeps the browser's own undo while you type in it. Uploaded files stay in the project when you undo the setting that uses them.
- `map.urlPosition`: keeps the map's zoom, center, bearing and pitch in the page's URL, so a shared link opens on the same view. Off by default.
- `ui.popups.clickTolerance`, and `clickTolerance` on a layer's `popup`: how many px from a feature a click still opens its popup, so thin lines and small points are easier to hit. It's `0` by default, so nothing changes unless you set it.
- `raw` symbology takes paint and layout per geometry, under `point`, `line` and `polygon`, so a layer that mixes shapes can color each by category or number. A shape you leave out draws in the default blue. The legend shows one list when the colors match, and a block per geometry when they don't.
- By category and By number on a layer's Style screen in the editor. Pick a column and they color the layer by its values or by number ranges, with colors you can change. Each saves a named style in `symbology.json` that you can still edit by hand.

### Changed

- The legend reads `step` expressions, with one swatch per range. They used to show a "custom" marker.
- MapLibre GL JS from 6.18.0 to 6.19.0.
- DuckDB-WASM from 1.33.1-dev115.0 to 1.33.1-dev121.0.

### Fixed

- The editor lists the columns of local GeoParquet files, and of FlatGeobuf layers hidden at the current zoom.
- The demo's Overture places layer loads again. Overture had removed the release it pointed at. A weekly Action now moves it to the newest release and opens a PR, and flags any other demo data URL that stops working.
- The editor's Preview Pane reloads once per tab on its first load, since MapLibre's control icons could paint blank then.

## [1.0.0] - 2026-11-18
