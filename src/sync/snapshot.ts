import { legacyTheme, legacyFont, projectAppearance } from './appearance.ts'
import { isObject } from './merge.ts'
import type { Json, JsonObject, Value } from './merge.ts'

export interface SyncScope {
  background: boolean
  scratchpad: boolean
  appearance?: boolean
}
export const DEFAULT_SCOPE: SyncScope = { background: false, scratchpad: false }
export const DEFAULT_INTERVAL_MS = 5 * 60 * 1000
type StorageReader = Pick<Storage, 'getItem'>

const STRING_SETTINGS = ['userName', 'theme', 'clockFormat', 'asciiArtSource', 'asciiArt', 'customAsciiArt', 'githubUsername', 'font'] as const
const BOOLEAN_SETTINGS = ['showGreeting', 'showClock', 'showWeather', 'showStatusBar', 'showTabCounter', 'showDailyGoal', 'showGitHubStreak', 'showRssTicker', 'showChromeTab', 'showBookmarks', 'showBrowserBookmarks', 'showFrequentlyVisited', 'showAsciiArt', 'startupSitesEnabled'] as const
const NUMBER_SETTINGS = ['bgDim', 'bgBlur', 'typingWordCount', 'typingDailyGoal', 'typingTimeLimit'] as const

function read(storage: StorageReader, key: string): Value {
  const raw = storage.getItem(key)
  if (raw === null) return undefined
  try { return JSON.parse(raw) as Json }
  catch { throw new Error('Invalid local configuration: ' + key) }
}
function object(value: Value, name: string): JsonObject {
  if (!isObject(value)) throw new Error('Invalid object: ' + name)
  return value
}
function array(value: Value, name: string): Json[] {
  if (!Array.isArray(value)) throw new Error('Invalid array: ' + name)
  return value
}
function string(value: Value, name: string): string {
  if (typeof value !== 'string') throw new Error('Invalid string: ' + name)
  return value
}
function boolean(value: Value, name: string): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid boolean: ' + name)
  return value
}
function number(value: Value, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Invalid number: ' + name)
  return value
}
function uniqueMap(rows: [string, Json][]): JsonObject {
  const ids = new Set<string>()
  for (const [id] of rows) {
    if (!id || ids.has(id)) throw new Error('Duplicate or empty configuration item ID')
    ids.add(id)
  }
  return Object.fromEntries(rows)
}
/** Maps entities by stable ID so editing one bookmark does not replace the entire list. */
export function normalizeBookmarks(value: Json): JsonObject {
  const categories: [string, Json][] = []
  const bookmarks: [string, Json][] = []
  const categoryOrder: string[] = []
  const bookmarkOrder: [string, Json][] = []
  for (const entry of array(value, 'bookmarks')) {
    const category = object(entry, 'category')
    const id = string(category.id, 'category ID')
    categories.push([id, { name: string(category.name, 'category name') }])
    categoryOrder.push(id)
    const order: string[] = []
    for (const row of array(category.bookmarks, 'category bookmarks')) {
      const bookmark = object(row, 'bookmark')
      const bookmarkId = string(bookmark.id, 'bookmark ID')
      order.push(bookmarkId)
      bookmarks.push([bookmarkId, { categoryId: id, title: string(bookmark.title, 'title'), url: string(bookmark.url, 'URL') }])
    }
    bookmarkOrder.push([id, order])
  }
  return { categories: uniqueMap(categories), bookmarks: uniqueMap(bookmarks), categoryOrder, bookmarkOrder: uniqueMap(bookmarkOrder) }
}
function normalizeList(value: Json, key: string, project: (item: JsonObject) => Json): JsonObject {
  const rows: [string, Json][] = array(value, key).map(entry => {
    const item = object(entry, key)
    return [string(item[key], key), project(item)]
  })
  return { items: uniqueMap(rows), order: rows.map(([id]) => id) }
}
function projectSettings(value: Json, extended: boolean): JsonObject {
  const input = object(value, 'settings')
  const output: JsonObject = {}
  for (const key of STRING_SETTINGS) if (input[key] !== undefined) output[key] = string(input[key], key)
  if (extended) Object.assign(output,projectAppearance(input))
  else {
    const theme=legacyTheme(input),font=legacyFont(input.font)
    if(theme!==undefined)output.theme=theme
    if(font!==undefined)output.font=font
  }
  for (const key of BOOLEAN_SETTINGS) if (input[key] !== undefined) output[key] = boolean(input[key], key)
  for (const key of NUMBER_SETTINGS) if (input[key] !== undefined) output[key] = number(input[key], key)
  if (input.weather !== undefined) {
    const w = object(input.weather, 'weather')
    const loc = w.location === null ? null : object(w.location, 'weather location')
    output.weather = {
      enabled: boolean(w.enabled, 'weather enabled'),
      location: loc === null ? null : { name: string(loc.name, 'location name'), lat: number(loc.lat, 'latitude'), lon: number(loc.lon, 'longitude'), timezone: string(loc.timezone, 'timezone') }
    }
  }
  if (input.rssFeeds !== undefined) output.rssFeeds = normalizeList(input.rssFeeds, 'id', item => ({
    name: string(item.name, 'feed name'), url: string(item.url, 'feed URL'),
    enabled: boolean(item.enabled, 'feed enabled'), maxItems: number(item.maxItems, 'feed max items')
  }))
  return output
}

/** Explicit allowlist. Do not enumerate storage, read chrome.storage.local credentials,
 * or include opaque connector settings. Disabled groups are absent, not deleted. */
export function readSnapshot(storage: StorageReader, scope: SyncScope = DEFAULT_SCOPE): JsonObject {
  const data: JsonObject = {}
  const add = (name: string, key: string, project: (value: Json) => Json) => {
    const value = read(storage, key)
    if (value !== undefined) data[name] = project(value)
  }
  add('settings', 'startpage-settings', value=>projectSettings(value,!!scope.appearance))
  add('quickLinks', 'startpage-bookmarks', normalizeBookmarks)
  add('aliases', 'neko-aliases', value => normalizeList(value, 'key', item => ({ url: string(item.url, 'alias URL') })))
  add('startupSites', 'neko_startup_sites', value => normalizeList(value, 'url', () => ({})))
  add('startupEnabled', 'neko_startup_enabled', value => boolean(value, 'startup enabled'))
  add('focusDuration', 'focus-duration-min', value => number(value, 'focus duration'))
  add('blockedSites', 'blocked-sites', value => uniqueMap(array(value, 'blocked sites').map(v => [string(v, 'blocked site'), true])))
  add('customBlockedSites', 'custom-blocked-sites', value => normalizeList(value, 'id', item => ({ domain: string(item.domain, 'blocked domain') })))
  if (scope.background) add('background', 'neko-bg-image', value => string(value, 'background'))
  if (scope.scratchpad) {
    add('notes', 'neko-scratchpad', value => string(value, 'notes'))
    add('checklist', 'neko-checklist', value => normalizeList(value, 'id', item => ({ text: string(item.text, 'checklist text'), done: boolean(item.done, 'checklist done') })))
    add('journal', 'neko-journal', value => Object.fromEntries(Object.entries(object(value, 'journal')).map(([date, entry]) => [date, string(entry, 'journal entry')])))
  }
  return data
}
