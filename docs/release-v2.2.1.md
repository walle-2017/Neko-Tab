## What's new

- Quick Links automatically restore missing website icons from local IndexedDB, browser favicon records or same-origin HTTPS icon resources.
- Google Drive synchronizes cached website icons separately from configuration revisions. Existing data, revision history and synchronization baselines are preserved.
- Backup & Restore optionally includes cached Quick Link icons with format, size and checksum validation. Restoring icons only fills missing entries.
- Conflict review shows category/link names, icons, changed positions and explicit local/cloud choices.
- Compatible independent order edits merge automatically; contradictory edits still require confirmation.

## Upgrade

Download the ZIP, extract it into the existing unpacked extension directory (back up the directory first), and reload the extension in Chrome or Edge. Do not uninstall or move the existing installation. Existing OAuth binding and local configuration are retained when the extension ID remains unchanged.

## Verification and limitations

User acceptance passed for the agreed checklist; offline verification was explicitly skipped. Cloud-only icon recovery has not been isolated from automatic website retrieval. Firefox is not verified. Automatic recovery snapshots and cloud-history exports remain configuration-only. No cloud files are deleted or sync baselines reset by this release.
