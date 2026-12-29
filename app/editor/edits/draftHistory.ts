// a project's JSON files by name. Defined here, so the tests don't pull the whole editor into the type check
export type Files = Record<string, Record<string, unknown>>

// how many steps Undo goes back
export const MAX_STEPS = 30
// edits to the same setting within this long of each other are one step: a word typed, a slider dragged
export const GROUP_MS = 1000

// what one step brings back: the draft, and the files Remove layer queued for the next Save
interface Snapshot {
  draft: Files
  trash: string[]
}

// the editor's unsaved work, with the steps before and after it
export interface Doc {
  draft: Files | null
  trash: string[]
  past: Snapshot[]
  future: Snapshot[]
  // the setting the last edit changed and when, for joining the next edit to it
  key: string | null
  at: number
}

export const EMPTY: Doc = { draft: null, trash: [], past: [], future: [], key: null, at: 0 }

export type DocAction =
  | { type: 'load'; files: Files }
  // `key` names the setting, so edits to it that follow closely join one step. No key, always a step of its own
  | { type: 'edit'; file: string; change: (json: Record<string, unknown>) => void; key?: string; at: number }
  | { type: 'trash'; file: string }
  // Save went through
  | { type: 'saved' }
  | { type: 'undo' }
  | { type: 'redo' }

const snapshot = (doc: Doc): Snapshot => ({ draft: doc.draft!, trash: doc.trash })

export function docReducer(doc: Doc, action: DocAction): Doc {
  switch (action.type) {
    case 'load':
      return { ...EMPTY, draft: action.files }
    case 'edit': {
      if (!doc.draft) return doc
      const draft = structuredClone(doc.draft)
      action.change(draft[action.file])
      const joins = action.key !== undefined && action.key === doc.key && action.at - doc.at < GROUP_MS && doc.past.length > 0
      const past = joins ? doc.past : [...doc.past, snapshot(doc)].slice(-MAX_STEPS)
      return { ...doc, draft, past, future: [], key: action.key ?? null, at: action.at }
    }
    case 'trash':
      return doc.trash.includes(action.file) ? doc : { ...doc, trash: [...doc.trash, action.file] }
    case 'saved':
      // Save moved those files out of layers/, so a step that brings a layer back would point at nothing
      return doc.trash.length > 0 ? { ...doc, trash: [], past: [], future: [], key: null, at: 0 } : { ...doc, key: null }
    case 'undo': {
      const back = doc.past.at(-1)
      if (!back || !doc.draft) return doc
      return { ...back, past: doc.past.slice(0, -1), future: [snapshot(doc), ...doc.future], key: null, at: 0 }
    }
    case 'redo': {
      const [next, ...rest] = doc.future
      if (!next || !doc.draft) return doc
      return { ...next, past: [...doc.past, snapshot(doc)], future: rest, key: null, at: 0 }
    }
  }
}

type KeyLike = { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }

// Cmd/Ctrl+Z undoes, Shift+Cmd/Ctrl+Z and Ctrl+Y redo
export function undoKey(e: KeyLike): 'undo' | 'redo' | null {
  if (e.altKey || !(e.metaKey || e.ctrlKey)) return null
  const key = e.key.toLowerCase()
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo'
  if (key === 'y' && e.ctrlKey && !e.metaKey && !e.shiftKey) return 'redo'
  return null
}

const TEXT_INPUTS = new Set(['text', 'search', 'url', 'email', 'tel', 'password', 'number'])

// a field with its own text undo, which the browser should run instead
export function hasTextUndo(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable || el instanceof HTMLTextAreaElement) return true
  return el instanceof HTMLInputElement && TEXT_INPUTS.has(el.type)
}
