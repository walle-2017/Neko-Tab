import { useState, useEffect, useCallback } from 'react'
import type { BookmarkCategory, Settings } from '../types'
import { sanitizeFontName } from '../utils/customTheme'
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from '../config/defaults'

export const STORAGE_KEYS = {
  SETTINGS: 'startpage-settings',
  BOOKMARKS: 'startpage-bookmarks',
  BG_IMAGE: 'neko-bg-image',
  CALENDAR_CONNECTED: 'neko-calendar-connected',
  CALENDAR_LAST_EVENT: 'neko-calendar-last-event',
  GMAIL_CONNECTED: 'neko-gmail-connected',
  GMAIL_LAST_EMAILS: 'neko-gmail-last-emails',
  GMAIL_DIGEST: 'neko-gmail-digest',
  WEATHER_CACHE: 'nekotab-weather-cache',
} as const;

export function useLocalStorage<T>(key: string, defaultValue: T): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      // Use pre-warmed state for settings if available
      if (key === 'startpage-settings' && typeof window !== 'undefined' && (window as any).__NEKO_SETTINGS__) {
        const preWarmed = (window as any).__NEKO_SETTINGS__;
        if (
          typeof preWarmed === 'object' && preWarmed !== null && !Array.isArray(preWarmed) &&
          typeof defaultValue === 'object' && defaultValue !== null && !Array.isArray(defaultValue)
        ) {
          return { ...defaultValue, ...preWarmed }
        }
        return preWarmed;
      }

      const stored = localStorage.getItem(key)
      if (!stored) return defaultValue
      
      const parsed = JSON.parse(stored)
      // If it's a plain object (not an array), merge with default value to ensure new properties exist
      if (
        typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) &&
        typeof defaultValue === 'object' && defaultValue !== null && !Array.isArray(defaultValue)
      ) {
        const merged = { ...defaultValue, ...parsed }
        
        // Migration: If user has custom art but no source selection yet, default to 'custom'
        if (key === 'startpage-settings' && parsed.asciiArt && !parsed.asciiArtSource) {
          (merged as any).asciiArtSource = 'custom'
        }

        // Migration: Move Google Calendar settings to connectors namespace
        if (key === 'startpage-settings' && parsed.showGoogleCalendar !== undefined) {
          (merged as any).connectors = {
            ...(parsed.connectors || {}),
            'google-calendar': {
              enabled: parsed.showGoogleCalendar,
              lookahead: parsed.googleCalendarLookahead ?? 4320,
            },
          }
          delete (merged as any).showGoogleCalendar
          delete (merged as any).googleCalendarLookahead
        }
        
        return merged as T
      }
      return parsed
    } catch {
      return defaultValue
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
      window.dispatchEvent(new CustomEvent('neko-storage-sync', { detail: key }))
    } catch (e) {
      console.error('Failed to save to localStorage:', e)
    }
  }, [key, value])

  // Cross-component sync: when another hook instance writes to the same key,
  // update this instance's state to match
  useEffect(() => {
    const syncFromStorage = () => {
      try {
        const raw = localStorage.getItem(key)
        if (raw === null) return
        setValue(prev => JSON.stringify(prev) === raw ? prev : JSON.parse(raw))
      } catch { /* ignore */ }
    }

    const customHandler = (e: Event) => {
      if ((e as CustomEvent).detail !== key) return
      syncFromStorage()
    }

    const storageHandler = (e: StorageEvent) => {
      if (e.key !== key) return
      syncFromStorage()
    }

    window.addEventListener('neko-storage-sync', customHandler)
    window.addEventListener('storage', storageHandler)

    return () => {
      window.removeEventListener('neko-storage-sync', customHandler)
      window.removeEventListener('storage', storageHandler)
    }
  }, [key])

  return [value, setValue]
}

export function useBookmarks() {
  const [categories, setCategories] = useLocalStorage<BookmarkCategory[]>('startpage-bookmarks', DEFAULT_CATEGORIES)

  // One-time migration: stored data may still contain the pre-rebrand "Twitter" entry
  useEffect(() => {
    setCategories(prev => {
      let changed = false
      const next = prev.map(cat => ({
        ...cat,
        bookmarks: cat.bookmarks.map(b => {
          if (b.title === 'Twitter' || b.url.includes('twitter.com')) {
            changed = true
            return {
              ...b,
              title: b.title === 'Twitter' ? 'X' : b.title,
              url: b.url.replace('twitter.com', 'x.com'),
            }
          }
          return b
        }),
      }))
      return changed ? next : prev
    })
  }, [setCategories])

  const addCategory = useCallback((name: string) => {
    setCategories(prev => [...prev, {
      id: crypto.randomUUID(),
      name,
      bookmarks: []
    }])
  }, [setCategories])

  const deleteCategory = useCallback((id: string) => {
    setCategories(prev => prev.filter(cat => cat.id !== id))
  }, [setCategories])

  const renameCategory = useCallback((id: string, name: string) => {
    setCategories(prev => prev.map(cat => 
      cat.id === id ? { ...cat, name } : cat
    ))
  }, [setCategories])

  const addBookmark = useCallback((categoryId: string, title: string, url: string) => {
    setCategories(prev => prev.map(cat => 
      cat.id === categoryId 
        ? { ...cat, bookmarks: [...cat.bookmarks, { id: crypto.randomUUID(), title, url }] }
        : cat
    ))
  }, [setCategories])

  const deleteBookmark = useCallback((categoryId: string, bookmarkId: string) => {
    setCategories(prev => prev.map(cat => 
      cat.id === categoryId 
        ? { ...cat, bookmarks: cat.bookmarks.filter(b => b.id !== bookmarkId) }
        : cat
    ))
  }, [setCategories])

  const editBookmark = useCallback((categoryId: string, bookmarkId: string, title: string, url: string) => {
    setCategories(prev => prev.map(cat => 
      cat.id === categoryId 
        ? { ...cat, bookmarks: cat.bookmarks.map(b => 
            b.id === bookmarkId ? { ...b, title, url } : b
          )}
        : cat
    ))
  }, [setCategories])

  const reorderCategories = useCallback((
    activeCategoryId: string,
    targetIndex: number
  ) => {
    setCategories(prev => {
      const sourceIndex = prev.findIndex(cat => cat.id === activeCategoryId)
      if (sourceIndex < 0) return prev

      const boundedTarget = Math.max(0, Math.min(targetIndex, prev.length))
      const insertIndex = boundedTarget - (sourceIndex < boundedTarget ? 1 : 0)
      if (insertIndex === sourceIndex) return prev

      const next = [...prev]
      const [activeCategory] = next.splice(sourceIndex, 1)
      next.splice(insertIndex, 0, activeCategory)
      return next
    })
  }, [setCategories])

  const moveBookmark = useCallback((
    bookmarkId: string,
    sourceCategoryId: string,
    targetCategoryId: string,
    targetIndex: number
  ) => {
    setCategories(prev => {
      const next = prev.map(cat => ({
        ...cat,
        bookmarks: [...cat.bookmarks],
      }))

      const sourceCategory = next.find(cat => cat.id === sourceCategoryId)
      const targetCategory = next.find(cat => cat.id === targetCategoryId)
      if (!sourceCategory || !targetCategory) return prev

      const sourceIndex = sourceCategory.bookmarks.findIndex(
        bookmark => bookmark.id === bookmarkId
      )
      if (sourceIndex < 0) return prev

      const boundedTarget = Math.max(
        0,
        Math.min(targetIndex, targetCategory.bookmarks.length)
      )
      const insertIndex =
        sourceCategoryId === targetCategoryId && sourceIndex < boundedTarget
          ? boundedTarget - 1
          : boundedTarget

      if (
        sourceCategoryId === targetCategoryId &&
        insertIndex === sourceIndex
      ) {
        return prev
      }

      const [bookmark] = sourceCategory.bookmarks.splice(sourceIndex, 1)
      targetCategory.bookmarks.splice(insertIndex, 0, bookmark)
      return next
    })
  }, [setCategories])

  return {
    categories,
    addCategory,
    deleteCategory,
    renameCategory,
    addBookmark,
    deleteBookmark,
    editBookmark,
    reorderCategories,
    moveBookmark,
  }
}

export function useTime() {
  const [time, setTime] = useState(new Date())

  useEffect(() => {
    const interval = setInterval(() => setTime(new Date()), 1000)
    return () => clearInterval(interval)
  }, [])

  return time
}

const FONT_URLS: Record<string, string> = {
  'JetBrains Mono': 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&display=swap',
  'Geist Mono':     'https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;700&display=swap',
  'Space Mono':     'https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&display=swap',
  'Fira Code':      'https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;700&display=swap',
  'Cascadia Code':  'https://fonts.googleapis.com/css2?family=Cascadia+Code:wght@400;700&display=swap',
  'IBM Plex Mono':  'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;700&display=swap',
  'Intel One Mono': 'https://fonts.googleapis.com/css2?family=Intel+One+Mono:wght@400;700&display=swap',
  'Iosevka':        'https://fonts.googleapis.com/css2?family=Iosevka:wght@400;700&display=swap',
  'Commit Mono':    'https://fonts.googleapis.com/css2?family=Commit+Mono:wght@400;700&display=swap',
  'Source Code Pro':'https://fonts.googleapis.com/css2?family=Source+Code+Pro:wght@400;700&display=swap',
  'Inconsolata':    'https://fonts.googleapis.com/css2?family=Inconsolata:wght@400;700&display=swap',
  'Hack':           'https://cdn.jsdelivr.net/npm/hack-font@3/build/web/hack.css',
}

// Custom fonts: try Google Fonts; if the family isn't there, a font installed on the computer is used instead
function googleFontUrl(family: string): string {
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}:wght@400;700&display=swap`
}

function addStylesheet(id: string, href: string) {
  if (document.getElementById(id)) return // already loaded
  const link = document.createElement('link')
  link.id = id
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

// The base stylesheets only include 400 and 700. Weights are requested one per stylesheet because
// Google Fonts rejects the whole request when a family lacks one of the listed weights.
function loadExtraWeights(family: string, fontWeight: number) {
  if (FONT_URLS[family] && !FONT_URLS[family].includes('fonts.googleapis.com')) return
  const shift = fontWeight - 400
  const needed = [300, 400, 500, 600].map(w => w + shift).filter(w => w >= 100 && w <= 900 && w !== 400 && w !== 700)
  for (const weight of needed) {
    const href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}:wght@${weight}&display=swap`
    addStylesheet(`font-${family.replace(/\s/g, '-')}-${weight}`, href)
  }
}

function loadFont(family: string) {
  const url = FONT_URLS[family] ?? googleFontUrl(family)
  addStylesheet(`font-${family.replace(/\s/g, '-')}`, url)
}

export function useSettings() {
  const [settings, setSettings] = useLocalStorage<Settings>('startpage-settings', DEFAULT_SETTINGS)

  useEffect(() => {
    const font = sanitizeFontName(settings.font || '') || 'JetBrains Mono'
    loadFont(font)
    localStorage.setItem('neko-font', font)
    document.documentElement.style.setProperty('--font-mono', `'${font}'`)
  }, [settings.font])

  useEffect(() => {
    const fontWeight = settings.fontWeight ?? 400
    loadExtraWeights(sanitizeFontName(settings.font || '') || 'JetBrains Mono', fontWeight)
    document.documentElement.style.setProperty('--font-weight-shift', String(fontWeight - 400))
  }, [settings.font, settings.fontWeight])

  return [settings, setSettings] as const
}
