import { useEffect, useEffectEvent, useState } from 'react'
import type { ColumnSummary } from '@/core/layers/columnSummary'
import { setAt } from '../edits/draftPaths'
import { useEditor, useLayerColumns, usePreviewAnswer, valueAt } from '../edits/editorContext'
import {
  categoryEntry,
  CLASS_COUNTS,
  DEFAULT_CATEGORIES,
  DEFAULT_CLASSES,
  entryName,
  lookOf,
  methodOf,
  numberEntry,
  rampColors,
  rampOf,
  RAMPS,
  readStyle,
  withColor,
  type BuiltStyle,
  type Method,
  type Mode,
  type RawEntry,
  type StyleGeometry,
} from '../edits/styleBuilders'
import { ContentSelect, MapColorField, Select } from './controls'
import { Block, ControlRow, Note, PanelButton, PanelNote, PlainRow, ProblemText } from './parts'

type Choice = { column: string; count?: number; classes?: number; method?: Method; smooth?: boolean; ramp?: string }

// a reread asks under a new number, so the kept answer isn't used
let reads = 0

const METHODS: Record<string, string> = { equal: 'Equal intervals', quantile: 'Quantiles' }

// By category and By number. what's on screen is read back from the named
// entry in symbology.json, so hand edits and Undo show here too
export function StyleBuilder({
  mode,
  layerId,
  sourceLayer,
  url,
  base,
  geometry,
}: {
  mode: Mode
  layerId: string
  sourceLayer?: string
  url: unknown
  // the layer's or source layer's path
  base: string
  geometry?: string
}) {
  const { files, edit } = useEditor()
  const registry = (files.symbology ?? {}) as Record<string, unknown>
  const style = valueAt(files, `${base}.symbology`) as ({ kind: string; name?: string } & Record<string, unknown>) | undefined
  const name = entryName(layerId, sourceLayer, mode, registry)
  const entry = style?.kind === 'ref' && style.name === name ? (registry[name] as RawEntry) : undefined
  const built = readStyle(entry)

  // what was picked, until its column is read and the style is written
  const [wanted, setWanted] = useState<Choice | null>(null)
  const [asked, setAsked] = useState<number>()
  const [read, setRead] = useState(() => reads)
  const column = wanted?.column ?? built?.column
  const columns = useLayerColumns(layerId, sourceLayer)
  const summary = usePreviewAnswer<ColumnSummary>(
    'column-values',
    column === undefined ? null : { layerId, column, read, url, ...(sourceLayer ? { sourceLayer } : {}) },
  )

  const build = (choice: Choice, data: ColumnSummary): RawEntry | string => {
    const shape = geometry ?? data.geometry
    if (shape === undefined) return "Couldn't tell if this layer is points, lines or polygons. Set its Geometry type first."
    if (shape === 'mixed') return 'This layer mixes points, lines or polygons, and these colors can only go on one of them. Set its Geometry type to the one to draw.'
    const look = lookOf(style?.kind === 'ref' ? (registry[style.name!] as Record<string, unknown> | undefined) : style, shape as StyleGeometry)
    const shared = { column: choice.column, summary: data, geometry: shape as StyleGeometry, look }
    if (data.distinct === 0) return `“${choice.column}” has no values to color.`
    if (mode === 'category') {
      // colors stay with their values while the column stays
      const same = built?.column === choice.column ? built : undefined
      const keep = new Map(same?.rows.flatMap((row) => (row.values ?? []).map((v) => [String(v), row.color] as const)))
      return categoryEntry({ ...shared, count: choice.count, keep, other: same?.rest })
    }
    if (data.numbers.length === 0) return `“${choice.column}” has no numbers. Use By category for it.`
    return (
      numberEntry({ ...shared, classes: choice.classes, method: choice.method, smooth: choice.smooth, ramp: choice.ramp, noData: built?.rest }) ??
      `Every value of “${choice.column}” is about the same, so there are no ranges to color.`
    )
  }
  const result = wanted && summary.value ? build(wanted, summary.value) : null

  // one key, so both files change in one Undo step
  const write = (next: RawEntry, key: string) => {
    edit('symbology', (json) => void (json[name] = next), key)
    if (!entry) edit('layers', (json) => setAt(json, `${base.split(':')[1]}.symbology`, { kind: 'ref', name }), key)
  }
  const apply = useEffectEvent(() => {
    if (typeof result !== 'object' || result === null) return
    write(result, `build:${base}:${Date.now()}`)
    setWanted(null)
  })
  const ready = typeof result === 'object' && result !== null
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(apply)
    return () => clearTimeout(timer)
  }, [ready])

  const id = `build-${mode}-${base}`
  const recolor = (row: number, color: string | undefined) => {
    if (color && entry) write(withColor(entry, row, color), `color:${name}:${row}`)
  }
  // another column's values say nothing about this style
  const data = column === built?.column ? summary.value : undefined
  const legend = valueAt(files, `${base}.legend`)
  const problem = typeof result === 'string' ? result : summary.error && `Couldn’t read “${column}”: ${summary.error}.`

  return (
    <>
      <PanelNote>
        {mode === 'category'
          ? 'Pick a column and each of its values gets a color. Change any of them below.'
          : 'Pick a column of numbers and it’s split into ranges, colored low to high.'}{' '}
        The style is saved in symbology.json, where you can also edit it by hand.
      </PanelNote>
      <Block gap={2}>
        <ControlRow label="Column" labelId={`${id}-column`} wide>
          <ContentSelect
            labelledBy={`${id}-column`}
            value={column}
            options={columns.columns.map((c) => ({ value: c, label: c }))}
            loading={columns.loading}
            loadingText="Reading columns…"
            error={columns.error}
            emptyLabel="Choose…"
            // a number style keeps its ranges and ramp for the next column
            onChange={(next) => next && setWanted({ ...(built?.mode === 'number' ? current(built, summary.value) : {}), column: next })}
          />
        </ControlRow>
        {built?.mode === 'category' && data && (
          <CategoryOptions id={id} built={built} data={data} onChange={(count) => setWanted({ column: built.column, count })} />
        )}
        {built?.mode === 'number' && data && (
          <NumberOptions
            id={id}
            built={built}
            data={data}
            asked={asked}
            onChange={(choice) => {
              setAsked(choice.classes)
              setWanted(choice)
            }}
          />
        )}
        {built && <PlainRow label="Named style" value={name} />}
        {summary.loading && <Note>Reading the column’s values…</Note>}
        {problem && <ProblemText>{problem}</ProblemText>}
        {summary.value?.note && <Note>{summary.value.note}</Note>}
        {column !== undefined && (summary.error || summary.value?.note) && (
          <PanelButton
            kind="secondary"
            onClick={() => {
              setRead(++reads)
              setWanted(wanted ?? { ...(built && current(built, summary.value)), column })
            }}
          >
            Read the values again
          </PanelButton>
        )}
      </Block>
      {built && (
        <Block gap={2}>
          {legend !== undefined && <Note>This layer has its own legend, so these colors don’t show in it. Set Legend to From the style on the Style screen.</Note>}
          {built.mode === 'number' && entry && (
            <RampPicker
              value={rampOf(built.rows.map((r) => r.color))}
              onChange={(ramp) =>
                write(rampColors(ramp, built.rows.length).reduce((e, color, i) => withColor(e, i, color), entry), `ramp:${name}:${ramp}`)
              }
            />
          )}
          {[...built.rows, ...(built.rest ? [{ label: mode === 'category' ? 'Other' : 'No data', color: built.rest }] : [])].map((row, i) => (
            <ControlRow key={`${built.column}:${i}:${row.label}`} label={row.label} labelId={`${id}-row-${i}`} wide>
              <MapColorField labelledBy={`${id}-row-${i}`} value={row.color} onChange={(color) => recolor(i, color)} />
            </ControlRow>
          ))}
        </Block>
      )}
    </>
  )
}

// a built style's settings, read back from its expression
function current(built: BuiltStyle, data: ColumnSummary | undefined): Omit<Choice, 'column'> {
  if (built.mode === 'category') return { count: built.rows.length }
  return {
    classes: built.rows.length,
    smooth: built.smooth,
    ramp: rampOf(built.rows.map((r) => r.color)),
    method: data && methodOf(built, data.numbers),
  }
}

function CategoryOptions({ id, built, data, onChange }: { id: string; built: BuiltStyle; data: ColumnSummary; onChange: (count: number) => void }) {
  const shown = built.rows.length
  const most = data.top.length
  if (data.distinct <= 1) return null
  const counts = [...new Set([3, 5, 8, DEFAULT_CATEGORIES, 20, most, shown])].filter((n) => n <= most || n === shown).sort((a, b) => a - b)
  return (
    <>
      <ControlRow label="Values with a color" labelId={`${id}-count`} wide>
        <Select
          labelledBy={`${id}-count`}
          value={String(shown)}
          options={counts.map(String)}
          labelOf={(n) => (Number(n) === data.distinct ? `All ${n}` : `${n} most common`)}
          onChange={(n) => onChange(Number(n))}
        />
      </ControlRow>
      {data.distinct > shown && (
        <Note>
          {data.distinct - shown} more {data.distinct - shown === 1 ? 'value uses' : 'values use'} the Other color.
        </Note>
      )}
    </>
  )
}

function NumberOptions({
  id,
  built,
  data,
  asked,
  onChange,
}: {
  id: string
  built: BuiltStyle
  data: ColumnSummary
  asked?: number
  onChange: (choice: Choice) => void
}) {
  const now = current(built, data)
  const classes = built.rows.length
  const change = (next: Omit<Choice, 'column'>) => onChange({ column: built.column, ...now, ...next })
  return (
    <>
      <ControlRow label="Colors" labelId={`${id}-smooth`} wide>
        <Select
          labelledBy={`${id}-smooth`}
          value={built.smooth ? 'smooth' : 'classes'}
          options={['classes', 'smooth']}
          labelOf={(o) => (o === 'smooth' ? 'Blend smoothly' : 'One per range')}
          onChange={(o) => change({ smooth: o === 'smooth' })}
        />
      </ControlRow>
      <ControlRow label={built.smooth ? 'Number of colors' : 'Number of ranges'} labelId={`${id}-classes`} wide>
        <Select
          labelledBy={`${id}-classes`}
          value={String(classes)}
          options={[...new Set([...CLASS_COUNTS, classes])].map(String)}
          labelOf={(n) => n}
          onChange={(n) => change({ classes: Number(n) })}
        />
      </ControlRow>
      <ControlRow label="Split by" labelId={`${id}-method`} wide>
        <Select
          labelledBy={`${id}-method`}
          value={now.method}
          options={Object.keys(METHODS)}
          labelOf={(m) => METHODS[m]}
          emptyLabel="Custom"
          onChange={(m) => m && change({ method: m as Method })}
        />
      </ControlRow>
      {asked !== undefined && asked > classes && (
        <Note>
          Only {classes} of the {asked} asked for, since many features share the same value.
        </Note>
      )}
    </>
  )
}

// recolors the ranges and leaves their breaks alone
function RampPicker({ value, onChange }: { value?: string; onChange: (ramp: string) => void }) {
  return (
    <div role="group" aria-label="Color ramp" className="grid grid-cols-2 gap-1.5 pb-1">
      {Object.keys(RAMPS).map((ramp) => (
        <button
          key={ramp}
          type="button"
          title={ramp}
          aria-label={ramp}
          aria-pressed={ramp === value}
          onClick={() => onChange(ramp)}
          className="h-5 rounded border border-line outline-offset-1 hover:border-fg-subtle focus-visible:outline-2 focus-visible:outline-glacier-light aria-pressed:outline-2 aria-pressed:outline-white"
          style={{ background: `linear-gradient(to right, ${rampColors(ramp, DEFAULT_CLASSES).join(', ')})` }}
        />
      ))}
    </div>
  )
}
