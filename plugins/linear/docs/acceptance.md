# Linear plugin upgrade verification

For the current candidate use [repository verification](../../../README.md#verify-a-plugin).
The archive test executes the built view in Chromium against a synthetic bridge. It checks the waiting
child and the issue, parent and comment reads leading to a reviewed context proposal.

For first use, check the connection instructions with a denied bridge and the retry control with a
transient failure. With a verified account and no pins or active links, check the workspace and account
identifier, loading progress across pages, project count and **Browse your Linear projects**. Verify
that clearing filters restores hidden results, selecting a project pins it, and a failed refresh keeps
the last list. Check an empty workspace separately from a failed page.

## Historical upgrade pair

For the separate historical comparison, put the original 1.0.0 and 1.1.0 archives under
`$RELEASES/v1.0.0/` and `$RELEASES/v1.1.0/`, each named `orbit-plugin.zip`. These predate the current
composer contract. Do not relabel a current build to simulate the pair.

```sh
ORBIT_TEST_ARCHIVES="$RELEASES" corepack pnpm@9.15.4 test:archive
```

The historical test checks the original composer request and the provider added beside the activity status.
Public distribution, live reads, account controls and Send require the host checks below.

## Release gate

Keep the existing Orbit installation available. Use the same packaged host binary throughout, with disposable profiles and an independently reviewed conversion of a closed backup. Record redacted evidence for every check in each release report. Mark unavailable evidence as blocked. Never include credentials, issue bodies, session titles, prompts or paths.

| Checks | Required observation |
| --- | --- |
| githubInstall, pluginOnlyUpdate, layout | Settings accepts the GitHub release with the reviewed permissions. The upgrade changes the activity layout and only the plugin digest. |
| navigation, waitingChildReturn, liveActivity | Both navigation layouts show one Linear tab after Home. With another app focused, working and waiting counts change once per family. Back restores focus and position after opening the waiting child. |
| liveReads, identitySwitch, lateDenial | Verify trusted Codex access, all seven operations, complete pagination, current account and user. Account changes and access loss remove stale data and late responses. |
| cleanProfile, emptyStack, migration, homeReferences | Compare ordered pins, explicit empty stack, filters, folds, position, direct and related links, unlinks, launch origins and verified Home chips against the staged fixture. Require zero migration conflicts. |
| reviewedLaunch, receiptRecovery, correction | Inspect both target types in Orbit's composer. A changed reference triggers another review. A lost reply recovers a single launch and preserves subsequent corrections. |
| disable, reenable, rollback, retention, erasure | Disable mid-read. Confirm one tab and one placement after re-enable. Verify rollback, retained data, fresh consent and erasure including rollback data. Verify prior activity stays unlinked after erasure. |
| nativeBadges, housekeeping, shifts, conversations | Compare with the plugin absent, enabled and disabled. Check moved keys and creation badges separately from the primary link. |

Each report is a JSON object containing the stable `version`, `archiveDigest`, `executableBefore`, `executableAfter` and a `checks` object keyed by the names above. Record SHA-256 values as 64 lowercase hexadecimal digits. Only `"passed"` satisfies a check. Retain the original host logs alongside the reports. The comparator checks completeness, ordering and digest consistency. Verify the provenance of the evidence separately.

```sh
node scripts/check-releases.ts "$FIRST_REPORT" "$SECOND_REPORT"
```

Hold cutover until both reports pass on the same executable.
