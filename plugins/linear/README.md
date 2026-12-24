# Linear for Orbit

Linear for Orbit adds a **Linear** tab, a **Link to Linear** editor for session cards and an **Open in Linear** action for verified tickets. This directory includes a standalone preview with two synthetic accounts.

![Projects in dark mode showing sample Linear issues and linked Orbit sessions grouped by project](docs/projects-dark.png)

## Connect and find projects

Orbit finds verified Linear connections in Claude Code and Codex. It selects a sole verified provider
automatically. When both verify the same account, Orbit starts with Codex. If it finds different Linear accounts, Orbit opens a native chooser. Orbit remembers the
selection and uses it when you reopen Linear.

- **Claude Code**. In Claude.ai, open **Settings → Connectors** and connect Linear. Sign in to Claude Code with that account. Orbit checks the managed Linear connector at `https://mcp.linear.app/mcp`. A local MCP server with the same name is ineligible.
- **Codex**. Sign in to Codex with your ChatGPT account. In ChatGPT, open **Settings → Plugins → Linear**, choose **Connect** and authorize your workspace.

Check the plugin’s approval in **Settings → Plugins** in Orbit. If no connection is available or you
cancel the chooser, use **Retry** when you’re ready. If access is denied or revoked, restore access,
switch to Home and reopen the Linear tab.

The Linear tab shows the provider, verified workspace and the first eight characters of the Linear user ID.
Hover over the workspace or account for its full ID. **Change connection** opens Orbit’s native chooser.
After a change, Orbit opens the tab with the selected account’s saved data. Project discovery reads all non-archived projects you can access.
When the list is ready, choose **Browse your Linear projects** and select a project to pin it here.
Use **Projects** to add more. The main search only searches projects already on the tab.

If the list looks empty, check the connected workspace and team permissions, then use **Check again**.
In the picker, clear **My projects** and **Working sessions** to see the whole list. If a refresh fails,
**Retry** requests the list again. The last successful list stays visible until access changes.

## Returning to Linear

After Orbit verifies your account, Linear can show recently loaded projects and issues immediately.
On hosts with `view.cache`, switching pages releases the view and keeps a bounded snapshot in memory.
Orbit shares an 8 MiB budget across plugins and expires entries after 15 minutes. The snapshot holds
project names, identifiers, filter flags and issue rows. Descriptions, comments and session cards stay
out of it. Older hosts load the lists again.

Linear reuses complete results for five minutes and fills in missing projects separately. Older results
can stay visible while the tab refreshes. Linked tickets are verified again for Home. Click the circular
**Sync now** arrow to request fresh results at any time. The arrow shows when a refresh is in progress.
The connector reads complete pages for a project refresh. Switching away stops refresh work.

Session cards follow Orbit’s activity changes while the view is visible. A recent Orbit host
sends only the changed families. Older hosts use full snapshots. A waiting card shows the
reason supplied by Orbit and opens the session that needs attention. Matching a created
ticket to the primary issue requires a common UUID or a matching workspace and issue key.

Large stacks render the rows near the viewport. Search still covers the loaded stack, including rows
outside the viewport.

## Run the preview

Run the commands in this guide from `plugins/linear/`. Use Node 24 and pnpm 9.15.4. With mise, select Node 24 for this shell with `export PATH="$(mise where node@24)/bin:$PATH"`.

```sh
corepack pnpm@9.15.4 install --frozen-lockfile
corepack pnpm@9.15.4 dev:preview
```

Open [Linear](http://127.0.0.1:4173/) or start directly at [Home](http://127.0.0.1:4173/#home). **Sample data → Reset sample data** clears preview preferences, titles and links for the active sample account, then reopens the original sample account. Each sample account keeps its own saved choices.

- **Linear** starts with Reporting infrastructure and Developer experience pinned. Mobile onboarding follows the activity of MOB-12. In **Sample data**, choose **Working**, **Needs you** or **Idle** to change that session.
- Search for `10` in **Choose projects** to see the ambiguous ENG-10 and DES-10 results. Pick one to jump to it. To link a card to a project without linking an issue, open **Link to Linear**, choose **Project**, type `10` and select **Migrate endpoints**.
- On Home, **Review endpoint changes** opens **Verify export compatibility**, the waiting child. ENG-10 is the primary issue and ENG-42 is a separate created ticket. Use **Insert a delayed issue** to add ENG-9 above it, or **Move ENG-10 and fail its page** to move the waiting card to Developer experience and exercise **Retry**.
- **Change connection** switches directly between the sample Codex and Claude accounts in the preview. Use **Switch account** from Sample data on Home and **Simulate access loss** to exercise revocation. **New session**, issue-level start buttons and **Open in Linear** show the simulated destination locally. The composer’s **Send** button is disabled.

The preview runs without Orbit, a provider process, credentials or a Linear service. It uses local storage and in-memory sample responses. An installed Orbit build and an isolated profile are still needed to verify SDK callbacks and navigation, migration from an older selection, live Claude Code and Codex reads, the native picker and revocation, real launch and composer behavior, and activity while another desktop application has focus.

## Follow the integration

- [Entry and services](src/orbit/services.ts) bind a view to one verified identity. [The reader](src/orbit/reader.ts)
  limits concurrency and invalidates late replies. [The profile](profiles/provider-reads.json) declares the
  tool variants. [Validation](src/data/profile.ts) runs before a call.
- [Records](src/orbit/records.ts) serialize saves and preserve revisions. [Labels](src/orbit/labels.ts)
  publish verified Home references. [Launch](src/orbit/launch.ts) collects fresh evidence for Orbit's composer.
- [The host contract](https://github.com/section4-ed/orbit/blob/main/docs/plugins.md) defines what an installed
  plugin can do. [The sample reader](preview/reads.ts) is for offline development only.

## Run the checks

Use [the repository verification command](../../README.md#verify-a-plugin) for a complete local check, including
the built archive. See [upgrade verification](docs/acceptance.md) for the separate live checks.
For individual checks inside this directory, run the following.

```sh
corepack pnpm@9.15.4 typecheck
corepack pnpm@9.15.4 test
corepack pnpm@9.15.4 exec playwright install chromium
corepack pnpm@9.15.4 test:preview
```

Install Chromium once if Playwright’s browser is missing. The browser suite starts its own loopback server on port 4174 (override with `LINEAR_PREVIEW_PORT`) and checks Linear and Home, persistence, activity, window widths and themes, local action routes, and account changes. It fails on page errors, requests outside that origin and non-GET requests.

## Attribution

The read contract and parsing behavior build on [Orbit at 1545f82](https://github.com/dudleyf/orbit/tree/1545f82df4c1100a7bedf1b60face60281f51fb4). The original MIT notice is included in [LICENSE](LICENSE).

## Build the Orbit plugin

Use Node 24, pnpm 9.15.4 and Info-ZIP's `zip` and `unzip` tools. After installing dependencies, run the following commands from this directory.

```sh
corepack pnpm@9.15.4 build
corepack pnpm@9.15.4 package:plugin
```

The packaging command rebuilds in production mode, embeds styles and license notices in the local view, and prints the SHA-256 of `dist/orbit-plugin.zip`. Alongside `manifest.json` and `view.js`, Orbit reads `orbit-details.json` and `preview.png` for Settings → Plugins. The image is the synthetic Projects screenshot above. Keep the description and image in sync when changing that flow. The seven read definitions are bundled as request validators. Orbit supplies the public API through `window.orbitPlugin`, enforces the read profile, verifies the selected provider’s connection and decides whether access is trusted. The package contains no trust key or SDK runtime.

### Install and manage a published release

Install an Orbit build that supports the Projects bridge in experimental API `0.0.2` before installing
this plugin. The archive pins that exact API and requests `connectors.read:provider-reads`. Review the new
grant in Orbit during the update. Use a plugin archive that matches the installed Orbit API when rolling back.

Tag each GitHub release `linear-for-orbit-v<version>` using the stamped version in `manifest.json`. Attach `dist/orbit-plugin.zip` as `orbit-plugin.zip` with a GitHub SHA-256 digest. In **Settings → Plugins**, paste the exact release URL from [Section’s releases](https://github.com/section4-ed/orbit-plugins/releases), choose **Review release** and review the source, version and permissions before installing.

- Session card access covers displayed text, commands, paths and prompt-derived titles. Interactive access enables opening conversations and asking Orbit to prepare a draft. Orbit owns review and Send. Initial instructions and background execution are excluded.
- Set up Linear through Claude Code or Codex. Orbit verifies the selected account and workspace before the plugin reads anything. Opening the Linear tab starts account-scoped reads. Opening **Link to Linear** requests choices for that conversation. **Sync now** refreshes the visible stack.
- To update, choose **Check for updates** and review **Update available** or supply a newer release URL. You can also disable or remove the plugin from Settings. Disabling keeps preferences and links. Review the retention choice during removal. Erasing plugin data discards saved links and preferences. Orbit owns the conversations throughout.

The build pins the experimental Orbit 0.0.2 guest declarations in `sdk/orbit-projects-v0.0.2.d.ts` by SHA-256. The package step checks these bytes and the required grants before building. The archive includes the read profile. Orbit verifies the user’s approval of this exact profile before connecting. This version runs while a view is open. It has no background worker or initial-instruction access.
