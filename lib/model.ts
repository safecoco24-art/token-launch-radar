// Token Launch Radar, model "radar-2": one sealed snapshot in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds the
// strongest pre-token protocols below that floor, chosen by the model itself rather than by raw TVL.
// A protocol is pre-token when its record carries no token at all (no market cap, no CoinGecko id, no
// symbol). Protocols that already trade are set aside and shown at the market's own values.
//
// Implied launch value, from the snapshot's figures only — no name is ever special-cased:
//
//   peerMultiple  the median market-cap / TVL ratio of the live-token protocols in the same
//                 DefiLlama category (categories with fewer than 3 live peers use the global
//                 median), clamped to [0.08, 2.0]. This is what the market actually pays, today,
//                 for one dollar of TVL in this kind of protocol.
//   growthMult    1 + clamp(change_7d, -50, +100) / 100 x 0.6   (a missing change counts as 0)
//   maturityMult  0.55 + 0.5 x min(age_days, 1460) / 1460       (age unknown: 365 days)
//                 A protocol that has run for years with no token has had every chance to launch;
//                 one that appeared last month has not yet had its launch window.
//   breadthMult   0.9 + 0.05 x min(chain count, 8)
//                 TVL spread across several chains is harder to fake and reaches more farmers.
//   implied       round(tvl_usd x peerMultiple x growthMult x maturityMult x breadthMult), min 1
//
// The same function scores every row, and the dashboard restates it and recomputes each row live.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and its sandbox recomputes with them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_base: number;
  breadth_per_chain: number;
  breadth_max_chains: number;
  peer_min_count: number;
  peer_multiple_floor: number;
  peer_multiple_cap: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.55,
  maturity_range: 0.5,
  maturity_days: 1460,
  unknown_age_days: 365,
  breadth_base: 0.9,
  breadth_per_chain: 0.05,
  breadth_max_chains: 8,
  peer_min_count: 3,
  peer_multiple_floor: 0.08,
  peer_multiple_cap: 2.0,
};

/** The model's version label: the dashboard names it and the board's rows carry it. */
export const MODEL_VERSION = 'radar-2';

/** How many rows the board carries in all: the whole watchlist plus the model's best early rows. */
export const BOARD_ROWS = 200;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    peer_count: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, farm plan included so the page shows the board's own text. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  category_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the peer multiples, and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  category_multiples: { category: string; multiple: number; peers: number }[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const bySlugAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The median of a non-empty list of numbers, taken on a sorted copy so the input order never matters. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** What the market pays for TVL, per category and overall, learned from the snapshot's live rows. */
export interface PeerMultiples {
  global: number;
  byCategory: Map<string, { multiple: number; peers: number }>;
}

export function peerMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): PeerMultiples {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    const key = p.category ?? 'Uncategorised';
    const list = ratios.get(key);
    if (list === undefined) ratios.set(key, [ratio]);
    else list.push(ratio);
  }
  const global = all.length > 0 ? clamp(median(all), model.peer_multiple_floor, model.peer_multiple_cap) : 0.25;
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, list] of [...ratios.entries()].sort((a, b) => bySlugAsc(a[0], b[0]))) {
    if (list.length >= model.peer_min_count) {
      byCategory.set(category, { multiple: clamp(median(list), model.peer_multiple_floor, model.peer_multiple_cap), peers: list.length });
    } else {
      byCategory.set(category, { multiple: global, peers: list.length });
    }
  }
  return { global, byCategory };
}

/** The multipliers and the implied value one protocol gets under `model` and the peer table. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  peers: PeerMultiples,
  model: ModelConstants = MODEL,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; breadthMult: number; categoryMultiple: number; peerCount: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const growthPct = clamp(finite(protocol.change_7d, 0), model.growth_floor, model.growth_cap);
  const peer = peers.byCategory.get(protocol.category ?? 'Uncategorised');
  const peerCount = peer?.peers ?? 0;
  // Every multiplier is rounded to 4 decimals BEFORE it is used, so the dashboard can recompute the
  // exact implied value from the figures it prints: the page's arithmetic and the board's are one.
  const growthMult = round4(1 + (growthPct / 100) * model.growth_weight);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = round4(model.maturity_floor + (clamp(ageForModel, 0, model.maturity_days) / model.maturity_days) * model.maturity_range);
  const breadthMult = round4(model.breadth_base + model.breadth_per_chain * Math.min(protocol.chains.length, model.breadth_max_chains));
  const categoryMultiple = round4(peer?.multiple ?? peers.global);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * categoryMultiple * growthMult * maturityMult * breadthMult));
  return { implied, growthPct, growthMult, maturityMult, breadthMult, categoryMultiple, peerCount, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is a wrapped, staked or bridged product of one that already trades — the
 * watchlist's own exclusion, applied to every candidate, not just the ones above the floor: WBTC is
 * Bitcoin on Ethereum and a staked-ETH product is ETH in a wrapper, so neither is a launch candidate.
 * The rule is the snapshot README's: the category, a whole word wrapped/staked/staking in the name,
 * or a name that begins with an exchange's name.
 */
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
export function isWrappedProduct(p: SnapshotProtocol): boolean {
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return true;
  return EXCHANGE_PREFIX.test(p.name);
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool, not a wrapped product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name) && !isWrappedProduct(p);
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const peers = peerMultiples(snapshot, model);
  const watch = new Set(snapshot.watchlist);
  const scoredAll = snapshot.protocols
    .filter((p) => watch.has(p.slug) || isRankable(p))
    .map((p) => ({ p, ...impliedValue(p, snapshot.as_of, peers, model) }));
  const byImplied = (a: (typeof scoredAll)[number], b: (typeof scoredAll)[number]): number =>
    b.implied - a.implied || bySlugAsc(a.p.slug, b.p.slug);
  // Every watchlist row is in, whatever its score; the early rows are the model's own best below the
  // floor, so a small protocol with a rich category multiple can outrank a merely large one.
  const chosen = new Map<string, (typeof scoredAll)[number]>();
  for (const s of scoredAll) if (watch.has(s.p.slug)) chosen.set(s.p.slug, s);
  const early = scoredAll.filter((s) => !chosen.has(s.p.slug)).sort(byImplied);
  for (const s of early) {
    if (chosen.size >= BOARD_ROWS) break;
    chosen.set(s.p.slug, s);
  }
  const scored = [...chosen.values()].sort(byImplied);
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    watchlist: watch.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      category_multiple: round4(s.categoryMultiple),
      peer_count: s.peerCount,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      breadth_multiplier: round4(s.breadthMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A second chain when the protocol has one: breadth is part of the plan, not just the score. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** Gas for one transaction on a chain: the two settlement layers are dear, the rest are cheap. */
function gasFor(chain: string): number {
  if (chain === 'Ethereum' || chain === 'Bitcoin') return 12;
  if (chain === 'Solana') return 1;
  return 3;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols need a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The category's core action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow about 30% of it once and repay within the week so the wallet shows both sides of the market`;
  if (c.includes('dex')) return `Swap about $${Math.round(capital / 2)} through ${name}'s main ${chain} pool, then provide the remaining $${capital - Math.round(capital / 2)} as liquidity and keep the LP position`;
  if (c.includes('yield') || c.includes('farm') || c.includes('liquidity')) return `Deposit $${capital} into ${name}'s highest-TVL vault or pool on ${chain} and keep the receipt shares in the wallet`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into one curated ${name} vault on ${chain} and keep the vault shares; curators reward depositors who stay through a full allocation cycle`;
  if (c.includes('bridge') || c.includes('cross chain')) return `Bridge $${capital} of USDC from ${chain} to a second chain through ${name}, then make one swap or deposit with the bridged funds instead of bridging straight back`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the staking receipt token in the wallet`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name}, open one small hedged position (long and short of similar size) and close it after a week so volume and open interest both count`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and take one position in each of two liquid markets, holding both to settlement`;
  if (c.includes('basis')) return `Open the $${capital} basis position ${name} offers on ${chain} (spot long against the matching short) and keep it through two funding cycles`;
  if (c.includes('synthetic') || c.includes('stable') || c.includes('algo')) return `Mint $${capital} of ${name}'s stable or synthetic asset on ${chain} against USDC collateral and hold the minted asset`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it; real-world-asset issuers count holders, not traders`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} for the longest term on offer and keep the policy NFT`;
  if (c.includes('launchpad')) return `Register the wallet on ${name}, complete its identity or allowlist steps, and make one $${capital} contribution to a live sale if one is open`;
  if (c.includes('index')) return `Buy $${capital} of one ${name} index basket on ${chain} and hold the basket token`;
  if (c.includes('privacy')) return `Deposit $${capital} through ${name}'s shielded pool on ${chain}, wait at least a week, then withdraw to the same wallet so the round trip is complete`;
  if (c.includes('payment') || c.includes('card')) return `Load $${capital} onto ${name}, make two ordinary payments with it, and keep the account active`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC to ${name}'s chain, deploy or use one contract there, and keep a small native balance for gas`;
  if (c.includes('ai')) return `Stake or deposit $${capital} in ${name} on ${chain} and run one paid task or inference through it so the wallet is a user, not just a holder`;
  if (c.includes('marketplace')) return `List one item and complete one $${capital} purchase or sale on ${name} so the wallet has history on both sides`;
  if (c.includes('locker') || c.includes('governance')) return `Lock $${capital} of a governance or LP token through ${name} for the shortest term and vote on one live proposal`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time, all derived from the
 * protocol's own record (category, chains, TVL, age) — never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const weeks = Math.ceil(hold / 7);
  return [
    {
      text: `Verify ${p.name} before any money moves: open its official app from its DefiLlama listing, check the contract addresses it publishes, and read its points or rewards page if it has one`,
      cost: '$0, and never pay a third party for an invite or an allowlist place',
      time: '20 minutes',
    },
    {
      text: `Use a fresh wallet for this farm on ${chain}, funded with the position plus gas, and keep its seed phrase offline and separate from your main wallet`,
      cost: `about $${gas} of gas to fund and make the first transaction`,
      time: '10 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital plus about $${gas} of gas`,
      time: '20 minutes to set up',
    },
    {
      text: second !== null
        ? `Repeat a smaller version of the same position on ${second}, the protocol's second chain, so the farm is not a single-chain, single-day footprint`
        : `After one week, add a second smaller deposit of about $${Math.round(capital / 2)} on ${chain} so the wallet's activity spans more than one day`,
      cost: `about $${Math.round(capital / 2)} of extra capital plus about $${gasFor(second ?? chain)} of gas`,
      time: '15 minutes, one week after step 3',
    },
    {
      text: `Make one qualifying action every week for ${weeks} weeks (a deposit, a borrow, a swap, a claim of accrued rewards, or a vote) so the wallet reads as a continuing user`,
      cost: `about $${gas} of gas a week, about $${gas * weeks} over the whole plan`,
      time: `10 minutes a week for ${weeks} weeks`,
    },
    {
      text: `Hold the position for at least ${hold} days and check the protocol's announcements and TVL once a week; a launch, snapshot or points season is usually announced only days ahead`,
      cost: `the $${capital} stays in the position for the whole hold`,
      time: `${hold} days`,
    },
    {
      text: `When a claim or launch is announced, claim only from the link the protocol itself publishes, then log every transaction hash and unwind the position in one session`,
      cost: `about $${gas} of gas to claim and unwind, and never a fee to claim`,
      time: '30 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || bySlugAsc(a.slug, b.slug))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, farm plan included so page and board carry the same text. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    watchlist: row.watchlist,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const peers = peerMultiples(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const category_multiples = [...peers.byCategory.entries()]
    .map(([category, v]) => ({ category, multiple: round4(v.multiple), peers: v.peers }))
    .sort((a, b) => b.multiple - a.multiple || bySlugAsc(a.category, b.category));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: round4(peers.global),
    category_multiples,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared value, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows, outside 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
