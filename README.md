# Orbit plugins

We maintain each [Orbit](https://github.com/section4-ed/orbit) plugin in its own directory under `plugins/`. Each plugin has its own dependencies, tests and releases.

## [Linear for Orbit](plugins/linear/)

Follow Linear projects and issues in Orbit’s **Linear** tab, link sessions to issues from **Home**, and start a session with context from a ticket. Orbit lets you review the draft before sending.

![Linear for Orbit in dark mode, with issues and linked sessions grouped by project](plugins/linear/docs/projects-dark.png)

### Try the preview

With Node 24 and Corepack, run these commands from the repository root.

```sh
cd plugins/linear
corepack pnpm@9.15.4 install --frozen-lockfile
corepack pnpm@9.15.4 dev:preview
```

Open [Linear](http://127.0.0.1:4173/) or [Home](http://127.0.0.1:4173/#home). The preview uses sample data and runs without credentials.

See the [Linear guide](plugins/linear/README.md) for tests, packaging and permissions.

## [Mission Control](plugins/mission-control/)

See every Orbit session as a satellite, with a flight list, a live multiplier, fuel and a daily points goal. See the [Mission Control guide](plugins/mission-control/README.md) for the preview and checks.

![Mission Control in dark mode, with sessions in orbit and the flight list beside them](plugins/mission-control/docs/mission-control-dark.png)

## Verify a plugin

Use Node 24.15.0 or later within Node 24, pnpm 9.15.4, zip and unzip. Set `ORBIT` to the absolute path of a matching
[Orbit checkout](https://github.com/section4-ed/orbit) with dependencies installed.
For Linear, run from this repository's root on macOS.

```sh
corepack enable
(cd plugins/linear && pnpm install --frozen-lockfile && pnpm exec playwright install chromium)
node scripts/verify.mjs "$ORBIT" linear
```

Omit `linear` to verify every plugin after installing each one's dependencies. The runner compares the
connector SDK with Orbit, runs type, unit and browser checks, builds each ZIP, tests the built view and
passes the ZIP and proposed release tag to Orbit's own installer parser. It never publishes or installs.
See [AGENTS.md](AGENTS.md) for adding a plugin and the release checklist.

## Install a release

Use an Orbit build supporting [experimental API 0.0.2](https://github.com/section4-ed/orbit/blob/main/docs/plugins.md).
For [Linear for Orbit](plugins/linear/), open **Settings → Plugins**, select **Check for updates** and
choose **Review install**. Check the publisher and requested access before approving. For any other
[published release](https://github.com/section4-ed/orbit-plugins/releases), copy its individual release URL. In **Settings → Plugins**, paste it, choose **Review release** and review the
publisher, permissions and connector reads. This repository is public. The GitHub CLI option is for
authenticated downloads. A source checkout or preview is not an installable release.

Orbit tracks each repository and plugin separately. If you already use a copy from another repository, installing Section’s copy requires fresh approval. Saved links and preferences stay with the original installation.

## Package a plugin

Follow the build instructions in the plugin directory. Each GitHub release uses the tag `<manifest-id>-v<version>` and carries one `orbit-plugin.zip` with `manifest.json` at the archive root. The Linear manifest pins the experimental Orbit API to `0.0.2`. Update Orbit first, then review the plugin’s requested access. This API may change before 1.0.

## Automatic releases

[Plugin release tick](https://github.com/section4-ed/orbit-plugins/actions/workflows/release-tick.yml)
checks main after every push and daily at 06:27 UTC. Each tick compares each plugin directory with the
tag of its own highest stable GitHub release. A waiting tick picks up the latest main, including changes
from a missed or failed run. A Markdown-only edit or a change outside the plugin directory does not bump
that plugin. Packaged images under the directory count. Keep all inputs to a plugin’s ZIP inside its directory.

1. Add a directory under `plugins/` with a unique manifest ID, matching stable package and manifest
   versions, `pnpm-lock.yaml` and a local Playwright dependency for Chromium. Use lowercase letters and
   digits in folder names, with optional internal hyphens or underscores.
2. Implement `typecheck`, `test`, `test:preview`, `package:plugin` and `test:archive` as package scripts.
   Read the candidate version from the manifest. Build `dist/orbit-plugin.zip` and test that exact archive
   with synthetic data. Use [Linear](plugins/linear/) as a working example.
3. The first release uses the declared version. Later changes publish the next patch unless both source
   versions specify a higher release. Existing tags and draft versions are reserved. The workflow writes both version fields
   only in its temporary checkout. For example, after `notes-v1.2.3` a code change produces `notes-v1.2.4`.
4. Each plugin runs independently against one captured public Orbit revision. After verification, a separate
   job downloads the checked ZIP, verifies its digest, publishes it at the tested source commit and compares
   the release asset digest with the build. Installation and new permissions still require user approval.
   To appear under **Available from Orbit**, a new plugin also needs its repository, owner and manifest
   identity reviewed and added to Orbit’s official catalog.

Pull requests and **Run workflow** with **dry_run** checked verify all candidates without publishing.
Download the per-tag artifacts from the run for seven days. To retry pending releases, run the workflow on
main with **dry_run** unchecked. If an upload was interrupted, inspect the draft and start a fresh tick to skip its reserved version. Preserve published
assets and correct defects in a new version. To reproduce a release locally, check out its tag in a disposable
worktree, run `node scripts/releases.mjs stamp <folder> <version>` with the version from the tag, and follow
[Verify a plugin](#verify-a-plugin).
