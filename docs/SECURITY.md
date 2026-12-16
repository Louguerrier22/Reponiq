# Security

Reponiq is a local native application. The current candidate’s full audit, platform verification, and publication status are recorded in RELEASE_CHECKLIST.md; a successful build is not a security certification.

## Credentials and local data

GitHub personal access tokens are validated with GitHub.com and stored in the OS credential store. The database stores login/host metadata, repository organization, and activity, not the token. URL userinfo, query strings, and fragments are stripped before remote metadata is persisted and existing stored remotes are sanitized on startup. Git configuration and old backups may still contain credentials; Reponiq does not rewrite those files.

Normal Git error messages expose a generic status. Live logs additionally store bounded, redacted Git stderr and application diagnostics locally. Log redaction handles common credential fields and known account secrets, but is not a substitute for reviewing private details before sharing. API errors do not echo response bodies. Never paste tokens into logs, issues, screenshots, or pull requests. Revoke compromised tokens through GitHub. Use fine-grained read-only Actions permissions for monitoring alone. PR review and merge require additional write permissions; browser public_repo/repo scopes are broader and are disclosed before sign-in.

## Theme downloads

Opening **VS Code**, typing a query and importing a local file make no theme requests. **Search**, page navigation and retries send the submitted search text and page offset to `open-vsx.org`. The service also receives the connection IP address. Reponiq does not attach GitHub credentials, repository paths or saved look names. Selecting an extension fetches its metadata and package from Open VSX or `openvsx.eclipsecontent.org`. Reponiq reads the manifest and colour files in memory without running extension code. The package limit is 24 MiB. Saved colours and personal looks stay in the local preferences database. Removing a saved look and applying the change removes that snapshot from active preferences. Switch to Reponiq colours to clear the active imported palette. Existing backups may still contain older preferences.

The [Eclipse privacy policy](https://www.eclipse.org/legal/privacy/) describes international processing and gives examples of retention periods for site activity. It does not specify a separate deadline for deleting registry API queries. Contact Eclipse about its records through that policy. For questions about a particular theme, check its licence on the extension overview as described in the [Open VSX FAQ](https://www.eclipse.org/legal/open-vsx-registry-faq/).

## Trust boundaries

Tauri exposes an explicit IPC command allowlist and minimal desktop capabilities. Git receives argument arrays without a shell. Register only repositories you trust: Git hooks, filters, helpers, signing tools, and configured remotes remain executable behavior under your local account. Reponiq is not a sandbox for hostile repositories.

Local Git work runs in bounded background workers. Git output and command time are limited; a timeout or interrupted mutation is not proof that no changes occurred. Check repository state before retrying. Device access and database backups can reveal private paths, project names, activity, and account metadata.

Token-bearing REST requests are restricted to `api.github.com` over HTTPS. Device authorization and credential refresh use fixed `github.com` HTTPS endpoints. Redirects are refused, responses are bounded, and no client secret is embedded. OAuth tokens never enter webview state. Public account-list clones run without authentication. Private account-list cloning supplies the selected account token through a command-local Git credential helper, scoped to the exact HTTPS repository on `github.com`, with redirects disabled. The token is passed in the child environment and is not saved to Git configuration, remote URLs, or system credential helpers. URL cloning uses system Git authentication and rejects embedded credentials and executable remote-helper URLs. PR merge revalidates the reviewed SHA and provider policy; system Git operations separately validate current branch/HEAD and working state. No telemetry or Reponiq-hosted server is configured. Other system Git operations use their own credentials and network settings independently.

## Reporting and distribution

Use the repository’s private reporting channel if available; otherwise contact its owner through the private repository without including credentials or private exploit details. Do not publish sensitive reports as public issues. This document does not claim GitHub private vulnerability reporting is enabled.

Version 1.0 binaries have no automatic updater. Beginning with 1.1, Windows and AppImage update packages must have a valid Tauri signature bound to the exact announced version. Reponiq checks the signature before offering the update and again on installation. GitHub supplies the manifest and packages over HTTPS and the app uses its embedded public key for verification. Tauri package signatures are separate from Windows Authenticode. The build workflow has read-only repository contents permission and produces artifacts only. Publication requires exact-candidate checks, both platform packages, and the mandatory full security audit.
