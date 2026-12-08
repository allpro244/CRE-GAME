// IndexedDB saves: named snapshots plus one debounced `auto` crash-protection
// slot. A save is just GameState — parcels/adjacency are deterministic city data.
import { migrateFirmMinds, legacySource } from "./mindMigrate";
import type { Credit, GameState, PlanRow } from "./types";
import { moveFundCash, START_YEAR } from "./types";
import { ensureLeasingPlan, starterPlan } from "./leasing";
import { describeSetup } from "./setup";
import { shortIndexOf, ensureStreams } from "./market";
import { ensureHolderLives } from "./holderLife";
import { migrateNegs } from "./acquire";
import { packHouseholdsForSave, unpackHouseholds } from "./households";
import { refreshHorizon } from "./firmMind";
import { packEconomyForSave, regrowEconomy } from "./economy";

const DB = "broadway-and-wall";
const STORE = "saves";
/**
 * THE SAVES LIST WITHOUT OPENING THE SAVES. Each save's month, cash and world
 * sit in a small record of their own, written in the same transaction as the
 * campaign. The list used to walk a cursor over every save and read each
 * whole campaign back to show its month: measured in headless Chrome on a
 * year-1 Great City (12 MB a save; tools/save-write-probe.mjs), one write
 * held the page ~150 ms and listing seven saves (the autosave, five yearly
 * rewind points, one named save) held it 2.2 s — and a named save, the
 * yearly rewind point and the Saves page all listed after writing. That is
 * the multi-second "saveTo" of the 2026-12-07 playtest. A save from before
 * this store is read whole once, and its record written then.
 */
const META = "meta";
const DB_VERSION = 2;

export interface SaveMeta { slot: string; month: number; cash: number; savedAt: number; /** The world it was dealt — setup.ts describeSetup. */ setup?: string; sandbox?: boolean }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * One transaction over the named stores. It settles when the transaction
 * COMMITS, not when a request succeeds — and a full disk (QuotaExceededError)
 * arrives as an ABORT of the transaction, which no request handler sees.
 * Listening only to the request left a quota failure as a promise that never
 * settled: the autosave waited on it forever and every later write queued
 * behind it (playtest 2026-12-07: the campaign reopened 26 months back).
 */
async function txn<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    let t: IDBTransaction;
    try { t = db.transaction(stores, mode); } catch (e) { db.close(); reject(e); return; }
    let result: T;
    let req: IDBRequest<T> | void;
    try { req = fn(t); } catch (e) { try { t.abort(); } catch { /* already done */ } db.close(); reject(e); return; }
    if (req) { const r = req; r.onsuccess = () => { result = r.result; }; }
    t.oncomplete = () => { db.close(); resolve(result); };
    t.onabort = () => { db.close(); reject(t.error ?? (req ? req.error : null) ?? new Error("the save was not written")); };
    t.onerror = () => { /* followed by onabort, which settles */ };
  });
}
const tx = <T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) => txn<T>([STORE], mode, (t) => fn(t.objectStore(STORE)));

const metaOf = (slot: string, state: GameState, savedAt: number): SaveMeta => ({
  slot, month: state.month, cash: state.cash, savedAt,
  setup: describeSetup(state.setup) || undefined, sandbox: !!state.setup?.sandbox,
});

/** A campaign and its list record, in one transaction. `state` is already packed. */
function putSave(t: IDBTransaction, slot: string, state: GameState, savedAt: number): void {
  t.objectStore(STORE).put({ state, savedAt }, slot);
  t.objectStore(META).put(metaOf(slot, state, savedAt), slot);
}

/** What one write cost: `syncMs` held the page (pack + the structured clone `put` takes), `totalMs` until it was on disk. */
export interface SaveCost { syncMs: number; totalMs: number; }

export async function saveGame(slot: string, state: GameState): Promise<SaveCost> {
  const t0 = Date.now();
  let syncMs = 0;
  await txn([STORE, META], "readwrite", (t) => {
    const t1 = Date.now();
    putSave(t, slot, packSaveState(state), Date.now());
    syncMs = Date.now() - t1;
  });
  return { syncMs, totalMs: Date.now() - t0 };
}

/**
 * THE STATE AS A SAVE STORES IT — the one function a named save, the autosave
 * and an exported file all pack through, and the one `test/save-resume.mjs`
 * proves round-trips. `migrateSaveState` is its inverse.
 */
export function packSaveState(state: GameState): GameState {
  const p = packHouseholdsForSave(state);
  // the firm columns, only the rows in use (economy.ts packEconomyForSave)
  return p.economy ? { ...p, economy: packEconomyForSave(p.economy) } : p;
}

/**
 * A save written before extended paper had a field of its own. The date used to
 * be filed inside `heldSince` under an `ext|` prefix; it lives in `extendedTo`
 * now (see the note on `Rival`). Move what is still about a building the firm
 * owns, drop the rest — those were the leak, and a save is exactly where they
 * accumulated.
 */
function migrateExtendedPaper(state: GameState) {
  const EXT = "ext|";
  for (const r of state.rivals ?? []) {
    if (!r.heldSince) continue;
    const own = new Set(r.bbls ?? []);
    for (const k of Object.keys(r.heldSince)) {
      if (!k.startsWith(EXT)) continue;
      const bbl = k.slice(EXT.length);
      if (own.has(bbl)) (r.extendedTo ??= {})[bbl] = r.heldSince[k];
      delete r.heldSince[k];
    }
  }
}

/**
 * FIRMS ONLY (owner decision — ECONOMY.md "Firms only"). There are no people
 * in this game: no principal, no staff, no competitor principals, no hiring
 * pool. Saves from before carry all of it — and, from before that, the old
 * life fields (ages, estate bills, career cards; "No age, no mortality").
 * Every one is stripped on load and nothing reads them. The monthly stamps the
 * staff desk left on holdings (management multipliers) go too, so an old
 * campaign runs at the same neutral, professionally-managed standard as a new
 * one. SAVE_VERSION does NOT move for this: it is a pure field strip that runs
 * on every load, the same as the other shape migrations here.
 */
function migrateFirmsOnly(state: GameState) {
  const legacy = state as GameState & Record<string, unknown>;
  for (const k of [
    "startAge", "estateDue", "careers",
    "principal", "rivalPrincipals", "nextPersonId", "peopleRng",
    "staff", "pendingHires", "hirePool", "nextStaffId", "staffRng", "hireReputation",
    "ownerStyle", "benchStyle", "teamLeasing",
    "leasingOddsMult", "pmRenewalMult", "leasingRentMult", "pmDeskSlip",
    // the trait bands the old firm card showed (competitorReads.ts, removed in
    // competitor rebuild step 10.04: the card reads the firm's mind instead)
    "reads",
  ]) delete legacy[k];
  for (const h of Object.values(state.holdings ?? {})) {
    const o = h as unknown as Record<string, unknown>;
    delete o.pmOpexMult; delete o.pmRenewalMult; delete o.leasingRentMult;
  }
  // A founder bid queued by one of YOUR people walking out has nobody behind
  // it any more. Competitor spinouts are firm events and stay.
  if (state.founderBids) {
    state.founderBids = state.founderBids.filter((b) => b.fromFirmId !== "you");
    for (const b of state.founderBids) {
      const o = b as unknown as Record<string, unknown>;
      delete o.attrs; delete o.obs; delete o.band0; delete o.career;
      delete o.bornM; delete o.diesM; delete o.diedM;
    }
  }
  for (const r of state.rivals ?? []) {
    if (r.spawnedFrom) delete (r.spawnedFrom as unknown as Record<string, unknown>).personName;
  }
}

/**
 * THE OLD FIRM'S FIELDS GO (competitor rebuild step 10.26, design §3 phase
 * 2). Runs on every load AFTER migrateFirmMinds has read the old cast. A
 * firm's kind of money is written down first (its mind's, else what its
 * profile or style read as: mindMigrate.ts legacySource, the frozen reading),
 * then the trait sheet, rules, quirks, profile, thesis, feud, style, the
 * backer clock and the old counters are deleted (the player's trait reads
 * went in migrateFirmsOnly, step 10.04). Its old `lessons` become career lines. A take-private
 * record closed before step 10.12a keeps its seller's kind of money in
 * `capital`. Pure and idempotent; SAVE_VERSION does not move (a field strip,
 * like migrateFirmsOnly).
 */
export function stripOldFirmFields(state: GameState) {
  const OLD = ["sheet", "rules", "quirks", "profile", "thesis", "feud", "style", "backerUsedM", "yrDistressBuys", "callAcc"];
  for (const r of state.rivals ?? []) {
    const o = r as unknown as Record<string, unknown>;
    if (!r.capital) r.capital = r.mind?.capital ?? legacySource(o);
    const lessons = o.lessons as { y: number; text: string }[] | undefined;
    if (Array.isArray(lessons) && lessons.length) {
      // a lesson carried its year; a career line its month (January of that year) [D]
      for (const l of lessons) (r.career ??= []).push({ m: Math.max(0, 12 * (l.y - START_YEAR)), text: l.text });
    }
    delete o.lessons;
    for (const k of OLD) delete o[k];
  }
  for (const d of state.takePrivate?.done ?? []) {
    const o = d as unknown as Record<string, unknown>;
    if (!d.capital && typeof o.style === "string") d.capital = legacySource({ style: o.style, name: d.name });
    delete o.style;
  }
}

export const SAVE_VERSION = 40 as const;

/**
 * THE VERSION AT WHICH THE GENERATED ISLAND'S GROUND MOVED.
 *
 * A save is `(island, seed, size, build-out)` and the town is REBUILT from it,
 * so anything that changes what a seed produces changes the ground under a
 * campaign's deeds. v39 is the plat overhaul, and it moves nearly every lot
 * line in the town:
 *
 *   · A wedge where two surveys or a boulevard met used to be shredded into
 *     slivers. A stakeable one is now ONE flatiron lot that always builds;
 *     an unstakeable one is a paved gore, the way a traffic island is paved.
 *   · The splitter refuses cuts that would leave a lot under eight metres
 *     wide, and folds sub-minimum scraps into the neighbour they share their
 *     longest line with.
 *   · An edge fronting a boulevard reservation pays that clearance once,
 *     not a second street width on top of it — about thirty lots an island
 *     that were being erased by a double charge.
 *   · Creeks bend. The path-tracer preferred the wiggle it had already
 *     drawn, and the ribbon painter could not draw a curve at all without
 *     self-intersecting on the inner bank; both are fixed, so a brook is a
 *     brook and stops slicing the trading floor in half.
 *   · Boulevard reservations are two carriageways around planted ground
 *     rather than one field of asphalt, and a radial circus is turfed.
 *
 * v38 recut the creek centreline and the park programme. A save stamped 38
 * still stands on that plat: opening it here would put every surviving BBL
 * on different ground.
 */
const ISLAND_GROUND_MOVED_AT = 39;
const PROCEDURAL_ISLAND = "somewhere";   // citygen's PROCEDURAL, not imported: engine does not depend on citygen
const LEGACY_DRAWN_ISLANDS = new Set(["newalden", "kestrel"]);

/**
 * THE GROUND MOVES PER ISLAND, NOT ONCE FOR THE WHOLE GAME.
 *
 * The gate above was written when there was one island, so it asks
 * `cityIsland === PROCEDURAL_ISLAND` — and that made it unreachable for any
 * second city. A save stamped `manhattan` at any stale version took the
 * "ground did not move" branch, was bumped silently to current, and passed.
 * The first time a Manhattan coast vertex or block pitch changed, that is
 * exactly the corruption `5660e0e` measured on the generated island: about 30%
 * of deeds vanish outright, about 70% survive by BBL, and of those 99% are on
 * DIFFERENT GROUND — same lot number, different parcel, different size,
 * somewhere else entirely — and the campaign opens without a word.
 *
 * So each island carries its own watermark: the SAVE_VERSION at which that
 * island's plat last moved. A save is refused when it predates its own island's
 * watermark, and an island absent from the table has never moved its ground.
 * Add a row the moment you change a coastline, a pitch, a bearing or a
 * partition — the whole point is that this is edited in the same commit as the
 * geometry, not afterwards when somebody notices.
 */
const GROUND_MOVED_AT: Record<string, number> = {
  [PROCEDURAL_ISLAND]: ISLAND_GROUND_MOVED_AT,
  // MANHATTAN ARRIVES AT 39 and its ground has not moved since, because 39 is
  // the version it was born at — no Manhattan save can predate its own island.
  // SAVE_VERSION does NOT move for it: a new city is additive, the generated
  // island's plat is untouched (proved by hashing the parcel table), and the one
  // new field on the save is optional. Bumping would refuse every live campaign
  // to add a city none of them is on.
  //
  // WHEN MANHATTAN'S PLAT DOES MOVE — a nudged coast vertex, a changed pitch or
  // bearing, a re-cut partition — bump SAVE_VERSION and set this to the new
  // number IN THE SAME COMMIT. That is the whole contract, and the reason this
  // table exists instead of one global constant.
  //
  // v40: IT MOVED. Manhattan's plat is now the city's real cadastre (every
  // block and lot from MapPLUTO, BBLs and addresses included) instead of
  // lattices over a traced coast — see manhattan.mjs. No deed in a v39
  // Manhattan campaign exists on the new ground. The generated island's plat
  // is untouched, so its watermark stays at 39 and its saves still open.
  manhattan: 40,
};

/**
 * The islands this build can actually construct. Kept here rather than imported
 * from citygen for the same reason PROCEDURAL_ISLAND is: the engine does not
 * depend on the generator.
 */
// "region": the region map (citygen/region), born at the save version current when it arrived — no region
// save can predate its own ground, so it needs no GROUND_MOVED_AT row until its plat moves.
const KNOWN_ISLANDS = new Set([PROCEDURAL_ISLAND, "manhattan", "region"]);

/**
 * Phase 5 of the leasing overhaul. Old saves stored four mandate dials on
 * GameState (`agentFloor`, `agentPassBelow`, `agentMinCredit`,
 * `agentMaxTiMonths`, `agentMaxSigningMonths`). Those fields are gone.
 * If a desk is live and no plan is posted, seed a starter sheet from the
 * leftover numbers (quote = the old sign line; package from the TI-months
 * cap), then drop the fields so they cannot come back.
 */
/**
 * THE SEVEN-SLIDER SHEET BECOMES TWO DIALS. Rows written before the sheet was
 * rewritten (PLAYTHROUGH_2026-10-06.md) carried quotePct / floorPct / holdM /
 * stepPct / minNePct / maxTiPsf / maxFreeM / term band / minCredit. The least
 * the old row would sign — minNePct, else floorPct — is the target; its hold
 * is the patience; a credit floor survives as the guardrail. The package caps
 * and the term band are dropped on purpose: they were filters, and the desk
 * now restructures rather than refuses.
 */
function migratePlanRows(state: GameState): void {
  const plan = state.leasingPlan as (LeasingPlanAny | undefined);
  if (!plan?.sheet) return;
  const fix = (r: Record<string, unknown> | undefined): PlanRow | undefined => {
    if (!r) return undefined;
    if (typeof r.targetNePct === "number") return r as unknown as PlanRow;
    const num = (k: string) => (typeof r[k] === "number" && Number.isFinite(r[k] as number) ? r[k] as number : undefined);
    const row: PlanRow = {
      targetNePct: num("minNePct") ?? num("floorPct") ?? num("quotePct") ?? STARTER_ROW_FALLBACK.targetNePct,
      patienceM: Math.max(0, num("holdM") ?? STARTER_ROW_FALLBACK.patienceM),
    };
    const mc = num("minCredit");
    if (mc === 1 || mc === 2) row.minCredit = mc as Credit;
    if (r.bandAdj) row.bandAdj = r.bandAdj as PlanRow["bandAdj"];
    if (r.holdBlocks) row.holdBlocks = r.holdBlocks as PlanRow["holdBlocks"];
    return row;
  };
  for (const k of Object.keys(plan.sheet)) {
    if (k === "byBbl") continue;
    plan.sheet[k] = fix(plan.sheet[k] as Record<string, unknown>);
  }
  if (plan.sheet.byBbl) {
    for (const b of Object.keys(plan.sheet.byBbl)) plan.sheet.byBbl[b] = fix(plan.sheet.byBbl[b] as Record<string, unknown>)!;
  }
}
type LeasingPlanAny = { sheet: Record<string, unknown> & { byBbl?: Record<string, unknown> } };
const STARTER_ROW_FALLBACK = { targetNePct: 0.92, patienceM: 12 };

/**
 * FLOATING PAPER MOVES TO THE SHORT INDEX (Oct 2026). A loan written before
 * the short index existed reset on the loan index. The contract is what it
 * was: re-base its spread and its cap strike by today's gap between the two
 * indexes, so the coupon the borrower pays this month does not move on load.
 */
function migrateFloatingBench(state: GameState): void {
  const e = state.econ;
  if (!e) return;
  const gap = e.indexRate - shortIndexOf(e);
  for (const h of Object.values(state.holdings ?? {})) {
    const l = h.loan;
    if (!l || !(l.floating ?? l.product === "float") || l.bench !== undefined) continue;
    l.spread = +((l.spread ?? 0) + gap).toFixed(2);
    if (l.cap) l.cap = { ...l.cap, strike: +(l.cap.strike - gap).toFixed(2) };
    l.bench = "short";
  }
  if (e.shortIndex === undefined) e.shortIndex = shortIndexOf(e);
}

function migrateLegacyMandateDials(state: GameState): void {
  const raw = state as GameState & {
    agentFloor?: number;
    agentPassBelow?: number;
    agentMinCredit?: Credit;
    agentMaxTiMonths?: number;
    agentMaxSigningMonths?: number;
  };
  if ((state.agent || state.renewalMgmt) && !state.leasingPlan) {
    const floor = raw.agentFloor === undefined || !Number.isFinite(raw.agentFloor)
      ? 0.90
      : Math.min(1.00, Math.max(0.70, raw.agentFloor));
    const tiMonths = raw.agentMaxTiMonths === undefined || !Number.isFinite(raw.agentMaxTiMonths)
      ? 9
      : Math.min(18, Math.max(0, raw.agentMaxTiMonths));
    const credit: Credit = raw.agentMinCredit === 1 || raw.agentMinCredit === 2 ? raw.agentMinCredit : 0;
    // The old dial's floor was the promise "never sign under this". It is the
    // target now; the old desk stepped down from the first dark month, which
    // is patience zero.
    const row: PlanRow = { targetNePct: floor, patienceM: 0, ...(credit ? { minCredit: credit } : {}) };
    void tiMonths;
    state.leasingPlan = starterPlan(row);
  }
  delete raw.agentFloor;
  delete raw.agentPassBelow;
  delete raw.agentMinCredit;
  delete raw.agentMaxTiMonths;
  delete raw.agentMaxSigningMonths;
}

/**
 * The LLM decision layer for rival firms (Jev) was removed. Its state — the
 * per-firm charter, the period answers, the firm books and the match history —
 * is dropped; those firms carry on as the scripted firms they always fell back to.
 */
/**
 * A LISTING IN FLIGHT KEEPS THE FLOOR IT WAS LISTED ON (step 5 P1). Every
 * listing now stamps its seller's reserve when it is written, and the tape's
 * fallback (92% of the ask, 88% on a lender's sale) is gone from
 * propmarket.ts listingReserve. A save from before carries listings that
 * stamped none; each is stamped once with the floor it was priced on that
 * day, so a seller already on the tape is not turned into one that takes any
 * bid by the upgrade [K: the old rule, applied only to old tickets].
 */
function migrateListingReserves(state: GameState): void {
  for (const li of state.listings ?? []) {
    if (li.reserve !== undefined) continue;
    const lenderSale = !!li.distress && (li.reason === "receiver" || !!li.receiverFor || !!li.loanBasis);
    li.reserve = Math.round(li.ask * (lenderSale ? 0.88 : 0.92));
  }
}

function migrateDropJev(state: GameState): void {
  const raw = state as GameState & { jev?: unknown; jevBooks?: unknown; jevHistory?: unknown };
  delete raw.jev;
  delete raw.jevBooks;
  delete raw.jevHistory;
  for (const r of state.rivals ?? []) delete (r as typeof r & { jev?: unknown }).jev;
}

/**
 * There is no vacancy norm (2026-11-08): the learned "natural" availability
 * (`econ.natVac`), the rent equation's pressure memory (`rentPress`) and the
 * retired clock against it (`vacOverM`) are dropped from old saves.
 */
function migrateDropVacancyNorm(state: GameState): void {
  const e = state.econ as (GameState["econ"] & { natVac?: unknown; rentPress?: unknown; vacOverM?: unknown }) | undefined;
  if (!e) return;
  delete e.natVac;
  delete e.rentPress;
  delete e.vacOverM;
}

/**
 * A VEHICLE OVERDRAWN ON AN OLD SAVE (F19, 2026-11-27). Before `vehiclePay`
 * a fund handed back deposits it did not hold and its cash went below zero.
 * The sponsor is what stood behind that hole, so it becomes what it would
 * have been: a GP advance, paid into the purse from the sponsor's account —
 * a move inside the firm, nothing on the books. Interest runs from here.
 */
function migrateVehicleOverdraft(state: GameState): void {
  const f = state.fund;
  if (!f || f.settled || !(f.cash < 0)) return;
  const x = -f.cash;
  state.cash -= x;
  // A fund saved before its own ledger (`flows`) stays without one: starting
  // a ledger here would hold only this advance, against a balance it never saw.
  if (f.flows) moveFundCash(f, x, "advance");
  else f.cash += x;
  f.gpAdvance = (f.gpAdvance ?? 0) + x;
}

/**
 * A FUND WHOSE DEPLOYMENT THE SAVE CANNOT MEASURE (fund.ts deployUnmeasured).
 * Before `deedInvested` a job's construction draws after its day-one cheque
 * were not counted anywhere the LPs' review reads, and before `flows` nothing
 * was. A live fund from such a save that had put money out (a purchase or a
 * build cheque on its ledger, or no ledger at all) is marked, and the review
 * leaves it alone; one that had deployed nothing reads zero, correctly, and is
 * still reviewed. Every fund raised since starts `deedInvested` at zero, so an
 * unset field means an old save.
 */
function migrateFundDeployment(state: GameState): void {
  const f = state.fund;
  if (!f || f.settled || f.deedInvested !== undefined || f.deployUnmeasured) return;
  const fl = f.flows;
  // A deed the vehicle holds is deployment too, even one whose consideration
  // settled through the sponsor's account and so never reached flows.purchase.
  const holdsDeed = Object.values(state.holdings ?? {}).some((h) => h.fundOwned || h.fundShare);
  if (!fl || holdsDeed || (fl.purchase ?? 0) < 0 || (fl.build ?? 0) < 0) f.deployUnmeasured = true;
  // Measurable: it had deployed nothing, so the draws it missed are zero.
  // Stamp it, so a later load knows this is no longer an old save's fund.
  else f.deedInvested = 0;
}

/**
 * THE FUND SWITCH BECAME A SPLIT (coinvest, 2026-12). A save written with the
 * old all-or-nothing `fundPay` loads with the slider where the switch was:
 * on is a 100% fund share, off is 0%.
 */
function migrateFundPay(state: GameState): void {
  if (state.fundPay === undefined) return;
  if (state.fundSplit === undefined) state.fundSplit = state.fundPay ? 1 : 0;
  delete state.fundPay;
}

/** Did this save predate the plat its own island now stands on? */
function groundMovedUnder(state: { v?: unknown; cityIsland?: string }): boolean {
  const mark = GROUND_MOVED_AT[state.cityIsland ?? PROCEDURAL_ISLAND];
  return mark !== undefined && typeof state.v === "number" && state.v < mark;
}

/** Pure save-shape migrations, also exported for a fast round-trip harness. */
export function migrateSaveState(state: GameState): GameState {
  // the household register travels as base64 columns (households.ts)
  if (state.households) unpackHouseholds(state.households);
  // the firm columns travel at their rows in use; back to the ledger's capacity
  if (state.economy?.f && state.economy.L) regrowEconomy(state.economy);
  migrateExtendedPaper(state);
  if (state.varianceApp) {
    state.varianceApps = {
      ...(state.varianceApps ?? {}),
      [state.varianceApp.bbl]: state.varianceApp,
    };
    delete state.varianceApp;
  }
  migrateFirmsOnly(state);
  // Minds founded before step 10 (v1), and firms saved with none, are checked
  // once against the hard facts of their own record and re-papered only where
  // a fact contradicts their money (mindMigrate.ts). Pure, no RNG, idempotent.
  migrateFirmMinds(state);
  stripOldFirmFields(state);
  // A random stream this save predates (the firms' "roster", "starts",
  // "calls" and "reach", step 6 PR 6.03) is seeded from the campaign seed the
  // way a new game seeds it — never from another stream's state, so econ and
  // the owners' stream walk on exactly as they were saved. A pure shape fill;
  // SAVE_VERSION does not move for it.
  ensureStreams(state);
  // A closed-end firm's clock is its current fund's term (firmMind.ts
  // horizonOf, step 6.05): a mind saved with the old horizon (the LPs' vote
  // ending the investment period read as the fund's end) reads right from
  // the first look, not from the first month played.
  for (const r of state.rivals ?? []) if (r.mind?.horizon.kind === "closed_end") refreshHorizon(state, r);
  // A save from before holders had lives anchors them at this load (holderLife.ts); a second load is a no-op.
  ensureHolderLives(state);
  // a firm's talk with an owner has no deadline (T = Infinity), which JSON writes as null (step 5 PR12a)
  migrateNegs(state);
  // Floorplate inventory (LEASING_OVERHAUL Phase 1): Tenant.floorLo/floorHi
  // and Holding.blocks are optional. Old saves stamp lazily on first
  // blocksOf / assignTenantFloors — largest tenant, lowest floor, stable by
  // index, no RNG. Do not bump SAVE_VERSION for this.
  // Phase 5: leftover mandate dials seed a starter sheet once, then drop.
  migrateLegacyMandateDials(state);
  migratePlanRows(state);
  migrateFloatingBench(state);
  // the sales tape (comps.ts salesYear) starts the month a save from before it loads
  if (!state.salesTape && state.salesTapeFrom === undefined && state.month > 0) state.salesTapeFrom = state.month;
  migrateDropJev(state);
  migrateListingReserves(state);
  migrateDropVacancyNorm(state);
  migrateFundPay(state);
  migrateFundDeployment(state);   // before the overdraft move, which reads `flows` as the save left it
  migrateVehicleOverdraft(state);
  if ((state.agent || state.renewalMgmt) && !state.leasingPlan) {
    ensureLeasingPlan(state);
  }
  // Older campaigns bump forward once shape migrations have run — EXCEPT
  // across a break the migration cannot repair. This is the "future hard
  // break" the note above anticipated: no rearrangement of the save's fields
  // can put a deed back on ground the generator no longer cuts, so the save is
  // left at its own version and the gate below refuses it. Refusing a campaign
  // is bad; opening one whose every deed points somewhere else is worse, and
  // it is worse quietly.
  //
  // The bump is CONDITIONAL and must stay conditional — an unconditional
  // `state.v = SAVE_VERSION` after this block would make the gate below
  // unreachable and quietly restore the corruption.
  if (typeof state.v === "number" && state.v < SAVE_VERSION) {
    if (!groundMovedUnder(state)) state.v = SAVE_VERSION;
  } else {
    state.v = SAVE_VERSION;
  }
  return state;
}

/**
 * PURE CONTINUE PREP — migrate, version-gate, require a rebuildable town.
 * The store and the harness both call this so IndexedDB is not the only path
 * that proves a campaign can be resumed.
 */
export function prepareSaveForResume(state: GameState):
  { ok: true; state: GameState } | { ok: false; reason: string } {
  const migrated = migrateSaveState(structuredClone(state));
  if (migrated.cityIsland && LEGACY_DRAWN_ISLANDS.has(migrated.cityIsland)) {
    return {
      ok: false,
      reason: "this campaign was on a hand-drawn island that is no longer in the game — start a new run on a generated town",
    };
  }
  // THE REGION MAP IS NOT PLAYABLE (owner, 2026-11-27: "You should never be
  // able to play on the region map"). Its saves do not open.
  if (migrated.cityIsland === "region") {
    return { ok: false, reason: "this campaign was on the region map, which is no longer playable — start a new run on the island" };
  }
  if (migrated.v !== SAVE_VERSION) {
    // Say WHICH kind of stale it is. "Older build" sends somebody looking for
    // a bug in the save format; the truth is that the island itself is cut
    // differently now and the deeds no longer describe real ground.
    return {
      ok: false,
      reason: groundMovedUnder(migrated)
        ? "this campaign's island was drawn by an older map generator, and its deeds no longer match the ground"
        : "unsupported save version",
    };
  }
  if (migrated.citySeed === undefined) {
    return { ok: false, reason: "save has no city seed" };
  }
  // AN ISLAND THIS BUILD DOES NOT HAVE is a refusal, not a crash. Without this
  // rung a save naming a city added after the build sailed through every check
  // and then threw inside makeCity, which the store surfaces as "The city would
  // not build. This is a bug — please report it." It is not a bug and it is not
  // the player's fault; it is a newer save than the build.
  if (migrated.cityIsland && !KNOWN_ISLANDS.has(migrated.cityIsland)) {
    return {
      ok: false,
      reason: `this campaign is on ${migrated.cityIsland}, which this build does not have — it was saved by a newer version`,
    };
  }
  return { ok: true, state: migrated };
}

export async function loadGame(slot: string): Promise<GameState | null> {
  try {
    const rec = await tx<{ state: GameState } | undefined>("readonly", (s) => s.get(slot) as IDBRequest<{ state: GameState } | undefined>);
    if (!rec?.state) return null;
    return migrateSaveState(rec.state);
  } catch {
    return null;
  }
}

export async function listSaves(): Promise<SaveMeta[]> {
  try {
    let keys: IDBValidKey[] = [];
    let metas: SaveMeta[] = [];
    await txn([STORE, META], "readonly", (t) => {
      const a = t.objectStore(STORE).getAllKeys();
      a.onsuccess = () => { keys = a.result; };
      const b = t.objectStore(META).getAll();
      b.onsuccess = () => { metas = b.result as SaveMeta[]; };
    });
    const bySlot = new Map(metas.map((m) => [m.slot, m]));
    const out: SaveMeta[] = [];
    for (const k of keys) {
      const slot = String(k);
      let m = bySlot.get(slot);
      if (!m) {
        // a save from before the list records: read it whole this once, and write its record
        const rec = await tx<{ state: GameState; savedAt: number } | undefined>("readonly", (s) => s.get(k) as IDBRequest<{ state: GameState; savedAt: number } | undefined>);
        if (!rec?.state) continue;
        m = metaOf(slot, rec.state, rec.savedAt);
        const meta = m;
        await txn([META], "readwrite", (t) => { t.objectStore(META).put(meta, slot); }).catch(() => {});
      }
      out.push(m);
    }
    return out;
  } catch {
    return [];
  }
}

export async function deleteSave(slot: string): Promise<void> {
  await txn([STORE, META], "readwrite", (t) => { t.objectStore(STORE).delete(slot); t.objectStore(META).delete(slot); });
}

/** Drop the whole save database — used when a new playable build lands so
 *  campaigns from a previous zip cannot resume against changed rules. */
export async function clearAllSaves(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("clearAllSaves failed"));
    // Another tab holding the DB open — treat as best-effort; boot continues.
    req.onblocked = () => resolve();
  });
}

// ---------------------------------------------------------------- a save as a file

/**
 * A SAVE YOU CAN HAND SOMEBODY (owner, 2026-12-02: "how can I export my
 * save"). The campaign as one JSON file: the same state a named save stores
 * (households packed as the save packs them), with any typed column written
 * as base64 so it comes back as the same typed column, not a plain object.
 */
const TA_TYPES: Record<string, { new (b: ArrayBuffer): ArrayBufferView }> = {
  Float64Array, Float32Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array, Uint8ClampedArray,
};
function b64Of(u8: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function exportSaveText(state: GameState): string {
  return JSON.stringify({ kind: "broadway-and-wall-save", v: 1, exportedAt: Date.now(), state: packSaveState(state) }, (_k, val) => {
    if (ArrayBuffer.isView(val) && !(val instanceof DataView)) {
      const v = val as unknown as { constructor: { name: string }; buffer: ArrayBuffer; byteOffset: number; byteLength: number };
      return { __ta: v.constructor.name, b64: b64Of(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    }
    return val;
  });
}
/** Read a file written by exportSaveText into a named save; returns the slot name, or an error. */
export async function importSaveText(text: string, slot: string): Promise<{ slot?: string; err?: string }> {
  let doc: { kind?: string; state?: GameState };
  try {
    doc = JSON.parse(text, (_k, val) => {
      if (val && typeof val === "object" && typeof val.__ta === "string" && typeof val.b64 === "string" && TA_TYPES[val.__ta]) {
        const bin = atob(val.b64); const u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        return new TA_TYPES[val.__ta](u8.buffer);
      }
      return val;
    });
  } catch { return { err: "That file is not a save (it would not read)." }; }
  if (doc?.kind !== "broadway-and-wall-save" || !doc.state) return { err: "That file is not a Broadway & Wall save." };
  await txn([STORE, META], "readwrite", (t) => putSave(t, slot, doc.state!, Date.now()));
  return { slot };
}
