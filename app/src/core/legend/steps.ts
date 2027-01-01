// a step expression's classes as legend rows. no imports, so tests run it in node

const UNITS: [number, string][] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']]

// plain below 10,000, so years and elevations keep every digit
function short(n: number): string {
  const abs = Math.abs(n)
  const unit = abs >= 10_000 ? UNITS.find(([size]) => abs >= size) : undefined
  return unit ? `${Number((n / unit[0]).toPrecision(3))}${unit[1]}` : String(n)
}

// breaks too close to tell apart when shortened are written out
export function breakLabels(breaks: number[]): string[] {
  const labels = breaks.map(short)
  return new Set(labels).size === labels.length ? labels : breaks.map((n) => n.toLocaleString('en-US'))
}

// one more than the breaks, a class starts at its lower break
export function classLabels(breaks: number[]): string[] {
  const at = breakLabels(breaks)
  return [`< ${at[0]}`, ...at.slice(1).map((to, i) => `${at[i]} – ${to}`), `≥ ${at.at(-1)}`]
}

// ['step', input, color0, break1, color1, break2, color2, ...]
export function classesFromStep(expr: unknown[]): { label: string; color: string }[] | null {
  if (expr[0] !== 'step' || expr.length < 5 || expr.length % 2 !== 1) return null
  if (JSON.stringify(expr[1]) === '["zoom"]') return null
  const colors = expr.filter((_, i) => i >= 2 && i % 2 === 0)
  const breaks = expr.filter((_, i) => i >= 3 && i % 2 === 1)
  if (!colors.every((c) => typeof c === 'string') || !breaks.every((b) => typeof b === 'number')) return null
  const labels = classLabels(breaks as number[])
  return (colors as string[]).map((color, i) => ({ label: labels[i], color }))
}
