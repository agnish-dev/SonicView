# Security Policy

SonicView takes the security of its users, devices, and releases seriously.

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 1.2.x   | Yes       |
| < 1.2.0 | No        |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately through **GitHub Private Vulnerability Reporting** (enabled on this repository):

1. Open the **Security** tab on `https://github.com/agnish-dev/SonicView`.
2. Click **Advisories** → **Report a vulnerability**.
3. Describe the issue, affected version, reproduction steps, and potential impact.

Alternatively, contact the maintainer (**Agnish**) through the links listed on the SonicView website footer. We aim to acknowledge valid reports promptly and issue a fix in the next release.

## Security Safeguards in SonicView

- **Hardware-Backed Credential Storage (Android):** Optional Google/YouTube sign-in tokens and session data are encrypted with `AndroidKeyStore` (`AES/GCM/NoPadding`, 256-bit) inside private app storage.
- **Strict Transport Security:** Cleartext HTTP is disabled (`network_security_config.xml`), and release APKs trust only official system Certificate Authorities.
- **Content Security Policy (CSP):** Restricts script, frame, media, and network origins inside the app WebView.
- **Verified Official Updates:** In-app Android updates download only from official `github.com/agnish-dev/SonicView/releases/` HTTPS URLs (with path-traversal rejection) and require both a valid 64-character **SHA-256 checksum** match and a matching **official release signing certificate** before launching the Android installer.
- **Release Hardening:** WebView Chrome DevTools remote debugging is disabled and verbose/debug/info/warn logs are stripped in release builds.
- **Backend Protections:** Explicit CORS origin allowlist (`allow_credentials=False`) and SSRF validation (HTTPS-only allowlisted media hosts, public-IP DNS checks, and per-hop redirect validation) on `/api/proxy_stream`.
- **Android Backups Disabled:** `android:allowBackup="false"` prevents unencrypted app-data extraction via standard backups.

## Verifying Official Downloads

Official Android APKs are published only on:

- `https://github.com/agnish-dev/SonicView/releases`

You can verify a downloaded APK's SHA-256 checksum against `public/update.json` before installing:

```powershell
(Get-FileHash ".\SonicView.apk" -Algorithm SHA256).Hash.ToLower()
```
