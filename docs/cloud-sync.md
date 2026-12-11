# Neko-Tab Cloud Sync (v2.2.0)

## Setup
1. Enable Google Drive API in a Google Cloud project; configure the OAuth consent screen and test users if required.
2. Register a Web application OAuth client. Add the exact redirect URI displayed by each installed extension (including the trailing slash). Enter the complete client ID in Settings → Cloud Sync. No client secret is needed. Use the same OAuth project and account across devices.
3. Connect and select Sync Now. Review the first-sync dialog. A fresh default configuration recommends cloud restore; customized configurations recommend smart merge. The user must confirm.
4. Update unpacked extensions in their existing directory and reload, rather than uninstalling or loading from a new path. A changed extension ID may change the redirect URI and isolate local data.
5. Native Chrome OAuth is optional for builds configured with GOOGLE_CLIENT_ID and GOOGLE_EXTENSION_KEY; real Firefox authorization and installation remain unverified.

## Synchronization
Visible My Drive/Neko-Tab folder, drive.file scope, immutable JSON revisions. Automatic sync every five minutes while a new tab is visible, after initial synchronization; not an independent background service worker. Manual sync available. OAuth settings are expandable; reauthorization does not reset the existing baseline. Actual changes, not unchanged checks, generate revisions. Conflicts require user confirmation. More than two concurrent heads or inconsistent history stop sync for safety. Do not delete older revisions.

Sync covers supported appearance, settings, Quick Links, categories/order, aliases, RSS, startup and focus configuration. Background and notes/checklist/journal are opt-in, off by default. AI credentials, OAuth tokens, caches and sync identity are excluded. Drive files are not client-side encrypted.

## Backup & Restore
Manual backup uses neko-tab-backup schema version 2 and a configuration allowlist. Legacy backups are accepted for supported groups; unrelated fields and credentials are skipped. Missing groups are retained (even in a full supported snapshot); explicit empty lists may replace existing lists. Local recovery stores up to ten distinct snapshots, subject to browser storage quota, and supports export and local restore. Import/restore previews differences, shares the sync lock, saves a recovery snapshot and pauses sync persistently without resetting its baseline. Review cloud reconciliation before resuming: smart merge, publish local or restore cloud; cancelling keeps the pause. Reset ALL Data is blocked while a cloud account is linked; disconnect explicitly only if you intend to remove the local binding. No reset or restore deletes cloud files.

## History and storage
current.json is advisory, never authoritative; Drive revisions are still enumerated. Unchanged revision bodies can be cached using server version/checksum. Cloud history can be browsed, exported or restored locally, then reconciled as a new revision. All history is retained; safe cloud deletion requires tracking all devices and is not implemented. Optional background asset deduplication uses SHA-256 and a new wire format; it is off by default. Upgrade every device before enabling, because older builds cannot read asset-bearing revisions. Existing revisions and baselines are preserved.

## Verification and remaining limitations
Run npm ci, node --test tests/sync/*.test.ts, npm run build. CI checks version metadata and MV3 manifest and uploads an unpacked-extension artifact. CI mocks Drive, not live OAuth, browser installation, actual concurrent UI writes or crash recovery. Multi-tab writes use a shared operation lock but ordinary UI changes are not fully transactional. Storage quotas, expiry, background scheduling, complex concurrent histories and Firefox-specific compatibility remain limitations. Existing dependency audit warnings are not resolved by this release.
