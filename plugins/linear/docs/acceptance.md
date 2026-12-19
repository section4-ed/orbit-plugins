# Linear plugin upgrade verification

Build the first candidate from the TOOL-593 branch and the second from TOOL-596 using the [packaging steps](../README.md#build-the-orbit-plugin). Copy the archives into separate `v1.0.0` and `v1.1.0` directories under a disposable release directory. Keep the filename `orbit-plugin.zip` in each one.

## Offline checks

```sh
corepack pnpm@9.15.4 typecheck
corepack pnpm@9.15.4 test
corepack pnpm@9.15.4 test:preview
ORBIT_TEST_ARCHIVES="$RELEASES" corepack pnpm@9.15.4 exec playwright test --config playwright.archives.config.ts
```

The last command runs the exact archived scripts under the guest content security policy in Chromium. A simulated bridge supplies the waiting child, records composer requests and checks that the second release shows the active provider beside the status. These checks cover packaging and UI behavior. Public distribution, live reads, account controls and Send require the host checks below.

## Release gate

Keep the existing Orbit installation available. Use the same packaged host binary throughout, with disposable profiles and an independently reviewed conversion of a closed backup. Record redacted evidence for every check in each release report. Mark unavailable evidence as blocked. Never include credentials, issue bodies, session titles, prompts or paths.

| Checks | Required observation |
| --- | --- |
| githubInstall, pluginOnlyUpdate, layout | Settings accepts the GitHub release with the reviewed permissions. The upgrade changes the activity layout and only the plugin digest. |
| navigation, waitingChildReturn, liveActivity | Both navigation layouts show one Projects tab after Home. With another app focused, working and waiting counts change once per family. Back restores focus and position after opening the waiting child. |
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
