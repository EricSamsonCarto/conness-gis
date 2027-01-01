import type { LayerMetadata, Symbology, LayerGeometryType } from '../types'
import { resolveSymbology } from '../layers/symbology'
import { fromOverride, fromSimple, legendForRaw, type LegendSwatch } from './rawLegend'

export type { LegendSwatch }

export function legendForSymbology(
  symbology: Symbology,
  geometryType: LayerGeometryType | undefined,
): LegendSwatch {
  const concrete = resolveSymbology(symbology)
  if (concrete.kind === 'simple') return fromSimple(concrete, geometryType)
  return legendForRaw(concrete, geometryType)
}

export function legendForLayer(layer: LayerMetadata): LegendSwatch | null {
  // rasters have no geometry, squares read as image coverage
  if (layer.legend) return fromOverride(layer.legend, layer.raster ? 'polygon' : layer.geometryType)
  if (layer.symbology) return legendForSymbology(layer.symbology, layer.geometryType)
  return null
}
