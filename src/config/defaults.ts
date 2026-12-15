import type { BookmarkCategory, Settings } from '../types.ts'
import { CAT_ASCII } from '../components/ascii.ts'

export const DEFAULT_CATEGORIES: BookmarkCategory[] = [
  {
    id: '1',
    name: 'Design',
    bookmarks: [
      { id: '1-1', title: 'Dribbble', url: 'https://dribbble.com' },
      { id: '1-2', title: 'Behance', url: 'https://behance.net' },
      { id: '1-3', title: 'Figma', url: 'https://figma.com' },
    ]
  },
  {
    id: '2',
    name: 'Dev',
    bookmarks: [
      { id: '2-1', title: 'GitHub', url: 'https://github.com' },
      { id: '2-2', title: 'Stack Overflow', url: 'https://stackoverflow.com' },
      { id: '2-3', title: 'MDN', url: 'https://developer.mozilla.org' },
    ]
  },
  {
    id: '3',
    name: 'Socials',
    bookmarks: [
      { id: '3-1', title: 'X', url: 'https://x.com' },
      { id: '3-2', title: 'Reddit', url: 'https://reddit.com' },
      { id: '3-3', title: 'LinkedIn', url: 'https://linkedin.com' },
    ]
  },
  {
    id: '4',
    name: 'Entertainment',
    bookmarks: [
      { id: '4-1', title: 'YouTube', url: 'https://youtube.com' },
      { id: '4-2', title: 'Netflix', url: 'https://netflix.com' },
      { id: '4-3', title: 'Spotify', url: 'https://spotify.com' },
    ]
  },
]

export const DEFAULT_SETTINGS: Settings = {
  userName: 'User',
  showGreeting: true,
  showClock: true,
  showWeather: false,
  showStatusBar: true,
  showTabCounter: true,
  theme: 'carbon',
  customThemes: [],
  clockFormat: '24h',
  bgDim: 40,
  bgBlur: 0,
  showDailyGoal: true,
  showGitHubStreak: false,
  githubUsername: '',
  weather: { enabled: false, location: null },
  showRssTicker: false,
  rssFeeds: [],
  font: 'JetBrains Mono',
  fontWeight: 400,
  textColors: { primary: null, secondary: null },
  asciiArtSource: 'cat',
  customAsciiArt: CAT_ASCII,
  asciiArt: CAT_ASCII,
  showChromeTab: false,
  showBookmarks: true,
  showBrowserBookmarks: false,
  showFrequentlyVisited: true,
  showAsciiArt: true,
  connectors: {},
  startupSitesEnabled: false,
  typingWordCount: 50,
  typingDailyGoal: 5,
  typingTimeLimit: 60,
}

