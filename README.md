# Orbit plugins

Section maintains each [Orbit](https://github.com/Jinkxed/orbit) plugin in its own directory under `plugins/`. Each plugin has its own dependencies, tests and releases.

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

## Install a release

Use a build of Orbit that supports [experimental plugin API 0.0.1](https://github.com/Jinkxed/orbit/pull/2). Choose a published plugin from [Releases](https://github.com/section4-ed/orbit-plugins/releases) and copy the individual release URL. In **Settings → Plugins**, paste that URL, choose **Review with GitHub CLI** for this private repository, and review the permissions before installing. Your GitHub CLI account needs read access to this repository.

Orbit tracks each repository and plugin separately. If you already use a copy from another repository, installing Section’s copy requires fresh approval. Saved links and preferences stay with the original installation.

## Package a plugin

Follow the build instructions in the plugin directory. Each GitHub release uses the tag `<manifest-id>-v<version>` and carries one `orbit-plugin.zip` with `manifest.json` at the archive root. For example, Linear for Orbit version `1.1.1` uses `linear-for-orbit-v1.1.1`. Its manifest pins the experimental Orbit API to `0.0.1`. This API may change before 1.0.
