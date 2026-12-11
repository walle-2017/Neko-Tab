# Cloud Sync (development plan)

Confirmed requirements: visible Google Drive directory, drive.file scope; two-way manual and automatic synchronization every five minutes; explicit first-sync choices (merge recommended); field-level three-way merge; ask on conflicting changes and delete/edit; backup before destructive operations. API keys and tokens never sync. Scratchpad/checklist/journal and background image are opt-in and off by default. Chrome, Edge, Firefox are targets. No client-side encryption in v1.

Development is isolated to feat/cloud-sync. CI builds test artifacts, never tags or publishes a release.

## Milestones
- [x] Pure merge primitive and tests for independent edits, identical edits, deletes and conflicts.
- [x] Allowlisted snapshot projection, bookmark/category normalization, opt-out merge semantics and validated local write-plan generation.
- [ ] Apply write plans transactionally with recovery snapshots, concurrent UI edits and cross-tab updates.
- [x] Drive API adapter for visible Neko-Tab folder, pagination, account lookup and immutable revision upload; mocked API tests.
- [x] Revision graph validation, unique common ancestor detection and fork merge tests.
- [ ] OAuth token acquisition and account binding, duplicate folder/revision recovery, concurrent-head orchestration, and end-to-end validation.
- [ ] First sync, per-conflict resolution, persistent baseline and deletion markers, recovery snapshots.
- [ ] Settings panel, browser-specific OAuth, automatic scheduling and retry, multi-tab serialization.
- [ ] Test real sign-in and multi-device behavior in Chrome, Edge, Firefox.

The test artifacts produced so far contain the foundations only, not an enabled Cloud Sync settings module. The adapter intentionally rejects inconsistent order and category relationships until the merge orchestration can reconcile them.

Do not wire the provisional merge result to storage until conflicts, schema validation and snapshot recovery are handled. Arrays are atomic in the primitive; entity normalization and order handling are separate work. Do not use the existing destructive backup import for sync.
