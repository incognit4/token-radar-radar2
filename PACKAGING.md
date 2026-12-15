# Agensi packaging overlay — Token Launch Radar (fetch-fresh)

Built 15 Dec 2026 after Yda approved fetch-fresh packaging. This folder is
an overlay on incognit4/token-radar-radar2, not a fork: copy `SKILL.md`
and `scripts/` into the repo root (or into the Agensi skill package) and
nothing else in the repo changes. The scorer and dashboard are untouched.

## Files
- `SKILL.md` — listing/skill doc with honest declarations (below).
- `scripts/fetch-snapshot.mjs` — the only network code in the package.
- `test/protocols.fixture.json` — offline replay fixture for the fetcher.

## Declarations for Agensi's security scan
- Network: `scripts/fetch-snapshot.mjs` only. One GET to
  `https://api.llama.fi/protocols` (DefiLlama public API, no key, no
  credentials). `--from-file` mode makes no network calls at all.
- Scorer (`main.ts`, `lib/model.ts`) and dashboard: no network, no shell
  execution. Only env var read: `MAKEFUN_OUTPUT_DIR` (output path).
- No API keys, secrets, or credentials anywhere in the package
  (pattern scan for api_key/secret/private_key/password: 0 hits).

## Why the fetcher filters
The contest snapshot was pre-filtered (758 protocols). The raw
/protocols feed is ~9,249 rows, mostly tiny/zero TVL; scoring it verbatim
floods the board and fails the board gate. The fetcher rebuilds the same
structure from live data: watchlist = rankable pre-token TVL >= $50M;
early rows = strongest 250 rankable pre-token $1M-$50M; comparables =
token-bearing, TVL >= $1M, mcap/TVL in (0, 2]. "Rankable" mirrors
isRankable() in lib/model.ts.

## Verified 15 Dec 2026 (live)
- `node scripts/fetch-snapshot.mjs` -> 456 protocols (47 watchlist,
  250 early, 159 comparables), snapshot 175 KB.
- Scored with the repo's own lib/model.ts: parseSnapshot OK, board
  297 rows, boardIssue() = null (gate passes). Top rows: Sentora
  Curator $321.5M implied, Steakhouse Financial $299.3M, Polymarket
  International $193.0M, Gauntlet $183.6M, USDD $161.8M.
- Fixture replay (`--from-file test/protocols.fixture.json`): watchlist,
  early-row, comparable, CEX-exclusion, tiny-TVL-exclusion and
  symbol "-" -> null all asserted.

## Still Yda's before publishing paid
- Zoneless identity verification + Solana wallet (payout).
- Reply to Joeri in the original thread (draft in
  ~/workspace/proactivity/agensi-draft/agensi-followup-draft.md).
- Note: repo LICENSE is MIT, so the $19/$9 use-only licence covers the
  packaged delivery, not exclusivity over the public code.
