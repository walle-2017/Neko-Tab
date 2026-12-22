# Neko-Tab

This repository is a fork of [uddin-rajaul/Neko-Tab](https://github.com/uddin-rajaul/Neko-Tab).

For the original project overview, features, keyboard shortcuts and usage, see the **[upstream README](https://github.com/uddin-rajaul/Neko-Tab/blob/main/README.md)**.

## Fork Changes

Compared with upstream, this fork adds or improves:

- **Quick Links layout and editing** — scrollable bookmark categories, stable grid layout, overflow indicators and consistent save/cancel controls.
- **Drag sorting** — reorder categories and move bookmarks within or across categories, with precise drop targets and automatic scrolling.
- **Native browser bookmarks** — optional read-only bookmark tree, collapsible sections and independent scrolling.
- **Responsive interface** — adaptive layout, unified floating toolbar, compact status bar and improved dialog positioning.
- **Typing test** — improved keyboard focus and shortcut isolation.
- **Google Drive cloud sync** — bidirectional configuration sync, automatic synchronization, field-level merging, conflict review and cloud revision history.
- **Quick Link icon sync** — local favicon caching, independent Drive icon assets and improved ordering conflict resolution.
- **Backup & Restore** — compatible configuration imports, local recovery snapshots and safe reconciliation after restoration.
- **Custom appearance** — custom themes, additional light themes, configurable fonts, font weight and primary/secondary text colors, with optional extended appearance sync.
- **Encrypted migration** — password-protected full backups for reinstalls and new devices, with optional credentials, Drive binding, sync baseline and recovery data; OAuth tokens are excluded.
- **Stable Chromium identity** — fixed extension ID, OAuth redirect diagnostics and safer migration and reconnection.
- **Release and security automation** — unified version metadata, build and sync tests, extension identity verification and automated credential scanning.

## Installation

Download the [latest fork release](https://github.com/walle-2017/Neko-Tab/releases/latest), extract the ZIP to a permanent directory, then enable Developer mode at `chrome://extensions/` or `edge://extensions/` and choose **Load unpacked**. Select the folder containing `manifest.json`.

For updates with the same extension ID, overwrite the existing directory and reload the extension rather than uninstalling it. For the first migration from an older path-derived ID, follow the [migration guide](docs/cloud-sync.md) before switching. Chrome and Edge are the primary targets; Firefox is unverified.

## Documentation

- [Cloud sync, backup and migration guide](docs/cloud-sync.md)
- [Release history](https://github.com/walle-2017/Neko-Tab/releases)
- [Security policy](SECURITY.md)

## License

MIT. Original project by [uddin-rajaul](https://github.com/uddin-rajaul).
