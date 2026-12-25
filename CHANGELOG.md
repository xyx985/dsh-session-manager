# Changelog

## 0.1.3 — 2026-12-25

### Changed

- The deletion dialog now stays open with an indeterminate progress bar until the request finishes. Success shows an auto-dismissing toast with the child count and any cleanup warnings; failure stays in the dialog with a retry action. `window.alert` is no longer used.
- Toast styling now follows the current theme: a surface card with a semantic success or warning accent rail and glyph, host typography, and a short slide-in plus fade before auto-dismissal.
- The conversation-list icon now uses the same cyan-to-blue gradient language as the default DSH plugin artwork.

## 0.1.2 — 2026-12-25

### Changed

- Replaced the trash icon with a neutral conversation-list icon for the broader session-management direction.

## 0.1.1 — 2026-12-23

### Added

- The deletion preview now reports active workspace work from `workspace/session-activity`, including a running turn, background jobs, scheduled reminders, and running subagents. A changed activity snapshot invalidates the preview before anything is stopped or deleted.
- Tests for activity snapshots and a real temporary-directory preview → delete pipeline.

### Fixed

- Deleting a top-level session while viewing one of its internal child sessions now clears the current view, using the deleted ids returned by the server.
- Activity is checked again after stopping and before artifacts are removed.
- The `engines.dsh` range now accepts later compatible 0.3.x releases instead of requiring exactly `0.3.0-rc.4`.

### Documentation

- Added an English README, privacy notes, activity-preview descriptions, and an explicit compatibility/limitations note.
