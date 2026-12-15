/**
 * FLOORPLATE INVENTORY — a building is a stack of plates, not a pre-cut of N
 * equal suites. Tenants arrive with a size; the landlord demises to fit
 * (Phase 2). Vacant inventory is contiguous blocks. See LEASING_OVERHAUL_PLAN.
 *
 * This file is the physical layer. It does not price a lease and it does not
 * decide who signs. It answers: what plates does this building have, which
 * floors is this tenant on, and what vacant blocks are left.
 */
import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, Holding, Tenant, GameState } from "./types";
import { uses } from "./mix";
import { rentableSf, useRentableSf } from "./value";
import { rng } from "./market";

// THE PLATE A TENANT LEASES IS RENTABLE, NOT GROSS.
//
// Every stack, suite, block and rent-roll target in this layer was sized on
// `useSf` — the GROSS use area — while occupancy, vacancy, rent and value
// read `useRentableSf` (gross less the core, stairs, risers and corridor:
// 0.72-0.92 of it, BOMA). The two were reconciled once for the READERS
// (HANDOFF §7 1b: "income quoted on gross — closed") and never for the
// WRITER, so a roll could be let up to the gross figure and the owner's own
// Leasing page then printed "Leased 7,504 sf of 5,986 sf" on a five-storey
// office at 72% efficiency: occupancy pinned at 100% with a suite still
// empty, and the rent on those 1,518 phantom feet arriving every month. One
// basis for the physical layer now, and it is the one the tenant signs for.

export type CommercialUse = Exclude<BuiltClass, "multifamily" | "land">;

/** One commercial component of one building, as floors. */
export interface PlateStack {
  use: CommercialUse;
  plateSf: number;
  floors: number;
  /** 1-indexed from grade, inclusive. */
  floorLo: number;
  floorHi: number;
}

/** A contiguous vacant space. Derived; optional cache on the holding. */
export interface SpaceBlock {
  id: number;
  use: BuiltClass;
  floorLo: number;
  floorHi: number;
  sf: number;
  kind: "floors" | "partial" | "remnant";
  /** Demising walls standing on this space. */
  cuts: number;
}

/**
 * A partial floor is a remnant when it is under 35% of its plate AND under
 * the class's market-norm suite. Shape parameter: a space that cannot take a
 * standard suite layout without borrowing the corridor. Not a fact; not
 * turned to make a median run look right.
 */
export const REMNANT_OF_PLATE = 0.35;

/**
 * Market-norm suite by class — the size the demand distribution is aimed at,
 * not a cut the building is forced into. Office median ~5k is CompStak / JLL
 * national lease comps (plan §0.3). Retail smaller; industrial a bay.
 */
export const MARKET_NORM_SF: Record<CommercialUse, number> = {
  office: 5_000,
  retail: 2_500,
  industrial: 12_000,
};

/**
 * Log-normal size draw for a new tenancy (Phase 1 rent-roll + Phase 2
 * prospects). μ = ln(median), TRUNCATED at the smallest suite a building is
 * cut into (COMMERCIAL_SUITE_MIN, the owner's minimum: 2,000 sf): the firms
 * that lease here are the distribution's firms at or above it, so no size
 * piles up on the floor (`drawTenantSf`). Below the floor, a firm is not in
 * this market.
 *
 * RE-CALIBRATED TO THE TENANT BASE (2026-10-15). The office draw had its
 * median at 5,000 sf and its p95 one plate (15,000): a mean of ~6,300 sf and
 * almost no tail. The US average office lease is ~3,300-3,800 sf (CoStar:
 * 3,275 sf in 2023; Miami 3,206-3,758 sf 2024-25; Raleigh Class B 3,158 sf)
 * and the market's volume sits in a fat tail — the hundred largest deals were
 * 19% of US office leasing in 2020 (CBRE). So: median at the minimum suite,
 * σ 1.15 — a mean of ~4,400 sf before the building's own pull (`sizeScale`)
 * when the floor clamped; truncated at the floor the office tenant's mean is
 * ~6,800 sf and its median ~4,300 (the US average counts the sub-2,000 sf
 * leases this market does not write),
 * p99 ~29,000 sf, the top 1% of deals carrying ~11% of the feet. That is
 * ~22 employees per office tenant at the town's ~170 sf per worker, against
 * a US average establishment of ~16-22. Retail likewise: most shops at the
 * minimum, a tail of boxes. Industrial's draw already sat on the 10-50k sf
 * band that is the most leased segment (JLL 2021); its floor is a bay.
 */
export const SIZE_DIST: Record<CommercialUse, { mu: number; sigma: number; floor: number }> = {
  office:     { mu: Math.log(2_000),  sigma: 1.15, floor: 2_000 },
  retail:     { mu: Math.log(2_200),  sigma: 0.95, floor: 2_000 },
  industrial: { mu: Math.log(12_000), sigma: 1.30, floor: 3_000 },
};
/**
 * The mean requirement at a building whose pull on bigger firms is `scale`
 * (`sizeScale`): the mean of the log-normal above, times the pull, GIVEN it
 * clears the floor (the draw is truncated at the floor, `drawTenantSf`). It
 * turns a rate of capture in feet into a rate of letters.
 */
export function sizeMean(use: BuiltClass, scale = 1): number {
  if (!isCommercialUse(use)) return 900;
  const d = SIZE_DIST[use];
  const sc = Math.max(0.2, scale);
  const a = (Math.log(d.floor / sc) - d.mu) / d.sigma;
  const tail = 1 - Phi(a);
  if (!(tail > 1e-12)) return d.floor;
  return sc * Math.exp(d.mu + d.sigma * d.sigma / 2) * (1 - Phi(a - d.sigma)) / tail;
}
const Phi = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2));
/** The standard normal quantile, by bisection on Phi. */
function PhiInv(p: number): number {
  if (!(p > 0)) return -8;
  if (!(p < 1)) return 8;
  let lo = -8, hi = 8;
  for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; if (Phi(mid) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
function erf(x: number): number {
  const s = Math.sign(x), ax = Math.abs(x), t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return s * y;
}
/**
 * BIGGER TENANTS TAKE BETTER BUILDINGS. In Orlando, trophy/Class A leases
 * averaged 8,784 sf against 3,596 sf in Class B (Avison Young, 2025) — 2.4x
 * across roughly thirty points of score — and 74% of leases over 10,000 sf
 * were signed in trophy/A space. So a building's requirement draw scales by
 * exp(2.9 x (score - 55) / 100): ~1x at the middle of the stock, ~2x at 80.
 */
export function sizeScale(score: number): number {
  return Math.exp(2.9 * (score - 55) / 100);
}

const isCommercialUse = (u: BuiltClass): u is CommercialUse =>
  u === "office" || u === "retail" || u === "industrial";

export function commercialUsesOf(rec: ParcelRecord): CommercialUse[] {
  return uses(rec).filter(isCommercialUse);
}

/**
 * Stack the commercial components. Retail at grade, then industrial, then
 * office. Multifamily is out of scope — flats stay an occupancy rate.
 * Floors are allocated by area share of the commercial part and always sum
 * to the commercial storey count.
 */
export function stacksOf(rec: ParcelRecord): PlateStack[] {
  const totalFloors = Math.max(1, rec.floors || 1);
  const commUses = commercialUsesOf(rec);
  const weights = commUses
    .map((use) => ({ use, sf: useRentableSf(rec, use) }))
    .filter((w) => w.sf > 0);
  const commSf = weights.reduce((a, w) => a + w.sf, 0);
  if (commSf <= 0) return [];

  const mfSf = useRentableSf(rec, "multifamily");
  const bldg = rentableSf(rec) || commSf + mfSf;
  let commFloors = totalFloors;
  if (mfSf > 0 && bldg > 0) {
    commFloors = Math.max(1, Math.min(totalFloors, Math.round((commSf / bldg) * totalFloors)));
  }

  const order: CommercialUse[] = ["retail", "industrial", "office"];
  const sorted = [...weights].sort((a, b) => {
    const ia = order.indexOf(a.use);
    const ib = order.indexOf(b.use);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });

  let cursor = 1;
  let remaining = commFloors;
  const stacks: PlateStack[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const { use, sf } = sorted[i];
    const after = sorted.length - i - 1;
    // Not enough storeys left for an exclusive floor — this use sits
    // beside the last one (shop and office on the same grade plate).
    if (remaining <= 0 && stacks.length) {
      const last = stacks[stacks.length - 1];
      stacks.push({
        use,
        plateSf: sf / last.floors,
        floors: last.floors,
        floorLo: last.floorLo,
        floorHi: last.floorHi,
      });
      continue;
    }
    const last = i === sorted.length - 1;
    let floors: number;
    if (last) {
      floors = Math.max(1, remaining);
    } else {
      const want = Math.max(1, Math.round((sf / commSf) * commFloors));
      // Leave a storey for each remaining use when there are storeys to leave.
      const cap = remaining > after ? remaining - after : remaining;
      floors = Math.max(1, Math.min(want, Math.max(1, cap)));
    }
    floors = Math.max(1, Math.min(floors, Math.max(1, remaining || 1)));
    stacks.push({
      use,
      plateSf: sf / floors,
      floors,
      floorLo: cursor,
      floorHi: cursor + floors - 1,
    });
    cursor += floors;
    remaining = Math.max(0, remaining - floors);
  }
  return stacks;
}

export function stackForUse(rec: ParcelRecord, use: BuiltClass): PlateStack | undefined {
  if (!isCommercialUse(use)) return undefined;
  return stacksOf(rec).find((s) => s.use === use);
}

export function marketNormSuiteSf(use: BuiltClass, plateSf: number): number {
  if (!isCommercialUse(use)) return 900;
  return Math.min(plateSf, MARKET_NORM_SF[use]);
}

/**
 * Demand-distribution parameter for this building and use — the size a
 * typical tenancy aims at, never a pre-cut the stack is forced into.
 * A whole plate smaller than the class norm is the plate (the shop, the shed).
 */
export function typicalSuiteSf(rec: ParcelRecord, use: BuiltClass): number {
  const a = Math.max(1, useRentableSf(rec, use) || rentableSf(rec));
  if (use === "multifamily") return Math.min(a, 900);
  const plate = stackForUse(rec, use)?.plateSf ?? a;
  return marketNormSuiteSf(use, plate);
}

export function remnantSf(sf: number, plateSf: number, use: BuiltClass): boolean {
  if (!(sf > 0) || !(plateSf > 0)) return false;
  return sf < plateSf * REMNANT_OF_PLATE && sf < marketNormSuiteSf(use, plateSf);
}

export function blockKind(sf: number, plateSf: number, use: BuiltClass): SpaceBlock["kind"] {
  if (sf + 0.5 >= plateSf) return "floors";
  if (remnantSf(sf, plateSf, use)) return "remnant";
  return "partial";
}

/**
 * Stamp floorLo/floorHi on tenants that lack them. Largest tenant gets the
 * lowest floor, per component, stable by tenant index. NO RNG — migrations
 * and first reads must not touch any stream.
 */
export function assignTenantFloors(rec: ParcelRecord, tenants: Tenant[]): void {
  const stacks = stacksOf(rec);
  for (const stack of stacks) {
    const mine = tenants
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => (t.use ?? stack.use) === stack.use)
      .sort((a, b) => (b.t.sf - a.t.sf) || (a.i - b.i));
    const free = Array.from({ length: stack.floors }, () => stack.plateSf);
    const floorAt = (i: number) => stack.floorLo + i;

    const occupy = (t: Tenant, from: number, to: number, take: number[]) => {
      t.floorLo = floorAt(from);
      t.floorHi = floorAt(to);
      for (let i = from; i <= to; i++) free[i] = Math.max(0, free[i] - (take[i - from] ?? 0));
    };

    for (const { t } of mine) {
      if (t.floorLo != null && t.floorHi != null) {
        for (let f = t.floorLo; f <= t.floorHi; f++) {
          const i = f - stack.floorLo;
          if (i < 0 || i >= stack.floors) continue;
          const span = t.floorHi - t.floorLo + 1;
          free[i] = Math.max(0, free[i] - t.sf / span);
        }
        continue;
      }
      let remaining = t.sf;
      let start = -1;
      const take: number[] = [];
      for (let i = 0; i < stack.floors && remaining > 0.5; i++) {
        if (free[i] <= 0.5) {
          if (start >= 0 && remaining <= 0.5) break;
          if (start >= 0 && remaining > 0.5) {
            // hole — dump the rest on the last started run's last floor
            take[take.length - 1] = (take[take.length - 1] ?? 0) + remaining;
            remaining = 0;
            break;
          }
          continue;
        }
        if (start < 0) start = i;
        const bite = Math.min(free[i], remaining);
        take.push(bite);
        remaining -= bite;
      }
      if (start < 0) {
        t.floorLo = stack.floorLo;
        t.floorHi = stack.floorLo;
        continue;
      }
      if (remaining > 0.5) take[take.length - 1] = (take[take.length - 1] ?? 0) + remaining;
      occupy(t, start, start + take.length - 1, take);
    }
  }
}

function tenantUse(t: Tenant, rec: ParcelRecord): BuiltClass {
  return t.use ?? (commercialUsesOf(rec)[0] ?? "office");
}

/**
 * Vacant inventory as contiguous blocks. Source of truth for the physical
 * layer. Assigns missing tenant floors first (deterministic, no RNG).
 * Vacant sf is the RENTABLE use area minus sitting tenants, laid on from the
 * top of the stack — largest tenant already took the bottom — so the identity
 * Σ blocks.sf + Σ tenants.sf == useRentableSf holds to the foot by construction.
 */
export function blocksOf(rec: ParcelRecord, h: Holding): SpaceBlock[] {
  assignTenantFloors(rec, h.tenants);
  const stacks = stacksOf(rec);
  const blocks: SpaceBlock[] = [];
  let nextId = 1;
  for (const stack of stacks) {
    const tenantSf = h.tenants
      .filter((t) => tenantUse(t, rec) === stack.use)
      .reduce((a, t) => a + t.sf, 0);
    let vacant = Math.max(0, useRentableSf(rec, stack.use) - tenantSf);
    if (vacant <= 0.5) continue;
    // Vacant from the top. Full empty floors merge; a leftover partial or
    // remnant is its own block at the cut.
    let hi = stack.floorHi;
    while (vacant > 0.5 && hi >= stack.floorLo) {
      const fullFloors = Math.min(Math.floor((vacant + 0.5) / stack.plateSf), hi - stack.floorLo + 1);
      if (fullFloors >= 1 && vacant + 0.5 >= stack.plateSf) {
        const take = fullFloors * stack.plateSf;
        blocks.push({
          id: nextId++,
          use: stack.use,
          floorLo: hi - fullFloors + 1,
          floorHi: hi,
          sf: take,
          kind: "floors",
          cuts: hi - fullFloors + 1 > stack.floorLo ? 1 : 0,
        });
        vacant -= take;
        hi -= fullFloors;
        continue;
      }
      blocks.push({
        id: nextId++,
        use: stack.use,
        floorLo: hi,
        floorHi: hi,
        sf: vacant,
        kind: remnantSf(vacant, stack.plateSf, stack.use) ? "remnant" : "partial",
        cuts: 1,
      });
      vacant = 0;
    }
  }
  h.blocks = blocks;
  return blocks;
}

/**
 * THE VACANT BLOCKS AS A READ: blocksOf on a copy of the holding (its tenants copied), so a screen or a check
 * never stamps the store. blocksOf writes each tenant's floors and `h.blocks`; called from a screen it changed the
 * game, since the engine reads both (the LOI's block, a tenant's floor span), so what a month did depended on which
 * screens the player had opened, and a Rust engine (which reads a copy) would play a different month.
 */
export function blocksRead(rec: ParcelRecord, h: Holding): SpaceBlock[] {
  return blocksOf(rec, { ...h, tenants: h.tenants.map((t) => ({ ...t })) });
}

/** Per-use identity the invariant checks. `useSf` here is the RENTABLE use area. */
export function blockIdentity(rec: ParcelRecord, h: Holding): { use: BuiltClass; tenantSf: number; blockSf: number; useSf: number; ok: boolean }[] {
  const blocks = blocksRead(rec, h);
  return commercialUsesOf(rec).map((use) => {
    const tenantSf = h.tenants.filter((t) => tenantUse(t, rec) === use).reduce((a, t) => a + t.sf, 0);
    const blockSf = blocks.filter((b) => b.use === use).reduce((a, b) => a + b.sf, 0);
    const area = useRentableSf(rec, use);
    return { use, tenantSf, blockSf, useSf: area, ok: Math.abs(tenantSf + blockSf - area) < 1 };
  });
}

/**
 * Size a tenancy from the class log-normal, capped by what is left.
 * Industrial sheds often take the whole remaining plate — whole-bay product.
 */
export function drawTenantSf(
  s: GameState, use: BuiltClass, plateSf: number, cap: number, scale = 1,
): number {
  if (!(cap > 0)) return 0;
  if (!isCommercialUse(use)) return Math.round(Math.min(cap, 900));
  const d = SIZE_DIST[use];
  // `scale`: the building's pull on bigger firms (`sizeScale`).
  // THE FLOOR TRUNCATES THE DRAW; IT DOES NOT CLAMP IT (2026-12-11). The firm
  // that writes is drawn from the class's requirements AT OR ABOVE the
  // minimum suite, by inverse CDF. Clamping every draw under the floor up to
  // it put half of all office letters at exactly 2,000 sf (the median sat on
  // the floor): measured, 50% at a score-55 building, 65% at score 40, and
  // half of a decade's new office leases at exactly 2,000 sf.
  const sc = Math.max(0.2, scale);
  const pa = Phi((Math.log(d.floor / sc) - d.mu) / d.sigma);
  const z = PhiInv(pa + (1 - pa) * rng(s, "leasing"));
  const raw = Math.exp(d.mu + d.sigma * z) * sc;
  let sf = Math.min(cap, Math.max(d.floor, raw));
  // WHOLE-BAY PRODUCT: a shed is taken whole when cutting off this firm's
  // requirement would leave the landlord a sliver no other firm will lease
  // (remnantSf), so the firm takes the bay rather than the landlord demising
  // it. It was a die at 45% whatever was left (2026-11-11).
  if (use === "industrial" && cap <= plateSf * 1.05 && sf < cap && remnantSf(cap - sf, plateSf, use)) {
    sf = cap;
  }
  if (sf > plateSf && sf < plateSf * 1.15) sf = plateSf;
  return Math.max(1, Math.round(Math.min(cap, sf)));
}

/** Smallest vacant block of this use that can hold `sf`, else the nearest cover. */
export function blockIdForSf(
  rec: ParcelRecord, h: Holding, use: BuiltClass, sf: number,
): number | undefined {
  const blocks = blocksOf(rec, h).filter((b) => b.use === use);
  if (!blocks.length) return undefined;
  const exact = blocks.find((b) => Math.abs(b.sf - sf) < 1);
  if (exact) return exact.id;
  const cover = blocks.filter((b) => b.sf + 0.5 >= sf).sort((a, b) => a.sf - b.sf);
  return (cover[0] ?? blocks[0]).id;
}

/**
 * Demising cost, $/sf of the smaller resulting space, before cost inflation.
 * Anchor $5–15/sf (partition, corridor, split HVAC/metering). $9 is the
 * middle of that band — construction work, multiplies econ.costIdx.
 */
export const DEMISE_PSF = 9;

/** Guards on the size/shape rent term — not policy. Rails watch these. */
export const BLOCK_PREM_GUARD = 0.12;
export const BLOCK_DISC_GUARD = 0.15;

export interface BlockMatch {
  block: SpaceBlock;
  sf: number;
  demiseSf: number;
}

/**
 * Smallest vacant block that can take `want`. Multi-floor requirements
 * (larger than one plate) match only `floors` blocks. A cut leaves a remnant;
 * demiseSf is the smaller of the two resulting pieces.
 */
export function matchBlock(
  rec: ParcelRecord, h: Holding, use: BuiltClass, want: number,
): BlockMatch | null {
  if (!(want > 0)) return null;
  const stack = stackForUse(rec, use);
  const blocks = blocksOf(rec, h).filter((b) => b.use === use && b.sf + 0.5 >= want);
  if (!blocks.length) return null;
  const multi = stack ? want > stack.plateSf * 1.05 : false;
  const fit = (multi ? blocks.filter((b) => b.kind === "floors") : blocks)
    .sort((a, b) => a.sf - b.sf || a.floorLo - b.floorLo);
  const block = fit[0];
  if (!block) return null;
  const sf = Math.min(Math.round(want), Math.round(block.sf));
  const leftover = Math.max(0, Math.round(block.sf) - sf);
  const demiseSf = leftover >= 1 ? Math.min(sf, leftover) : 0;
  return { block, sf, demiseSf };
}

/** Place a tenant on the lowest floors of a stack that still have room. */
export function placeOnStack(
  rec: ParcelRecord, tenants: Tenant[], t: Tenant, stack: PlateStack,
): boolean {
  assignTenantFloors(rec, tenants);
  const used = Array.from({ length: stack.floors }, () => 0);
  for (const x of tenants) {
    if (tenantUse(x, rec) !== stack.use) continue;
    if (x.floorLo == null || x.floorHi == null) continue;
    const span = Math.max(1, x.floorHi - x.floorLo + 1);
    const per = x.sf / span;
    for (let f = x.floorLo; f <= x.floorHi; f++) {
      const i = f - stack.floorLo;
      if (i >= 0 && i < stack.floors) used[i] += per;
    }
  }
  let remaining = t.sf;
  let start = -1;
  const take: number[] = [];
  for (let i = 0; i < stack.floors && remaining > 0.5; i++) {
    const free = Math.max(0, stack.plateSf - used[i]);
    if (free <= 0.5) {
      if (start >= 0) break;
      continue;
    }
    if (start < 0) start = i;
    const bite = Math.min(free, remaining);
    take.push(bite);
    remaining -= bite;
  }
  if (start < 0 || remaining > 1) return false;
  t.use = stack.use;
  t.floorLo = stack.floorLo + start;
  t.floorHi = stack.floorLo + start + take.length - 1;
  return true;
}
