import type { LayerMetadata, Symbology, SymbologySimple, LayerGeometryType } from '../types'
import { resolveSymbology } from '../layers/symbology'
import { fromOverride, legendForRaw, type LegendSwatch } from './rawLegend'

export type { LegendSwatch }

function fromSimple(
  s: SymbologySimple,
  geometryType: LayerGeometryType | undefined,
): LegendSwatch {
  return {
    kind: 'single',
    color: s.color,
    radius: s.radius,
    width: s.width,
    strokeColor: s.strokeColor,
    strokeWidth: s.strokeWidth,
    opacity: s.opacity,
    strokeOpacity: s.strokeOpacity,
    geometryType,
  }
}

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
