# Session manager

[中文](README.md) | English

Safely and permanently delete a session from DSH's existing session-row menu. The plugin adds no management page or entry point of its own.

## Install

Add `@xk8k/dsh-session-manager` from DSH's Plugins page, or run:

```sh
dsh plugin --profile web add @xk8k/dsh-session-manager
```

## Usage

Click the `⋯` on a session row, or right-click the session, and choose "Delete session". The confirmation first shows the session title, ID, the number of internal child sessions that will also be deleted, and the work that will be stopped before deletion: a turn in progress, background jobs, scheduled reminders, and running subagents. Cancel makes no changes.

After you confirm, the dialog stays open with an indeterminate progress bar until deletion finishes. On success the session is removed from the list and a toast shows the session title and child count; on failure the error stays in the dialog and a retry action appears when retrying is safe. Any cleanup steps that did not finish are also listed in the success toast. If the session being deleted is currently open—including when you are viewing one of its internal child sessions—the current session view is cleared and returns to New Session.

Deleting a top-level session also deletes its internal child sessions. Ordinary forks are independent sessions and are kept. Project directories, Git worktrees and branches, uploaded attachments, and other sessions are not deleted.

Running sessions and sessions with other active work are stopped and awaited first; if they cannot be stopped, deletion is refused. If activity changes after the preview, you are asked to confirm again.

## Limitations

- Only DSH's JSONL session storage is supported. SQLite or other storage that cannot be cleaned safely does not offer deletion.
- The plugin validates the session log and directory contents before deletion. Unreadable or corrupt logs, unknown files, and symbolic links are refused instead of being reported after the session has already been detached.
- Blank sessions that have not been persisted have no durable record to delete, so they show no Delete item in the session menu.
- Deletion does not clean session references or backups kept by other plugins.
- If cancellation, a write lock, or cleanup fails, an incomplete operation is not reported as successful.
- `engines.dsh` is currently `^0.3.0-rc.4`, verified on DSH `0.3.0-rc.4`. The plugin relies on this generation's session storage lifecycle; if the expected capabilities are not detected, it hides the delete item instead of risking deletion.

## Privacy

The Host half reads and writes session files only inside the local DSH process, and the Client only calls the same-origin deletion endpoints. The plugin makes no external network requests and collects no telemetry.

## Development

The plugin consists of a Host module and a Client module, both plain JavaScript with no build step. Run `npm test` and `npm run check` to check the code. See [CHANGELOG.md](CHANGELOG.md) for the change history.
