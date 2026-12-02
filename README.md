# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/safecoco24-art/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/safecoco24-art/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A radar for protocols that record no token yet. It reads one sealed DefiLlama snapshot, finds every
protocol with no token on record that is not a wrapped or staked product of one that trades, ranks
them by an implied launch value, and hands in a static dashboard that shows the ranked board, a
detail view for each protocol with its model breakdown, and a concrete farm plan with costs and
times for every row.

Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.

## The model (radar-2)

One function scores every protocol from the snapshot's own figures; no name is special-cased:

```
implied = round( TVL x categoryMultiple x growthMult x maturityMult x breadthMult )
```

- **categoryMultiple** — the median market-cap / TVL of the live-token protocols in the same
  DefiLlama category (at least 3 peers, else the global median), clamped to [0.08, 2.0].
- **growthMult** — 1 + clamp(7-day TVL change, -50%, +100%) x 0.6.
- **maturityMult** — 0.55 + 0.5 x age / 1460 days, age counted from first listing to the snapshot
  date (unknown age counts as 365 days).
- **breadthMult** — 0.9 + 0.05 per chain, up to 8 chains.

Every multiplier is rounded to 4 decimals before use, so the dashboard recomputes each row's
implied value from the printed inputs and lands on the same dollar as `board.json`.

The board covers all 40 watchlist protocols and adds the model's strongest early protocols below
the $50M watchlist floor, 200 rows in all. Live-token protocols are set aside and shown at their
market caps, never mixed into the ranking.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

(`--input` also accepts the directory holding `snapshot.json`.) The program is Node 22, standard
library only, no network, and deterministic: the same snapshot produces byte-identical output on
repeat runs. It writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and,
last, `out/dossier.json` (built with `vendor/makefun-board.ts`).

Open `out/dashboard/index.html` in a browser to use the radar: search, filter by category or
chain, keep only the watchlist, sort any column, and select a row for its breakdown and farm plan.
The page runs fully offline.

## Layout

- `main.ts` — the entry program.
- `lib/model.ts` — the radar-2 model, the board builder and the farm-plan generator.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored unmodified.
- `dashboard/` — the static dashboard (index.html, app.css, app.js).
- `screenshots/` — the board, a protocol detail view, and a filtered view.

## License

MIT — see `LICENSE`.
