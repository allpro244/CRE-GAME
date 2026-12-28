/**
 * WHAT THE NEW PROPERTY FILE READS, gathered once.
 *
 * Display only. Nothing here is a second opinion: the headline figures are
 * `readMemo` (PropertyOverview.tsx: value, NOI, occupancy, rent against market,
 * WALT), the floors are `stacksOf` and `assignTenantFloors` (plates.ts), the
 * vacancy is `useVacantSf` / `notReadySf` / `unlettableRemainderSf`, the ask is
 * `currentAskPsfYr`, the debt tests are `dscr` and `ltv`. What this file adds
 * is arrangement: which lease sits on which floor, in what order they end.
 *
 * It is built once per change to this deed (the caller memoizes on the held
 * game, heldGame.ts), never per frame: hovering, scrubbing the calendar and
 * switching the lens only re-colour what is already here.
 */
import { balloonOf } from "@/ui/loanCharges";
import type { GameState, Holding, Tenant, BuiltClass, LOI } from "@/shared/engineTypes";
import { monthLabel } from "@/shared/types";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import { useRentableSf, flatsRollPsf, flatsAskPsf, plateOf, remainingAbatement } from "@/iface/gen/value";
import { askPctOfStance, stanceOf } from "@/shared/value";
import { stacksOf, blocksOf } from "@/iface/gen/plates";
import { assignTenantFloors } from "@/ui/panels/plates";
import type { CommercialUse, SpaceBlock } from "@/shared/types/engine/plates";
import { unitStatusByUse, useVacantSf, notReadySf, unlettableRemainderSf, avgUnitSf, blendExtendQuote, flatsRenewalPsf, minLettableSf } from "@/iface/gen/leasing";
import { currentAskPsfYr } from "@/iface/gen/absorption";
import { lookingFor, leaseOutlook } from "@/iface/gen/streetRolls";
import type { LeaseOutlook } from "@/shared/types/engine/streetRolls";
import { uses as usesOf, dominantUse } from "@/iface/gen/mix";
import { dscr, ltv, ltvTested, lenderValue, loanTestAhead } from "@/iface/gen/debt";
import { nextCovenantTestMonth } from "@/shared/debt";
import { consentFor } from "@/iface/gen/vehicles";
import { programCost, programEffect } from "@/iface/gen/dev";
import { PROGRAMS } from "@/shared/dev";
import { marketRentFor, askNetFor } from "@/iface/gen/leasing";
import { taxAppealQuote } from "@/iface/gen/tax";
import { readMemo, type MemoRead } from "@/ui/panels/PropertyOverview";
import { withReadStatus } from "@/iface/runtime";
import { letterRead, loiAskPsf, openingNe } from "@/ui/panels/LoiNegotiate";
import { deedDebtService } from "@/ui/deedMarks";
import { partsPay, usd, sf, cover as coverage } from "@/ui/format";
import { overWorth } from "@/ui/advisor";
import { inTerm, loanTests, ratioOf, worthSaying } from "@/state/moneyAhead";

/** What a click on the building can land on. */
export type Pick =
  | { kind: "tenant"; idx: number }
  | { kind: "vacant"; use: CommercialUse }
  | { kind: "flats" };

export const samePick = (a: Pick | null, b: Pick | null): boolean =>
  !!a && !!b && a.kind === b.kind
  && (a.kind === "tenant" ? a.idx === (b as { idx: number }).idx
    : a.kind === "vacant" ? a.use === (b as { use: string }).use : true);

/** One piece of one floor, as a share of that floor's face. */
export interface Seg {
  kind: "tenant" | "vacant" | "turning" | "dead" | "flats";
  use: BuiltClass;
  /** share of the floor's width, 0..1; a floor's segments sum to 1 */
  w: number;
  sf: number;
  /** index into holding.tenants */
  idx?: number;
  /** flats: how many on this floor, and which of them are empty */
  cells?: boolean[];
  /** flats, when a floor has too many to draw one by one: the share let */
  let?: number;
}
export interface FloorRead { n: number; segs: Seg[] }

export interface TenantRead {
  idx: number; t: Tenant; use: BuiltClass;
  /** the floors it is drawn on (the lease's own record, re-seated where that record no longer fits the stack) */
  floorLo: number | null; floorHi: number | null;
  /** the market for this part of the building, $/sf/yr */
  mkt: number;
  /** contract rent against that market, −0.12 = 12% under */
  vs: number;
  rentYr: number;
  /** share of the commercial roll's contract rent */
  rentShare: number;
  monthsLeft: number;
  free: boolean;
  extend: ReturnType<typeof blendExtendQuote>;
}

export interface VacRead {
  use: CommercialUse;
  rentable: number;
  /** empty feet, all of it */
  vacant: number;
  /** of that: being turned after a move-out, not showable yet */
  turning: number;
  turningUntilM: number | null;
  /** of that: under the smallest suite this building demises */
  dead: number;
  /** what can be shown to a tenant today */
  avail: number;
  /** the posted ask (face); `askNet` the same net of the package the building posts, comparable with `mkt` (effective) */
  ask: number; askNet: number; mkt: number;
  /** months this kind of space has been on the market (Holding.askVac), when the book records it */
  onMarketM: number | null;
  blocks: SpaceBlock[];
  looking: { firms: number; sf: number };
  /** of the firms looking, who could take this space and why the rest do not (streetRolls.ts leaseOutlook) */
  outlook: LeaseOutlook | null;
  lois: LOI[];
}

/**
 * THE LEASING LEVER TELLS THE TRUTH (playtest 2026-12-07): "134 firms looking
 * for retail" over a shop no firm toured in 26 months. How many of the firms
 * looking this space could hold, how many would sign here at the least the
 * book takes, and, when the typical one would not, what stands between them.
 */
export function outlookLine(o: LeaseOutlook, use: string): string {
  const would = o.would >= 0.95 ? `~${Math.round(o.would)}` : o.would >= 0.05 ? "under 1" : "none";
  return `${o.looking} tenant${o.looking === 1 ? "" : "s"} seeking ${use}, ${o.fit} fit, ${would} would sign`;
}
export function outlookWhy(o: LeaseOutlook): string | null {
  if (!(o.fit > 0)) return o.looking > 0 ? "All need more space than this." : null;
  // The most the typical firm would sign at, what that is made of, and what your ask needs. No advice to cut the rent: where
  // the space is worth next to nothing to them no cut cures it, and the dial beside this line shows what a cut brings.
  const most = o.worth - o.bills - o.move;
  if (!(o.res > most)) return null;
  const trips = o.travel > 0.05 && o.worth + o.travel > 0;
  const parts = [o.worth >= 0.05 ? `worth $${o.worth.toFixed(2)}/sf to them` : o.worth > -0.05 ? "their sales leave nothing for rent" : trips ? `staff and customer trips cost them $${o.travel.toFixed(2)}/sf` : "wrong location for their trade",
    ...(o.move > 0.05 ? [`moving costs them $${o.move.toFixed(2)}`] : []), ...(Math.abs(o.bills) > 0.05 ? [`OpEx $${Math.abs(o.bills).toFixed(2)} ${o.bills > 0 ? "above" : "below"} market`] : [])];
  return `The typical tenant would ${most < 0.05 ? "not sign at any rent" : `pay at most $${most.toFixed(2)}/sf`}: ${parts.join(", ")}. Your asking rent needs $${o.res.toFixed(2)}.`;
}

export interface FlatsRead {
  total: number; leased: number; unitSf: number;
  /** $/sf/yr the let flats pay, and where a flat re-lets */
  roll: number; mark: number;
  rentable: number;
  /** the leases, as the households hold them (Holding.flats), a row a month: the flats whose leases end then and their average rent a month; null before the households let the block */
  leases: { flats: number; rentMo: number; endM: number }[] | null;
  /** how the flats are priced: the leasing office's read of the cards, or the owner's mark (Holding.flatsPricing) */
  pricing: "office" | "set";
  /** flats whose leases end in each of the next twelve months (index 0: next month) */
  expiries: number[];
  /** this month at the door: the leads that toured, how many would pay the ask, signed, left; the leasing office's read of the ask ($/sf/yr) and a flat's wait at yours (months) */
  door: { leads: number; yes: number; signed: number; left: number; office: number | null; waitM: number; ask: number } | null;
  /** the posted terms beyond the ask (Holding.flatsFreeW, flatsRenew): the weeks free on a new lease now posted, the owner's own choice (null: none set), the renewal offered, and the rent free weeks let households off this month ($) */
  terms: { freeW: number; own: number | null; renew: "turn" | "ask"; renewPsf: number | null; freedMo: number };
}

export interface DebtRead {
  balance: number; mezz: number;
  /** its share of the portfolio facility (one loan over several buildings), 0 when it is not in one */
  facility: number;
  /** a year of payments on all of it, the facility's share included (deedMarks.ts deedDebtService) */
  dsYr: number;
  dscr: number | null; minDscr: number | null;
  ltv: number | null; maxLtv: number | null; ltvTested: boolean;
  /** The value the LTV is struck on: the lender's own appraisal (`lenderValue`), not the file's Value. */
  lenderV: number | null;
  maturityM: number | null; monthsToMaturity: number | null;
  sweep: boolean;
}

/** A dated fact that belongs on the lease calendar beside the leases. */
export interface Pin { m: number; label: string; detail: string; tone: "debt" | "work" | "tax" | "out" }

/**
 * THE ASK AGAINST THE MARKET (playtest M5). A building's book can sit far
 * from where leases sign: a seller's stale book +37% over market, or months
 * dark marking it down to a fraction. Shown beside every ask, gold beyond
 * ASK_GAP_WARN, red beyond ASK_GAP_BAD — display thresholds for "worth a
 * look" and "this is why nobody signs", not engine numbers.
 */
export const ASK_GAP_WARN = 0.15;
export const ASK_GAP_BAD = 0.40;
/**
 * A LETTER FAR UNDER MARKET, and why (playtest M5): by its net effective against what others sign at, not against your own
 * asking rent. `askLow`: your ask is as far under, and the letter followed it. `limit`: the tenant offers all the space
 * is worth to it (the engine's own resNE), so asking less or more changes nothing. `why`: the sentence for the card.
 */
export function farUnder(game: GameState, parcels: ParcelTable, loi: LOI): { far: boolean; askLow: boolean; limit: boolean; why: string | null } {
  const { value: { r, ask, open }, placeholder } = withReadStatus(() => ({ r: letterRead(game, parcels, loi), ask: loiAskPsf(game, parcels, loi).net, open: openingNe(loi) }));
  // (figures not in yet read $0, which is no rent of anybody's)
  const far = !placeholder && r.market > 0 && r.vsMkt < -ASK_GAP_BAD;
  if (!far) return { far, askLow: false, limit: false, why: null };
  const limit = loi.resNE !== undefined && loi.resNE - open < 0.005;
  const gap = ask / r.market - 1;
  if (gap < -ASK_GAP_BAD) return { far, askLow: true, limit, why: `Your asking rent is ${askGapWord(gap)} too.` };
  return { far, askLow: false, limit, why: limit ? "This is the most the space is worth to their business." : null };
}
export const askGapWord = (gap: number) => `${Math.abs(gap * 100).toFixed(0)}% ${gap >= 0 ? "above" : "below"} market`;
/** The use whose ask sits furthest from market, among the space on offer. */
export function askGap(f: { vac: { use: BuiltClass; avail: number; ask: number; askNet: number; mkt: number }[] }): { use: BuiltClass; gap: number; ask: number; mkt: number } | null {
  let best: { use: BuiltClass; gap: number; ask: number; mkt: number } | null = null;
  for (const v of f.vac) {
    if (v.avail <= 0.5 || v.mkt <= 0 || v.askNet <= 0) continue;
    // like with like: the ask net of its package against the effective market
    const gap = v.askNet / v.mkt - 1;
    if (!best || Math.abs(gap) > Math.abs(best.gap)) best = { use: v.use, gap, ask: v.ask, mkt: v.mkt };
  }
  return best;
}

/** Asking exactly what other landlords ask (the market ask, 0%): their ask sits over the rent leases sign at too. */
export const atMarketAsk = (h: Holding, u: BuiltClass) => askPctOfStance(stanceOf(h, u)) === 0;

/** Whether the loan's DSCR test is running: a new loan is not tested for its first year, or for longer on a construction takeout. */
export const covenantLive = (l: Holding["loan"], month: number): boolean => !!l && month >= (l.holidayUntilM ?? l.originM + 12);
/** The DSCR's own label: trailing twelve months once the deed has them, else the months it has, times what makes a year, else the leases in
 *  place over the twelve months to come, as the closing page has it (credit.rs covenant_noi_yr). */
export function dscrLabel(h: Holding): string {
  const n = h.noi12?.length ?? 0;
  return n >= 12 ? "DSCR, trailing 12 mo" : n > 0 ? `DSCR, ${n} mo annualized` : "DSCR, first 12 mo";
}

/** "4 yr 9 mo", "3 yr", "8 mo". */
export function longFor(months: number): string {
  const m = Math.max(0, Math.round(months)), y = Math.floor(m / 12), r = m % 12;
  return y === 0 ? `${r} mo` : r === 0 ? `${y} yr` : `${y} yr ${r} mo`;
}
/** What extending early does to the rent: a dear one is cut now, one under what a renewal costs (its rent stays as it is) is kept cheap for longer (leasing.rs blend_extend_quote). */
export function extendRead(e: { current: number; newRent: number; giveUp: number }): string {
  if (e.giveUp <= 0) return "";
  return e.newRent >= e.current - 0.005
    ? `${usd(e.giveUp)} less than a renewal would pay over the added term.`
    : `${usd(e.giveUp)} less rent than waiting for expiration.`;
}

/** The cash a signature moves on the day (leasing.d.ts SigningBill.now). */
export const billWords = (b: { now: number; fund: boolean }) => {
  const who = b.fund ? " from the fund" : "";
  return b.now > 0 ? `${usd(b.now)} due at signing${who}` : b.now < 0 ? `${usd(-b.now)} deposit received at signing` : "nothing due at signing";
};

/** One thing worth doing, with the one click that does it. */
export interface Move {
  key: string;
  tone: "urgent" | "watch" | "open";
  verb: string;
  line: string;
  why?: string;
  act:
    | { kind: "workout"; label: string }
    | { kind: "bench"; mode: BenchMode; lever?: LeverKey; label: string }
    | { kind: "pick"; pick: Pick; label: string }
    | { kind: "extend"; idx: number; label: string; cost: number }
    | { kind: "loi"; id: number; label: string }
    | { kind: "appeal"; label: string; fee: number }
    | { kind: "lens"; lens: Lens; label: string };
}

export type Lens = "use" | "expiry" | "rent" | "credit";

/**
 * What the card beside the building is showing: the list of things to do, or
 * the levers behind one of the answers across the top (Bench.tsx): how full it
 * is, its rents against the market, what it earns, the building itself.
 */
export type BenchMode = "todo" | "full" | "rent" | "earn" | "building" | "debt" | "sale" | "build" | "history" | "site";
/** One control on a bench. */
export type LeverKey =
  | "ask" | "letters" | "minsize" | "broker" | "spec" | "floors" | "renew" | "payers" | "empty"
  | "service" | "tax" | "plan" | "works" | "gut"
  | "loan" | "paydown" | "refi" | "cap" | "second"
  | "owners" | "land"
  | "use" | "tier" | "study" | "look" | "partners" | "proforma"
  | "assemble" | "landmark" | "ground" | "hood";

export interface FileRead {
  rec: ParcelRecord; bbl: string; h: Holding; month: number;
  /** the engine has never answered some of what follows (a deed bought a moment ago) */
  unread?: boolean;
  memo: MemoRead | null;
  built: boolean; leasedFee: boolean;
  /** grade up, floor 1 first */
  floors: FloorRead[];
  tenants: TenantRead[];
  vac: VacRead[];
  flats: FlatsRead | null;
  debt: DebtRead;
  pins: Pin[];
  moves: Move[];
  /** contract rent of the commercial roll, $/yr */
  rollRentYr: number;
  /** free rent still owed across the roll */
  abatement: number;
  tours12: number;
  plateSf: number;
}

/** The flats as the households let them: the roll, the leases by when they end, and this month's door. */
function flatsRead(rec: ParcelRecord, game: GameState, h: Holding, total: number, leased: number): FlatsRead {
  const unitSf = avgUnitSf(rec), month = game.month, f = h.flats;
  // one row a month: the flats whose leases end then, at their average rent
  let leases: FlatsRead["leases"] = null;
  if (f?.l) {
    const by = new Map<number, { flats: number; rent: number }>();
    for (const x of f.l) {
      const n = x.sf / Math.max(1, unitSf);
      const c = by.get(x.endM) ?? { flats: 0, rent: 0 };
      c.flats += n; c.rent += n * (x.rent * unitSf) / 12;
      by.set(x.endM, c);
    }
    leases = [...by.entries()]
      .map(([endM, c]) => ({ flats: Math.round(c.flats), rentMo: c.flats > 0 ? c.rent / c.flats : 0, endM }))
      .filter((x) => x.flats > 0)
      .sort((p, q) => p.endM - q.endM);
  }
  const expiries = new Array(12).fill(0) as number[];
  for (const x of leases ?? []) { const k = x.endM - month - 1; if (k >= 0 && k < 12) expiries[k] += x.flats; }
  const live = f !== undefined && f.m >= month - 1;
  return {
    total, leased, unitSf,
    roll: flatsRollPsf(rec, game.econ, h), mark: flatsAskPsf(rec, game.econ, h),
    rentable: useRentableSf(rec, "multifamily"),
    leases, expiries, pricing: h.flatsPricing ?? "set",
    terms: { freeW: f?.fw ?? 0, own: h.flatsFreeW ?? null, renew: h.flatsRenew ?? "turn", renewPsf: flatsRenewalPsf(game, rec, h), freedMo: f && f.frM === month ? f.fr ?? 0 : 0 },
    door: live && f ? {
      leads: f.ld ?? 0, yes: f.yes, signed: Math.round(f.in), left: f.out,
      office: f.px !== undefined && f.mkt ? f.mkt * Math.exp(f.px) : null,
      waitM: f.fm ?? 0, ask: f.ask ?? flatsAskPsf(rec, game.econ, h),
    } : null,
  };
}

/** A stable 0..1 from a string: which flats are drawn empty must not shuffle from month to month. */
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}

/** Above this many flats on a floor the windows stop being countable and the floor reads as a share. */
const MAX_CELLS = 28;

export function readFile(game: GameState, parcels: ParcelTable, rec: ParcelRecord, bbl: string): FileRead | null {
  const h = game.holdings[bbl];
  if (!h) return null;
  const month = game.month;
  const leasedFee = !!h.groundLeased;
  const built = rec.class !== "land" && rec.bldgArea > 0 && !leasedFee;
  const memo = built ? readMemo(game, parcels, rec, bbl) : null;

  // ---- tenants
  const legs = usesOf(rec);
  const useOf = (t: Tenant): BuiltClass => (t.use ?? dominantUse(rec)) as BuiltClass;
  // MARKET, EFFECTIVE (where leases sign, net of the package): marketRentFor (playtest M7).
  const mktFor = (u: BuiltClass) => marketRentFor(game.econ, rec, h, u, "effective");
  const rollRentYr = built ? h.tenants.reduce((a, t) => a + t.sf * t.rentPsf, 0) : 0;
  const tenants: TenantRead[] = !built ? [] : h.tenants.map((t, idx) => {
    const use = useOf(t);
    const mkt = legs.length <= 1 && memo ? memo.marketRent : mktFor(use);
    return {
      idx, t, use, mkt,
      vs: mkt > 0 ? t.rentPsf / mkt - 1 : 0,
      rentYr: t.sf * t.rentPsf,
      rentShare: rollRentYr > 0 ? (t.sf * t.rentPsf) / rollRentYr : 0,
      monthsLeft: t.endM - month,
      free: t.freeUntilM !== undefined && month < t.freeUntilM,
      extend: blendExtendQuote(game, rec, h, idx),
      floorLo: t.floorLo ?? null, floorHi: t.floorHi ?? null,
    };
  });

  // ---- the floors
  const floors: FloorRead[] = [];
  const stacks = built ? stacksOf(rec) : [];
  // the floors on a copy of the roll: a screen read must never stamp the store (plates.ts blocksRead)
  const fl = built ? h.tenants.map((t) => ({ ...t })) : [];
  if (built) assignTenantFloors(rec, fl);
  const units = built ? unitStatusByUse(rec, h, month) : [];
  const mf = units.find((u) => u.use === "multifamily");
  const commFloors = stacks.reduce((a, p) => Math.max(a, p.floorHi), 0);
  const total = Math.max(1, rec.floors || 1);
  const flatFloors = mf ? Math.max(0, total - commFloors) : 0;
  // make-ready and the unlettable sliver, per use, carved out of the empty feet from the lowest empty floor up
  const turnLeft: Partial<Record<BuiltClass, number>> = {};
  const deadLeft: Partial<Record<BuiltClass, number>> = {};
  for (const p of stacks) {
    turnLeft[p.use] = notReadySf(h, month, p.use);
    deadLeft[p.use] = unlettableRemainderSf(rec, h, p.use);
  }
  // which flats are empty: the same ones every month until the count changes
  const flatOrder = mf ? Array.from({ length: mf.total }, (_, i) => i).sort((a, b) => hash01(`${bbl}:${a}`) - hash01(`${bbl}:${b}`)) : [];
  const emptyFlat = new Set(mf ? flatOrder.slice(0, mf.total - mf.leased) : []);
  let flatCursor = 0;
  // WHERE EVERYTHING SITS. The engine's vacant blocks are the physical layer's
  // truth (plates.ts blocksOf: empty space is laid on from the top of the
  // stack), so they are placed first, exactly where it puts them. Each lease
  // then takes the floors recorded on it; feet those floors cannot hold (a
  // record older than the last re-stack) go to the nearest floor with room.
  // A floor's blocks so add up to its plate, and the empty feet drawn are the
  // engine's, floor for floor.
  const blocks = built && stacks.length ? blocksOf(rec, { ...h, tenants: fl }) : [];
  const takes = new Map<number, Map<number, number>>();
  const emptyOn = new Map<string, Map<number, number>>();
  for (const p of stacks) {
    const free = new Map<number, number>();
    for (let n = p.floorLo; n <= p.floorHi; n++) free.set(n, p.plateSf);
    const vf = new Map<number, number>();
    for (const blk of blocks) {
      if (blk.use !== p.use) continue;
      const span = Math.max(1, blk.floorHi - blk.floorLo + 1);
      for (let n = blk.floorLo; n <= blk.floorHi; n++) {
        const bite = Math.min(free.get(n) ?? 0, blk.sf / span);
        if (bite <= 0) continue;
        vf.set(n, (vf.get(n) ?? 0) + bite);
        free.set(n, (free.get(n) ?? 0) - bite);
      }
    }
    emptyOn.set(p.use, vf);
    const at = (x: TenantRead) => Math.min(p.floorHi, Math.max(p.floorLo, (fl[x.idx] ?? x.t).floorLo ?? p.floorLo));
    const mine = tenants.filter((x) => x.use === p.use).sort((a, b) => (at(a) - at(b)) || (b.t.sf - a.t.sf) || (a.idx - b.idx));
    for (const x of mine) {
      const lo = at(x), hi = Math.min(p.floorHi, Math.max(lo, x.t.floorHi ?? lo));
      const mineBy = new Map<number, number>();
      let left = x.t.sf;
      const bite = (n: number) => {
        const got = Math.min(free.get(n) ?? 0, left);
        if (got <= 0.5) return;
        mineBy.set(n, (mineBy.get(n) ?? 0) + got);
        free.set(n, (free.get(n) ?? 0) - got);
        left -= got;
      };
      for (let n = lo; n <= hi && left > 0.5; n++) bite(n);
      for (let d = 1; left > 0.5 && d <= p.floors; d++) {
        if (lo - d >= p.floorLo) bite(lo - d);
        if (left > 0.5 && hi + d <= p.floorHi) bite(hi + d);
      }
      if (left > 0.5) mineBy.set(hi, (mineBy.get(hi) ?? 0) + left);
      takes.set(x.idx, mineBy);
      const on = [...mineBy.keys()];
      if (on.length) { x.floorLo = Math.min(...on); x.floorHi = Math.max(...on); }
    }
  }
  if (built) {
    for (let n = 1; n <= total; n++) {
      const here = stacks.filter((p) => n >= p.floorLo && n <= p.floorHi);
      const segs: Seg[] = [];
      const plateTotal = here.reduce((a, p) => a + p.plateSf, 0);
      for (const p of here) {
        const share = plateTotal > 0 ? p.plateSf / plateTotal : 1;
        const on = tenants
          .filter((x) => x.use === p.use && (takes.get(x.idx)?.get(n) ?? 0) > 0.5)
          .map((x) => ({ x, sf: takes.get(x.idx)!.get(n)! }))
          .sort((a, b) => b.sf - a.sf || a.x.idx - b.x.idx);
        const used = on.reduce((a, o) => a + o.sf, 0);
        const denom = Math.max(p.plateSf, used + (emptyOn.get(p.use)?.get(n) ?? 0), 1);
        for (const o of on) segs.push({ kind: "tenant", use: p.use, w: share * o.sf / denom, sf: o.sf, idx: o.x.idx });
        let free = emptyOn.get(p.use)?.get(n) ?? 0;
        if (free > 0.5) {
          const dead = Math.min(free, deadLeft[p.use] ?? 0);
          if (dead > 0.5) { segs.push({ kind: "dead", use: p.use, w: share * dead / denom, sf: dead }); deadLeft[p.use] = (deadLeft[p.use] ?? 0) - dead; free -= dead; }
          const turn = Math.min(free, turnLeft[p.use] ?? 0);
          if (turn > 0.5) { segs.push({ kind: "turning", use: p.use, w: share * turn / denom, sf: turn }); turnLeft[p.use] = (turnLeft[p.use] ?? 0) - turn; free -= turn; }
          if (free > 0.5) segs.push({ kind: "vacant", use: p.use, w: share * free / denom, sf: free });
        }
      }
      // the flats: the floors over the commercial stack, or beside it where the building has no floor to spare
      const flatsHere = mf && (n > commFloors || (flatFloors === 0 && n === total));
      if (mf && flatsHere) {
        const F = Math.max(1, flatFloors);
        const k = flatFloors === 0 ? 0 : n - commFloors - 1;
        const count = Math.floor(mf.total * (k + 1) / F) - Math.floor(mf.total * k / F);
        const cells = Array.from({ length: count }, (_, i) => !emptyFlat.has(flatCursor + i));
        flatCursor += count;
        const w = here.length ? 0.5 : 1;
        if (here.length) for (const s of segs) s.w *= 0.5;
        const letN = cells.filter(Boolean).length;
        segs.push(count > MAX_CELLS
          ? { kind: "flats", use: "multifamily", w, sf: count * mf.sfPer, let: count ? letN / count : 0 }
          : { kind: "flats", use: "multifamily", w, sf: count * mf.sfPer, cells });
      }
      // a floor nothing claims (a rounding of the stack) still draws, as part of the building
      if (!segs.length) segs.push({ kind: "dead", use: dominantUse(rec) as BuiltClass, w: 1, sf: 0 });
      const sum = segs.reduce((a, s) => a + s.w, 0) || 1;
      for (const s of segs) s.w /= sum;
      floors.push({ n, segs });
    }
  }

  // ---- empty space, by the market it is let in
  const vac: VacRead[] = [];
  const seen = new Set<string>();
  for (const p of stacks) {
    if (seen.has(p.use)) continue;
    seen.add(p.use);
    const vacant = useVacantSf(rec, h, p.use);
    const turning = Math.min(vacant, notReadySf(h, month, p.use));
    const ready = (h.makeReady ?? []).filter((m) => m.readyM > month && m.use === p.use).map((m) => m.readyM);
    const since = h.askVac?.[p.use];
    vac.push({
      use: p.use,
      rentable: useRentableSf(rec, p.use),
      vacant, turning,
      turningUntilM: ready.length ? Math.max(...ready) : null,
      dead: Math.min(vacant, unlettableRemainderSf(rec, h, p.use)),
      avail: useVacantSf(rec, h, p.use, month),
      ask: currentAskPsfYr(rec, game.econ, h, p.use),
      askNet: askNetFor(game.econ, rec, h, p.use),
      mkt: mktFor(p.use),
      onMarketM: since !== undefined && vacant >= minLettableSf(rec, p.use) ? Math.max(0, Math.round(month - since)) : null,
      blocks: blocks.filter((b) => b.use === p.use),
      looking: lookingFor(game, p.use),
      outlook: leaseOutlook(game, parcels, bbl, p.use),
      lois: game.lois.filter((l) => l.bbl === bbl && (l.use ?? dominantUse(rec)) === p.use && l.kind !== "renewal"),
    });
  }

  const flats: FlatsRead | null = mf ? flatsRead(rec, game, h, mf.total, mf.leased) : null;

  // ---- debt
  const loan = h.loan;
  const d = loan ? dscr(rec, game, h) : null;
  const l = loan ? ltv(rec, game, h, parcels) : null;
  const owed = deedDebtService(game, parcels, bbl);
  const debt: DebtRead = {
    balance: loan?.balance ?? 0, mezz: h.mezz?.balance ?? 0,
    facility: owed.debt - (loan?.balance ?? 0) - (h.mezz?.balance ?? 0),
    dsYr: owed.dsMo * 12,
    dscr: d, minDscr: loan && loan.minDSCR > 0 ? loan.minDSCR : null,
    ltv: l, maxLtv: loan ? loan.maxLTV : null, ltvTested: loan ? ltvTested(loan) : false,
    lenderV: loan ? lenderValue(game, rec, h, parcels) : null,
    maturityM: loan ? loan.maturityM : null, monthsToMaturity: loan ? loan.maturityM - month : null,
    sweep: !!loan?.sweep,
  };

  // ---- dated facts for the calendar
  const pins: Pin[] = [];
  if (loan) {
    pins.push({ m: loan.maturityM, label: "Loan matures", detail: `${usd(balloonOf(loan, month))} due`, tone: "debt" });
    if (month < loan.ioUntilM && loan.ioUntilM < loan.maturityM) pins.push({ m: loan.ioUntilM, label: "IO ends", detail: `Amortization from ${monthLabel(loan.ioUntilM + 1)}`, tone: "debt" });
    if (loan.cap && loan.cap.expiresM > month) pins.push({ m: loan.cap.expiresM, label: "Rate cap expires", detail: `Strike ${loan.cap.strike.toFixed(2)}%`, tone: "debt" });
    if (loan.prepayUntilM !== undefined && loan.prepayUntilM > month) pins.push({ m: loan.prepayUntilM, label: "Prepayment penalty ends", detail: "", tone: "debt" });
  }
  if (debt.facility > 0 && game.facility) pins.push({ m: game.facility.maturityM, label: "Facility matures", detail: `${usd(balloonOf(game.facility, month))} due, ${game.facility.bbls.length} buildings`, tone: "debt" });
  if (h.mezz && h.mezz.balance > 0) pins.push({ m: h.mezz.maturityM, label: "Mezzanine matures", detail: `${usd(balloonOf(h.mezz, month))} due`, tone: "debt" });
  if (h.renovatingUntilM !== undefined && h.renovatingUntilM > month) pins.push({ m: h.renovatingUntilM, label: "Renovation complete", detail: "", tone: "work" });
  if (h.program && h.program.untilM > month) pins.push({ m: h.program.untilM, label: "Capital work complete", detail: "", tone: "work" });
  if (h.taxAbate && h.taxAbate.untilM > month) pins.push({ m: h.taxAbate.untilM, label: "Tax abatement ends", detail: `${Math.round(h.taxAbate.pct * 100)}% abatement`, tone: "tax" });
  if (h.taxAppeal) pins.push({ m: h.taxAppeal.decideM, label: "Tax appeal decision", detail: "", tone: "tax" });
  const gl = game.groundLeases?.[bbl];
  if (leasedFee && gl) pins.push({ m: gl.endM, label: "Ground lease ends", detail: gl.tenant, tone: "work" });
  // A DEPARTURE ON NOTICE IS A DATE (playtest I1): a tenant that gave notice
  // or committed elsewhere leaves at its lease end; the calendar marks it.
  for (const t of h.tenants ?? []) {
    if (t.endM <= month || (t.nonRenewM === undefined && !t.leavingFor)) continue;
    pins.push({ m: t.endM, label: `${t.name.split(" ")[0]} vacates`, detail: `${t.name}, ${sf(Math.round(t.sf))}, ${t.leavingFor ?? t.nonRenewWhy ?? "notice given"}`, tone: "out" });
  }
  const dev = game.developments[bbl];
  if (dev) pins.push({ m: dev.deliverM, label: "Completion", detail: "", tone: "work" });
  pins.sort((a, b) => a.m - b.m);

  const base: Omit<FileRead, "moves"> = {
    rec, bbl, h, month, memo, built, leasedFee, floors, tenants, vac, flats, debt, pins,
    rollRentYr, abatement: built ? remainingAbatement(h, month) : 0,
    tours12: (h.tourLog ?? []).filter((m) => m > month - 12).length,
    plateSf: built ? plateOf(rec) : 0,
  };
  return { ...base, moves: movesFor(game, parcels, base) };
}

/** What the next test does to a loan under its DSCR minimum today, by the engine's forecast of it: passes, takes a paydown, or
 *  starts a cash sweep. To do and the Debt section both print it. "" until the engine has answered. */
export function testOutcome(game: GameState, parcels: ParcelTable, { h, rec, bbl }: Omit<FileRead, "moves">): string {
  const r = inTerm(h.loan, loanTestAhead(rec, game, h, parcels));
  if (!r) return "";
  if (!r.fails) return `Forecast to pass the ${monthLabel(nextCovenantTestMonth(game.month, h.loan ?? undefined))} test.`;
  const at = `${monthLabel(r.fails.testM)} ${r.fails.kind} test`;
  if (game.noAutoCure) return `Automatic paydown off: the ${at} fails and a cash sweep starts.`;
  if (!(r.fails.need > 0)) return overWorth(game, parcels, h) ? `Your debt is more than the building is worth, so nothing is paid down at the ${at}. A cash sweep starts.`
    : `No paydown passes the ${at}. A cash sweep starts.`;
  // (the cash that pays for this building: a fund's own is the fund's)
  const t = loanTests(game, parcels).find((x) => x.bbl === bbl);
  return !t ? "" : t.need > t.have ? `${at} needs about ${usd(t.need)}, ${usd(t.have)} available. If short, a cash sweep starts.` : `${at} takes about ${usd(t.need)} cash as paydown.`;
}

/**
 * WHAT TO DO NEXT, most pressing first. Every line is a fact already on this
 * deed (a date, a covenant test, an empty floor, a letter on the desk) with the
 * door to the desk that acts on it. It ranks; it does not forecast.
 */
function movesFor(game: GameState, parcels: ParcelTable, f: Omit<FileRead, "moves">): Move[] {
  const { h, rec, bbl, debt, memo } = f;
  const month = game.month;
  const out: Move[] = [];
  const cover = debt.dscr !== null && debt.minDscr !== null ? `${dscrLabel(h)} ${coverage(debt.dscr)}, min ${debt.minDscr.toFixed(2)}x. ` : "";
  // a sweep names the limit the loan is over: one LTV started read "DSCR 1.99x, min 0.90x", which passes
  const l0 = h.loan, overLtv = !!l0 && ltvTested(l0) && debt.ltv !== null && debt.ltv > l0.maxLTV;
  const swept = !overLtv ? cover : `${debt.dscr !== null && debt.minDscr !== null && debt.dscr < debt.minDscr ? cover : ""}LTV ${ratioOf("LTV", debt.ltv!)}, max ${ratioOf("LTV", l0!.maxLTV)}. `;
  const dev = game.developments[bbl];
  const wk = game.workouts?.[bbl];
  if (wk) {
    out.push({ key: "workout", tone: "urgent", verb: "Workout", line: wk.stage === "forbearance"
      ? `Forbearance to ${monthLabel(wk.decideM)}. Repay, refinance or sell by then.`
      : "Loan in default. Pay, request forbearance or give a deed in lieu.", act: { kind: "workout", label: "Open workout" } });
  }
  if (dev) {
    out.push({ key: "dev", tone: "watch", verb: "Under construction", line: `Completion ${monthLabel(dev.deliverM)}, ${usd(Math.max(0, dev.equityBudget - dev.equitySpent))} equity left to fund`, act: { kind: "bench", mode: "build", label: "Open job" } });
  }
  if (debt.sweep) {
    out.push({ key: "sweep", tone: "urgent", verb: "Cash sweep", line: `${swept}Lender applies excess cash to principal.`, act: { kind: "bench", mode: "debt", label: "Open debt" } });
  } else if (debt.dscr !== null && debt.minDscr !== null && debt.dscr < debt.minDscr) {
    // THE STABILISATION HOLIDAY (debt.ts serviceLoan): coverage is not tested
    // for the first 12 months of a note, so a building that has just delivered
    // and is still in free rent reads a negative trailing DSCR without being in
    // breach. It was shown as an urgent breach the month it delivered.
    const holidayUntil = h.loan ? (h.loan.holidayUntilM ?? h.loan.originM + 12) : month;
    if (month < holidayUntil) {
      out.push({ key: "dscr", tone: "watch", verb: "DSCR below minimum", line: `${cover}First test ${monthLabel(nextCovenantTestMonth(month, h.loan ?? undefined))}.`, act: { kind: "bench", mode: "debt", label: "Open debt" } });
    } else {
      // THE CURE RECORD (playtest I2): the firm's automatic cures took
      // principal out of cash at each failed test and the file never said
      // how much, or what the next test would take. Both, from the engine:
      // `curedPaid` and the same sizing the cure uses (`equityCureNeed`).
      const loan = h.loan!;
      const cured = loan.curedPaid ?? 0;
      const record = cured > 0 ? ` ${usd(cured)} paid down at earlier tests.` : "";
      const ahead = testOutcome(game, parcels, f);
      out.push({ key: "dscr", tone: "urgent", verb: "Cure DSCR", line: `${cover}Tested ${loan.testM && !loan.sweep && !loan.dscrFail ? "each December" : "quarterly"}.${record}${ahead && ` ${ahead}`}`, act: { kind: "bench", mode: "debt", label: "Open debt" } });
    }
  }
  if (!out.some((m) => m.key === "sweep" || m.key === "dscr")) {
    // THE TEST THAT IS COMING: the building passes today's average and fails on its test's own date. Open items had $596K of cash
    // going that way while this list said "None"
    const t = loanTests(game, parcels).find((x) => x.bbl === bbl && worthSaying(x));
    if (t) out.push({ key: "dscr", tone: "urgent", verb: "Loan test ahead", line: `${monthLabel(t.testM)} ${t.kind} test ${game.noAutoCure ? "fails and a cash sweep starts" : t.need > t.have ? `needs about ${usd(t.need)}, cash ${usd(t.have)}` : `takes about ${usd(t.need)} of cash${t.rough ? ", rough estimate" : ""}`}. ${t.kind} ${ratioOf(t.kind, t.at)}, ${t.kind === "DSCR" ? "min" : "max"} ${ratioOf(t.kind, t.limit)}.`, act: { kind: "bench", mode: "debt", label: "Open debt" } });
  }
  if (h.sale) {
    const bids = h.sale.bids?.filter((b) => !b.dropped).length ?? 0;
    // (a signed sale stood here as "asking, offer, Review bids")
    const signed = h.sale.offer?.contract ? h.sale.offer : null;
    if (signed) out.push({ key: "sale", tone: "watch", verb: "Under contract", line: `${usd(signed.price)}, closes ${monthLabel(signed.expiresM)}`, act: { kind: "bench", mode: "sale", label: "Open sale" } });
    else out.push({ key: "sale", tone: h.sale.offer || bids ? "urgent" : "watch", verb: "For sale", line: `Asking ${usd(h.sale.ask)}, ${h.sale.offer ? `offer ${usd(h.sale.offer.price)}` : bids ? `${bids} bid${bids === 1 ? "" : "s"}` : "no bids"}`, act: { kind: "bench", mode: "sale", label: h.sale.offer || bids ? "Review bids" : "Open sale" } });
  }
  // letters on the desk for this building
  for (const l of game.lois.filter((x) => x.bbl === bbl).slice(0, 3)) {
    const r = letterRead(game, parcels, l);
    const vs = Math.round(r.vsMkt * 100);
    out.push({
      // RED MEANS ACT NOW (UI_IMPROVEMENTS_PLAN §4): a letter is red in the
      // month it lapses; before that it is a thing to watch.
      key: `loi:${l.id}`, tone: l.expiresM - 1 - game.month <= 1 ? "urgent" : "watch",
      verb: l.kind === "renewal" ? "Renewal LOI" : l.kind === "expansion" ? "Expansion LOI" : "New LOI",
      line: `${l.name}, ${sf(l.sf)} at $${l.rentPsf.toFixed(2)}/sf, ${(l.termM / 12).toFixed(l.termM % 12 ? 1 : 0)} yr`,
      why: `Net effective $${r.ne.toFixed(2)}/sf, ${vs === 0 ? "at market" : `${Math.abs(vs)}% ${vs > 0 ? "above" : "below"} market`}, ${billWords(r.bill)}. Reply by ${monthLabel(l.expiresM - 1)}.`,
      act: { kind: "loi", id: l.id, label: "Open LOI" },
    });
  }
  if (debt.monthsToMaturity !== null && debt.monthsToMaturity <= 18 && !game.workouts?.[bbl]) {
    out.push({
      key: "balloon", tone: debt.monthsToMaturity <= 3 ? "urgent" : "watch", verb: "Refinance",
      line: `${usd(h.loan ? balloonOf(h.loan, month) : debt.balance)} due ${monthLabel(debt.maturityM!)}, ${debt.monthsToMaturity} mo`,
      why: debt.ltv !== null ? `LTV ${Math.round(debt.ltv * 100)}% on the lender's ${usd(debt.lenderV ?? 0)} appraisal${debt.dscr === null ? "" : debt.dscr > 0 ? `, DSCR ${debt.dscr.toFixed(2)}x` : ", negative trailing NOI"}` : undefined,
      act: { kind: "bench", mode: "debt", lever: "refi", label: "View lenders" },
    });
  }
  // leases about to end, largest rent first
  // (a lease already renewed, or with its renewal letter in the list above, has nothing more to do)
  const soon = f.tenants.filter((x) => x.monthsLeft <= 12 && !x.t.next && !game.lois.some((l) => l.bbl === bbl && l.kind === "renewal" && l.tenantIdx === x.idx)).sort((a, b) => b.rentYr - a.rentYr);
  for (const x of soon.slice(0, 2)) {
    const gone = x.t.nonRenewM !== undefined || !!x.t.leavingFor;
    const terms = x.extend ? `Would extend ${longFor(x.extend.addM)} to ${monthLabel(x.extend.newEndM)} at $${x.extend.newRent.toFixed(2)}/sf. ${[extendRead(x.extend), `Leasing commission ${usd(x.extend.cost)}, due now.`].filter(Boolean).join(" ")}` : "";
    out.push({
      key: `end:${x.idx}`, tone: x.monthsLeft <= 1 ? "urgent" : "watch",
      verb: gone ? "Backfill" : x.extend ? "Renew" : "Lease expiring",
      line: `${x.t.name} ${gone ? "vacates" : "expires"} ${monthLabel(x.t.endM)}, ${sf(x.t.sf)}, ${Math.round(x.rentShare * 100)}% of ${f.flats ? "commercial rent" : "rent"}`,
      why: gone ? (x.t.leavingFor ?? x.t.nonRenewWhy ?? "notice given").replace(/^./, (c) => c.toUpperCase()) : terms || (h.leasingHold ? "Leasing on hold: no renewal will be offered."
        // the tenant is asked six months out, and each month after until it has answered (leasingmonth.rs)
        : `Renewal LOI or notice ${x.monthsLeft > 7 ? `by ${monthLabel(x.t.endM - 6)}` : "next month"}.`),
      act: !gone && x.extend
        ? { kind: "extend", idx: x.idx, cost: x.extend.cost, label: `Extend ${usd(x.extend.cost)}` }
        : { kind: "pick", pick: { kind: "tenant", idx: x.idx }, label: "View lease" },
    });
  }
  if (soon.length > 2) {
    const rest = soon.slice(2);
    out.push({ key: "end:more", tone: "watch", verb: "Lease expirations", line: `${rest.length} more in 12 mo, ${sf(rest.reduce((a, x) => a + x.t.sf, 0))}`, act: { kind: "lens", lens: "expiry", label: "Show on building" } });
  }
  // empty space that can be shown
  for (const v of f.vac) {
    if (v.turningUntilM !== null && v.turning >= minLettableSf(rec, v.use)) out.push({
      key: `turn:${v.use}`, tone: "watch", verb: "Vacant", line: `${sf(Math.round(v.turning))} ${v.use} being cleared, ready to lease ${monthLabel(v.turningUntilM)}`,
      act: { kind: "bench", mode: "full", lever: "ask", label: "Set asking rent" },
    });
    if (v.avail < minLettableSf(rec, v.use)) continue;
    const over = v.mkt > 0 ? v.askNet / v.mkt - 1 : 0;
    // An ask far from market is the reason the space sits: say so first, and
    // the one click opens the ask (playtest M5).
    const far = !h.leasingHold && Math.abs(over) > ASK_GAP_WARN && !(over > 0 && atMarketAsk(h, v.use));
    out.push({
      key: `vac:${v.use}`, tone: far && Math.abs(over) > ASK_GAP_BAD ? "urgent" : v.avail > v.rentable * 0.25 ? "watch" : "open",
      verb: h.leasingHold ? "Leasing on hold" : far ? "Reprice" : "Lease up",
      line: `${sf(Math.round(v.avail))} ${v.use} vacant${far ? `, asking ${askGapWord(over)}` : ""}${v.onMarketM !== null && v.onMarketM > 0 ? `, ${v.onMarketM} mo on market` : ""}`,
      why: `Asking $${v.ask.toFixed(2)}/sf${atMarketAsk(h, v.use) ? ", same as competitors" : ""}, net effective $${v.askNet.toFixed(2)}, market $${v.mkt.toFixed(2)}. ${v.outlook ? outlookLine(v.outlook, v.use) : `${v.looking.firms} tenant${v.looking.firms === 1 ? "" : "s"} seeking space`}`,
      act: far ? { kind: "bench", mode: "full", lever: "ask", label: "Set asking rent" } : { kind: "pick", pick: { kind: "vacant", use: v.use }, label: "View space" },
    });
  }
  if (f.flats && f.flats.total > 0 && f.flats.leased < f.flats.total * 0.85) {
    out.push({ key: "flats", tone: "watch", verb: "Lease apartments", line: `${f.flats.total - f.flats.leased} of ${f.flats.total} units vacant`, why: `In-place rent ${usd(f.flats.roll * f.flats.unitSf / 12)}/mo, new leases ${usd(f.flats.mark * f.flats.unitSf / 12)}/mo`, act: { kind: "pick", pick: { kind: "flats" }, label: "View units" } });
  }
  // the parts Open items and the buying page call due, by name: a building in fair condition with a lobby past its life said "None"
  const worn = h.condition === "worn" || h.condition === "obsolete";
  const due = f.built && !h.program ? PROGRAMS.flatMap((p) => { const e = programEffect(game, rec, h, p); return e.state === "due" ? [{ label: p.label, cost: programCost(rec, game, p), left: e.left, together: !!e.counted?.ids.includes(p.id) }] : []; }) : [];
  if (f.built && (worn || due.length > 0) && h.renovatingUntilM === undefined) {
    out.push({ key: "cond", tone: h.condition === "obsolete" ? "watch" : "open", verb: due.length > 0 ? "Parts due" : "Condition",
      line: [due.length > 0 && `${due.map((p, i) => (i ? p.label.toLowerCase() : p.label)).join(", ")}, ${usd(due.reduce((a, p) => a + p.cost, 0))}, ${partsPay(due)}.`, worn && `Condition ${h.condition}. Lowers rent and value.`].filter(Boolean).join(" "), act: { kind: "bench", mode: "building", lever: "works", label: "View parts" } });
  }
  // rents under the market: income that arrives as leases roll
  const gap = f.tenants.reduce((a, x) => a + Math.max(0, x.mkt - x.t.rentPsf) * x.t.sf, 0);
  if (memo && f.rollRentYr > 0 && gap > f.rollRentYr * 0.05) {
    out.push({ key: "mtm", tone: "open", verb: "Below-market leases", line: `${usd(gap)}/yr upside at expiration`, act: { kind: "lens", lens: "rent", label: "Show on building" } });
  }
  const appeal = !h.taxAppeal ? taxAppealQuote(game, parcels, bbl) : null;
  if (appeal && appeal.worth > 0) {
    out.push({ key: "appeal", tone: "open", verb: "Appeal taxes", line: `Assessed ${usd(appeal.assessed)}, value ${usd(appeal.target)}. Saves you ${usd(appeal.yours)}/yr to ${monthLabel(appeal.untilM)} if won.`, why: `Won if still over value by more than 5% in ${appeal.months} mo, fee nonrefundable`, act: { kind: "appeal", label: `Appeal ${usd(appeal.fee)}`, fee: appeal.fee } });
  }
  if (!f.built && !f.leasedFee && !dev) {
    out.push({ key: "build", tone: "open", verb: "Build", line: "Vacant lot", act: { kind: "bench", mode: "build", label: "Design building" } });
    out.push({ key: "land", tone: "open", verb: "Site", line: "Ground lease or assemblage", act: { kind: "bench", mode: "site", label: "Open site" } });
  }
  if (debt.facility > 0) {
    out.push({ key: "facility", tone: "open", verb: "Release from facility", line: "Pay its share of the facility before financing it alone.", act: { kind: "bench", mode: "debt", lever: "loan", label: "View cost" } });
  } else if (!h.loan && !f.leasedFee && !dev) {
    out.push({ key: "borrow", tone: "open", verb: "Finance", line: "No debt", act: { kind: "bench", mode: "debt", lever: "refi", label: "View lenders" } });
  }
  const rank = { urgent: 0, watch: 1, open: 2 } as const;
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/** Why it cannot be put up for sale today, or null: the engine's own refusals (sell.rs list_for_sale), said before the click. */
export function whyNoSale(game: GameState, bbl: string, h: Holding): string | null {
  const dev = game.developments[bbl];
  if (dev) return `No sale until ${monthLabel(dev.deliverM)}: under construction.`;
  if (h.renovatingUntilM !== undefined && game.month < h.renovatingUntilM) return `No sale until ${monthLabel(h.renovatingUntilM)}: under renovation.`;
  return null;
}

/** Why the city lets nobody demolish this building today, or null. The engine's own refusals (dev.rs demolish), said before the click. */
export function whyNoRaze(game: GameState, bbl: string, h: Holding, occ: number): string | null {
  if (h.groundRentOut) return "Land sold. Buy it back first.";
  if (game.landmarks?.[bbl] !== undefined) return "Landmark. Can never be demolished.";
  const vote = game.landmarkCalendar?.[bbl];
  if (vote) return `Landmark vote ${monthLabel(vote.voteM)}. No demolition before it.`;
  const no = consentFor(game, h, "redevelop");
  if (no) return no;
  if (h.sale) return "Listed for sale. Withdraw it first.";
  if (h.loan || (h.mezz?.balance ?? 0) > 0) return "Pay off the debt first.";
  if (occ > 0.2) return `${(occ * 100).toFixed(0)}% leased, max 20%. Buy out the leases or stop leasing and let them expire.`;
  return null;
}
