# Development

Use Node.js 22, npm, stable Rust, Git, and the native [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for the host platform. Windows builds need Microsoft C++ Build Tools and WebView2. Linux builds need WebKitGTK 4.1, GTK, appindicator, OpenSSL, D-Bus, and packaging libraries.

Native tests create temporary Git repositories and make local commits using the global Git identity. On this repository's disposable GitHub-hosted runners, CI sets the owner's public GitHub username and no-reply email for fixture commits. Local machines and self-hosted runners keep their existing settings. CI stops before the suite if the global name or email is missing or the resolved author or committer differs. Git hooks stay enabled and must permit fixture commits. From a temporary directory outside the checkout, check that `git config --global --get user.name` and `git config --global --get user.email` both return nonempty values. Before running the suite, confirm that `git var GIT_AUTHOR_IDENT` and `git var GIT_COMMITTER_IDENT` both show that same name and email.

To check the appearance picker in Chromium, build the app with `npm run build`, then run `node scripts/appearance-playwright.cjs` with Playwright 1.61.0 and its Chromium installed. The script resolves the optional Playwright package locally or from `NODE_PATH`. It serves the built files from dist through Playwright routing, compares applied workspace colours with each preview in both modes, injects a test bridge for native commands and saves screenshots to `.work/appearance-playwright/`. The live registry check runs separately with `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib open_vsx:: -- --include-ignored`.

Install dependencies with `npm ci`; both npm and Cargo lockfiles are committed. Start with `npm run tauri dev`. A plain `npm run dev` opens a web preview without native Git/database commands; browser tests inject fixtures only in the test harness.

```bash
npm test
npm run build
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo test --locked --manifest-path src-tauri/Cargo.toml
node scripts/release.mjs verify
```

`npm run build` checks React/TypeScript and creates the frontend bundle. The Linux startup smoke test now requires a frontend-mounted event after rendering-frame callbacks, in addition to the window and database. Set `REPONIQ_SMOKE_BINARY` to validate the actual packaged AppImage, and test with an existing cache/profile as well as a fresh one. Native installers require `npm run tauri build -- --bundles nsis` on Windows or `npm run tauri build -- --bundles deb,rpm,appimage` on Linux. Rebuild after any source or icon change. `assets/reponiq.svg` owns the original app mark; `npm run tauri icon -- assets/reponiq.svg` regenerates platform artwork.

## Release

Version the npm package/lockfile, Cargo manifest/lockfile, and Tauri configuration together. Build/test the exact candidate. The workflow runs frontend checks and native Windows/Linux packaging, with a Linux startup smoke test and exact installer collection. `node scripts/release.mjs collect windows-x64` (or `linux-x64`) copies only the declared installer formats and writes SHA-256 checksums.

Push the reviewed source before creating the matching version tag. Tags must match the application version and descend from `origin/main`. Collect both platform artifacts from the same commit, combine checksums, finish the full candidate-bound security audit and applicable release checks, then publish the GitHub release with those exact files. CI cannot publish a release. Do not advertise unbuilt formats or substitute source ZIPs for installers.

Version 1.1 and later support signed updates for Windows NSIS and Linux AppImage. See [the offline signing workflow](../CONTRIBUTING.md#signed-updates). Native builds, installed/runtime evidence, visual review, and publication are tracked separately in [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md).

## Ownership

`src/react/App.tsx` owns workspace orchestration, `src/react/lib/Modal.tsx` owns shared dialog focus behavior, and `src/lib/api.ts` owns typed IPC and filtering. `src-tauri/src/lib.rs` owns bounded worker commands, Git, SQLite, GitHub, and the tray. `src-tauri/src/storage.rs` owns the rename-compatible storage selection. Keep compatible database contracts and use isolated fixtures for tests.

`components.json` configures the official shadcn CLI. Use reviewed registry items when developing UI components. The theme browser contacts Open VSX on explicit search, pagination, retry or extension selection. Opening the tab and typing must stay offline. It reads workbench colours from the selected package or a local JSON file. The active palette and named looks work offline after saving. Check both light and dark modes and confirm that choosing a palette preserves the selected style. Component and block installation is a source-code change made during development.

## Dependency notices

The installer includes LICENSE and THIRD_PARTY_NOTICES.txt. After dependency changes, run `cargo metadata --locked --format-version 1 --manifest-path src-tauri/Cargo.toml > .work/cargo-metadata.json`, then `python scripts/generate-notices.py`. Review the resulting SPDX/source inventory and missing-license-file list; source links do not replace any applicable redistribution obligations. The inventory conservatively includes build-time and target-specific dependencies, so not every listed package ships in each binary.
