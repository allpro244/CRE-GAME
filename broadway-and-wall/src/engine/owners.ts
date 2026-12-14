/**
 * WHO OWNS THE OTHER NINE HUNDRED BUILDINGS.
 *
 * A dozen named firms own a few hundred lots between them. Everything else in
 * this city belonged to "a partnership in dispute" or "an institutional owner"
 * — an archetype, correctly derived from the building's own record, and
 * entirely anonymous. Open the fifty biggest buildings in town and fifty
 * identical labels look back at you.
 *
 * That is not how a city feels to anybody who works in one. In a real market
 * the big private holdings have NAMES, and everyone in the business knows them:
 * the family that has owned the corner since the twenties and will not sell it
 * to you or anybody, the two brothers who fell out in 1998, the pension fund
 * that bought eleven buildings in one afternoon and has been trying to get out
 * of the sector ever since, the estate that is about to be settled. You do not
 * negotiate with an archetype. You negotiate with the Ainsworths, and what
 * happened the last time you dealt with the Ainsworths is the single most
 * important fact in the room.
 *
 * SO THIS IS A REGISTER OF DEEDS, and three things follow from it that could
 * not exist before:
 *
 *   ONE OWNER, MANY BUILDINGS. A holder is a person with a portfolio, so the
 *   same seller turns up across the map and behaves consistently everywhere.
 *   Their style is a fact about them, not a re-draw per building.
 *
 *   THEY REMEMBER YOU, ACROSS ALL OF IT. Lowball the Calloway estate on one
 *   building and you have not annoyed a building — you have annoyed a family
 *   with four of them, and the other three doors close too. This is the wire
 *   that makes reputation local and personal instead of a global mark, and it
 *   is the reason a careful buyer works a relationship rather than a listing.
 *
 *   THEY HAVE LIVES. Estates get settled, funds reach the end of a hold, a
 *   family decides it is done — and when that happens a NAMED holder's whole
 *   book comes to market at once, which is where the interesting stock in any
 *   real cycle actually comes from.
 *
 * HOW IT IS BUILT, AND WHY IT COSTS NOTHING. The register is generated from the
 * city's own deed table, and every deed is assigned to a holder by HASH — no
 * draw from the shared RNG stream, the same discipline `ledger.ts` follows for
 * lender assignment, because a register that consumed the stream would re-roll
 * the whole century the day anybody added a name to a list. It is therefore
 * derivable rather than stored: a save carries the holders' MEMORY of you, not
 * the map of who owns what, which cannot drift because it is recomputed from
 * the deeds every time.
 *
 * THE SHAPE OF OWNERSHIP IS A POWER LAW, and that is the part that has to be
 * right. Ownership of commercial property is far more concentrated than
 * ownership of anything else in a city: in any real downtown a handful of
 * families and institutions hold most of the square footage and a very long
 * tail holds one building each. Assignment is therefore banded by SIZE — the
 * towers land on a small set of major holders, the middle market on a wider
 * set, and the small stock on a tail — which produces the concentration
 * without anyone having to sort the city.
 */
import { ownerFirm } from "./firms";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState, SellerKind, BuiltClass } from "./types";
import { START_YEAR } from "./types";
import { resolveRec, assetValue, initialCondition } from "./value";
import { ownerOf } from "./rivals";
import { CBP_TIERS, CLASS_OCC, empShare, rcaDollars, shareOf } from "./composition";
import { dollarLevel } from "./market";
import { inheritedShare } from "./holderLife";
import { isCivicLand } from "./demand";
import { tableVersion } from "./tableVersion";

/** Deterministic 0..1 from a string. Never touches the RNG stream. */
function hash01(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 1_000_000) / 1_000_000;
}

export type HolderTier = "major" | "middle" | "small";

export interface Holder {
  id: string;
  name: string;
  /** How they behave at the table — the same SellerKind the negotiation already reads. */
  kind: SellerKind;
  tier: HolderTier;
  /** The decade the family, fund or partnership got into this town. */
  since: number;
  /** One line a broker would tell you in the car on the way over. */
  note: string;
}

// The pools. Kept separate from `rivals.ts` on purpose: those are OPERATING
// firms with balance sheets that bid against you, and these are HOLDERS. A
// holder is not a competitor — most property in any city is owned by somebody
// who is not in your business at all, and conflating the two would put four
// hundred more bidders in every auction.
export const SURNAMES = [
  "Ainsworth", "Battersby", "Calloway", "Devereaux", "Ellsworth", "Fairbairn",
  "Grantham", "Holloway", "Isherwood", "Jarrow", "Kestrel", "Lockridge",
  "Marchetti", "Nolan", "Ockenden", "Pemberly", "Quillan", "Radcliffe",
  "Sutcliffe", "Tarrant", "Ulverston", "Vandermeer", "Whitlock", "Yeardley",
  "Abernathy", "Braddock", "Cavanagh", "Delaney", "Emsworth", "Fitzhugh",
  "Gallagher", "Hargreaves", "Ivory", "Jessamine", "Kilcannon", "Lindquist",
  "Mowbray", "Northcote", "Orsini", "Pelletier", "Quintrell", "Rosewood",
  "Sandoval", "Thorne", "Umbridge", "Vasquez", "Wexley", "Yarborough",
];

const FAMILY_FORM = ["Family Trust", "& Sons", "Brothers", "Estate", "Holdings", "& Daughters"];
const PARTNER_FORM = ["Partners", "Associates", "Group", "Property Partners", "Realty Partners"];
const INSTITUTION_FORM = [
  "Life Assurance", "Pension Board", "Endowment", "Mutual Trust",
  "Insurance Company", "Investment Trust",
];
const DEVELOPER_FORM = ["Development Co.", "Builders", "Construction & Realty", "Development Partners"];
const PLACE = [
  "Harbour", "Northgate", "Old Mill", "Cathedral", "Stonebridge", "Fairhaven",
  "Kingsway", "Riverside", "Beacon", "Copperworks", "Guildhall", "Saltmarsh",
];

/**
 * WHAT KIND OF PEOPLE HOLD WHAT KIND OF BUILDING (step 8 8.23). The register's
 * mix of holder kinds in each tier is who holds buildings of that size,
 * class and value in the data (composition.ts shareOf: CBECS 2018 owner type
 * by size, its occupancy, the nonprofits, and RCA's local owner-operators by
 * value), over the holders' four parties, summed over the town's deeds in the
 * tier [D]. Each party is a register kind [J]:
 *  - nonprofit (religious, academic, charitable owners) -> institution;
 *  - occupier (an owner in its own premises) and individual landlords ->
 *    local, except the share of individuals' buildings held by heirs
 *    (holderLife.ts inheritedShare, a death against a sale) -> estate;
 *  - local_llc (RCA's local developer / owner-operators without employees,
 *    the one-building LLC) -> partnership.
 * The firms' share is dealt to the firms (rivals.ts initRivals); builders
 * that keep buildings are the town's builder firms (dev.ts), so the register
 * opens with no developer holders. It replaced TIER_MIX, a stated mix by tier
 * [K]. The order is the order the kind hash cuts it in.
 */
const MIX_KINDS: SellerKind[] = ["institution", "local", "estate", "partnership"];
const TIERS: HolderTier[] = ["major", "middle", "small"];
/** The national employer share of lessors, population-weighted over CBP's tiers [D], for a state with no town population. */
function nationalEmp(): number {
  let pop = 0, x = 0;
  for (const t of CBP_TIERS) { pop += t.popM; x += t.popM * empShare(t.popM * 1e6 / t.areas); }
  return x / pop;
}
/**
 * The mix, read once for a game: at the opening's economy (frozen in
 * s.registerMix at firstListings, sim.ts), else at the state's own economy,
 * else (a bare state) on RCA's first value band and the national employer
 * share [J]. No RNG.
 */
export function registerMix(s: Pick<GameState, "registerMix"> & { econ?: GameState["econ"] }, parcels: ParcelTable): Record<string, number[]> {
  if (s.registerMix) return s.registerMix;
  const e = s.econ;
  const emp = e?.population ? empShare(e.population) : nationalEmp();
  const inh = inheritedShare();
  const acc: Record<string, number[]> = Object.fromEntries(TIERS.map((t) => [t, MIX_KINDS.map(() => 0)]));
  for (const bbl of Object.keys(parcels)) {
    const rec = parcels[bbl];
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || !(rec.class in CLASS_OCC)) continue;
    const v12 = e ? rcaDollars(assetValue(rec, e, initialCondition(rec)), dollarLevel(e)) : 0;
    const sh = shareOf({ k: rec.class as BuiltClass, sf: rec.bldgArea, v12 }, emp);
    const row = acc[tierOf(rec, hash01(bbl + ":t"))];
    row[0] += sh.nonprofit;
    row[1] += sh.occupier + sh.individual * (1 - inh);
    row[2] += sh.individual * inh;
    row[3] += sh.local_llc;
  }
  // a tier with no deeds takes the town's mix
  const all = MIX_KINDS.map((_, i) => TIERS.reduce((a, t) => a + acc[t][i], 0));
  const norm = (r: number[]) => { const t = r.reduce((a, x) => a + x, 0); return t > 0 ? r.map((x) => x / t) : null; };
  const town = norm(all) ?? MIX_KINDS.map(() => 1 / MIX_KINDS.length);
  return Object.fromEntries(TIERS.map((t) => [t, (norm(acc[t]) ?? town).map((x) => Math.round(x * 1e6) / 1e6)]));
}

function kindFor(mix: number[], r: number): SellerKind {
  let acc = 0;
  for (let i = 0; i < MIX_KINDS.length; i++) { acc += mix[i]; if (r < acc) return MIX_KINDS[i]; }
  return MIX_KINDS[MIX_KINDS.length - 1];
}

/**
 * A NAME, AND ENOUGH OF THEM THAT NOBODY IS CALLED THE SAME THING TWICE.
 *
 * `k` walks the name space deterministically when a name is taken — form
 * first, then surname — so a collision resolves without a draw and without the
 * register depending on the order it was built in. A partnership takes two
 * surnames, which is both how partnerships are actually named and what opens
 * the space wide enough for a long tail: forty-eight surnames give a few
 * hundred family names and a few thousand partnerships.
 */
function nameFor(kind: SellerKind, si: number, r: number, place: string, k: number): string {
  const sn = (i: number) => SURNAMES[((i % SURNAMES.length) + SURNAMES.length) % SURNAMES.length];
  const surname = sn(si + Math.floor(k / 6));
  switch (kind) {
    case "institution": {
      const f = INSTITUTION_FORM[(Math.floor(r * 1000) + k) % INSTITUTION_FORM.length];
      return r < 0.45 ? `${place} ${f}` : `${surname} ${f}`;
    }
    case "estate":
      return k % 2 === 0 ? `the ${surname} Estate` : `the ${surname} Family Estate`;
    case "developer":
      return `${surname} ${DEVELOPER_FORM[(Math.floor(r * 4801) + k) % DEVELOPER_FORM.length]}`;
    case "partnership": {
      const other = sn(si + 7 + k);
      const f = PARTNER_FORM[(Math.floor(r * 3313) + k) % PARTNER_FORM.length];
      return r < 0.5 ? `${surname} & ${other}` : `${surname} ${f}`;
    }
    default:
      return `${surname} ${FAMILY_FORM[(Math.floor(r * 2381) + k) % FAMILY_FORM.length]}`;
  }
}

function noteFor(kind: SellerKind, since: number, tier: HolderTier, r: number): string {
  const long = START_YEAR - since;
  switch (kind) {
    case "institution":
      return r < 0.5
        ? `Bought into this town in ${since} and has been quietly deciding whether to be here ever since. There is a committee, a mandate, and a hold period.`
        : `A ${long > 50 ? "very old" : "long-standing"} allocation to property that somebody at head office reviews every year.`;
    case "estate":
      return `Held in an estate since the last of them died. Executors, heirs, and a clock nobody in the family controls.`;
    case "developer":
      return r < 0.5
        ? `Built most of what they own, in ${since}. They are recyclers — everything is for sale at the right number.`
        : `A builder who kept a few. They know exactly what it cost and exactly what it is worth.`;
    case "partnership":
      return r < 0.45
        ? `Two partners who have not spoken since ${since + 20}. Nothing here gets agreed once.`
        : `A partnership put together in ${since}. Every decision needs more than one signature.`;
    default:
      return tier === "major"
        ? `They have owned this side of town since ${since} and they do not need the money.`
        : `A local family, in since ${since}. They will talk, but they know what the corner is worth.`;
  }
}

/**
 * HOW MANY HOLDERS A TOWN OF THIS SIZE HAS.
 *
 * Not a constant: a town with three hundred buildings and a town with two
 * thousand do not have the same number of landlords. The ratios are the shape
 * of concentration — roughly one major holder per fifty buildings, one middle
 * holder per twelve, and a tail sized so the small stock is genuinely
 * fragmented. Both bounds exist so a tiny generated town still has somebody in
 * it and a huge one does not run out of surnames.
 */
function counts(built: number): { major: number; middle: number; small: number } {
  return {
    major: Math.max(3, Math.min(12, Math.round(built / 60))),
    middle: Math.max(8, Math.min(55, Math.round(built / 9))),
    // THE TAIL HAS TO BE A TAIL. The first cut gave 48 small holders for five
    // hundred small buildings — ten each — and measured, only two names in the
    // whole town owned exactly one building while the top ten held 31% of the
    // floor area. That is not a city, it is a cartel. Real ownership of small
    // commercial stock is overwhelmingly one-building owners: the man who owns
    // the shop he trades from and the flat above it.
    small: Math.max(20, Math.min(150, Math.round(built / 3.2))),
  };
}

/**
 * A REGISTER HOLDER'S ID: its tier's letter and its place in the tier. The
 * major tier is "M" and the middle "m" (small "s"): the ids were once the
 * tier's first letter, so major holder i and middle holder i were both m{i}
 * and every store keyed by holder id (holderLife, holderCash, street loans,
 * holderRel...) mixed two owners (found 2026-12-13 by the Rust port's replay
 * on seed 12007). holderIds.ts migrates a save from before. A retired firm's
 * family is "x{id}" (rivals.ts), never one of these.
 */
export const HOLDER_PREFIX: Record<HolderTier, string> = { major: "M", middle: "m", small: "s" };
export const holderIdOf = (tier: HolderTier, i: number): string => `${HOLDER_PREFIX[tier]}${i}`;
/** The scheme a state's holder ids are in (s.holderIds): 2 since the tiers' prefixes were made distinct. */
export const HOLDER_IDS_V = 2;

/**
 * The register, built from the deed table. Pure, deterministic in (parcels,
 * seed) and therefore identical on every load of the same town.
 */
export function buildRegister(parcels: ParcelTable, seed: number, mix: Record<string, number[]> = registerMix({}, parcels)): Holder[] {
  let built = 0;
  for (const p of Object.values(parcels)) if (p.class !== "land" && p.bldgArea > 0) built++;
  const n = counts(built);
  const out: Holder[] = [];
  const used = new Set<string>();
  const make = (tier: HolderTier, i: number) => {
    const base = `${tier}:${i}:${seed}`;
    const r = hash01(base);
    const r2 = hash01(base + ":k");
    const r3 = hash01(base + ":y");
    const si = Math.floor(hash01(base + ":n") * SURNAMES.length);
    const kind = kindFor(mix[tier], r2);
    const place = PLACE[Math.floor(hash01(base + ":p") * PLACE.length)];
    // A town does not have two firms with the same name on the door. Walk the
    // space rather than re-hashing, so the fallback is deterministic too.
    let name = nameFor(kind, si, r, place, 0);
    for (let k = 1; used.has(name) && k < 400; k++) name = nameFor(kind, si, r, place, k);
    used.add(name);
    // The old money is old. A major family holding predates the war; a small
    // developer bought in the eighties. This is what the note is written from
    // and it is what makes a register read like a place with a history.
    const since = kind === "institution"
      ? START_YEAR - Math.round(20 + r3 * 45)
      : tier === "major" ? START_YEAR - Math.round(45 + r3 * 60)
      : START_YEAR - Math.round(15 + r3 * 55);
    out.push({
      id: holderIdOf(tier, i),
      name,
      kind, tier, since,
      note: noteFor(kind, since, tier, hash01(base + ":note")),
    });
  };
  for (let i = 0; i < n.major; i++) make("major", i);
  for (let i = 0; i < n.middle; i++) make("middle", i);
  for (let i = 0; i < n.small; i++) make("small", i);
  return out;
}

/**
 * WHICH TIER OF HOLDER OWNS A BUILDING OF THIS SIZE.
 *
 * Concentration by square footage, which is the observed shape: the towers are
 * held by a handful of names, the middle market by a few dozen, and the small
 * stock is fragmented across everybody else. The thresholds are the same ones
 * `anonymousOwner` used to read — 150k sf is where a building needs a
 * management company, 25-60k is where it needs a manager — so the composition
 * of the city's ownership has not moved; only its anonymity has.
 */
function tierOf(rec: ParcelRecord, r: number): HolderTier {
  const sf = rec.bldgArea ?? 0;
  if (sf >= 150_000) return "major";
  if (sf >= 60_000) return r < 0.72 ? "major" : "middle";
  if (sf >= 25_000) return r < 0.30 ? "major" : r < 0.85 ? "middle" : "small";
  if (sf >= 9_000) return r < 0.06 ? "major" : r < 0.52 ? "middle" : "small";
  return r < 0.14 ? "middle" : "small";
}

/**
 * The register for this game.
 *
 * MEMOISED IN THE MODULE, NOT ON THE STATE, and that is not a detail. The first
 * cut cached it onto `s.holders`, which meant `holderOf` — called from the
 * negotiation, from `sellerOf`, and from half a dozen UI render paths — MUTATED
 * the state it was handed. This engine's whole contract is that its functions
 * are pure over JSON state, and a reader that writes is the kind of thing that
 * works perfectly until the day something reads it during a render or from a
 * state that is about to be discarded.
 *
 * It costs nothing to drop: the register is a pure function of (deeds, seed),
 * both of which a save carries, so it is rebuilt identically on every load and
 * never needs to be stored at all. Only the HOLDERS' MEMORY of the player is
 * saved, because that is the only part that is not derivable.
 */
// Key by the parcel table itself. `register()` used to COUNT every built parcel
// on every lookup merely to construct `${seed}:${built}` as a cache key.
// holderOf is called inside map renders, negotiations and holdingsOf; on a
// 5,900-lot Great City that turned common clicks into an O(N²) walk and
// produced measured 3.3–3.6 second main-thread stalls. A city's parcel table
// is immutable and identity-stable for the run, so a WeakMap is the exact key
// and lets abandoned towns be collected without a manual size cap.
const REGISTRY = new WeakMap<ParcelTable, Map<string, Holder[]>>();
const REGISTRY_V = new WeakMap<ParcelTable, number>();
const TIER_POOLS = new WeakMap<Holder[], { all: Record<HolderTier, Holder[]>; dirt: Record<HolderTier, Holder[]> }>();
export function register(s: GameState, parcels: ParcelTable): Holder[] {
  const reg = baseRegister(s, parcels);
  // FAMILIES THAT USED TO BE FIRMS (COMPETITORS_PLAN.md §5a, the bridge). Not
  // hash-derived: their deeds are pinned to them by `deedHolder`.
  return s.retiredHolders?.length ? [...reg, ...s.retiredHolders] : reg;
}

/** The hash-derived register alone — the pools every unpinned deed is drawn from. */
function baseRegister(s: GameState, parcels: ParcelTable): Holder[] {
  let bySeed = REGISTRY.get(parcels);
  // per cut of the table (tableVersion.ts): an unpacked neighbourhood adds built deeds, and the register is sized on them
  if (bySeed && REGISTRY_V.get(parcels) !== tableVersion(parcels)) bySeed = undefined;
  REGISTRY_V.set(parcels, tableVersion(parcels));
  if (!bySeed) {
    bySeed = new Map<string, Holder[]>();
    REGISTRY.set(parcels, bySeed);
  }
  // the register's kinds are its game's mix (registerMix), frozen at the opening
  const mix = registerMix(s, parcels);
  const key = `${s.seed}|${TIERS.map((t) => mix[t].join(",")).join("|")}`;
  let reg = bySeed.get(key);
  if (!reg) {
    reg = buildRegister(parcels, s.seed, mix);
    bySeed.set(key, reg);
  }
  return reg;
}

/**
 * WHICH TIER OF HOLDER SITS ON A LOT OF THIS SIZE.
 *
 * Dirt is not banded the way buildings are, because there is no floor area to
 * band it by — what makes a vacant parcel a major holding is that it is a
 * SITE: big enough that somebody is waiting on it deliberately. A quarter-acre
 * downtown is an assemblage in progress and belongs to whoever can afford to
 * wait; a 2,000-foot gap between two walk-ups is the corner shop's yard.
 */
function landTierOf(rec: ParcelRecord, r: number): HolderTier {
  const lot = rec.lotArea ?? 0;
  if (lot >= 40_000) return r < 0.70 ? "major" : "middle";
  if (lot >= 12_000) return r < 0.25 ? "major" : r < 0.80 ? "middle" : "small";
  if (lot >= 4_000) return r < 0.08 ? "major" : r < 0.45 ? "middle" : "small";
  return r < 0.12 ? "middle" : "small";
}

/**
 * WHO HOLDS THIS DEED. Null for a lot the player or a named firm owns, and for
 * land the city has taken — a park site belongs to the public and is not for
 * sale by anybody.
 *
 * DIRT USED TO RETURN NULL TOO, and that was the last anonymous corner of the
 * map. The reasoning was that "dirt is held by somebody waiting for something,
 * and the game already says so without needing a family attached to it" — but
 * a player looking at a vacant lot got an archetype and no name, no book and
 * no way to find out who else that person owns, which is precisely the fact
 * that decides whether the site next door can ever be assembled. A land bank
 * is not anonymous in any real town; it is the most talked-about holding on
 * the block, because everybody knows who is sitting on it and roughly what
 * they are waiting for.
 *
 * INSTITUTIONS ARE FILTERED OUT OF THE DIRT POOL, which is the one real
 * difference between holding a building and holding a site. A life company
 * does not carry non-earning land in a portfolio it has to report a yield on;
 * families, partnerships and builders do, and between them they are who owns
 * the vacant frontage in every city that has any.
 */
export function holderOf(s: GameState, parcels: ParcelTable, bbl: string): Holder | null {
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return null;
  if (ownerFirm(s, bbl) !== null) return null;
  if (isCivicLand(s, bbl)) return null;
  // A deed pinned to a retired firm's family stays theirs until it next trades.
  const pin = s.deedHolder?.[bbl];
  if (pin && (s.lastTradeM?.[bbl] ?? -1) <= pin.m) {
    const h = s.retiredHolders?.find((x) => x.id === pin.id);
    if (h) return h;
  }
  return drawnHolder(s, parcels, rec, bbl);
}

/**
 * THE REGISTER HOLDER A DEED'S DRAW NAMES, whoever holds it today: holderOf
 * without its checks (a firm, the player, the city, a retired family's pin).
 * holderIds.ts reads it to tell which tier an old save's holder was.
 */
export function drawnHolder(s: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string): Holder | null {
  const reg = baseRegister(s, parcels);
  if (!reg.length) return null;
  const dirt = rec.class === "land" || !(rec.bldgArea > 0);
  // A deed the player sold to an anonymous buyer re-draws its holder: the
  // salt is the month it changed hands, so the same building keeps the same
  // new name from then on.
  const key = s.deedSalt?.[bbl] !== undefined ? `${bbl}:sold${s.deedSalt[bbl]}` : bbl;
  const r = hash01(key + ":t");
  const tier = dirt ? landTierOf(rec, r) : tierOf(rec, r);
  let pools = TIER_POOLS.get(reg);
  if (!pools) {
    const all: Record<HolderTier, Holder[]> = { major: [], middle: [], small: [] };
    for (const h of reg) all[h.tier].push(h);
    const dirtPools: Record<HolderTier, Holder[]> = { major: [], middle: [], small: [] };
    for (const t of ["major", "middle", "small"] as HolderTier[]) {
      dirtPools[t] = all[t].filter((h) => h.kind !== "institution");
      if (!dirtPools[t].length) dirtPools[t] = all[t];
    }
    pools = { all, dirt: dirtPools };
    TIER_POOLS.set(reg, pools);
  }
  const pool = (dirt ? pools.dirt : pools.all)[tier];
  if (!pool.length) return reg[Math.floor(hash01(key) * reg.length)];
  // AND CONCENTRATED WITHIN THE TIER TOO. A uniform pick makes every holder in
  // a band the same size, which is the one shape ownership never has: inside
  // the small stock there is still a man with nine shops and four hundred with
  // one. Squaring the draw biases toward the front of the pool, so a few names
  // in every band hold a great deal and the rest hold one thing each — which
  // is the power law the whole register is trying to be.
  const u = hash01(key + ":h");
  return pool[Math.min(pool.length - 1, Math.floor(pool.length * u * u))];
}

/** Everything a holder owns today, which is a fact about the deed table. */
export function holdingsOf(s: GameState, parcels: ParcelTable, id: string): string[] {
  const out: string[] = [];
  for (const bbl of Object.keys(parcels)) {
    const h = holderOf(s, parcels, bbl);
    if (h?.id === id) out.push(bbl);
  }
  return out;
}

// `bookOf` used to sit here: what a holder's book was worth, walked with
// `holdingValue` against a synthetic empty Holding. It has gone, and it went
// for a reason worth writing down rather than for tidiness. The register has
// real accounts now (engine/ownership.ts) and it marks a book with
// `assetValue` at `gradeOf` — the same appraisal the parcel card shows the
// player. Two functions answering "what is this holder's book worth" with two
// different valuation calls is the fault CLAUDE.md names third: the same
// quantity with two answers, and the player shown a decision that is not the
// decision they are taking. Nothing read it once the panel moved over.

// ---------------------------------------------------------------- the memory

export interface HolderRel {
  /** They will not take your call until this month. Set by an offence. */
  coldUntilM?: number;
  /** How many times you have insulted them. It does not reset. */
  offences?: number;
  /** Deals actually closed with this holder. The other half of a relationship. */
  deals?: number;
  /** The month of the last thing that happened between you, for the panel. */
  lastM?: number;
}

export function relOf(s: GameState, id: string): HolderRel {
  return s.holderRel?.[id] ?? {};
}

// ------------------------------------------------------------ the temper
//
// HOW A KIND OF HOLDER TAKES A CALL AND AN INSULT (step 8 8.18, design D18).
// The mini-sheet (COMPETITORS_PLAN.md §5a) drew four numbers per holder by
// hash around a kind's centre (KIND_CENTRE); its readiness was the exit
// hazard's tell and went with the dice (8.12), its ask premium had no reader
// left, and the reserve is the holder's floor (holderFloor.ts). What is left
// are two factors the approach and the cold clock still read, held at the
// kind means the sheet produced [K]: no draw, one number per kind.
//
//   memory      how long a lowball keeps its doors shut (offend): the old
//               0.5 + memory/100 at the kind's centre
//   attachment  how unwilling it is to take a call at all (actions.ts
//               approach odds): the old 0.6 + attachment/125 at the centre
//
// An old family remembers longest and is the most attached to what it owns;
// an institution's and an executor's decisions are a committee's and a
// court's, and a builder's book is stock in trade.

export interface HolderTemper { memory: number; attachment: number }
export const KIND_TEMPER: Record<SellerKind, HolderTemper> = {
  local: { memory: 1.2, attachment: 1.16 },
  estate: { memory: 0.9, attachment: 0.88 },
  institution: { memory: 0.85, attachment: 0.88 },
  partnership: { memory: 1.05, attachment: 0.96 },
  developer: { memory: 0.9, attachment: 0.84 },
  lender: { memory: 1.0, attachment: 1.0 },
};
export function holderTemper(h: Pick<Holder, "kind">): HolderTemper {
  return KIND_TEMPER[h.kind] ?? KIND_TEMPER.lender;
}

/** Shared copy for every acquire door that reads holder memory. */
export function coldRefuseMsg(held: Holder): string {
  return `${held.name} will not sell to you. Whatever happened between you, they have not forgotten it. `
    + `It is still for sale — just not to you.`;
}

/** Named holder of this deed who is refusing you today, or null. */
export function coldOnDeed(s: GameState, parcels: ParcelTable, bbl: string): Holder | null {
  // A firm does not refuse you (step 9.09): what it remembers ranks offers
  // (your closing record), it does not close a door. A private holder who has
  // been insulted still hangs up (relOf, the holder's own memory).
  const held = holderOf(s, parcels, bbl);
  if (held && isCold(s, held.id)) return held;
  return null;
}

/**
 * Hang up every open conversation with this holder across their book.
 *
 * An insult on one corner used to leave live asks and open talks on their
 * other deeds — so you could still buyOffMarket / acceptCounter elsewhere
 * while the register said they would not take your call. A family that has
 * just been lowballed does not carefully keep that opinion filed under one
 * address. Signed contracts (`talks.agreed`) stand; everything else dies.
 */
export function hangUpWithHolder(s: GameState, parcels: ParcelTable, id: string) {
  const until = relOf(s, id).coldUntilM ?? s.month + 1;
  for (const [bbl, a] of Object.entries(s.approaches)) {
    if (holderOf(s, parcels, bbl)?.id !== id) continue;
    s.approaches[bbl] = {
      ...a,
      refused: true,
      coldUntilM: Math.max(a.coldUntilM ?? 0, until),
    };
  }
  if (!s.talks) return;
  for (const [bbl, t] of Object.entries(s.talks)) {
    if (t.agreed) continue;
    if (holderOf(s, parcels, bbl)?.id !== id) continue;
    delete s.talks[bbl];
  }
}

/**
 * AN OFFENCE AGAINST A HOLDER IS AN OFFENCE AGAINST EVERY DEED THEY OWN.
 *
 * This is the whole point of the register. `shutDoor` in actions.ts closes one
 * conversation about one building; a family that has just been lowballed does
 * not carefully keep that opinion filed under the address. The cold period runs
 * on the HOLDER, every approach to any of their buildings reads it, and it
 * hardens with repetition — the second insult costs half again as long as the
 * first, because by then they have a view about you rather than about an offer.
 *
 * Pass `parcels` so the hang-up reaches every live conversation in their book;
 * tests that only assert the cold clock may omit it.
 */
export function offend(s: GameState, id: string, months: number, parcels?: ParcelTable) {
  if (!s.holderRel) s.holderRel = {};
  const rel = s.holderRel[id] ?? {};
  const n = (rel.offences ?? 0) + 1;
  // MEMORY (KIND_TEMPER): a family with a long one keeps the door shut longer.
  const held = parcels ? register(s, parcels).find((x) => x.id === id) : undefined;
  const memory = held ? holderTemper(held).memory : 1;
  const cold = Math.round(months * (1 + 0.5 * (n - 1)) * memory);
  s.holderRel[id] = {
    ...rel,
    offences: n,
    coldUntilM: Math.max(rel.coldUntilM ?? 0, s.month + cold),
    lastM: s.month,
  };
  if (parcels) hangUpWithHolder(s, parcels, id);
}

/** ...and a deal closed is the other half. A holder who has sold to you before
 *  answers the phone, which is most of what a track record is worth in this
 *  business. */
export function credit(s: GameState, id: string) {
  if (!s.holderRel) s.holderRel = {};
  const rel = s.holderRel[id] ?? {};
  s.holderRel[id] = { ...rel, deals: (rel.deals ?? 0) + 1, lastM: s.month };
}

/**
 * HOW A HOLDER FEELS ABOUT YOU, as a multiplier on their willingness to talk.
 * Above 1 means harder. A history of clean closings is worth about as much as
 * a single insult costs, which is the honest exchange rate: it takes several
 * good deals to undo one bad conversation and everybody in the business knows
 * it.
 */
export function relMult(s: GameState, id: string): number {
  const rel = relOf(s, id);
  const off = rel.offences ?? 0;
  const deals = rel.deals ?? 0;
  return Math.max(0.72, Math.min(1.9, 1 + 0.22 * off - 0.09 * deals));
}

/** Are they refusing to take your call at all today? */
export function isCold(s: GameState, id: string): boolean {
  return (relOf(s, id).coldUntilM ?? 0) > s.month;
}

/** One line for the panel: where you stand with these people. */
export function standingWith(s: GameState, id: string): string {
  const rel = relOf(s, id);
  if (isCold(s, id)) {
    return `They are not taking your call until ${START_YEAR + Math.floor((rel.coldUntilM ?? 0) / 12)}.`;
  }
  const off = rel.offences ?? 0, deals = rel.deals ?? 0;
  if (deals >= 3) return `You have closed ${deals} deals with them. They know you and they pick up.`;
  if (deals > 0 && off === 0) return `You have traded with them before, cleanly.`;
  if (off >= 2) return `You have insulted them ${off} times. They remember.`;
  if (off === 1) return `There was an offer they did not care for. It has not been forgotten.`;
  return "You have never done business with them.";
}


// ------------------------------------------------------------ the life of a holder
//
// WHY A NAMED HOLDER LEAVES THE MARKET.
//
// The most interesting stock in a real cycle arrives because SOMEBODY'S
// CIRCUMSTANCES CHANGED: an estate was settled, a partnership split on a
// partner's death, a balloon could not be refinanced. Until step 8 those were
// dice: a flat yearly exit hazard per kind of holder (EXIT_HAZARD: 3% an
// estate, 8% an institution, ...), one holder picked a month and a coin.
// Since step 8 8.12 there are no exit dice. A holder lists because of what
// happens to it, by the rule its holding is in:
//   - its people's lives (holderLife.ts, holderEvents.ts): a couple's first
//     death, an LLC member's, an estate's bill and its distribution, heirs
//     buying each other out, a partnership paying a late partner's estate or
//     winding up (design D8-D11);
//   - its review of each deed on its own floor (sim.ts refreshListings), and
//     the review a maturity calls (streetLoans.ts maturityReviews, 8.13);
//   - a default (the lender's calendar).
// An institution's direct holdings are review-only: every kind of money it
// maps to has no lives (firmMind.ts CAPITAL life: null); rebalancing is
// design D24. A developer that holds exits through its principals' lives
// and its reviews.
// s.holderExit is history now: the exits the dice made in older saves (the
// estate floor's clock for those), and the books a death put on the market
// whole (holderEvents.ts). s.holderPend, a rumour an older save carries, is
// drained below on its month; nothing new is pushed.

/**
 * One month of the register's own exits, which `refreshListings` lists on
 * the seller's terms. Only the pending rumours of an older save are left
 * here (one a month, as they were); the holders' events are holderEvents.ts
 * tickHolderLives. No RNG.
 */
export function tickHolders(
  s: GameState, parcels: ParcelTable,
): { bbls: string[]; distress: boolean; kind?: string } {
  if (s.holderPend?.length) {
    const due = s.holderPend.findIndex((p) => p.m <= s.month);
    if (due >= 0) {
      const p = s.holderPend.splice(due, 1)[0];
      if (!s.holderPend.length) delete s.holderPend;
      const stillFree = p.bbls.filter((b) => !s.listings.some((l) => l.bbl === b) && !s.holdings[b] && !ownerOf(s, b) && !!resolveRec(parcels, s, b));
      if (stillFree.length) return { bbls: stillFree, distress: p.distress, kind: p.kind };
    }
  }
  return { bbls: [], distress: false };
}
