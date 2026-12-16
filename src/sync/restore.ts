import { restoreAppearance, legacyTheme, legacyFont } from './appearance.ts'
import { equal, isObject } from './merge.ts'
import type { Json, JsonObject, Value } from './merge.ts'
import { DEFAULT_SCOPE, readSnapshot } from './snapshot.ts'
import type { SyncScope } from './snapshot.ts'

type StorageReader = Pick<Storage, 'getItem'>
const GROUP_KEYS = {
  settings: 'startpage-settings',
  quickLinks: 'startpage-bookmarks',
  aliases: 'neko-aliases',
  startupSites: 'neko_startup_sites',
  startupEnabled: 'neko_startup_enabled',
  focusDuration: 'focus-duration-min',
  blockedSites: 'blocked-sites',
  customBlockedSites: 'custom-blocked-sites',
  background: 'neko-bg-image',
  notes: 'neko-scratchpad',
  checklist: 'neko-checklist',
  journal: 'neko-journal',
} as const
const scratchpadGroups = ['notes', 'checklist', 'journal']
function object(value: Value): JsonObject {
  if (!isObject(value)) throw new Error('Expected a configuration object')
  return value
}
function own(obj: JsonObject, key: string): Value {
  return Object.hasOwn(obj, key) ? obj[key] : undefined
}
function orderedIds(value: Value, ids: string[]): string[] {
  if (!Array.isArray(value) || !value.every(id => typeof id === 'string')) throw new Error('Invalid order list')
  const expected = new Set(ids)
  if (value.length !== expected.size || new Set(value).size !== expected.size || value.some(id => !expected.has(id)))
    throw new Error('Inconsistent configuration order; reconcile before applying')
  return value
}
function list(value: Json, key: string): Json[] {
  const source = object(value)
  const items = object(source.items)
  return orderedIds(source.order, Object.keys(items)).map(id => ({ ...object(own(items,id)), [key]: id }))
}
function bookmarks(value: Json): Json[] {
  const source = object(value)
  const cats = object(source.categories)
  const links = object(source.bookmarks)
  const orders = object(source.bookmarkOrder)
  const grouped = new Map<string,string[]>(Object.keys(cats).map(id => [id, []]))
  for (const [id, value] of Object.entries(links)) {
    const category = object(value).categoryId
    if (typeof category !== 'string' || !grouped.has(category))
      throw new Error('Bookmark belongs to a missing category; reconcile before applying')
    grouped.get(category)?.push(id)
  }
  return orderedIds(source.categoryOrder, Object.keys(cats)).map(id => ({
    ...object(own(cats,id)),
    id,
    bookmarks: orderedIds(own(orders,id), grouped.get(id) ?? []).map(linkId => {
      const link = object(own(links,linkId))
      return { id: linkId, title: link.title, url: link.url }
    })
  }))
}

/** Build and validate a complete write plan without touching local storage.
 * Only explicitly enabled groups are considered, and missing groups are not
 * interpreted as a request to erase local storage. */
export function buildStoragePatch(snapshot: JsonObject, current: StorageReader, scope: SyncScope = DEFAULT_SCOPE): Map<string,string> {
  const patch = new Map<string,string>()
  const selected: JsonObject = {}
  for (const [group, value] of Object.entries(snapshot)) {
    if (!Object.hasOwn(GROUP_KEYS, group)) throw new Error('Unknown cloud configuration group: ' + group)
    if (group === 'background' && !scope.background || scratchpadGroups.includes(group) && !scope.scratchpad) continue
    selected[group] = value
    let raw: Json = value
    if (group === 'settings') {
      const settings = object(value)
      raw = restoreAppearance(settings)
      if (settings.rssFeeds !== undefined) raw.rssFeeds = list(settings.rssFeeds, 'id')
    } else if (group === 'quickLinks') raw = bookmarks(value)
    else if (group === 'aliases') raw = list(value, 'key')
    else if (group === 'startupSites') raw = list(value, 'url')
    else if (group === 'customBlockedSites' || group === 'checklist') raw = list(value, 'id')
    else if (group === 'blockedSites') raw = Object.keys(object(value))
    patch.set(GROUP_KEYS[group as keyof typeof GROUP_KEYS], JSON.stringify(raw))
  }
  const normalized = readSnapshot({ getItem: key => patch.get(key) ?? null }, {...scope,appearance:true})
  if (!equal(normalized, selected)) throw new Error('Cloud configuration does not match the supported schema')
  // Existing connector credentials and unrelated settings must remain local.
  const settingsPatch = patch.get(GROUP_KEYS.settings)
  if (settingsPatch !== undefined) {
    const rawCurrent = current.getItem(GROUP_KEYS.settings)
    const original = rawCurrent === null ? {} : object(JSON.parse(rawCurrent) as Json)
    const incoming=JSON.parse(settingsPatch) as JsonObject
    if(!scope.appearance){
      // Keep a local custom selection if the peer supplied the same legacy fallback.
      if(incoming.theme!==undefined && incoming.theme===legacyTheme(original) && original.theme!==undefined)incoming.theme=original.theme
      if(incoming.font!==undefined && incoming.font===legacyFont(original.font) && original.font!==undefined)incoming.font=original.font
    }
    patch.set(GROUP_KEYS.settings, JSON.stringify({ ...original, ...incoming }))
  }
  return patch
}
