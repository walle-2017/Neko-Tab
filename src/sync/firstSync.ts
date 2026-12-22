import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from '../config/defaults.ts'
import { equal, isObject } from './merge.ts'
import type { JsonObject, Value } from './merge.ts'
import { readSnapshot } from './snapshot.ts'

// Use the same default values as the actual application, rather than assuming
// that any persisted settings or bookmarks imply user customization.
const rawDefaults: Record<string, unknown> = {
  'startpage-settings': DEFAULT_SETTINGS,
  'startpage-bookmarks': DEFAULT_CATEGORIES,
  'neko-aliases': [],
  'neko_startup_sites': [],
  'neko_startup_enabled': false,
  'focus-duration-min': 25,
  'blocked-sites': [],
  'custom-blocked-sites': [],
  'neko-bg-image': '',
  'neko-scratchpad': '',
  'neko-checklist': [],
  'neko-journal': {},
}
const defaults = readSnapshot({
  getItem: key => Object.hasOwn(rawDefaults, key) ? JSON.stringify(rawDefaults[key]) : null
}, { background: true, scratchpad: true, appearance:true })
const legacyDefaults = readSnapshot({getItem:key=>Object.hasOwn(rawDefaults,key)?JSON.stringify(rawDefaults[key]):null},{background:true,scratchpad:true})

function defaultChecklist(value: Value): boolean {
  // Scratchpad initializes one empty row with a random ID.
  if (!isObject(value) || !isObject(value.items) || !Array.isArray(value.order)) return false
  const ids = Object.keys(value.items)
  if (ids.length !== 1 || !equal(value.order, ids)) return false
  return equal(value.items[ids[0]], { text: '', done: false })
}

/** Conservative recommendation only; never authorize a write automatically.
 * Missing uninitialized groups are fine, but an explicitly emptied bookmark
 * list, edited field, changed order or nonempty optional content is custom. */
export function isDefaultConfiguration(local: JsonObject): boolean {
  return Object.entries(local).every(([key, value]) => {
    if (key === 'checklist' && defaultChecklist(value)) return true
    return Object.hasOwn(defaults, key) && (equal(value, defaults[key]) || equal(value,legacyDefaults[key]))
  })
}
