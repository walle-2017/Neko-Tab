# Cloud Sync (development plan)

Confirmed requirements: visible Google Drive directory, drive.file scope; two-way manual and automatic synchronization every five minutes; explicit first-sync choices (merge recommended); field-level three-way merge; ask on conflicting changes and delete/edit; backup before destructive operations. API keys and tokens never sync. Scratchpad/checklist/journal and background image are opt-in and off by default. Chrome, Edge, Firefox are targets. No client-side encryption in v1.

Development is isolated to feat/cloud-sync. CI builds test artifacts, never tags or publishes a release.

## Milestones
- [x] Pure merge primitive and tests for independent edits, identical edits, deletes and conflicts.
- [x] Allowlisted snapshot projection, bookmark/category normalization, opt-out merge semantics and validated local write-plan generation.
- [ ] Apply write plans transactionally with recovery snapshots, concurrent UI edits and cross-tab updates.
- [x] Drive API adapter for visible Neko-Tab folder, pagination, account lookup and immutable revision upload; mocked API tests.
- [x] Revision graph validation, unique common ancestor detection and fork merge tests.
- [x] Scoped OAuth acquisition, account/folder binding, two-head orchestration and first-sync/conflict plans.
- [ ] Resolve duplicate folder/revision cases, more than two concurrent heads, orphaned categories and complex common ancestors.
- [x] First sync, per-conflict confirmation, persistent baseline and immutable history for deletion tracking, latest recovery snapshot export.
- [ ] Multi-snapshot recovery UI, explicit tombstone lifecycle and crash-journal recovery.
- [x] Settings panel, foreground five-minute scheduling and multi-tab lock.
- [ ] Background scheduling while no new tab is open, durable retry state, and validated OAuth credentials for each browser.
- [ ] Test real sign-in and multi-device behavior in Chrome, Edge, Firefox.

The experimental Cloud Sync settings module is now available on this branch. Do not use it on irreplaceable data before browser integration testing. The engine reconciles compatible order changes and refuses orphaned category relationships.

Do not wire the provisional merge result to storage until conflicts, schema validation and snapshot recovery are handled. Arrays are atomic in the primitive; entity normalization and order handling are separate work. Do not use the existing destructive backup import for sync.

## Experimental build setup

1. Enable Google Drive API in a Google Cloud project. Configure OAuth consent and test users if needed.
2. For Chrome native identity, build with the existing GOOGLE_CLIENT_ID and stable GOOGLE_EXTENSION_KEY configuration. Scope is requested separately when Connect is clicked.
3. An optional web OAuth client ID can be entered in Cloud Sync. The extension displays its exact redirect URL. The client and redirect must be supported by Google and the browser. Edge/Firefox authorization is not yet verified; no client secret or token is stored in the repository.
4. Connect, choose Sync Now, and review first-sync and per-item conflicts. The ordinary My Drive Neko-Tab directory holds unencrypted configuration revisions. Optional notes/background remain off unless enabled. Disconnect retains cloud files.
5. Automatic synchronization currently runs only from a visible new tab after a baseline exists, with five-minute throttling. This is not a service-worker background sync. Latest recovery snapshot can be downloaded locally; it may contain private local fields and should be protected.

CI mocks Drive calls and verifies compilation; it does not certify real OAuth, Firefox installation, live concurrency, or background synchronization. Existing dependency audit warnings are outside this feature's scope.
