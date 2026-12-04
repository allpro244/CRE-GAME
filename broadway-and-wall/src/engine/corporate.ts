// FIRMS AS COMPANIES: WHAT HAPPENS WHEN THE FOUNDERS HAVE GONE (competitor
// rebuild step 9.12). A firm changes hands, merges or runs off because of its
// people, not its sheet and not a hashed clock. The event is the succession
// case: the last of the principals who founded this generation of the firm
// leaves (RETIRE_AGE; a death, step 9.17, and a departing partner, step 9.11,
// call the same path). What follows depends on whose money the firm is:
//
//   A SPONSOR (a closed-end fund, a syndicator, a merchant builder), in order:
//     1. SALE TO AN INSTITUTION, when its ten-year record beat the street's
//        (failed and absorbed firms counted), the pensions and endowments
//        have the money for its equity this year, and credit is open. A
//        pension or an insurer buys the platform at its equity: the name and
//        the book stay; the mind is founded again as a pension account.
//     2. THE NEXT PARTNERS CARRY ON, when they could raise on the record
//        they inherit: the same law that sizes every raise (fundSize.ts;
//        nextTeamWeight, the fund-growth law) gives at least a quarter of a fund.
//     3. A MERGER, offered by the firms whose books share its districts,
//        most shared first: a firm whose mandate has a plan for every deed,
//        that values the book at least at what its LPs hold, that can carry
//        the combined debt under its own ceiling and is not in arrears
//        takes the company at its equity, units for units.
//     4. OTHERWISE IT RUNS OFF: the investment period ends with the people
//        the key-person clause named, no new deals, no new fund, and the book
//        goes out as its holds end.
//   A FAMILY, A PRIVATE OPERATOR, A DEVELOPER THAT HOLDS: the heirs keep the
//     firm when its ten-year record matched the street's, and sell it up
//     over four years when it did not.
//   AN INSTITUTION (a core fund, a REIT, a pension account, foreign money, a
//     company owning its premises) is perpetual: new people take the seats.
//
// Nothing here draws a number, and nothing reads the firm's sheet.
import type { ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
import { START_YEAR, mleg, rk } from "./types";
import { chungSlope, excessOf, poolGrowth } from "./fundSize";
import { closeRecord, navOf, noteFlow, openRecord } from "./firmRecord";
import { RETIRE_AGE, foundMind, principalDeaths, retireAndLog, sourceOf, successorTeam, type CapitalSource, type FirmMind } from "./firmMind";
import { logFirm, milestone } from "./firmLog";
import { DEAL_WORK_M, bookOf, eqOf, execSellM, livingRivals, ltvCeiling, markRival, retireInKind, spinOnEnd, staffOf, transferDeed } from "./rivals";
import { FUND_EXTENSION_M } from "./fund";
import { assumeBook, syncDebt } from "./rivalDebt";
import { firmLimit } from "./plans";
import { drawRivalRaise, poolLeft } from "./investors";
import { resolveRec } from "./value";

const year = (s: GameState) => START_YEAR + Math.floor(s.month / 12);
const mind = (s: GameState, r: Rival): FirmMind => (r.mind ??= foundMind(s, r));
/**
 * THE DATE HEIRS SELLING UP GIVE THEMSELVES [D]: the time the firm's own team
 * needs to sell the book (execSellM for the last deal, DEAL_WORK_M for each
 * batch of `slots` before it, as windDown paces a fund), plus the allowance
 * a fund's investors grant for an orderly sale (FUND_EXTENSION_M [S: two
 * one-year extensions, ILPA / Preqin fund terms]). No constant of its own.
 */
export function heirsSellByM(s: GameState, r: Rival): number {
  const slots = Math.max(1, staffOf(s, r).slots);
  return s.month + execSellM() + DEAL_WORK_M * Math.floor(Math.max(0, r.bbls.length - 1) / slots) + FUND_EXTENSION_M;
}

/** The window a sale and the heirs read the record over: ten years [D: step 9 §7.4, the record's ten January rows]. */
const TWR_M = 120;
/** The least record a return is read on: two years [K: fiveYearReturn's rule, kept]. */
const MIN_RECORD_M = 24;

/** Everything the absorbed firm had in motion goes with the company. */
function absorb(s: GameState, from: Rival, into: Rival) {
  // THE RECORD (step 9 §1.3-1.4): the absorbed firm closes at NAV; the survivor
  // takes it as an in-kind flow, so the equity it was handed is not its return.
  openRecord(s, into);
  const nav = navOf(from);
  closeRecord(s, from, nav, "absorbed");
  spinOnEnd(s, from);
  noteFlow(s, into, nav, true);
  milestone(s, into, `Absorbed ${from.name} and its ${from.bbls.length} building${from.bbls.length === 1 ? "" : "s"}`);
  milestone(s, from, `Absorbed into ${into.name}`);
  for (const li of s.listings) if (li.sellerId === from.id) li.sellerId = into.id;
  for (const rn of s.rivalNotes ?? []) if (rn.firmId === from.id) { rn.firmId = into.id; rn.firm = into.name; }
  if (s.portfolios) s.portfolios = s.portfolios.filter((p) => !p.bbls.some((b) => from.bbls.includes(b)));
  assumeBook(s, from, into);
  for (const j of s.cityJobs ?? []) if (j.firmId === from.id && !j.orphaned) {
    mleg(s, rk(from), "debt", -(j.debt ?? 0), "assumed", rk(into));
    mleg(s, rk(into), "debt", j.debt ?? 0, "assumed", rk(from));
    j.firmId = into.id;
  }
  for (const bbl of [...from.bbls]) transferDeed(s, bbl, into, 0, false);
  into.cash += from.cash;
  mleg(s, rk(into), "cash", from.cash, "absorbed", rk(from));
  mleg(s, rk(from), "cash", -from.cash, "absorbed", rk(into));
  if (from.uncalled !== undefined) {
    into.uncalled = (into.uncalled ?? 0) + from.uncalled;
    mleg(s, rk(into), "uncalled", from.uncalled, "absorbed", rk(from));
    mleg(s, rk(from), "uncalled", -from.uncalled, "absorbed", rk(into));
  }
  into.basis = (into.basis ?? 0) + (from.basis ?? 0);
  syncDebt(s, into);
  from.bbls = []; from.debt = 0; from.cash = 0; from.uncalled = 0; from.aum = 0; from.stressMs = 0;
  from.heldSince = {};
  delete from.extendedTo; delete from.balloonSale; delete from.deliveredM; delete from.fundRaise;
  from.failedM = s.month;
  from.endReason = "absorbed";
  from.takenOverBy = into.id;
  from.epilogueM = -1;
}

/**
 * HOW A DOLLAR DID WITH THE FIRM over the ten years to now, a year: the firm
 * record's time-weighted index (firmRecord.ts: Modified Dietz, chain-linked
 * monthly, so a capital call is not a gain nor a distribution a loss) from
 * its first January row inside the window to its last close, or to its end
 * (a failure reads −1: the index went to nothing). A firm with no record rows
 * in the window (a save or a test older than the record) reads its race chart
 * (eqHist) the same way, as the record's own backfill does. Undefined under
 * two years of record in the window.
 */
function tenYearReturn(s: GameState, r: Rival): number | undefined {
  const rec = r.record;
  if (rec?.yr.length) {
    const a = s.month - TWR_M;
    for (let k = 0; k < rec.yr.length; k += 3) {
      if (rec.yr[k] < a) continue;
      const bM = rec.end ? rec.end.m : (rec.cm ?? s.month);
      const idxA = rec.yr[k + 2];
      if (bM - rec.yr[k] < MIN_RECORD_M || !(idxA > 0)) break;
      if (!(rec.idx > 0)) return -1;
      return Math.pow(rec.idx / idxA, 12 / (bM - rec.yr[k])) - 1;
    }
  }
  const h = r.eqHist ?? [];
  const first = h.find((p) => p[0] * 12 >= s.month - TWR_M);
  if (!first || !(first[1] > 0)) return undefined;
  const failed = r.failedM !== undefined && r.endReason === "failed";
  const last: [number, number] = r.failedM === undefined ? [s.month / 12, eqOf(r)]
    : failed ? [r.failedM / 12, 0] : h[h.length - 1];
  const yrs = last[0] - first[0];
  if (yrs * 12 < MIN_RECORD_M) return undefined;
  if (!(last[1] > 0)) return -1;
  return Math.pow(last[1] / first[1], 1 / yrs) - 1;
}

/**
 * The street's median ten-year return over every firm with two years of
 * record in the window, living or not: one that failed counts at nothing,
 * one absorbed or wound up at its last year-end. Counting the living alone
 * would leave out exactly the firms that did worst [S: survivorship bias,
 * Brown, Goetzmann, Ibbotson & Ross 1992].
 */
function streetTenYearReturn(s: GameState): number | undefined {
  const xs = (s.rivals ?? []).map((r) => tenYearReturn(s, r)).filter((x): x is number => x !== undefined).sort((a, b) => a - b);
  return xs.length ? xs[Math.floor(xs.length / 2)] : undefined;
}

/** Whose money a firm is decides its succession (see the header). */
type Path = "sponsor" | "heirs" | "institution";
const PATH: Record<CapitalSource, Path> = {
  value_add_fund: "sponsor", opportunity_fund: "sponsor", land_fund: "sponsor", syndicator: "sponsor", merchant_builder: "sponsor",
  family_office: "heirs", private_operator: "heirs", developer_owner: "heirs",
  pension_sma: "institution", core_open_end: "institution", reit_listed: "institution", reit_nontraded: "institution",
  cross_border: "institution", owner_user: "institution",
};

/** A family firm hands over to the next generation (successions): family money, or a dynasty or preservationist profile. */
export const familyFirm = (r: Rival) => sourceOf(r) === "family_office" || r.profile === "dynasty" || r.profile === "preservationist";
const pathOf = (r: Rival): Path => (familyFirm(r) ? "heirs" : PATH[sourceOf(r)]);

/**
 * THE SUCCESSION CASE: every principal who founded the firm's current
 * generation has gone (at RETIRE_AGE, or removed from the seats). A seat
 * filled after the generation began does not hold the case off.
 */
export function foundersGone(s: GameState, r: Rival): boolean {
  const m = mind(s, r);
  return foundersGoneOf(s, m, r.genM ?? m.foundedM);
}
/** Every seat's holder joined after `gen` or has reached RETIRE_AGE (`anyAge`: every seat's holder has reached it, whenever they joined). */
function foundersGoneOf(s: GameState, m: FirmMind, gen: number, anyAge = false): boolean {
  const yr = year(s);
  return m.people.every((p) => (!anyAge && (p.joinedM ?? m.foundedM) > gen) || yr - p.born >= RETIRE_AGE);
}



/**
 * The people in the seats now become the firm's next generation: the
 * retirements (retirePrincipals, step 9.10) have already promoted the
 * survivors and filled every seat with a hire. A firm with nobody in its
 * seats (a save older than the retirements) takes a new team.
 */
function handOver(s: GameState, r: Rival, path: Path) {
  const m = mind(s, r);
  if (!m.people.length || foundersGoneOf(s, m, r.genM ?? m.foundedM, true)) r.mind = { ...m, people: successorTeam(s, r, m.capital) };
  r.genM = s.month;
  const lead = mind(s, r).people[0]?.name ?? "a new team";
  const text = path === "heirs" ? `A new generation took over in ${year(s)}, led by ${lead}`
    : path === "sponsor" ? `The founders retired in ${year(s)}; ${lead} and the next partners carry the firm on`
      : `New leadership in ${year(s)}: ${lead}`;
  ((r.lessons ??= []).push({ y: year(s), text }), logFirm(s, r, "event", text));
  if (path === "institution") return;
  s.news.unshift({
    q: s.month, kind: "info",
    text: path === "heirs" ? `${r.name} passed to the next generation; the family keeps the buildings.`
      : `${r.name}'s founders have retired. The next partners carry the firm on, raising on the record they inherit.`,
  });
}

const INSTITUTIONS = [
  "Commonwealth Teachers' Pension", "Hanover Mutual", "Northern Assurance", "the State Employees' Fund",
  "Laurentian Life", "Merchant Navy Pension Trust",
];

/**
 * 1. SOLD TO AN INSTITUTION, at its equity. The buyer's money is this year's
 * allocation of the pensions and endowments (investors.ts), so it has to be
 * there; it buys only a platform that beat the street over ten years, only
 * while credit is open (creditIdx at or above par: the institutions that buy
 * platforms are buying), and not one in arrears (its lenders' consent to the
 * change of control is not given to a borrower in default). The book, the
 * name and the debt stay; the firm is founded again as a pension's separate
 * account, with the institution's people and its leverage.
 */
function sellToInstitution(s: GameState, r: Rival): boolean {
  if (r.stressMs || (s.econ.creditIdx ?? 1) < 1) return false;
  const nav = Math.max(0, eqOf(r));
  if (!(nav > 0)) return false;
  const own = tenYearReturn(s, r), street = streetTenYearReturn(s);
  if (own === undefined || street === undefined || own < street) return false;
  if (poolLeft(s, "endowment") + poolLeft(s, "pension") < nav) return false;
  // the buyers take their turn: the next name on the list after the last sale
  const buyer = INSTITUTIONS[(s.rivals ?? []).filter((x) => x.soldToM !== undefined).length % INSTITUTIONS.length];
  drawRivalRaise(s, nav, ["endowment", "pension"]);
  r.soldToM = s.month;
  // THE RECORD (step 9 §1.4): the founders' partners are paid out at NAV and
  // the record reopens under the new owner, whose money it now is. The
  // partners who made it may go out to raise on it (step 9.11).
  spinOnEnd(s, r);
  delete r.endSpunM;
  delete r.record;
  openRecord(s, r, nav);
  r.capital = "pension_sma";
  // The institution's own mind: its place in a pension account's ranges, and
  // its people, founded under a key of its own (no RNG).
  const m = foundMind(s, { ...r, id: `${r.id}:sold${s.month}`, founder: undefined, bornM: s.month, fundM: undefined, fundEndM: undefined });
  r.mind = m;
  r.genM = s.month;
  r.targetLtv = m.ltvTarget;
  delete r.fundRaise;
  r.rules = (r.rules ?? []).filter((x) => x !== "alwaysCourthouse");
  const text = `Sold to ${buyer} in ${year(s)}: an institution's money now`;
  ((r.lessons ??= []).push({ y: year(s), text }), logFirm(s, r, "event", text));
  s.news.unshift({
    q: s.month, kind: "event",
    text: `${r.name}'s founders have retired and sold the firm to ${buyer}, on a decade's record that beat the street. `
      + `Name retained; expect a more conservative strategy.`,
  });
  return true;
}

/**
 * 3. A MERGER, at the departing firm's equity (NAV): its LPs take units in
 * the survivor, so no cash changes hands and the equity is carried across
 * whole. The offers come from the firms whose books share its districts
 * (bookOf), most shared buildings first, ties by id. The first that passes
 * takes it: not in arrears, the combined debt under its own ceiling
 * (paramsOf, the cap its own deals are held to), a plan for every deed in
 * the book under its own mandate (firmLimit), and its values for them, less
 * the debt plus the cash, at least the departing firm's equity.
 */
function merge(s: GameState, parcels: ParcelTable, from: Rival): boolean {
  if (!from.bbls.length) return false;
  const nav = Math.max(0, eqOf(from));
  const mine = bookOf(s, parcels, from).byDistrict;
  const offers: { x: Rival; o: number }[] = [];
  for (const x of livingRivals(s)) {
    if (x === from || x.stressMs || x.runOffM !== undefined) continue;
    let o = 0;
    for (const [d, n] of bookOf(s, parcels, x).byDistrict) o += Math.min(n, mine.get(d) ?? 0);
    if (o > 0) offers.push({ x, o });
  }
  offers.sort((a, b) => b.o - a.o || (a.x.id < b.x.id ? -1 : a.x.id > b.x.id ? 1 : 0));
  for (const { x: into } of offers) {
    const aum = (into.aum ?? 0) + (from.aum ?? 0);
    if (!(aum > 0) || (into.debt + from.debt) / aum > ltvCeiling(s, into)) continue;   // its mandate's ceiling (step 6.13)
    let value = 0, every = true;
    for (const b of from.bbls) {
      const rec = resolveRec(parcels, s, b);
      const lim = rec ? firmLimit(s, parcels, into, rec) : null;
      if (!lim) { every = false; break; }
      value += lim.max;
    }
    if (!every || value - from.debt + from.cash < nav) continue;
    const n = from.bbls.length;
    absorb(s, from, into);
    into.aum = Math.round(markRival(s, parcels, into).aum);
    const text = `Merged with ${from.name} in ${year(s)}`;
    ((into.lessons ??= []).push({ y: year(s), text }), logFirm(s, into, "event", text));
    s.news.unshift({
      q: s.month, kind: "event",
      text: `Merger · ${from.name}'s founders have retired, and ${into.name} has taken the firm on. `
        + `${into.name} now owns ${into.bbls.length} buildings, ${n} from ${from.name}. One fewer competing bidder.`,
    });
    return true;
  }
  return false;
}

/**
 * 4. RUNNING OFF. The investment period ends with the people its key-person
 * clause named [S~: ILPA Principles 3.0 (2019), key-person provisions: a
 * key-person event suspends the investment period, and it ends unless the
 * LPs vote it back]; a vehicle with nothing invested releases its
 * commitments, as at its LPs' review. It works no new deals (dealRoom) and
 * raises no fund, and its book goes out by the vehicle's end, or over one of
 * its own holds where that is sooner or it has no end [D: its mandate]. An
 * empty firm then winds up as any empty vehicle does.
 */
function runOff(s: GameState, r: Rival, untilM: number) {
  r.runOffM = s.month;
  delete r.fundRaise;
  if (r.uncalled !== undefined && r.fundEndM === undefined) {
    r.fundEndM = s.month;
    const empty = !r.bbls.length && !(s.cityJobs ?? []).some((j) => j.firmId === r.id && !j.orphaned);
    if (empty && (r.uncalled ?? 0) > 0) { mleg(s, rk(r), "uncalled", -r.uncalled!, "release", "x:lp"); r.uncalled = 0; }
  }
  // A deadline, not a mood (step 6.22): the book sells against it at the
  // team's pace (rivals.ts windDown via exitClock), like a fund at term.
  r.sellByM = Math.max(s.month, untilM);
}

/**
 * WHAT THE NEXT PARTNERS COULD RAISE, over the last fund: the fund-growth
 * law (fundSize.ts, step 9.02) at a new team's first fund, P + b_1 · (r −
 * r̄), on the ten-year record they inherit against the street's [S: Chung,
 * Sensoy, Stern & Weisbach 2012; the sequence restarts with the principals,
 * design §2.1]. A firm or street with no record reads r := r̄.
 */
export function nextTeamWeight(s: GameState, r: Rival): number {
  return Math.max(0, poolGrowth(s, r) + chungSlope(1) * excessOf(tenYearReturn(s, r), streetTenYearReturn(s)));
}

/**
 * THE SUCCESSION CASE, decided (see the header). Called when the last of a
 * generation's founding principals leaves; a firm already running off or
 * gone has nothing left to decide.
 */
export function succession(s: GameState, parcels: ParcelTable, r: Rival): void {
  if (r.failedM !== undefined || r.runOffM !== undefined) return;
  const path = pathOf(r);
  if (path === "institution") return handOver(s, r, path);
  if (path === "heirs") {
    // The heirs keep a firm whose ten-year record matched the street's (or
    // that has none to read), and sell up one that did not.
    const own = tenYearReturn(s, r), street = streetTenYearReturn(s);
    if (own === undefined || street === undefined || own >= street) return handOver(s, r, path);
    // The heirs will not run it. A family that owes nothing it cannot clear
    // keeps the buildings and stops being a firm (rivals.ts retireInKind):
    // what most families do with property they do not want to manage is hold
    // it through a family holding company, not sell it [K]. Otherwise it
    // sells up against a deadline at its team's pace (heirsSellByM, step 6.22).
    if (retireInKind(s, r)) return;
    runOff(s, r, heirsSellByM(s, r));
    const text = `The heirs decided to sell, in ${year(s)}`;
    ((r.lessons ??= []).push({ y: year(s), text }), logFirm(s, r, "event", text));
    s.news.unshift({ q: s.month, kind: "deal", text: `${r.name} heirs are exiting: ${r.bbls.length} buildings to be sold over the next few years.` });
    return;
  }
  if (sellToInstitution(s, r)) return;
  // the next partners could raise: a quarter of a fund or more on the record
  // they inherit (the founders' quarter-of-a-close rule, the one every raise
  // in rivals.ts is held to) [K], sized by the fund-growth law at a first
  // fund's slope: a new team's first fund (nextTeamWeight)
  if (nextTeamWeight(s, r) >= 0.25) return handOver(s, r, path);
  if (merge(s, parcels, r)) return;
  const m = mind(s, r), h = m.horizon;
  const byHold = s.month + 12 * (m.holdYears ?? 0);
  runOff(s, r, h.kind === "closed_end" && h.endM > s.month ? Math.min(h.endM, byHold) : byHold);
  const text = `The founders retired in ${year(s)} with nobody to raise on their record; the firm is running off its book`;
  ((r.lessons ??= []).push({ y: year(s), text }), logFirm(s, r, "event", text));
  s.news.unshift({
    q: s.month, kind: "deal",
    text: `${r.name}'s founders have retired and nobody has taken the firm on. It is running off: no new deals, `
      + `and its ${r.bbls.length} building${r.bbls.length === 1 ? "" : "s"} will be sold as their holds end.`,
  });
}

/**
 * The year's retirements come in January (RETIRE_AGE is reached over the
 * year just ended): each firm whose founding principals have now all gone
 * faces its succession. An event, not a cadence: a firm whose people are
 * still in their seats is not looked at again.
 */
export function tickCorporate(s: GameState, parcels: ParcelTable) {
  if (!s.rivals?.length) return;
  // DEATHS come in the month they happen (step 9.17), and run the same path:
  // the seat is filled, and a firm whose founding principals have now all
  // gone faces its succession.
  for (const r of livingRivals(s)) {
    if (!deathsAndLog(s, r)) continue;
    if (r.runOffM === undefined && foundersGone(s, r)) succession(s, parcels, r);
  }
  if (s.month % 12 !== 0) return;
  for (const r of livingRivals(s)) {
    retireAndLog(s, r);
    if (r.runOffM === undefined && foundersGone(s, r)) succession(s, parcels, r);
  }
}

/** This month's deaths at one firm, written to its log and the street's news (firmMind.ts principalDeaths). True when somebody died. */
function deathsAndLog(s: GameState, r: Rival): boolean {
  const before = mind(s, r).people[0]?.name;
  const { left, leadLeft } = principalDeaths(s, r);
  if (!left.length) return false;
  const now = r.mind!.people;
  const names = left.map((p) => p.name).join(" and ");
  const text = `${names} died in ${year(s)}`
    + (leadLeft && now[0] && now[0].name !== before ? `; ${now[0].name} now leads the firm` : "")
    + (now.some((p) => p.joinedM === s.month) ? `; hired ${now.filter((p) => p.joinedM === s.month).map((p) => p.name).join(" and ")}` : "");
  logFirm(s, r, "event", text);
  if (leadLeft) s.news.unshift({ q: s.month, kind: "info", text: `${before} of ${r.name} has died. ${now[0] ? `${now[0].name} now leads the firm.` : ""}`.trim() });
  return true;
}
