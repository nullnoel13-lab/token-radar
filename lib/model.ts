// Token Radar model v2 — comp-calibrated implied value, derived only from the sealed snapshot.
//
// Universe (758 protocols): live-token protocols are set aside as calibration comps; wrapped /
// staked / bridged / CEX / versioned products are set aside as someone else's token; above-floor
// pre-token protocols the house watchlist did NOT keep are held for a parent-protocol check (the
// snapshot carries no parent field, so ranking them would guess). The board is therefore complete
// where it can be honest: all 40 watchlist protocols + every rankable pre-token protocol below the
// $50M floor (138) = 178 rows. Nothing is hand-picked; no name is special-cased.
//
// Implied value = TVL x compMultiple x momentum x maturity x breadth
//   compMultiple  median market-cap/TVL of live-token protocols in the same category (ratios
//                 winsorised to [0.01, 3]), shrunk toward the global median by n/(n+4); categories
//                 with <3 comps use the global median. The market prices the multiple, not us.
//   momentum      1 + 0.35*tanh(change_7d/25)  — bounded [0.65, 1.35], so one wild week cannot
//                 manufacture a ranking; unreported change = 1.00 and flagged.
//   maturity      0.55 + 0.45*(1-exp(-age_days/540)) — running longer with no token is evidence a
//                 launch, if it comes, prices a real business; unknown age = 0.75, flagged.
//   breadth       1 + 0.02*min(chains-1, 5) — distribution surface, capped at +10%.
// Scenario band: low = implied x 0.4, high = implied x 2.4 (roughly the comp ratios' interquartile
// spread). Illustrative community pool = 5% of implied. Both are labelled illustrative in the UI.
// Radar score (0-100, for triage, not rank): 55% log-implied percentile + 20% momentum +
// 15% maturity + 10% log-TVL percentile, all computed inside the board.

export interface P { slug: string; name: string; category: string | null; chains: string[]; tvl_usd: number; change_7d: number | null; mcap_usd: number | null; listed_at: string | null; gecko_id: string | null; symbol: string | null; }
export interface Snapshot { as_of: string; source: string; floor_usd: number; protocols: P[]; watchlist: string[]; }

const EXCLUDED = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
export const isLive = (p: P) => p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
export const isRankable = (p: P) => !isLive(p) && !EXCLUDED.has(p.category ?? '') && !VERSIONED.test(p.name) && !WRAPPED.test(p.name) && !EXCHANGE.test(p.name);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
function median(xs: number[]): number { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; }
export function ageDays(asOf: string, listed: string | null): number | null {
  if (!listed) return null;
  const a = Date.parse(asOf + 'T00:00:00Z'), b = Date.parse(listed + 'T00:00:00Z');
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.floor((a - b) / 86400000)) : null;
}

/** Category comp multiples from live-token protocols: median mcap/TVL, shrunk to the global median. */
export function compMultiples(protocols: P[]) {
  const all: number[] = []; const byCat = new Map<string, number[]>();
  for (const p of protocols) {
    if (!isLive(p) || !p.mcap_usd || p.tvl_usd <= 0) continue;
    const ratio = clamp(p.mcap_usd / p.tvl_usd, 0.01, 3);
    all.push(ratio);
    const c = p.category ?? 'Uncategorised';
    byCat.set(c, [...(byCat.get(c) ?? []), ratio]);
  }
  const global = median(all);
  const table: Record<string, { multiple: number; comps: number }> = {};
  for (const [c, xs] of byCat) {
    const w = xs.length / (xs.length + 4);
    table[c] = { multiple: r4(xs.length >= 3 ? w * median(xs) + (1 - w) * global : global), comps: xs.length };
  }
  return { global: r4(global), liveComps: all.length, table };
}

export interface Row {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; listed_at: string | null; age_days: number | null;
  watchlist: boolean; implied_value_usd: number; low_usd: number; high_usd: number; pool_5pct_usd: number;
  score: number; tier: string; fresh: boolean;
  model: { comp_multiple: number; comps: number; momentum: number; maturity: number; breadth: number; change_reported: boolean; age_known: boolean };
  farm_steps: string[];
}

const money = (n: number) => '$' + n.toLocaleString('en-US');
function capitalFor(p: P) { return p.tvl_usd >= 1e9 ? 250 : p.tvl_usd >= 1e8 ? 150 : p.tvl_usd >= 2.5e7 ? 100 : 50; }

/** Category-specific core action: the one position that makes a wallet a real user of this protocol. */
function coreAction(p: P, cap: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase(); const n = p.name;
  if (/curator|allocator/.test(c)) return `Deposit ${money(cap)} into a ${n} vault on ${chain} (pick the vault with the most depositors, not the highest APY) and keep the vault shares in the same wallet.`;
  if (/lend|cdp|collateral|money/.test(c)) return `Supply ${money(cap)} of USDC to ${n} on ${chain}, then borrow a small amount against it and repay it a week later, so the wallet shows both sides of the market.`;
  if (/dex|farm|liquidity|leveraged/.test(c)) return `Add ${money(cap)} of liquidity to ${n}'s deepest pool on ${chain}, claim any pool rewards once, and leave the LP position open rather than round-tripping it.`;
  if (/derivative|perpetual|basis|prediction/.test(c)) return `Deposit ${money(cap)} of USDC margin on ${n}, open one small delta-neutral or hedged position, and close it after at least a week so the account shows real trading history.`;
  if (/rwa|stable|dual-token|anchor|decentralized btc/.test(c)) return `Mint or buy ${money(cap)} of ${n}'s yield-bearing asset on ${chain} through its own app and hold it in the farming wallet; do not buy a wrapped copy elsewhere.`;
  if (/restak|staking/.test(c)) return `Stake ${money(cap)} of the native asset through ${n} on ${chain} and keep the receipt token unstaked-from and untouched in the same wallet.`;
  if (/yield/.test(c)) return `Deposit ${money(cap)} into ${n}'s main yield strategy on ${chain} and auto-compound or claim once, leaving principal in place.`;
  if (/chain/.test(c)) return `Bridge ${money(cap)} to ${n}, then use at least three native apps there (a swap, a lend, a mint) so the wallet is an early user of the chain itself.`;
  if (/insurance/.test(c)) return `Buy ${money(cap)} of cover through ${n} on ${chain} for a position you actually hold and keep the policy active to expiry.`;
  if (/card|payment/.test(c)) return `Open a ${n} account, fund it with ${money(cap)}, and make several ordinary payments over a month instead of one test transaction.`;
  return `Deposit ${money(cap)} of USDC into ${n} on ${chain} through its own app and keep the position open; use the product the way its docs describe, not a single dust transaction.`;
}

/** Six concrete steps per protocol, derived from its category, chains, TVL and age — cost + time each. */
export function farmSteps(p: P, age: number | null): string[] {
  const chain = p.chains[0] ?? 'its main chain';
  const cap = capitalFor(p);
  const hold = age === null ? 45 : age < 180 ? 60 : age < 365 ? 45 : 30;
  const gas = chain === 'Ethereum' ? 12 : 3;
  const steps = [
    `Set up one dedicated wallet for ${p.name}, fund it on ${chain}, and bookmark only the official app link from the protocol's own docs or socials — never a search-ad or DM link. Cost: about ${money(gas)} of gas to fund. Time: 10 minutes.`,
    `${coreAction(p, cap, chain)} Cost: ${money(cap)} of capital at risk plus about ${money(gas)} of gas. Time: 15-20 minutes to set up.`,
    `Return weekly for a genuine second action (top up, claim, vote, swap or borrow-repay) and vary the amount; one wallet used honestly beats many wallets a sybil filter can cluster. Cost: about ${money(Math.max(1, gas / 3))} of gas a week. Time: 10 minutes a week.`,
    `Hold the core position at least ${hold} days${age !== null && age < 180 ? ' — this protocol is young, so early-and-still-present is the signal' : ''} and keep a buffer so a dip does not force an exit before any snapshot. Cost: the ${money(cap)} stays deployed; budget a possible 10-20% drawdown. Time: ${hold} days.`,
    `Check ${p.name}'s own points, rewards or eligibility page monthly, screenshot your balance and rank, and never pay a fee or sign an unlimited approval to "claim" — a real claim is announced by the protocol and costs only gas. Cost: nothing to check. Time: 5 minutes a month.`,
    `Log wallet, dates, amounts and transaction hashes, set a calendar reminder to re-check eligibility, and revoke stale token approvals when you finally unwind. Cost: nothing but the log. Time: 5 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? s.slice(0, 596) + '...' : s));
}

export function buildRadar(snap: Snapshot) {
  const comps = compMultiples(snap.protocols);
  const watch = new Set(snap.watchlist);
  const bySlug = new Map(snap.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, P>();
  for (const slug of snap.watchlist) { const p = bySlug.get(slug); if (p) chosen.set(slug, p); }
  for (const p of snap.protocols) if (isRankable(p) && p.tvl_usd < snap.floor_usd) chosen.set(p.slug, p);
  const held = snap.protocols.filter((p) => isRankable(p) && p.tvl_usd >= snap.floor_usd && !watch.has(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd }));

  const scored = [...chosen.values()].map((p) => {
    const age = ageDays(snap.as_of, p.listed_at);
    const comp = comps.table[p.category ?? 'Uncategorised'] ?? { multiple: comps.global, comps: 0 };
    const momentum = p.change_7d === null ? 1 : 1 + 0.35 * Math.tanh(p.change_7d / 25);
    const maturity = age === null ? 0.75 : 0.55 + 0.45 * (1 - Math.exp(-age / 540));
    const breadth = 1 + 0.02 * Math.min(Math.max(p.chains.length - 1, 0), 5);
    const implied = Math.max(1, Math.round(p.tvl_usd * comp.multiple * momentum * maturity * breadth));
    return { p, age, comp, momentum, maturity, breadth, implied };
  }).sort((a, b) => b.implied - a.implied || a.p.slug.localeCompare(b.p.slug));

  const logs = scored.map((s) => Math.log10(s.implied));
  const tvlLogs = scored.map((s) => Math.log10(Math.max(1, s.p.tvl_usd)));
  const pct = (xs: number[], v: number) => xs.filter((x) => x <= v).length / xs.length;

  const rows: Row[] = scored.map((s, i) => {
    const score = Math.round(100 * (0.55 * pct(logs, logs[i]!) + 0.20 * ((s.momentum - 0.65) / 0.7) + 0.15 * ((s.maturity - 0.55) / 0.45) + 0.10 * pct(tvlLogs, tvlLogs[i]!)));
    const tier = i < 10 ? 'Prime' : i < 40 ? 'Watch' : s.age !== null && s.age < 365 ? 'Early' : 'Long-shot';
    return {
      rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.p.category, chains: s.p.chains,
      tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, listed_at: s.p.listed_at, age_days: s.age,
      watchlist: watch.has(s.p.slug), implied_value_usd: s.implied,
      low_usd: Math.round(s.implied * 0.4), high_usd: Math.round(s.implied * 2.4),
      pool_5pct_usd: Math.round(s.implied * 0.05), score, tier,
      fresh: s.age !== null && s.age < 180,
      model: { comp_multiple: s.comp.multiple, comps: s.comp.comps, momentum: r4(s.momentum), maturity: r4(s.maturity), breadth: r4(s.breadth), change_reported: s.p.change_7d !== null, age_known: s.age !== null },
      farm_steps: farmSteps(s.p, s.age),
    };
  });

  const live = snap.protocols.filter(isLive).sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0)).slice(0, 24)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, symbol: p.symbol, ratio: p.mcap_usd && p.tvl_usd ? r4(p.mcap_usd / p.tvl_usd) : null }));

  const counts = {
    universe: snap.protocols.length, board: rows.length, watchlist: snap.watchlist.length,
    early: rows.filter((r) => !r.watchlist).length, live: snap.protocols.filter(isLive).length,
    held: held.length, set_aside: snap.protocols.length - rows.length - held.length - snap.protocols.filter(isLive).length,
  };
  return { rows, live, held, comps, counts };
}

export function parseSnapshot(text: string): Snapshot {
  const o = JSON.parse(text) as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !Array.isArray(o.protocols) || !Array.isArray(o.watchlist) || typeof o.floor_usd !== 'number')
    throw new Error('snapshot.json is not the sealed shape (as_of, floor_usd, protocols, watchlist)');
  return o as unknown as Snapshot;
}

export function boardIssue(rows: Row[], snap: Snapshot): string | null {
  const slugs = new Set(rows.map((r) => r.slug));
  const missing = snap.watchlist.filter((s) => !slugs.has(s));
  if (missing.length) return `missing watchlist slugs: ${missing.join(', ')}`;
  if (rows.length < 100) return `only ${rows.length} rows`;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.rank !== i + 1) return `rank gap at ${i + 1}`;
    if (i && r.implied_value_usd > rows[i - 1]!.implied_value_usd) return `implied rises at rank ${r.rank}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug}: farm step count`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug}: farm step length ${s.length}`;
  }
  return null;
}
