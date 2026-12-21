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
  revocation. Scope links to the verified workspace and user. Keep session refs opaque.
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

This repository has ordinary public Git history. Orbit’s local private mirror, publication refs, worktree
script, signing and Mac release tick belong to the host. This repository uses local checks. Merging source
does not publish a plugin release.

## Release one plugin

- For a release, update the chosen plugin's package and manifest versions together. Use a fresh stable
  `major.minor.patch` greater than the previous release of that plugin. Keep its ID and API pin independent
  of its release number. Leave siblings untouched. Rebuild from the verified main commit.
- Follow the plugin's acceptance checklist. Preserve a copy of the checked ZIP and its SHA-256 outside the
  worktree. When publishing a release, target that exact commit with tag `<manifest-id>-v<version>`,
  short release notes and one asset named `orbit-plugin.zip`. Never replace a published tag or asset.
  Use a newer version for corrections. A docs-only change needs no release.
- Compare the GitHub asset digest with the checked ZIP. Use that exact public release URL in a disposable
  Orbit profile. Verify install, both entry points, permissions, update and rollback where applicable.
  Record separately what was tested offline, published, installed and verified live. Never claim live
  connector acceptance from a preview. Keep the installed app and real user profile untouched.
