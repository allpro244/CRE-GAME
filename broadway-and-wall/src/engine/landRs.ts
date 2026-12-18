// LAND PRICES FROM RUST (RUST_PORT_PLAN.md phase 1).
//
// `landPricesFor` (value.ts) prices a run of lots against one market in
// TypeScript. This hands the same lots and market to the Rust engine
// (engine-rs/src/land), which computes the same numbers bit for bit. It is
// off unless `engineSwitch.rs` is on (BW_ENGINE=rs, in Node: the parity tests).
//
// What crosses: the market's fields the land path reads, as JSON (about
// 45 KB on the giant map, read once a call), and each lot as REC_STRIDE
// numbers. A null, NaN or infinity anywhere in what would cross is refused,
// so absent on the Rust side always means `undefined` here: the market
// falls back to TypeScript whole, a lot falls back alone. Fallbacks are
// counted (`landRsStats`), and a test that sees one says so.

import type { Econ } from "./types";
import type { ParcelRecord } from "@/data/types";
import { BUILT_CLASSES, CONSTRUCTION_LENDER } from "./types";
import { PRODUCT_KEYS, PRODUCT_TYPES } from "./products";
import { landPricesFor } from "./value";
import { engineRs } from "../engine-rs";
import { engineSwitch } from "./engineSwitch";

export { engineRs };

/** Numbers a lot (engine-rs/src/land/market.rs REC_STRIDE). */
export const REC_STRIDE = 24;
/** The trade-draw radii the products read, in product order (engine-rs/src/land/products.rs radius_slot). */
const RADII = PRODUCT_KEYS.map((k) => PRODUCT_TYPES[k].tradeRadiusM).filter((r): r is number => !!r);

export const landRsStats = { calls: 0, lots: 0, marketFallbacks: 0, lotFallbacks: 0, one: 0, markets: 0, schemes: 0 };

class Refused extends Error {}

/** A finite number, or refused. */
function fin(x: unknown): number {
  if (typeof x !== "number" || !Number.isFinite(x)) throw new Refused();
  return x;
}

/** Copies a value to cross as JSON, refusing null, NaN and infinities. */
function clean(v: unknown): unknown {
  if (v === undefined) return undefined;
  if (typeof v === "number") return fin(v);
  if (Array.isArray(v)) return v.map((x) => { if (x === undefined) throw new Refused(); return clean(x); });
  if (v === null || typeof v !== "object") throw new Refused();
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) out[k] = clean((v as Record<string, unknown>)[k]);
  return out;
}

/** The four classes of a per-class record, picking `f` of each present. */
function byClass<T>(d: Partial<Record<string, T>> | undefined | null, f: (x: T) => unknown = (x) => x): unknown {
  if (d === undefined) return undefined;
  if (d === null) throw new Refused();
  const out: Record<string, unknown> = {};
  for (const u of BUILT_CLASSES) { const x = d[u]; if (x !== undefined) out[u] = f(x as T); }
  return out;
}

/** The market as the land path reads it, as JSON; null if it cannot cross. */
export function landMarketRs(econ: Econ): string | null {
  const e = econ as Econ & Record<string, unknown>;
  try {
    const px = e.deskPx?.[CONSTRUCTION_LENDER];
    const abate = e.gov?.policy.abate ?? undefined;
    const m = clean({
      locIdxMean: e.locIdxMean, landIdx: e.landIdx, cpi: e.cpi, infillShare: e.infillShare,
      costIdx: e.costIdx, costInputIdx: e.costInputIdx, indexRate: e.indexRate, landSeedW: e.landSeedW,
      locIdxDevP90: e.locIdxDevP90, creditIdx: e.creditIdx, constructionAppetite: e.constructionAppetite,
      taxMult: e.taxMult, priceLevel: e.priceLevel,
      tenderExp: e.tenderExp && { loads: e.tenderExp.loads, markup: e.tenderExp.markup },
      locIdxMeanBy: byClass(e.locIdxMeanBy), cityVac: byClass(e.cityVac), streetVac: byClass(e.streetVac),
      sublet: byClass(e.sublet), stock: byClass(e.stock), pipeline: byClass(e.pipeline),
      classDrvTrend: byClass(e.classDrvTrend), rentIdx: byClass(e.rentIdx), effRentIdx: byClass(e.effRentIdx),
      rentExp: byClass(e.rentExp), capRate: byClass(e.capRate), occupied: byClass(e.occupied),
      absorb12: byClass(e.absorb12), turnMeas: byClass(e.turnMeas), pool: byClass(e.pool),
      darkSf: byClass(e.darkSf), landSigma: byClass(e.landSigma), filed: byClass(e.filed), planRho: byClass(e.planRho),
      capFit: byClass(e.capFit),
      locRisk: byClass(e.locRisk, (t) => ({ prem: t.prem })),
      landQueue: byClass(e.landQueue, (q) => ({ psf: q.psf, ahead: q.ahead, total: q.total, absYr: q.absYr, r: q.r })),
      bands: byClass(e.bands, (b) => ({ stock: b.stock, occ: b.occ, rent: b.rent, read: b.read })),
      locBands: byClass(e.locBands, (b) => ({ w: b.w, rent: b.rent, read: b.read })),
      tierCtx: e.tierCtx && { month: e.tierCtx.month, vintage: byClass(e.tierCtx.vintage) },
      opexIdx: e.opexIdx && { labour: e.opexIdx.labour, energy: e.opexIdx.energy, ins: e.opexIdx.ins },
      desk: px && { fund: px.fund, opex: px.opex, el: byClassLoss(px.el), cap: byClassLoss(px.cap) },
      abate: abate && { pct: abate.pct, years: abate.years },
    });
    return JSON.stringify(m);
  } catch (err) {
    if (err instanceof Refused) return null;
    throw err;
  }
}

function byClassLoss(d: Partial<Record<string, number>>): unknown {
  return { construction: d.construction, land: d.land };
}

/** Lays one lot out at `at` in `buf`; false if it cannot cross. */
export function landRecRs(rec: ParcelRecord, econ: Econ, buf: Float64Array, at: number): boolean {
  const r = rec as ParcelRecord & Record<string, unknown>;
  const opt = (x: unknown, absent: number) => (x === undefined ? absent : fin(x));
  try {
    buf[at] = fin(r.lotArea);
    buf[at + 1] = fin(r.farMaxComm);
    buf[at + 2] = fin(r.farMaxRes);
    buf[at + 3] = opt(r.lotFront, 0);
    buf[at + 4] = opt(r.lotDepth, 0);
    buf[at + 5] = fin(r.demandScore);
    buf[at + 6] = opt(r.retailDraw, NaN);
    buf[at + 7] = fin(r.landPsf);
    buf[at + 8] = opt(r.yearBuilt, NaN);
    buf[at + 9] = r.class === "land" ? 1 : 0;
    buf[at + 10] = opt(r.bldgArea, 0);
    buf[at + 11] = opt(r.siteAt?.ground, 1);
    buf[at + 12] = r.product ? PRODUCT_KEYS.indexOf(r.product as never) : -1;
    buf[at + 13] = r.cornice !== undefined && r.maturity !== undefined ? 1 : 0;
    const lc = econ.landComps?.[r.district ?? "—"];
    buf[at + 14] = lc ? 1 : 0;
    buf[at + 15] = lc ? fin(lc.r) : 0;
    buf[at + 16] = lc ? fin(lc.w) : 0;
    const own = econ.filedAt?.[r.bbl];
    for (let i = 0; i < 4; i++) buf[at + 17 + i] = own ? opt(own[BUILT_CLASSES[i]] ?? undefined, 0) : 0;
    const draws = r.tradeDraw as Record<number, number> | undefined;
    for (let i = 0; i < 3; i++) buf[at + 21 + i] = opt(draws?.[RADII[i]], NaN);
    return true;
  } catch (err) {
    if (err instanceof Refused) return false;
    throw err;
  }
}

/**
 * The land prices of `recs` in `econ` from Rust: `landPricesFor` (value.ts),
 * value for value. A lot Rust cannot take is priced in TypeScript here.
 */
export function landPricesRs(recs: readonly ParcelRecord[], econ: Econ): Float64Array {
  landRsStats.calls++;
  landRsStats.lots += recs.length;
  const market = landMarketRs(econ);
  if (market === null) { landRsStats.marketFallbacks++; return landPricesFor(recs, econ); }
  const n = recs.length;
  const buf = new Float64Array(n * REC_STRIDE);
  const sent = new Uint8Array(n);
  for (let i = 0; i < n; i++) sent[i] = landRecRs(recs[i], econ, buf, i * REC_STRIDE) ? 1 : 0;
  const got = engineRs().land_prices(market, buf);
  const out = new Float64Array(n);
  const back: ParcelRecord[] = [], at: number[] = [];
  for (let i = 0; i < n; i++) {
    if (sent[i] && got[n + i] === 1) out[i] = got[i];
    else { back.push(recs[i]); at.push(i); }
  }
  if (back.length) {
    if (back.length === n) landRsStats.marketFallbacks++;
    else landRsStats.lotFallbacks += back.length;
    const ts = landPricesFor(back, econ);
    for (let j = 0; j < at.length; j++) out[at[j]] = ts[j];
  }
  return out;
}

/** Each market's id in Rust (0: it cannot cross), by the object that stands for it. */
const MARKET_IDS = new WeakMap<object, number>();
const ONE = new Float64Array(REC_STRIDE);

function marketId(econ: Econ, market: object): number {
  let id = MARKET_IDS.get(market);
  if (id === undefined) {
    const json = landMarketRs(econ);
    id = json === null ? 0 : engineRs().land_market(json);
    MARKET_IDS.set(market, id);
    landRsStats.markets++;
  }
  return id;
}

/**
 * One lot's land price from Rust: value.ts readLand's, value for value;
 * undefined when the market or the lot cannot cross (TypeScript prices it).
 * `market` stands for this market while it lasts (value.ts LAND_CTX), so the
 * market is read into Rust once for every lot priced on it.
 */
export function landPriceRs(rec: ParcelRecord, econ: Econ, market: object): number | undefined {
  landRsStats.one++;
  let id = marketId(econ, market);
  if (!id) { landRsStats.marketFallbacks++; return undefined; }
  if (!landRecRs(rec, econ, ONE, 0)) { landRsStats.lotFallbacks++; return undefined; }
  let got = engineRs().land_price(id, ONE);
  if (got[1] !== 1) {
    // Rust keeps a few markets; this one has been let go: it crosses again
    MARKET_IDS.delete(market);
    id = marketId(econ, market);
    if (!id) { landRsStats.marketFallbacks++; return undefined; }
    got = engineRs().land_price(id, ONE);
    if (got[1] !== 1) { landRsStats.marketFallbacks++; return undefined; }
  }
  return got[0];
}

/**
 * Every scheme value.ts residualCoreOf tries on one lot at today's rents,
 * with its pro forma's lines, from Rust (engine-rs land_schemes: 1, then ten
 * numbers a scheme); undefined when the market or the lot cannot cross.
 */
export function landSchemesRs(rec: ParcelRecord, econ: Econ, market: object): Float64Array | undefined {
  let id = marketId(econ, market);
  if (!id) { landRsStats.marketFallbacks++; return undefined; }
  if (!landRecRs(rec, econ, ONE, 0)) { landRsStats.lotFallbacks++; return undefined; }
  let got = engineRs().land_schemes(id, ONE);
  if (got[0] !== 1) {
    MARKET_IDS.delete(market);
    id = marketId(econ, market);
    if (!id) { landRsStats.marketFallbacks++; return undefined; }
    got = engineRs().land_schemes(id, ONE);
    if (got[0] !== 1) { landRsStats.marketFallbacks++; return undefined; }
  }
  landRsStats.schemes++;
  return got;
}

/** Turns the Rust engine on or off for the ported pieces (engineSwitch). */
export function useRustEngine(on: boolean): void {
  engineSwitch.rs = on;
  engineSwitch.landPrices = on ? landPricesRs : null;
  engineSwitch.landPrice = on ? landPriceRs : null;
  engineSwitch.landSchemes = on ? landSchemesRs : null;
}
// Node: BW_ENGINE=rs set the switch before anything ran.
if (engineSwitch.rs) useRustEngine(true);
