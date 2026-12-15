// Fetch a fresh DefiLlama snapshot in the exact shape lib/model.ts scores.
//
// This is the ONLY file in the package that touches the network, and it
// talks to exactly one host: https://api.llama.fi (public, no API key).
// The scorer (main.ts / lib/model.ts) and the dashboard stay offline.
//
//   node scripts/fetch-snapshot.mjs [--out snapshot.json]
//   node scripts/fetch-snapshot.mjs --from-file protocols.json --out snapshot.json
//
// --from-file replays a previously downloaded /protocols response with no
// network at all (used by the tests, and for reproducible reruns).
//
// Why selection rules: the contest snapshot was pre-filtered (758
// protocols: a 40-slug watchlist at/above a $50M floor, 137 rankable
// pre-token protocols below it, and the live-token comparables). The raw
// /protocols feed is ~9,000 rows, most with tiny or zero TVL; feeding it
// to the scorer verbatim would flood the board and fail its own gate
// (rows must have a positive implied value). So this script rebuilds a
// snapshot with the same structure, from live data:
//
//   watchlist    rankable pre-token protocols with TVL >= $50M (the floor)
//   early rows   rankable pre-token, $1M <= TVL < $50M, strongest 250
//   comparables  token-bearing, TVL >= $1M, mcap/TVL in (0, 2]
//                (the same ratio window lib/model.ts uses for sector comps)
//
// "Rankable" mirrors isRankable() in lib/model.ts — keep the two in sync.

import { readFileSync, writeFileSync } from 'node:fs';

const ENDPOINT = 'https://api.llama.fi/protocols';
const FLOOR_USD = 50_000_000;
const MIN_TVL_USD = 1_000_000;
const MAX_EARLY_ROWS = 250;

const PRODUCT_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX',
]);
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const outPath = opt('--out') ?? 'snapshot.json';
const fromFile = opt('--from-file');

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const cleanSymbol = (v) =>
  typeof v === 'string' && v.trim() !== '' && v.trim() !== '-' ? v.trim() : null;
const cleanId = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

function toSnapshotProtocol(p) {
  const mcap = num(p.mcap);
  return {
    slug: p.slug,
    name: p.name,
    category: typeof p.category === 'string' ? p.category : null,
    chains: Array.isArray(p.chains) ? p.chains.filter((c) => typeof c === 'string') : [],
    tvl_usd: num(p.tvl) ?? 0,
    change_7d: num(p.change_7d),
    mcap_usd: mcap !== null && mcap > 0 ? mcap : null,
    listed_at:
      typeof p.listedAt === 'number' && p.listedAt > 0
        ? new Date(p.listedAt * 1000).toISOString().slice(0, 10)
        : null,
    gecko_id: cleanId(p.gecko_id),
    symbol: cleanSymbol(p.symbol),
  };
}

const isPreToken = (p) => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
function isRankable(p) {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (/\b(wrapped|staked|staking|restaking)\b/i.test(p.name)) return false;
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

async function loadProtocols() {
  if (fromFile) return JSON.parse(readFileSync(fromFile, 'utf8'));
  const res = await fetch(ENDPOINT, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`DefiLlama ${ENDPOINT} returned HTTP ${res.status}`);
  return res.json();
}

const raw = await loadProtocols();
if (!Array.isArray(raw)) throw new Error('DefiLlama /protocols did not return an array');

const all = raw
  .filter((p) => p && typeof p.slug === 'string' && typeof p.name === 'string')
  .map(toSnapshotProtocol);

const byTvlDesc = (a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1);
const watchlistRows = all.filter((p) => isRankable(p) && p.tvl_usd >= FLOOR_USD).sort(byTvlDesc);
const earlyRows = all
  .filter((p) => isRankable(p) && p.tvl_usd >= MIN_TVL_USD && p.tvl_usd < FLOOR_USD)
  .sort(byTvlDesc)
  .slice(0, MAX_EARLY_ROWS);
const comparables = all.filter((p) => {
  if (p.mcap_usd === null || p.tvl_usd < MIN_TVL_USD) return false;
  const ratio = p.mcap_usd / p.tvl_usd;
  return ratio > 0 && ratio <= 2;
});

// De-duplicate by slug (watchlist/early/comparable sets are disjoint by
// construction, but the feed itself can repeat a slug).
const seen = new Set();
const protocols = [...watchlistRows, ...earlyRows, ...comparables].filter((p) =>
  seen.has(p.slug) ? false : (seen.add(p.slug), true),
);
const watchlist = watchlistRows.map((p) => p.slug).filter((s) => seen.has(s));

if (watchlist.length === 0) throw new Error('no rankable pre-token protocol at/above the floor; refusing to write an empty board');

const snapshot = {
  as_of: new Date().toISOString().slice(0, 10),
  source: fromFile
    ? `DefiLlama /protocols replayed from ${fromFile}`
    : `DefiLlama public API ${ENDPOINT} (fetched ${new Date().toISOString()})`,
  floor_usd: FLOOR_USD,
  protocols,
  watchlist,
};

writeFileSync(outPath, JSON.stringify(snapshot, null, 2) + '\n');
console.log(
  `wrote ${outPath}: ${protocols.length} protocols ` +
    `(${watchlist.length} watchlist >= $${FLOOR_USD / 1e6}M, ${earlyRows.length} early rows, ` +
    `${comparables.length} live-token comparables), as_of ${snapshot.as_of}`,
);
