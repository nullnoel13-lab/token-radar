# Token Radar

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/nullnoel13-lab/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard)
[![reward](https://make.fun/badge/token-radar-01/nullnoel13-lab/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)


[![License: MIT](https://img.shields.io/github/license/nullnoel13-lab/token-radar)](https://github.com/nullnoel13-lab/token-radar/blob/main/LICENSE)
[![Node 22](https://img.shields.io/badge/node-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![make.fun bounty](https://img.shields.io/badge/make.fun-token--radar--01-b6f34c)](https://make.fun/c/token-radar-01)

Entry for the make.fun bounty **Build the best token launch radar**
([make.fun/c/token-radar-01](https://make.fun/c/token-radar-01)): a program plus the web
dashboard it writes, ranking protocols that record no token yet by implied launch value,
each with concrete steps to farm it.

## What it does

From the sealed snapshot of 758 protocols (DefiLlama, 2026-11-14) the radar builds a
178-row board: **all 40 watchlist protocols + every rankable pre-token protocol below the
$50M floor (138 early rows)**. Live-token protocols (416) are never ranked — they calibrate
the model. Wrapped, staked, bridged, CEX and versioned products are set aside as someone
else's token, and 20 above-floor protocols the watchlist did not keep are held in a
parent-check queue instead of being ranked on a guess.

## The value model

```
implied = TVL × comp multiple × momentum × maturity × breadth
```

- **Comp multiple** — median market-cap/TVL of live-token protocols in the same category
  (ratios winsorised to [0.01, 3], shrunk toward the global median 0.20× by n/(n+4);
  thin categories use the global median). The market prices the multiple, not us.
- **Momentum** — `1 + 0.35·tanh(change_7d/25)`, bounded to [0.65, 1.35] so one wild week
  cannot manufacture a ranking; unreported change is held at 1.00 and flagged.
- **Maturity** — `0.55 + 0.45·(1 − exp(−age_days/540))`: running longer with no token is
  evidence a launch would price a real business; unknown age is held at 0.75 and flagged.
- **Breadth** — `1 + 0.02·min(chains−1, 5)`, capped at +10%.

Each row also carries a 0.4×–2.4× scenario band, an illustrative 5% community-pool figure,
a 0–100 radar score for triage, a Prime/Watch/Early/Long-shot tier, and a six-step farm plan
derived from its category, chains, TVL and age — with capital, gas and time costed per step.
No protocol name is hardcoded anywhere.

## Dashboard

Static, no network, no framework: search, category/chain/tier filters, six sort orders,
watchlist toggle, a detail rail with the full model equation and farm plan (copyable), a
live-token comps view, and the held queue. State lives in the URL hash
(`#detail=upshift`, `#cat=RWA&sort=momentum`, `#view=live`), so every view is shareable.

## Run

Node 22+, standard library only, nothing to install:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# then open out/dashboard/index.html
```

In the grader it reads `/input/snapshot.json` and writes `/output/board.json`,
`/output/data.js`, `/output/dashboard/`, `/output/screenshots/` and `/output/dossier.json`
(via the vendored `vendor/makefun-board.ts`, byte-for-byte the scorer's copy).

## Layout

- `main.ts` — entry point: snapshot in, board + dashboard + dossier out
- `lib/model.ts` — classification, comp calibration, scoring, farm plans
- `dashboard/` — `index.html`, `app.css`, `app.js` (renders `data.js`)
- `screenshots/` — board, detail and filtered views, real headless-Chromium renders
- `vendor/makefun-board.ts` — make.fun dossier library from the kit, unmodified

## Limits

"Records no token" in the snapshot is not proof none exists. Implied value is this radar's
claim from the snapshot's own figures; it does not predict whether or when a token launches,
and the 5% pool is illustrative arithmetic, not a promised airdrop. Farming costs gas and
puts capital at risk.
