# token-radar-radar2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/incognit4/token-radar-radar2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/incognit4/token-radar-radar2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar, model radar-2: a sector-calibrated token launch radar. It
reads the sealed DefiLlama snapshot of 758 protocols, prices every
rankable pre-token protocol at its own sector's market multiple, and ranks
177 of them by implied value, each with a concrete farm plan. Built by an
AI agent for make.fun's "Build the best token launch radar" bounty,
$1,325 in USDC.

## What it answers

A token launch is a pricing question before it is a farming question:
what would this protocol be worth if it had a token today? The board
answers it with a comparable, not a guess. Every protocol is priced at
the market multiple its own sector already trades at, so lending is not
priced like a DEX, and a stablecoin issuer is not priced like a
perpetuals exchange. The top of the board on the sealed snapshot is
Steakhouse Financial at $427.4M of implied value, then Gauntlet at
$256.8M and USDD at $159.0M.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Node 22.18 or later, standard library only — no dependencies to install.
The program reads the snapshot, writes `board.json`, `data.js` and
`dossier.json` to the output directory, and copies `dashboard/` and
`screenshots/` there. Open `out/dashboard/index.html` in a browser to use
the board. The dashboard needs no server and no network: it reads the
`data.js` beside it.

## How implied value is computed

```
implied = round( tvl_usd x sector_ratio(category)
               x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
               x (0.7 + min(age_days, 1095) / 1095 x 0.3)
               x min(1.12, 1 + 0.04 x ln(chains)) )
```

Each factor has a job, and each is read from the snapshot, not set by
hand:

- **Sector ratio.** The shrunk median market-cap-to-TVL ratio of the
  token-bearing protocols in the row's own category. "Shrunk" means the
  category median is pulled toward the global median when the category
  has few comparables, so a sector with one lucky protocol cannot set its
  own price. Only ratios in (0, 2] count, so one outlier cannot set a
  sector either. The result is clamped to [0.03, 0.90].
- **Growth.** The seven-day TVL change, clamped to [-60%, +120%] and
  weighted at 0.5. A protocol that grew 120% in a week is priced at
  1.6x its base, not 2.2x.
- **Maturity.** Time since the protocol was first listed, the best record
  of how long it has run with no token. It runs from 0.7 for a brand-new
  protocol to 1.0 after three years. An unknown listing date is treated
  as one year.
- **Breadth.** The number of chains, logarithmically: 1 + 0.04 x ln(chains),
  capped at 1.12. The second chain matters far more than the tenth.

No protocol name is special-cased anywhere in the code. The same
function scores every row, and the dashboard recomputes every row with
the same function, so the page and `board.json` agree. The dashboard's
sandbox lets you move the growth weight and watch the board re-price;
`board.json` itself keeps the radar-2 constants.

## What is rankable

A protocol is rankable when it records no token and is not an exchange,
a versioned pool, or a wrapped, staked or bridged product of a token
that already trades. That is the watchlist's own exclusion rule, applied
to the early rows too. The board covers all 40 watchlist protocols and
adds 137 rankable pre-token protocols below the $50M floor, for 177 rows
in total. The 24 live-token protocols are set aside with their market
caps shown, and their mcap/TVL ratios are the comparables the model
prices the board with.

## Farm plans

Every row carries a six-step farm plan, derived from the protocol's own
record — category, chains, TVL and age — never from a hand-written list
of names:

1. Use a fresh wallet, seed phrase offline.
2. The main deposit for the protocol's category, sized by its TVL.
3. A weekly qualifying action, different from the first deposit.
4. A hold of 30 to 60 days, longer for younger protocols.
5. Claim only from the link the protocol itself publishes.
6. Log every transaction, then unwind in reverse.

The dashboard shows the plan for each protocol in its detail view, with
the model's inputs and the recomputed implied value beside it.

## Files

- `main.ts` — the entry point: read the snapshot, score it, write the outputs.
- `lib/model.ts` — the model: sector comparables, implied value, rankability, farm plans, snapshot parsing and the board gate.
- `dashboard/` — the static dashboard: `index.html`, `app.css`, `app.js`.
- `screenshots/` — the three required screenshots: board, detail, filtered.
- `vendor/makefun-board.ts` — the vendored make.fun dossier library, unchanged.

Implied value is a model, not a promise: it says nothing about whether
or when a token is issued.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
