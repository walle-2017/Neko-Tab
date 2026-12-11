# Cloud Sync (development plan)

Confirmed requirements: visible Google Drive directory, drive.file scope; two-way manual and automatic synchronization every five minutes; explicit first-sync choices (merge recommended); field-level three-way merge; ask on conflicting changes and delete/edit; backup before destructive operations. API keys and tokens never sync. Scratchpad/checklist/journal and background image are opt-in and off by default. Chrome, Edge, Firefox are targets. No client-side encryption in v1.

Development is isolated to feat/cloud-sync. CI builds test artifacts, never tags or publishes a release.

## Milestones
- [x] Pure merge primitive and tests for independent edits, identical edits, deletes and conflicts.
- [ ] Allowlisted storage adapter; normalize bookmark/category IDs and order; exclude credentials and caches; scope opt-outs are not deletions.
- [ ] Drive provider: visible Neko-Tab folder, immutable revisions, authenticated account binding, pagination, validation and concurrent-head handling.
- [ ] First sync, per-conflict resolution, persistent baseline and deletion markers, recovery snapshots.
- [ ] Settings panel, browser-specific OAuth, automatic scheduling and retry, multi-tab serialization.
- [ ] Test real sign-in and multi-device behavior in Chrome, Edge, Firefox.

Do not wire the provisional merge result to storage until conflicts, schema validation and snapshot recovery are handled. Arrays are atomic in the primitive; entity normalization and order handling are separate work. Do not use the existing destructive backup import for sync.
