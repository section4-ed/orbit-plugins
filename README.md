# Orbit plugins

We maintain each [Orbit](https://github.com/section4-ed/orbit) plugin in its own directory under `plugins/`. Each plugin has its own dependencies, tests and releases.

## [Linear for Orbit](plugins/linear/)

Follow Linear projects and issues in Orbit’s **Projects** tab, link sessions to issues from **Home**, and start a session with context from a ticket. Orbit lets you review the draft before sending.

![Linear for Orbit in dark mode, with issues and linked sessions grouped by project](plugins/linear/docs/projects-dark.png)

### Try the preview

With Node 24 and Corepack, run these commands from the repository root.

```sh
cd plugins/linear
corepack pnpm@9.15.4 install --frozen-lockfile
corepack pnpm@9.15.4 dev:preview
```

Open [Projects](http://127.0.0.1:4173/) or [Home](http://127.0.0.1:4173/#home). The preview uses sample data and runs without credentials.

See the [Linear guide](plugins/linear/README.md) for tests, packaging and permissions.

## Verify a plugin

Use Node 24, pnpm 9.15.4, zip and unzip. Set `ORBIT` to the absolute path of a matching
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

Use an Orbit build supporting [experimental API 0.0.1](https://github.com/section4-ed/orbit/blob/main/docs/plugins.md).
When a plugin has a [published release](https://github.com/section4-ed/orbit-plugins/releases), copy its
individual release URL. In **Settings → Plugins**, paste it, choose **Review release** and review the
publisher, permissions and connector reads. This repository is public. The GitHub CLI option is for
authenticated downloads. A source checkout or preview is not an installable release.

Orbit tracks each repository and plugin separately. If you already use a copy from another repository, installing Section’s copy requires fresh approval. Saved links and preferences stay with the original installation.

## Package a plugin

Follow the build instructions in the plugin directory. Each GitHub release uses the tag `<manifest-id>-v<version>` and carries one `orbit-plugin.zip` with `manifest.json` at the archive root. For example, Linear for Orbit version `1.1.1` uses `linear-for-orbit-v1.1.1`. Its manifest pins the experimental Orbit API to `0.0.1`. This API may change before 1.0.
