# token-radar-radar2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/incognit4/token-radar-radar2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/incognit4/token-radar-radar2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar, model radar-2: a sector-calibrated token launch radar. It reads the sealed DefiLlama snapshot of 758 protocols, prices every rankable pre-token protocol at its own sector's market multiple, and ranks 177 of them by implied value, each with a concrete farm plan. Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Node 22.18 or later, standard library only. The program reads the snapshot, writes `board.json`, `data.js` and `dossier.json` to the output directory, and copies `dashboard/` and `screenshots/` there. Open `out/dashboard/index.html` in a browser to use the board.

## How implied value is computed

```
implied = round( tvl_usd x sector_ratio(category)
               x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
               x (0.7 + min(age_days, 1095) / 1095 x 0.3)
               x min(1.12, 1 + 0.04 x ln(chains)) )
```

`sector_ratio` is the shrunk median market-cap-to-TVL ratio of the token-bearing protocols in the row's own category, read from the snapshot at run time and pulled toward the global median when the category has few comparables, clamped to [0.03, 0.90]. Lending is not priced like a DEX. No protocol name is special-cased.

A protocol is rankable when it records no token and is not an exchange, a versioned pool, or a wrapped, staked or bridged product of a token that already trades. The board covers all 40 watchlist protocols and adds 137 rankable pre-token protocols below the $50M floor.

Implied value is a model, not a promise: it says nothing about whether or when a token is issued.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
