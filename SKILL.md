---
name: token-launch-radar
description: Rank pre-token DeFi protocols by implied launch value. Prices each rankable pre-token protocol at its own sector's market-cap/TVL multiple (shrunk median of live-token peers), adjusted for 7-day TVL growth, protocol maturity, and chain breadth, and returns a ranked board with a concrete farm plan per row. Use when shortlisting pre-token protocols to watch, sanity-checking an implied launch valuation against sector peers, or prioritising launch research by implied-value gap.
---

# Token Launch Radar (radar-2)

Prices pre-token protocols from a fresh DefiLlama snapshot at sector
market multiples and ranks them by implied value, so you can see which
upcoming launches look cheap or expensive relative to comparable live
protocols before a token trades. (On the original sealed contest snapshot
that was 177 rows; a live fetch on 15 Dec 2026 produced a 297-row board —
the count moves with the market.)

## How to run

Requirements: Node 22.18 or later. Standard library only — no dependencies
to install, no API keys.

```sh
# 1. Fetch a fresh snapshot (the only step that uses the network)
node scripts/fetch-snapshot.mjs --out snapshot.json

# 2. Score it (fully offline)
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

- `scripts/fetch-snapshot.mjs` pulls the public DefiLlama API
  (`https://api.llama.fi/protocols`, no key) and rebuilds a snapshot in
  the shape the scorer expects: rankable pre-token protocols at/above a
  $50M TVL floor as the watchlist, the strongest 250 rankable pre-token
  protocols between $1M and $50M as early rows, and live-token
  comparables (TVL >= $1M, mcap/TVL in (0, 2]) for the sector ratios.
  `--from-file protocols.json` replays a downloaded response offline.
- Input to the scorer: that snapshot JSON file, or the directory holding it.
- `MAKEFUN_OUTPUT_DIR` is the only environment variable read; it names the
  output directory.
- Outputs: `board.json` (the ranked board), `data.js`, `dossier.json`, and
  a static `dashboard/` page. Open `out/dashboard/index.html` in a browser;
  it reads the `data.js` beside it and needs no server and no network.

## Model

```
implied = round( tvl_usd x sector_ratio(category)
               x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
               x (0.7 + min(age_days, 1095) / 1095 x 0.3)
               x min(1.12, 1 + 0.04 x ln(chains)) )
```

- **Sector ratio:** shrunk median mcap/TVL of the token-bearing protocols in
  the row's own category, clamped to [0.03, 0.90]; only ratios in (0, 2]
  count as comparables.
- **Growth:** 7-day TVL change clamped to [-60%, +120%], weighted 0.5.
- **Maturity:** 0.7 for a brand-new protocol rising to 1.0 after three
  token-free years; unknown listing date counts as one year.
- **Breadth:** logarithmic in chain count, capped at 1.12.

A protocol is rankable when it records no token and is not an exchange, a
versioned pool, or a wrapped/staked/bridged product of a token that already
trades. Each row carries a six-step farm plan derived from its own record
(category, chains, TVL, age).

## Safety / declarations for review

- Network access is confined to `scripts/fetch-snapshot.mjs`, which
  makes one GET to `https://api.llama.fi/protocols` (public, no API key,
  no credentials sent) and writes the snapshot file named by `--out`.
  Declare network access for that script only.
- The scorer (`main.ts`, `lib/model.ts`) and the dashboard make no
  network calls, run no shell commands, and harvest no credentials or
  environment. The only environment variable the scorer reads is
  `MAKEFUN_OUTPUT_DIR` (output path); its files stay inside that
  directory.
- Implied value is a model, not a promise: it says nothing about whether
  or when a token is issued, and it is not financial advice. Farm plans are
  research checklists (fresh wallet, seed phrase offline, claim only from
  links the protocol itself publishes), not instructions to deposit funds.
