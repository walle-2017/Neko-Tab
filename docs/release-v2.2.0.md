## New in v2.2.0

- Google Drive two-way configuration sync, explicit first-sync choices and conflict review.
- Five-minute automatic synchronization while an active new tab is open; manual synchronization.
- Unified Backup & Restore with validated legacy import, up to ten recovery snapshots, and cloud history browsing. Imports pause cloud sync until you explicitly reconcile.
- Collapsible OAuth configuration, persisted sync status, incremental reads, optional background deduplication.

### Upgrade
Extract into your existing unpacked extension directory and reload the existing extension. Do not uninstall; preserve the extension ID and OAuth redirect URI. Existing cloud revisions and synchronization baselines remain compatible. Back up before upgrading. See [Cloud Sync setup and limitations](https://github.com/walle-2017/Neko-Tab/blob/main/docs/cloud-sync.md).

### Known limitations
Firefox and independent background sync are not fully verified/implemented; automatic sync requires a visible new tab. Cloud history is retained, not automatically deleted. Background asset deduplication is off by default and requires upgrading every device first. Cloud configuration is not client-side encrypted. Dependency audit warnings remain.
