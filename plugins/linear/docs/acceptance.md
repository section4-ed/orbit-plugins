# Linear plugin upgrade verification

For the current candidate use [repository verification](../../../README.md#verify-a-plugin).
The archive test executes the current API `0.0.2` build in Chromium against a synthetic bridge. It checks the waiting
child, the Claude Code connection label, keyboard access to **Change connection**, and the issue, parent
and comment reads leading to a reviewed context proposal.

For first use, check both providers’ setup instructions with a denied bridge and the retry control when
the connection is unavailable or the chooser was cancelled. With a verified account and no pins or active
links, check the provider, workspace and account identifier, loading progress across pages, project count and **Browse your Linear projects**. Verify
that clearing filters restores hidden results, selecting a project pins it, and a failed refresh keeps
the last list. Check an empty workspace separately from a failed page.

Public distribution, live reads, account controls and Send require the host checks below.

## Release gate

Keep the existing Orbit installation available. Exercise the host API upgrade in a disposable profile
restored from an independently reviewed conversion of a closed backup. Check that the new host and
plugin can be installed together and that previously saved account-scoped data survives the update.
Roll back with a matching host and plugin archive.
For plugin-only updates between API `0.0.2` archives, use the same packaged host binary throughout. Record redacted evidence for every check in each release report. Mark unavailable evidence as blocked. Never include credentials, issue bodies, session titles, prompts or paths.

| Checks | Required observation |
| --- | --- |
| githubInstall, pluginOnlyUpdate, layout | Settings accepts the GitHub release and shows the new grant for review. The Linear tab shows the verified provider and account. A plugin-only update changes the plugin digest and keeps the host executable unchanged. |
| navigation, waitingChildReturn, liveActivity | Both navigation layouts show one Linear tab after Home. With another app focused, working and waiting counts change once per family. Back restores focus and position after opening the waiting child. |
| liveReads, identitySwitch, lateDenial | Verify Claude Code and Codex access, all seven operations, complete pagination, current workspace and user. Verify automatic selection with one provider, the trusted chooser with different accounts, selection on reopen, cancel and same-account behavior, and recovery after an unavailable or failed change. A confirmed switch recreates the view. Account changes and access loss clear stale data and ignore late responses. |
| cleanProfile, emptyStack, migration, homeReferences | Compare ordered pins, explicit empty stack, filters, folds, position, direct and related links, unlinks, launch origins and verified Home chips against the staged fixture. Require zero migration conflicts. |
| reviewedLaunch, receiptRecovery, correction | Inspect both target types in Orbit's composer. A changed reference triggers another review. A lost reply recovers a single launch and preserves subsequent corrections. |
| disable, reenable, rollback, retention, erasure | Disable mid-read. Confirm one tab and one placement after re-enable. Verify rollback, retained data, fresh consent and erasure including rollback data. Verify prior activity stays unlinked after erasure. |
| nativeBadges, housekeeping, shifts, conversations | Compare with the plugin absent, enabled and disabled. Check moved keys and creation badges separately from the primary link. |

For plugin-only updates, write one report per compatible archive. Each report is a JSON object containing the stable `version`, `archiveDigest`, `executableBefore`, `executableAfter` and a `checks` object keyed by the names above. Record SHA-256 values as 64 lowercase hexadecimal digits. Only `"passed"` satisfies a check. Retain the original host logs alongside the reports. The comparator checks completeness, ordering and digest consistency. Verify the provenance of the evidence separately.

```sh
node scripts/check-releases.ts "$FIRST_REPORT" "$SECOND_REPORT"
```

For a plugin-only cutover, require both reports to pass on the same executable.
