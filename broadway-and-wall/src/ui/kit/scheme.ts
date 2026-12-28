/**
 * THE SCHEME ON THE BUILD DESK — one reading, asked by the desk, its map card
 * and the building file's footer, so all three price the same building.
 *
 * The desk holds five choices (DevDraft): the use (or a product), the size,
 * the build tier, the look and the leverage. Everything else is the engine's
 * default: a guaranteed-maximum-price contract, the house construction desk,
 * shops at grade where the street carries them, the lender's own takeout.
 * Size is one dial: the storeys, with the footprint the widest the use may
 * cover at that height (maxCoverageFor, maxFloorsFor) — the most building a
 * given height buys on this lot. A fresh desk opens on the building that pays
 * best started now (landRead.best), the one Best size names.
 *
 * Every figure here is the engine's: planDevelopment, devFundingNeed,
 * groundbreakPurse, siteDebtAtGroundbreak, takeoutHedge*. Nothing is
 * re-derived.
 */
import type { Contract, DevDraft, DevUse, GameState, UseMix } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { fitFinishes } from "@/godot/designFit";
import { planDevelopment, devFundingNeed, groundbreakPurse, siteDebtAtGroundbreak, takeoutHedgeRequired, takeoutHedgeCost, constructionQuotes, openingValue, townBuilderRead, tierProfit, designShaped } from "@/iface/gen/dev";
import type { DevPlan } from "@/shared/types/engine/dev";
import type { BuildTierKey, LandRead } from "@/shared/types/engine/value";
import { bestFloors, maxFloorsFor, maxCoverageFor, zoningEnvelope } from "@/iface/gen/proforma";
import { MIN_COVERAGE, maxRetailShare, devMix } from "@/shared/proforma";
/** No zoning: no programme is barred (engine/value.ts zoneUseBar, zonePermits). */
const zoneUseBar = (..._a: unknown[]): string | null => null;
import { landRead, resolveRec, specOfGrades } from "@/iface/gen/value";
import { DEV_MARGIN, BUILD_TIERS } from "@/shared/value";
import { CONSTRUCTION_LENDER } from "@/shared/types";
import { APPROVAL_M } from "@/shared/dev";
import { productOf, productsForUse, type ProductKey, type ProductType } from "@/shared/products";
import { layoutProduct } from "@/iface/gen/products";
import { heldByRaises } from "@/iface/gen/investors";
import { spendable } from "@/iface/gen/credit";
import { readsUnanswered } from "@/iface/runtime";

export const DESK_USES: DevUse[] = ["office", "multifamily", "mixed", "retail", "industrial"];
/** The mixed stack the desk builds: shops at grade, offices, flats (capped by the two-storey retail rule). */
const MIXED = { retail: 15, office: 45, multifamily: 40 };
/** The three leverage choices: none, half, or all the construction lender offers. */
export const LEVERAGE = [0, 0.5, 1] as const;

type Draft = Partial<DevDraft>;

export function mixFor(use: DevUse, floors: number, split: { retail: number; office: number; multifamily: number } = MIXED): UseMix | undefined {
  if (use !== "mixed") return undefined;
  const cap = Math.max(0, Math.floor(maxRetailShare(floors) * 100));
  const retail = Math.min(split.retail, cap);
  const rest = Math.max(1, split.office + split.multifamily);
  const office = Math.round((split.office * (100 - retail)) / rest);
  return { retail: retail / 100, office: office / 100, multifamily: (100 - retail - office) / 100 };
}

/** The uses the district hosts on this lot (zoneUseBar, the rule the land was priced on). */
export function legalUses(rec: Parameters<typeof zoneUseBar>[0], econ: GameState["econ"], floors = 1): DevUse[] {
  return DESK_USES.filter((u) => !zoneUseBar(rec, u, econ, u === "mixed" ? devMix("mixed", mixFor("mixed", floors)) : undefined, floors));
}

/** The tallest the use stands on this lot at any footprint it may cover (proforma.ts zoningEnvelope). */
export function topFloors(rec: Parameters<typeof maxFloorsFor>[0], use: DevUse): number {
  return Math.max(1, ...zoningEnvelope(rec, use).map((e) => e.f));
}

/** The widest footprint (to the use's cap) that still carries `floors` storeys. */
export function coverFor(rec: Parameters<typeof maxFloorsFor>[0], use: DevUse, floors: number): number {
  return zoningEnvelope(rec, use).find((e) => e.f >= floors)?.c ?? MIN_COVERAGE;
}

/** The engine prices no building with less than this to rent (engine-rs land pro_forma_ext). */
const LEAST_SF = 2000;
/** What to do about a building too small to price. */
function tooSmall(lotSf: number, floors: number, top: number, cov: number, cap: number): string {
  if (lotSf * cap * top * 0.9 < LEAST_SF) return "This lot is too small for this use. Try another use, or join it with a lot next door.";
  return `Too small to build: it needs ${LEAST_SF.toLocaleString()} sf to rent. ${floors < top ? "Add a floor." : cov < cap ? "Cover more of the lot." : "Try another use."}`;
}

/** The products (pad, centre, flex, box…) this lot's site plan can carry for a use. */
export function productsHere(use: DevUse, lotSf: number): ProductType[] {
  return use === "retail" || use === "industrial" ? productsForUse(use).filter((p) => !!layoutProduct(p, lotSf)) : [];
}

/**
 * THE VERDICT IN ONE SENTENCE, read by the desk and the map card alike. The
 * desk's own line is the merchant builder's margin (DEV_MARGIN on the plan's
 * hurdle); the town's is whether any builder here would start the same plan
 * on its own margin (dev.ts townBuilderRead — the city's own start tests).
 * A plan that misses the first and clears the second is one the town builds
 * and the merchant would not, and the sentence says both.
 */
export function verdictNote(plan: DevPlan, street: { h: number; who: string | null } | null): string {
  const m = Math.round(DEV_MARGIN * 100);
  if (plan.hurdleRatio >= 1) return `Worth building: at least ${m}% more than it costs.`;
  const vc = plan.hurdleRatio * (1 + DEV_MARGIN);
  const pct = Math.round(Math.abs(vc - 1) * 100);
  // not asked of the town (a conversion): the merchant's line alone
  if (!street) return vc >= 1 ? `Worth ${pct}% more than it costs. Most builders want ${m}%.` : "It would be worth less than it costs.";
  if (street.h >= 1 && street.who) {
    // A named firm reads the plan at its own margin and through its own rent
    // outlook (firmHurdle, or a builder's own bar). Every start is a firm's
    // (step 7 PR 7.13): there are no anonymous merchants to name.
    return vc >= 1
      ? `Worth ${pct}% more than it costs. Most builders want ${m}%, but ${street.who} would build it for less.`
      : `Worth ${pct}% less than it costs at today's rent, but ${street.who} would build it, expecting rent to rise.`;
  }
  // -Infinity: no builder here with a free team place would take it, or none could fund it (streetRead)
  if (!Number.isFinite(street.h)) return "No builder in town would start this today: none with a free team could pay for it.";
  return vc >= 1
    ? `No builder in town would start this today: it is worth only ${pct}% more than it costs.`
    : "No builder in town would start this today: it would be worth less than it costs.";
}

/** How much more cash you need for a payment of `need` when you can spend `have`. Cash below zero has to be made good first. */
export const shortBy = (game: GameState, need: number, have: number, fund = false) => (need > have ? need - have + (fund ? 0 : Math.max(0, -game.cash)) : 0);
/** The same for a payment out of your cash and your line of credit. */
export const shortNow = (game: GameState, parcels: ParcelTable, need: number) => shortBy(game, need, spendable(game, parcels).total);

/** What each build quality is, in a line. */
export const QUALITY_NOTE: Record<BuildTierKey, string> = {
  value: "Lowest cost, shorter life.",
  standard: "Typical new construction.",
  premium: "Stronger tenants, longer leases.",
  trophy: "Highest cost and tenant retention.",
};

/** The verdict's colour: green well clear of the merchant's margin, amber at it — or under it where the town would still build — red otherwise. */
export function verdictTone(hurdleRatio: number, street: { h: number } | null): "good" | "warn" | "bad" {
  return hurdleRatio >= 1.08 ? "good" : hurdleRatio >= 1 ? "warn" : street && street.h >= 1 ? "warn" : "bad";
}

/**
 * How many times the desk has read a scheme. The playtest bot counts these
 * across a drag (tools/playtest.mjs, studio): one a move, however many levers
 * are open. A count is the same on every machine; a timing is not.
 */
export const deskReads = { n: 0 };
if (typeof window !== "undefined") (window as unknown as { __deskReads?: typeof deskReads }).__deskReads = deskReads;

/**
 * `withStreet` asks the town whether it would build the scheme
 * (townBuilderRead). Only the scheme on screen asks; the sweep of starting
 * points (bestStarts) does not.
 */
export function deskScheme(game: GameState, parcels: ParcelTable, bbl: string, over?: Draft, withStreet = true) {
  deskReads.n++;
  // THE ENGINE ANSWERS A MOMENT LATER. Until it has, a figure is a stand-in (a cost of nothing, one floor), and the scheme
  // says so: `waiting` where its price is one, `unshaped` where its size is (holdScheme keeps the last one up meanwhile).
  const asked = readsUnanswered();
  const rec = resolveRec(parcels, game, bbl) ?? parcels[bbl];
  const draft: Draft = { ...(game.holdings[bbl]?.devDraft ?? {}), ...(over ?? {}) };
  const fresh = !game.holdings[bbl]?.devDraft && !over;
  const seed = rec?.class === "land" ? buildNow(landRead(rec, game.econ)) : null;
  const legal = legalUses(rec, game.econ);
  const use: DevUse = draft.use ?? (fresh ? seed?.use : undefined) ?? legal[0] ?? "office";
  const prods = productsHere(use, rec.lotArea);
  const pk = draft.product !== undefined ? draft.product : fresh ? seed?.product : undefined;
  const product = pk ? prods.find((p) => p.key === pk) ?? null : null;
  const top = topFloors(rec, use);
  const want = draft.floors ?? (seed && seed.floors > 0 && seed.use === use ? seed.floors : bestFloors(rec, use) ?? 1);
  const floors = product ? 1 : Math.max(1, Math.min(want, top));
  const cap = maxCoverageFor(use);
  let cov = Math.max(MIN_COVERAGE, Math.min(draft.cov ?? (seed?.use === use ? seed.coverage : coverFor(rec, use, floors)), cap));
  if (maxFloorsFor(rec, cov, use) < floors) cov = coverFor(rec, use, floors);
  const unshaped = readsUnanswered() !== asked;
  // CUSTOM QUALITY (PR 13): a grade per part; the scheme reads as their cost-weighted mean
  const grades = draft.grades;
  const spec = grades ? specOfGrades(grades) : draft.spec ?? 0.5;
  const ltcWant = draft.ltcWant ?? 1;
  let design = fitFinishes(draft.design ?? {}, use, floors, !!product);
  const bank = draft.bank || CONSTRUCTION_LENDER;
  const groundRetail = draft.groundRetail ?? "auto";
  const prospect = game.btsProspects?.[bbl];
  const bts = prospect?.use === use && !product ? prospect : undefined;
  const form = designShaped(design) ? { retained: design.formRetained ?? 1, skin: design.formSkin ?? 1 } : undefined;
  // the contract and the mixed stack are the player's (More, on the desk)
  const contract: Contract = draft.contract ?? "gmp";
  // ground breaks once the city has answered: the forecast and the land's carry run from today to then as well
  const waitM = approvalWait(game, bbl);
  const custom0 = { mix: mixFor(use, floors, draft.split), bts, groundRetail, form, ...(waitM > 0 ? { leadM: waitM } : {}), ...(product ? { product: product.key as ProductKey } : {}) };
  const custom = grades ? { ...custom0, grades } : custom0;
  const planMax = planDevelopment(game, parcels, bbl, use, floors, cov, contract, undefined, custom, bank, spec);
  const ltc = planMax ? planMax.ltcMax * ltcWant : undefined;
  const plan = planMax ? planDevelopment(game, parcels, bbl, use, floors, cov, contract, ltc, custom, bank, spec) : null;
  const unpriced = readsUnanswered() !== asked;
  const bar = zoneUseBar(rec, use, game.econ, use === "mixed" ? devMix("mixed", custom.mix) : undefined, floors)
    ?? (plan || unpriced || product ? null : tooSmall(rec.lotArea, floors, top, cov, cap));
  // what the desk says while there is no price
  const none = bar ?? (unpriced ? PRICING : "Nothing can be built here as drawn");

  // THE CHEQUE, AS THE ENGINE ASKS IT: equity, points, the hedge the lender
  // insists on, the 6% change-order margin, and any land loan repaid at close
  const siteDebt = siteDebtAtGroundbreak(game, bbl).due;
  const takeout: "float" | "cap" | "fixed" = !plan || !(plan.commitment > 0) ? "float"
    : draft.takeout && !(takeoutHedgeRequired(plan) && draft.takeout === "float") ? draft.takeout
    : takeoutHedgeRequired(plan) ? "cap" : "float";
  const hedge = plan ? takeoutHedgeCost(plan, takeout) : 0;
  const need0 = plan ? devFundingNeed(plan, hedge) : { whole: 0, dayOne: 0, margin: 0 };
  const need = { ...need0, whole: need0.whole + (plan ? siteDebt : 0), dayOne: need0.dayOne + (plan ? siteDebt : 0) };
  const purse = groundbreakPurse(game, parcels, bbl);
  const have = purse.closed ? 0 : Math.max(0, purse.total - (purse.fund ? 0 : heldByRaises(game, bbl)));
  const short = shortBy(game, Math.max(need.whole, need.dayOne), have, purse.fund || !!purse.closed);
  const worth = plan && plan.exitYield > 0 ? plan.stabNoi / (plan.exitYield / 100) : 0;
  // less the income it does not earn while it lets (the yield's own denominator) — dev.ts tierProfit, the firms' test too
  const profit = plan && plan.exitYield > 0 ? tierProfit(plan) : 0;
  const waiting = readsUnanswered() !== asked;
  // SOLD THE DAY IT OPENS, EMPTY: the engine's own appraisal of the finished scheme (dev.rs opening_value)
  const opening = plan && withStreet ? openingValue(game, parcels, bbl, plan) : null;
  // THE SAME SCHEME AT EACH OF THE FOUR QUALITIES (the Quality lever): what
  // each costs, earns, is worth and makes — the test a city firm picks its tier by
  const tiers = plan && withStreet ? BUILD_TIERS.map((t) => {
    const p = t.spec === spec && !grades ? plan : planDevelopment(game, parcels, bbl, use, floors, cov, contract, ltc, custom0, bank, t.spec);
    return { key: t.key, spec: t.spec, cost: p?.basisTotal ?? 0, noi: p?.stabNoi ?? 0, profit: p && p.exitYield > 0 ? tierProfit(p) : NaN, yoc: p?.yieldOnCost ?? NaN };
  }) : null;
  // every desk's terms on this job, for the lender choice
  const before = readsUnanswered();
  const quotes = planMax ? constructionQuotes(game, planMax.mix, planMax.costTotal) : [];
  const unquoted = readsUnanswered() !== before;
  const quote = plan ? quotes.find((q) => q.lender === plan.lender) : undefined;
  const why = !plan ? none
    : waiting ? PRICING
    : purse.closed ? purse.closed
    : game.raises?.[bbl] ? "A raise is open on this lot"
    : short > 0 ? `Short ${Math.round(short / 1000).toLocaleString()}K`
    : null;
  if (plan && (plan.mix.retail ?? 0) > 0.001 && design.base && design.base !== "arcade") {
    design = { ...design };
    delete design.base;
  }
  const commitArgs = [use, floors, cov, contract, ltc, { ...custom, design, takeout }, plan?.lender ?? bank, spec] as const;
  // WOULD THE TOWN BUILD IT: the same scheme at the desk's full advance, which
  // is what a builder on the desk's money underwrites (planMax).
  // (a builder's start is judged the day its approval is in hand, so your wait for yours is left out of the plan it reads)
  const asTown = withStreet && planMax && waitM > 0 ? planDevelopment(game, parcels, bbl, use, floors, cov, contract, undefined, { ...custom, leadM: 0 }, bank, spec) : planMax;
  const street = withStreet && asTown ? townBuilderRead(game, parcels, bbl, asTown, use) : null;
  const note = plan ? verdictNote(plan, street) : null;
  return {
    rec, draft, use, legal, prods, product, floors, top, cov, spec, grades, ltcWant, design, plan, planMax, bar, none, prospect: bts,
    siteDebt, takeout, hedge, need, have, short, worth, profit, opening, tiers, quote, quotes, bank, why, purse, commitArgs, contract, groundRetail,
    street, verdictNote: note, waiting, unshaped, unquoted, waitM,
  };
}
export type DeskScheme = ReturnType<typeof deskScheme> & {
  /** the scheme before the last change, up until the engine has sized the new one (holdScheme) */
  held?: boolean;
};
/** Where the plans for a lot stand: to be filed, with the city until `at`, or answered. */
export function plansAt(game: GameState, bbl: string): { stage: "file" | "wait" | "ready"; at: number } {
  const at = game.holdings[bbl]?.plansM;
  return at === undefined ? { stage: "file", at: game.month + APPROVAL_M } : { stage: game.month < at ? "wait" : "ready", at };
}
/** Months until ground can break: what is left of the city's answer, all of it where no plans are filed. */
export const approvalWait = (game: GameState, bbl: string) => Math.max(0, plansAt(game, bbl).at - game.month);
/** The building to put up on a lot now (landRead.best); an engine from before it was told apart gives the one the land was priced on. */
export const buildNow = (r: LandRead) => (r.best === undefined ? r.scheme : r.best);
/** What the desk says, and why Break ground waits, until the engine has priced the scheme. */
export const PRICING = "Working out the price…";
/**
 * The scheme to show while `d` waits for the engine: the last whole one of this lot, with the size, the design and the
 * terms just chosen. So the drawing answers the hand at once, and the figures beside it stand until the new ones are in.
 */
export function holdScheme(d: DeskScheme, last: DeskScheme | null): DeskScheme {
  if (!d.waiting || !last?.plan || last.rec.bbl !== d.rec.bbl) return d;
  if (d.unshaped || last.use !== d.use || last.product !== d.product) return { ...last, waiting: true, why: PRICING, held: true };
  const { plan, planMax, siteDebt, takeout, hedge, need, have, short, worth, profit, opening, tiers, quote, quotes, purse, street, verdictNote, bar } = last;
  return { ...d, plan, planMax, siteDebt, takeout, hedge, need, have, short, worth, profit, opening, tiers, quote, quotes, purse, street, verdictNote, bar, why: PRICING };
}
/** What the Break ground button says while it is off. Why a scheme cannot be built stands in full beside the button. */
export const offLabel = (d: DeskScheme, money: (v: number) => string) =>
  !d.plan && d.bar ? "Cannot build yet" : /^Short /.test(d.why ?? "") ? `Short ${money(d.short)}` : d.why;

/**
 * THE BEST STARTING POINTS ON THIS LOT: every legal use at a spread of sizes, closed in on the best floor
 * (each at the footprint the size dial would give it) and every product the
 * lot carries, through the same deskScheme, ranked by the hurdle ratio.
 */
export function bestStarts(game: GameState, parcels: ParcelTable, bbl: string, n = 3) {
  const rec = resolveRec(parcels, game, bbl) ?? parcels[bbl];
  if (!rec) return [];
  const out: { use: DevUse; floors: number; product?: ProductKey; hurdle: number; profit: number }[] = [];
  for (const u of legalUses(rec, game.econ)) {
    const top = topFloors(rec, u);
    const seen = new Map<number, number>();
    const look = (f: number) => {
      if (f < 1 || f > top || seen.has(f)) return;
      const d = deskScheme(game, parcels, bbl, { use: u, floors: f, cov: coverFor(rec, u, f), product: undefined, spec: 0.5, ltcWant: 1 }, false);
      seen.set(f, d.plan ? d.plan.hurdleRatio : -Infinity);
      if (d.plan) out.push({ use: u, floors: f, hurdle: d.plan.hurdleRatio, profit: d.profit });
    };
    [1, 3, 5, 7, 8, 12, 20, 32, 50, top].forEach(look);
    // then either side of the best one, closer each time, down to the floor
    for (let step = 8; step >= 1; step = Math.floor(step / 2)) {
      const best = [...seen].reduce((a, b) => (b[1] > a[1] ? b : a), [1, -Infinity])[0];
      look(best - step); look(best + step);
    }
    for (const p of productsHere(u, rec.lotArea)) {
      const d = deskScheme(game, parcels, bbl, { use: u, product: p.key, spec: 0.5, ltcWant: 1 }, false);
      if (d.plan) out.push({ use: u, floors: 1, product: p.key, hurdle: d.plan.hurdleRatio, profit: d.profit });
    }
  }
  return out.sort((a, b) => b.hurdle - a.hurdle).slice(0, n);
}

export const productName = (k?: string) => productOf(k)?.short;
