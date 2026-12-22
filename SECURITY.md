# Security policy

## Supported versions

The latest stable Chromium release is the primary supported version. The archived Firefox package is not a verified current release.

## Reporting vulnerabilities

Use GitHub's private vulnerability reporting feature if enabled, or contact the repository maintainer privately. Do not post credentials, personal backup files, OAuth tokens or exploit details in public issues.

## Handling sensitive data

- Never commit real API keys, OAuth client secrets, access or refresh tokens, private signing keys, or user backup files.
- The manifest extension key is a public SPKI key, not a private signing key. Do not remove it to address a secret-scanning finding.
- Ordinary backups and cloud synchronization exclude credentials; Drive files are not client-side encrypted.
- Full migration backups may contain credentials and must remain encrypted and private. Keep the password separately.
- Use local environment files for build configuration. Browser extension bundles are public to anyone who installs them; never embed confidential credentials.

## Automated checks

Security audit runs Gitleaks against reachable Git history, tracked source, a fresh build, the published v2.3.0 ZIP and the archived Firefox ZIP. Findings are redacted in logs. This is pattern-based detection, not proof of absence of secrets; screenshots, videos, inaccessible history and arbitrary encoded secrets require separate review. If a real credential is exposed, revoke or rotate it before considering history cleanup.
