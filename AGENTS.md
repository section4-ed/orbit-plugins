# Orbit plugin contributor guide

This is the public repository for plugins maintained alongside [Orbit](https://github.com/section4-ed/orbit).
Orbit owns the [guest API](https://github.com/section4-ed/orbit/blob/main/docs/plugins.md), sandbox,
approval, user identity, session data and Send. This repository owns the integrations. Read the affected
plugin's README and acceptance notes first. Keep personal paths, tracker references, customer data, captures,
credentials and private account details out of source, commits, artifacts and release logs. Use synthetic fixtures.

## Choose the boundary

- Create one directory under `plugins/` per independently versioned plugin. Give it a unique, stable manifest
  ID, README, license, dependencies, lockfile, build and tests. Use [Linear](plugins/linear/) to see how a
  connector works, or start from [Session Shortcut](https://github.com/section4-ed/orbit/tree/main/examples/session-shortcut)
  for a local view. Avoid copying a connector into a plugin that only needs a view.
- Keep service reads and UI local to the plugin. Bundle scripts, styles and attribution locally. Never include
  the preview app, mock accounts, a credential, a network client, a worker or a native bridge in the production ZIP.
  A new privilege or shared capability belongs in [Orbit’s architecture review](https://github.com/section4-ed/orbit/blob/main/docs/plugin-architecture.md).
- To describe a plugin in Settings, include `orbit-details.json` with plain-text summary and description.
  An optional root `preview.png` or `preview.gif` must use synthetic content. Check the file in the packaged
  ZIP and expand the listing in Orbit. Use scoped release tags so Orbit can check for updates from metadata.
- For connector views, pin the exact experimental API in the manifest and copy the matching portable declarations
  into `sdk/`. Review the diff before changing a checksum. Ship the reviewed connector profile inside the built
  manifest. Use the same profile to check requests locally. Validate replies and ignore late responses after
  revocation. Declare managed read mappings in the profile. Orbit verifies the provider and owns account
  selection. Show the selected provider, setup instructions and a gesture to change connections in the tab.
  Verify the host contract is public before releasing a plugin that requires it. Scope links to the verified workspace and user. Keep session refs opaque.
- Avoid background polling. Stop hidden work, coalesce refreshes and saves, bound concurrent reads and dispose
  listeners with the view. Test recurring work by counting requests. Keep clicks responsive during sync.
  Start a new context collection from a gesture and let Orbit review and send. Never retry an uncertain launch.

## Local integration

1. Fetch the public repository and start from current `origin/main` in a separate worktree. Preserve concurrent
   work. For example, run `git fetch origin` and `git worktree add -b plugin/my-change ../plugins-my-change origin/main`.
   Check for existing contributor work before duplicating it. Keep the diff scoped to the affected plugins.
2. Follow [setup and verification](README.md#verify-a-plugin). Run `node scripts/verify.mjs "$ORBIT" linear`
   from this worktree, substituting each changed folder name. Omit names for all plugins on a shared change.
   Use an Orbit checkout at the target revision. The command checks unique IDs, compares connector SDK bytes,
   then runs each plugin's typecheck, unit tests, browser preview, packaging, packaged browser test and Orbit's
   ZIP checker. Exercise the changed behavior. Keep tests for denied access, account changes, stale responses,
   offline operation and the guest content security policy. Fix failures at their cause.
3. Commit locally and review `git diff origin/main...HEAD` first for simplification and reuse, then for
   correctness, access boundaries and performance. Recheck after fixes. If main moved, merge it and verify again.
   Preserve upstream contributions and follow branch protection. For direct maintainer work integrate a clean
   reviewed change as one public commit on current main. Use a public author address and a short user-facing
   summary. Push only a fast-forward and verify the remote SHA. Remove only your merged worktree and branch.
   Stop servers you started. Report verification, commit and any remaining release work.

This repository uses ordinary public Git history. Orbit’s private mirror, publication refs, worktree script,
signing and Mac release tick belong to the host. Here the [plugin release tick](README.md#automatic-releases)
runs on main. Check the Actions result and the published digest after integrating a plugin change.

## Automatic plugin releases

- Add a complete directory under `plugins/` using a lowercase folder name. Match the manifest and package
  versions. Supply a frozen pnpm lockfile and the five verification scripts listed in the README. Register
  an official listing separately in Orbit after publisher and capability review.
- The first release uses the plugin’s version. For ordinary patches leave both version fields alone.
  For a deliberate larger bump set both higher than the latest published version of that ID. The tick
  stamps the candidate in its checkout. Never push generated versions, tags or archives from a normal build.
- Keep the plugin’s acceptance checklist. Verify the public ZIP digest, install, both entry points,
  permissions and any applicable update and rollback in a disposable Orbit profile. Keep the installed app
  and real profile untouched. Report offline, published, installed and live results separately. A green
  workflow does not establish live connector acceptance. Never replace a published tag or asset.
- For release tooling changes run `node --test scripts/*.test.mjs`, lint both workflows and verify
  a stamped build in a disposable checkout. Use the manual dry run on main to check the hosted path.
  Keep PRs, builds and tests read-only. Only the separate publish job may write releases.
