# Mission Control for Orbit

Mission Control adds a **Mission Control** tab that shows every Orbit session as a satellite, and a **Show in Mission Control** action on Home session cards.

![Mission Control in dark mode, with sessions in orbit and the flight list beside them](docs/mission-control-dark.png)

## What it shows

- **Satellite field.** Working sessions circle the planet. A session waiting on you spirals inward and crashes after 10 minutes. Landed sessions sit on the outer ring. Waits older than 3 hours go dormant and stop costing points. Click a satellite to open its session.
- **Flight list.** The same sessions, waits first, each with its step and burn rate. Hovering a row draws a lead line to its satellite. Use **J** and **K** to move, **W** to jump to the next wait, and **Enter** to open.
- **Points and multiplier.** Points accrue only while the tab is open. Each working session earns them, multiplied by 0.2x for every extra session working at the same time, up to 2x. After a 2 minute grace period, each wait costs a point a minute. Answering a wait within 2 minutes earns a 5 point save. While any wait has crashed, the multiplier drops to 1x.
- **Daily goal.** Click the goal to change it. Today's points, saves and best day are kept in the plugin's saved preferences.
- **Fuel.** The current burn rate across sessions, at API list price, with runaway sessions flagged.
- **Sounds.** Off by default. The speaker control turns them on and sets the volume.

## Why it asks for Linear

Orbit 0.0.2 grants session cards only as part of a connector bundle. Mission Control reads no connector data. Its profile is the smallest valid Linear profile, and the plugin never calls `read`. Once Orbit grants `sessions.cardData` on its own, the connector and profile go away.

## Run the preview

Run these from `plugins/mission-control/` with Node 24 and pnpm 9.15.4.

```sh
corepack pnpm@9.15.4 install --frozen-lockfile
corepack pnpm@9.15.4 dev:preview
```

Open [the preview](http://127.0.0.1:4176/). The preview uses sample sessions that advance on a script. Opening a waiting session sets it working. Add `?theme=light` for light mode, `?kind=action` for the Home action view and `?reset` to clear saved points.

## Run the checks

Use [the repository verification command](../../README.md#verify-a-plugin), or run the parts:

```sh
corepack pnpm@9.15.4 typecheck
corepack pnpm@9.15.4 test
corepack pnpm@9.15.4 test:preview
corepack pnpm@9.15.4 package:plugin
corepack pnpm@9.15.4 test:archive
```

Scoring and orbit rules live in [`src/game/`](src/game/) as pure functions with unit tests. [`src/orbit/`](src/orbit/) holds the host bridge: [cards](src/orbit/cards.ts) reads the session snapshot while the tab is visible, and [records](src/orbit/records.ts) coalesces preference saves.
