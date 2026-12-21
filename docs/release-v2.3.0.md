# Neko-Tab v2.3.0

- Expanded appearance customization: light themes, custom themes, fonts, text weight and colors.
- Optional extended appearance synchronization.
- Password-encrypted full migration backup, including optional AI credentials, icons, Drive binding and synchronization baseline.
- Stable default Chromium extension identity and improved OAuth recovery guidance.

## Important upgrade instructions
Existing installations without the fixed extension ID must first export and verify a full encrypted migration backup using the migration-capable test build. Keep the old installation until recovery succeeds. Load the new build separately, restore the backup and add the current redirect URI to the existing Google OAuth client while retaining old URIs. Do not disconnect or reset the synchronization baseline. Subsequent updates with the same fixed ID can overwrite the existing installation directory and reload. OAuth may require interactive authorization. Firefox identity compatibility has not been verified.
