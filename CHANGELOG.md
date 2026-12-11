# Changelog

## 0.1.4 — 2026-12-11

- Put Sync Now, Pause / Resume Upload, and affected files first in the connection sidebar; keep infrequently changed settings collapsed.
- Replace the default raw JSON report with a native Activity view showing status icons, filenames, operation times, queue blockers, and retained transfer history.
- Add direct Keep Remote and Keep Local actions for problem files, including restoring a missing local file after a failed deletion.
- Show affected filenames in the compact Explorer view and keep raw JSON available only through Technical Diagnostics.

## 0.1.3 — 2026-12-07

- Keep unresolved conflicts visible with a warning-colored status bar, a clickable Explorer warning row, and a Resolve Conflict toolbar action.
- Add Force Upload Local File to Remote in the editor toolbar, Explorer context menu, and Command Palette, with explicit confirmation and verified queue processing.
- Fix Keep Local & Upload leaving files queued when automatic upload is disabled, and retain synchronized status when local and remote content already match.

## 0.1.2 — 2026-11-24

- Add a browser button with per-connection website URL and optional web document root; open the published file through the default browser without saving or uploading.
- Show active-file synchronization status with read-only remote inspection.
- Add PHP/HTML split views of the same document, including unsaved content and existing-group reuse.
- Extend engine and Extension Host checks for inspection and editor navigation.

## 0.1.1 — 2026-11-18

- Add the Remote Sync Activity Bar icon and a dedicated view for all connections, expandable details, and native actions.
- Reduce the Explorer view to two rows for the current connection and hide it when no connection is active.
- Separate connection management actions from the compact view's operation buttons.
- Add Extension Host checks for the container, icon, connection details, and compact view isolation.

## 0.1.0 — 2026-11-18

- Persistent local workspaces for FTP, explicit FTPS, and SFTP.
- Native connection management with SecretStorage, validated TLS, and mandatory SSH host fingerprints.
- Lazy loading through native Explorer context commands and recursive downloads for indexing.
- Direct uploads with content preflight checks, immutable snapshots, full verification, and UNCERTAIN state.
- Persistent queue, restart reconciliation, stable watcher, and ordered mutations.
- Protection for lazy directories, renames, deletions, traversal, symlinks, and exclusions.
- Private Git history, binary restore, and reviewable three-way merges.
- Compact view, badges, status bar, cancellable progress, logs, and diagnostics.
- Disk tests, real loopback protocol tests, Extension Host tests, and isolated Intelephense verification.
