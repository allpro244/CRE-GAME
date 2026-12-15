// The revolving line of credit: the facility that keeps a good portfolio from
// dying of a bad month. Sized so that TOTAL debt — every mortgage, mezz note,
// construction loan, the facility and the line itself — stays within 60% of
// gross asset value (LOC_LTV; the credit cycle, your standing and the bank's
// appetite cut how much of the room under it the bank extends), and to what
// income after the mortgages will carry; priced
// off the short index, drawn and repaid at will — and drawn automatically
// before cash goes negative, because no real sponsor lets a rent cheque bounce
// while an undrawn line sits on the desk.
import type { ParcelTable } from "@/data/types";
import type { BooksYear, GameState } from "./types";
import { logBooks, cloneState} from "./types";
import { ownedHoldingNoiYr, ownedHoldingValue, resolveRec } from "./value";
import { sponsorStanding } from "./sponsor";
import { money } from "./money";
import { appetiteAdvance, bankRatePct, liveSpread } from "./pricing";
import { shortIndexOf } from "./market";
import type { Lender } from "./lenders";
import { deskPxOf } from "./lenders";
import { productById, covenantNoiYr } from "./debt";
import { purseOf } from "./vehicles";

/**
 * THE TOTAL-LEVERAGE COVENANT the line is written under.
 *
 * This read "60% of net worth", citing the REIT total-leverage covenant — but
 * that covenant is TOTAL debt over TOTAL asset value, and net worth is equity
 * after the mortgages, so the line stacked on top of every one of them: a book
 * at 78% leverage still had a line worth 60% of its equity (playtest
 * 2026-11-27, F14: $7.84M of mortgages on $10.88M of assets and a $0.71M
 * limit). It now measures what it cites. Mortgages, mezz, construction loans,
 * the facility and the line together stay within this share of gross asset
 * value, and the line is what is left under it. Rivals size their lines
 * against the same ceiling on the same base (rivals.ts lineRoom). The
 * over-advance path in tickLoc is what makes it a decision rather than a
 * gift: when values fall the room shrinks and the bank calls the excess.
 */
export const LOC_LTV = 0.60;      // TOTAL debt (every mortgage, mezz, construction loan, the facility and the line) ≤ 60% of gross asset value: the total-leverage covenant public REITs' credit facilities "overwhelmingly" carry (Goodwin, "Senior Credit Facilities for REIT Borrowers", 2025) [S]
export const LOC_SPREAD = 4.0;    // prime + 400bps
/** The line's floor over the LOAN index: a commercial bank's five-year fixed mortgage spread (debt.ts product sheet, 1.55). */
/**
 * Operating float left on hand when idle cash pays the revolver.
 * Everything above this goes to the most expensive money first.
 */
export const LOC_CASH_RESERVE = 250_000;
/** Default interest margin on an over-advanced revolver, per year — a loan-agreement term (commonly 2–5%). */
export const LOC_DEFAULT_MARGIN = 0.05;

/**
 * THE OPERATING RESERVE — one figure for the treasury. Six months of debt
 * service (mortgages, facility, the line itself), never under the float
 * above. The attention list alarms below it; the sweep used to pay the line
 * down to $250K regardless, so any levered firm with a drawn line sat
 * permanently under its own reserve. Now the sweep keeps it.
 */
export function operatingReserve(s: GameState): number {
  return Math.max(LOC_CASH_RESERVE, Math.round(6 * monthlyDebtService(s)));
}

/**
 * THE FIRM'S OWN CASH, PARKED ON THE LINE. Debt service is paid first, then
 * every dollar above next month's cheque goes to the revolver (sweepLocIdleCash)
 * — which leaves the operating reserve held as undrawn line rather than as a
 * deposit. Redrawing up to this much borrows nothing the firm did not already
 * have: it is where the cash went. Any draw spends it first; it never exceeds
 * what is drawn.
 */
export function parkedOnLine(s: GameState): number {
  return Math.max(0, Math.min(s.loc?.parked ?? 0, s.loc?.balance ?? 0));
}
function parkCash(s: GameState, repaid: number) {
  if (!s.loc || !(repaid > 0)) return;
  s.loc.parked = Math.min(s.loc.balance, (s.loc.parked ?? 0) + repaid);
}
function unpark(s: GameState, drawn: number) {
  if (!s.loc || !(drawn > 0) || !s.loc.parked) return;
  s.loc.parked = Math.max(0, Math.min(s.loc.balance, s.loc.parked - drawn));
}

/**
 * ONE MONTH OF SCHEDULED DEBT SERVICE — every mortgage payment, every mezz
 * coupon, the facility's interest and the line's own interest. This is the
 * cheque the firm must be able to write next month whatever else happens.
 */
export function monthlyDebtService(s: GameState): number {
  let deeds = 0;
  for (const h of Object.values(s.holdings)) {
    deeds += h.loan?.monthlyPmt ?? 0;
    if (h.mezz && h.mezz.balance > 0) deeds += h.mezz.monthlyPmt ?? 0;
  }
  const facility = s.facility
    ? (s.facility.balance * s.facility.ratePct) / 100 / 12
    : 0;
  const line = ((s.loc?.balance ?? 0) * ((s.econ.indexRate ?? 0) + LOC_SPREAD)) / 100 / 12;
  return Math.round(deeds + facility + line);
}

/** Line amounts in news — never "$0.00M" for a $4k cheque. */
function locMoney(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${money(n)}`;
  if (a >= 1_000) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n).toLocaleString()}`;
}

/**
 * THE BANK THAT WRITES THE LINE.
 *
 * The revolver belonged to nobody: sized off net worth and the credit index,
 * priced at a constant over the index, on no lender's book, untouched when the
 * bank that would have written it was rationing or padlocked. A revolver is
 * the most bank-shaped product there is, so it is a bank's now — the firm's
 * operating bank by default (a life company, a conduit and a fund do not
 * write corporate revolvers), pinned the first month it is drawn so that a
 * line does not wander between desks with the deposit account. A line repaid
 * to zero at a failed bank is released, and the next draw is written by
 * whoever the firm banks with then.
 */
export function lineLender(s: GameState): Lender | undefined {
  const banks = (s.lenders ?? []).filter((l) => l.kind === "bank");
  if (s.loc?.lender) {
    const pinned = banks.find((l) => l.name === s.loc.lender);
    if (pinned) return pinned;
  }
  const live = banks.filter((l) => l.failedM === undefined);
  return live.find((l) => l.id === s.bankId) ?? live[0];
}

/**
 * THE LINE'S COUPON — the short index plus the line spread, through the one
 * price law every desk reads (pricing.ts): wider when the credit window shuts,
 * dearer at a bank short of capital, dearer for a sponsor with a record.
 *
 * It floats off the SHORT index: a revolver is SOFR/prime paper and has no
 * term premium in it. It was priced off the loan index — the term rate fixed
 * mortgages price off — and at a constant 400bp whatever its bank was doing,
 * so the line cost the same at a flush bank in a boom and a broken one in a
 * panic.
 */
export function locRate(s: GameState): number {
  const bank = lineLender(s);
  // The bank's own price for money (pricing.ts liveSpread): its funding, its
  // losses, its rationing and its pitch — on both legs of the floor.
  const px = bank ? s.econ.deskPx?.[bank.name] : undefined;
  const terms = { standingAdd: sponsorStanding(s).spreadAdd };
  // NEVER UNDER THE BANK'S OWN MORTGAGE. A revolver is the riskier paper —
  // undrawn until you are short, recourse to the firm rather than one
  // building — so no bank lends it cheaper than it lends against a building.
  // Off the short index alone it could: when the curve is steep (policy cut
  // to the floor, the loan index still near four) index + 400 fell under the
  // loan index itself, 0.4 points under at worst over a thirty-year run, and
  // the line read as cheaper than the market's own mortgage rate. The floor
  // is the same spread over the loan index, so it widens in a crunch the way
  // the line does.
  //
  // PRICED OFF THE BANK'S COSTS (2026-11-11), on the junior loss class: the
  // line is recourse to the firm and secured by no building, so it ranks
  // behind every mortgage the firm has — its expected loss and the capital
  // held against it are a subordinate loan's, not a first lien's.
  const spr = liveSpread(px ?? deskPxOf(s, bank?.name ?? productById("harbor").lender), "junior");
  return Math.max(
    bankRatePct(shortIndexOf(s.econ), spr, terms),
    bankRatePct(s.econ.indexRate, spr, terms),
  );
}

/**
 * DEBT SERVICE FIRST, THEN THE LINE. Whatever cash is left above next month's
 * scheduled debt service (every mortgage, mezz coupon, the facility and the
 * line's own interest) pays the revolver down.
 *
 * This used to hold back SIX months of debt service, never under $250K, before
 * a dollar reached the line — so a drawn revolver ran at index+400 against a
 * pile of idle cash earning the deposit rate. No treasurer runs a revolver
 * that way: the line can be redrawn tomorrow, so the undrawn commitment IS the
 * liquidity reserve, and cash held against it is pure negative carry. The
 * reserve still exists; it is now held as headroom (parkedOnLine), and the
 * desks that test against it read that headroom.
 *
 * Month-end does this inside `tickLoc`, after every loan has been paid; a sale
 * (or any other cash inflow) calls it at once. Returns dollars repaid.
 */
export function sweepLocIdleCash(
  s: GameState,
  opts?: { announce?: boolean },
): number {
  if (!s.loc || s.loc.balance <= 0) return 0;
  const keep = monthlyDebtService(s);
  if (s.cash <= keep) return 0;
  const sweep = Math.min(s.loc.balance, Math.floor(s.cash - keep));
  if (sweep <= 0) return 0;
  s.loc.balance -= sweep;
  s.cash -= sweep;
  parkCash(s, sweep);
  _locAvailCache = null;
  if (opts?.announce && sweep >= 25_000) {
    s.news.unshift({
      q: s.month, kind: "info",
      text: `Idle cash paid ${locMoney(sweep)} down on the line`
        + (s.loc.balance > 0
          ? `. Balance ${locMoney(s.loc.balance)}.`
          : " — clear."),
    });
  }
  return sweep;
}

/**
 * ONE WALK OF THE BOOK FOR THE LINE: gross asset value and total debt for the
 * covenant, and the income, dirt and equity legs of the coverage test.
 *
 * Gross asset value is each deed at the bank's annual review (reviewVals) —
 * a deed bought or delivered since then at today's mark, because the bank
 * underwrote the closing — plus construction in progress at money sunk, as
 * net worth carries it, plus the firm's OWN unrestricted cash: total asset
 * value in a REIT facility counts unrestricted cash. Only own cash — the
 * account less what is drawn on the line and less tenants' security deposits
 * (restricted, and owed back) — so a draw never raises its own base, and by
 * the time the line is carrying the firm (cash under its balance) cash adds
 * nothing. Total debt is every mortgage and mezz note on those deeds, every
 * construction loan and the facility. Notes and the fund interest are not in
 * the base — equity in an unconsolidated vehicle whose own debt is excluded
 * too. A JV or syndicated deed is consolidated at 100% on both sides, the way
 * a facility consolidates controlled subsidiaries.
 */
function lineBase(s: GameState, parcels: ParcelTable): { gav: number; debt: number; free: number; land: number; equity: number } {
  const reviewM = s.loc?.reviewM ?? -1;
  const rv = s.loc?.reviewVals;
  let gav = 0, debt = 0, free = 0, land = 0, equity = 0, deposits = 0;
  for (const h of Object.values(s.holdings)) {
    if (purseOf(s, h) === "fund") continue;
    for (const t of h.tenants) deposits += t.deposit ?? 0;
    const v = ownedHoldingValue(s, parcels, h);
    const fresh = (h.boughtM ?? 0) > reviewM || (h.deliveredM ?? -1) > reviewM;
    const r = rv?.[h.bbl];
    gav += r !== undefined && !fresh ? r : v;
    const owed = (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
    debt += owed;
    const rec = resolveRec(parcels, s, h.bbl);
    if (rec && (rec.class === "land" || !rec.bldgArea) && !h.groundLeased) { land += v; continue; }
    const ds = (h.loan?.monthlyPmt ?? 0) * 12 + (h.mezz?.monthlyPmt ?? 0) * 12;
    // THE COVERAGE TEST READS A YEAR (playtest 2026-12-07: "line of credits
    // appearing and disappearing"). It read this month's rent roll
    // annualised, so a tenant's free-rent month, a lease starting or one
    // ending moved the limit by half or more with nothing else changed
    // (measured, conserve bot seed 3: 19 swings over 30% in 15 years, 7 with
    // no deed, debt or review behind them). The mortgages' own coverage
    // covenant reads the deed's trailing twelve months as booked
    // (debt.ts covenantNoiYr, sourced there); the line reads the same.
    free += (rec ? covenantNoiYr(s, rec, h) : ownedHoldingNoiYr(s, parcels, h)) - ds;
    if (!s.facility?.bbls.includes(h.bbl)) equity += Math.max(0, v - owed);
  }
  for (const d of Object.values(s.developments ?? {})) {
    if (purseOf(s, s.holdings[d.bbl]) === "fund") continue;
    gav += Math.max(0, (d.equitySpent ?? 0) + (d.drawn ?? 0) - (d.reserveUsed ?? 0));
    debt += d.loanBalance ?? 0;
  }
  debt += s.facility?.balance ?? 0;
  gav += Math.max(0, s.cash - (s.loc?.balance ?? 0) - deposits);
  return { gav, debt, free, land, equity };
}

/**
 * The line is not a constant. A bank sizes a revolver to its covenant AND to
 * its own appetite, and its appetite disappears in exactly the quarter you
 * need the money. Cutting the advance with the credit cycle is what turns a
 * downturn from an inconvenience into a doom loop: values fall, so the room
 * under the leverage covenant falls, so the over-advance gets called, so you
 * sell into the bid you least wanted to hit.
 *
 * This is the single most important thing a levered owner has to survive, and
 * without it the whole game had no way to lose.
 */
/**
 * The line's three sizes, for the screen (playtest M4): `room` under the
 * leverage covenant, `serviceable` what income after the mortgages carries,
 * `floor` the share of equity the relationship floor guarantees. The limit is
 * the lesser of the first two or the floor, whichever is greater; `binding`
 * names which of them set it.
 */
export interface LineSizes { room: number; serviceable: number; floor: number; floorShare: number }
function lineSizing(s: GameState, parcels: ParcelTable): {
  gav: number; debt: number; lev: number; cut: number; limit: number; binding: "leverage" | "coverage" | "receiver" | "equity";
  sizes: LineSizes | null;
} {
  // THE LINE IS SIZED AT ITS ANNUAL REVIEW (2026-11-11). A bank re-underwrites
  // a corporate revolver's borrowing base once a year off the financials it is
  // given, not off this month's marks — so one bad quarter does not call a
  // borrower's line in the middle of a slump (the fire-sale loop: marks fall,
  // lines shrink, owners sell, marks fall). The review's values are set in
  // tickLoc; sponsor standing and the bank's own appetite still cut at once.
  const b = lineBase(s, parcels);
  const ci = s.econ.creditIdx ?? 1;
  // The revolver is the most relationship-dependent money on the balance
  // sheet, so it is the first thing a bank pulls when your name goes bad —
  // and it is pulled at exactly the moment the rest of the stack needs it.
  const st = sponsorStanding(s);
  // AND THE BANK'S OWN BALANCE SHEET, the same multiplier every one of its
  // term sheets carries (pricing.appetiteAdvance). A receiver does not
  // advance: the commitment is repudiated, the drawn balance stands as it is
  // (a receiver collects a performing loan, it does not call it), and there
  // is no headroom until the line is repaid and rewritten elsewhere.
  const bank = lineLender(s);
  const appFac = bank ? appetiteAdvance(bank.appetite) : 1;
  const cut = Math.max(0.35, Math.min(1.15, ci)) * (1 - Math.min(0.6, 1.6 * st.advanceCut)) * appFac;
  // THE COVENANT IS A CEILING, AND IT IS FIXED. A loose market, a good name
  // or a flush bank cannot lift total leverage past what the facility
  // agreement allows; they only stop cutting under it. The credit cycle,
  // standing and appetite still take the line down (owner, 2026-11-27:
  // "keeping the existing credit/appetite/standing factors") — and they take
  // it down the way they always did, as a share of what the bank would
  // otherwise advance: the commitment it will extend under the covenant, not
  // the covenant's own ratio. The ratio is written into the agreement for the
  // life of the facility; what a lender cuts in a crunch is availability.
  // Cutting the ratio instead (60% × the cut) amplified every move: at a
  // 0.9 cut a book at 55% leverage lost its whole line in one month, which is
  // the mid-slump call the annual review above exists to stop.
  const lev = LOC_LTV;
  const k = Math.min(1, cut);
  if (bank?.failedM !== undefined) {
    return { gav: b.gav, debt: b.debt, lev, cut: k, limit: Math.max(0, Math.round(s.loc?.balance ?? 0)), binding: "receiver", sizes: null };
  }
  // ...AND IT HAS TO BE SERVICED (2026-10-14). The leverage covenant alone let
  // a book of empty buildings and dirt marked up on paper carry a revolver its
  // income could not pay a month of — and the line was drawn automatically to
  // cover every shortfall. A street firm's line is the lesser of its covenant
  // and what its income will carry (rivals.ts lineRoom); a corporate revolver
  // has the same pair of tests, leverage AND coverage. Income after the
  // mortgages must cover the line's interest 1.25 times, and the dirt gets the
  // land desk's borrowing base — a third of its value — because land carries
  // debt on value, not on income.
  //
  // THE BUILDINGS' OWN VALUE IS A FLOOR UNDER THE COVERAGE TEST (owner, Oct
  // 2026: "the line of credit should be giving you more"). A young firm with
  // millions in unlevered buildings that have not let yet had a line of a
  // third of its dirt and nothing else: coverage reads income, and there was
  // none. A bank lends against the equity in its borrower's real estate as
  // well as against its rent — the same third the land desk advances on dirt,
  // on the equity above each building's own mortgage and mezz. Deeds pledged
  // to the facility are the facility's collateral and do not count twice.
  // Cash is deliberately not in the base: the line is drawn to cover cash
  // shortfalls, so a base that fell as cash was spent would call the line at
  // the moment it was being used.
  const rate = Math.max(1, (s.econ.indexRate ?? 5) + LOC_SPREAD) / 100;
  const serviceable = (Math.max(Math.max(0, b.free) / (1.25 * rate), b.equity / 3) + b.land / 3) * appFac;
  const room = k * (lev * b.gav - b.debt);
  // A FLOOR OF 10-30% OF YOUR UNENCUMBERED REAL ESTATE (owner, 2026-12-01:
  // "make it so your line of credit always has at least 10-30% of your value.
  // It bothers me when I can't sign leases but have a ton of net worth").
  // A GAME-DESIGN FLOOR, stated as one, in the shape a relationship bank's
  // revolver takes: a share of the equity in the deeds it can look to (the
  // buildings' value over their own mortgages, and the dirt), 30% when credit
  // is open, falling to 10% at the deepest crunch the cut reaches.
  const floorShare = 0.10 + 0.20 * Math.max(0, Math.min(1, (k - 0.35) / 0.65));
  // ...and never past the leverage covenant: the floor stands in for the
  // income test (what a cash-poor owner with equity was failing), not for
  // the loan-to-value ceiling the facility is written on (test/covenant-ltv.mjs)
  const floor = Math.min(floorShare * (b.equity + b.land), Math.max(0, room));
  const tested = Math.min(room, serviceable);
  const limit = Math.max(0, Math.round(Math.max(tested, floor)));
  return { gav: b.gav, debt: b.debt, lev, cut: k, limit, binding: floor > tested ? "equity" : room <= serviceable ? "leverage" : "coverage",
    sizes: { room: Math.round(room), serviceable: Math.round(serviceable), floor: Math.round(floor), floorShare } };
}

/** The line's limit — see lineSizing. */
export function locLimit(s: GameState, parcels: ParcelTable): number {
  return lineSizing(s, parcels).limit;
}

/**
 * THE COVENANT, FOR THE SCREEN: gross asset value, the debt ahead of the line,
 * the leverage ceiling today, the limit, and total leverage with the line as
 * drawn — (debt + line) ÷ assets, the ratio the covenant is written on.
 */
export function lineCovenant(s: GameState, parcels: ParcelTable): {
  gav: number; debt: number; lev: number; cut: number; limit: number; leverage: number; binding: "leverage" | "coverage" | "receiver" | "equity";
  sizes: LineSizes | null;
} {
  const z = lineSizing(s, parcels);
  const total = z.debt + (s.loc?.balance ?? 0);
  return { ...z, leverage: z.gav > 0 ? total / z.gav : (total > 0 ? Infinity : 0) };
}

/**
 * Undrawn room on the line. Cached for the current (state, month, cash, drawn)
 * tuple because `fundableNow` / `fundCashNeed` can be asked once per loan per
 * month and each call used to re-walk the whole book through `netWorth`.
 */
let _locAvailCache: {
  s: GameState; month: number; cash: number; locBal: number; avail: number;
} | null = null;

/**
 * THE MEMO CROSSES WITH A STEP (RUST_PORT_PLAN.md, the month in Rust). It is module memory, outside the state, and
 * it does not forget a deed's value moving: one deed's tickLoan can leave it for the next deed's. A step run in Rust
 * is handed it and hands back the one it leaves (test/rs-shadow.mjs, test/rs-drive.mjs). [month, cash, line, room]
 * when it is this state's, else null. No rule reads these.
 */
export function locMemoOf(s: GameState): [number, number, number, number] | null {
  const hit = _locAvailCache;
  return hit && hit.s === s ? [hit.month, hit.cash, hit.locBal, hit.avail] : null;
}
export function setLocMemo(s: GameState, m: readonly [number, number, number, number] | null): void {
  _locAvailCache = m ? { s, month: m[0], cash: m[1], locBal: m[2], avail: m[3] } : null;
}

export function locAvailable(s: GameState, parcels: ParcelTable): number {
  const locBal = s.loc?.balance ?? 0;
  const hit = _locAvailCache;
  if (
    hit && hit.s === s && hit.month === s.month
    && hit.cash === s.cash && hit.locBal === locBal
  ) return hit.avail;
  const avail = Math.max(0, locLimit(s, parcels) - locBal);
  _locAvailCache = { s, month: s.month, cash: s.cash, locBal, avail };
  return avail;
}

/**
 * DRAW THE LINE TO COVER A CASH NEED, THEN TAKE THE MONEY.
 *
 * Debt service and shortfalls used to look only at `s.cash`. A firm with an
 * undrawn revolver and a weak building therefore walked into foreclosure with
 * the line sitting unused — the exact wrong-number the owner reported (huge
 * cash flow / liquidity, one property filed on over a payment the firm could
 * trivially fund).
 *
 * Order is the real one: operating cash first, then the line (when allowed),
 * then whatever is still unpaid is unpaid. Workout cures (including covenant
 * equity cures) may draw the line — a sponsor who can reinstate from the
 * revolver does not lose the building. Pass `allowLoc: false` only for true
 * cash-only calls that are not about keeping a deed. LOC draws are NOT booked
 * to `borrowed` — that bucket is mortgage/facility principal; conserve already
 * sees the revolver through `Δloc.balance`. Returns the dollars successfully
 * funded (and already deducted from cash).
 */
export function fundCashNeed(
  s: GameState, parcels: ParcelTable, amount: number,
  opts?: { allowLoc?: boolean },
): number {
  const allowLoc = opts?.allowLoc ?? true;
  const need = Math.max(0, Math.ceil(amount));
  if (need <= 0) return 0;
  if (!s.loc) s.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  // A NEGATIVE BALANCE IS A HOLE THE LINE HAS TO FILL AS WELL. Drawing only
  // `need` into an account already $X overdrawn left it still overdrawn, paid
  // nothing, and reported the facility cheque "short" with millions undrawn —
  // for a month or two, until month-end `coverCashShortfall` filled the hole
  // the draw here should have. Draw for the hole and the payment together, and
  // when the line cannot cover both, the payment has first call on the draw:
  // the note gets paid and the hole stays where it was.
  const cash0 = Math.floor(s.cash);
  const short = Math.max(0, need - cash0);
  let drawn = 0;
  if (short > 0 && allowLoc) {
    const draw = Math.min(short, locAvailable(s, parcels));
    if (draw > 0) {
      s.loc.balance += draw;
      s.loc.drawnTotal += draw;
      s.cash += draw;
      unpark(s, draw);
      drawn = draw;
      _locAvailCache = null; // cash and drawn both moved
    }
  }
  const pay = Math.min(need, Math.max(0, cash0) + drawn);
  if (pay > 0) {
    s.cash -= pay;
    _locAvailCache = null;
  }
  return pay;
}

/**
 * WHAT THE FIRM CAN WRITE A CHEQUE FOR TODAY, split into the two places the
 * money comes from.
 *
 * A revolver IS working capital. A sponsor with an undrawn line does not
 * decline to fix a roof, pay a broker, or file a tax appeal because the
 * operating account is thin that month — they draw, they spend, and idle cash
 * sweeps it back down (`sweepLocIdleCash`). Thirty engine actions refused on
 * `s.cash` alone while the line sat open, which is not a difficulty setting: it
 * is the model failing to know its own balance sheet. The risk stays exactly
 * where it was — the draw costs index+400 every month it is out, it shrinks the
 * room left for the next emergency, and an over-advance when values fall is
 * still a default (`tickLoc`). What goes away is a refusal that no real
 * principal would accept.
 *
 * REFUSE with this. SPEND with `fundCashNeed`/`fundAndBook`. Never both for the
 * same dollars in one action — `fundCashNeed` takes the money as a side effect.
 */
export function spendable(
  s: GameState, parcels: ParcelTable,
  opts?: { allowLoc?: boolean },
): { cash: number; line: number; total: number } {
  const cash = Math.max(0, Math.floor(s.cash));
  const line = (opts?.allowLoc ?? true) ? locAvailable(s, parcels) : 0;
  return { cash, line, total: cash + line };
}

/**
 * HOW THE NEXT CHEQUE SPLITS between cash and the line.
 *
 * Same order as `fundCashNeed`: operating cash first, then the revolver, then
 * a shortfall. The desks quote this so a close that draws the line says so
 * before the button is pressed — "you can afford it" is not the same sentence
 * as "you will be $X into the revolver at index+400".
 */
export function locDrawFor(
  s: GameState, parcels: ParcelTable, need: number,
  opts?: { allowLoc?: boolean },
): { cash: number; draw: number; short: number; rate: number } {
  const n = Math.max(0, Math.ceil(need));
  const cash = Math.min(Math.max(0, Math.floor(s.cash)), n);
  const rest = n - cash;
  const line = (opts?.allowLoc ?? true) ? locAvailable(s, parcels) : 0;
  const draw = Math.min(line, rest);
  return { cash, draw, short: rest - draw, rate: locRate(s) };
}

/** How much the firm can fund right now (cash, plus undrawn line when allowed). */
export function fundableNow(
  s: GameState, parcels: ParcelTable,
  opts?: { allowLoc?: boolean },
): number {
  // One quantity, one answer: the panels quote `spendable`, the engine refuses
  // on `fundableNow`, and both are the same arithmetic.
  return spendable(s, parcels, opts).total;
}

/**
 * SPEND IT AND BOOK IT, in that order, from cash then the line.
 *
 * `fundCashNeed` moves the money; every dollar it moves still needs a ledger
 * entry or `pnpm conserve` calls it a vanishing. Pairing the two here is what
 * stops a converted refusal site from paying a fee off the books — which is
 * exactly how the balloon-gap cheque stayed invisible for years. Returns the
 * dollars that actually cleared, which is what a caller should amortise,
 * credit or announce; a partial payment books partially and no more.
 */
export function fundAndBook(
  s: GameState, parcels: ParcelTable, amount: number,
  cat: keyof Omit<BooksYear, "yr">,
  opts?: { allowLoc?: boolean; bbl?: string; settlesAccrual?: boolean },
): number {
  const paid = fundCashNeed(s, parcels, amount, opts);
  // `bbl` names the deed the cheque is for, so it lands on that deed's equity
  // ledger as well as the firm's books — see GameState.deedCf. A cheque whose
  // cost was accrued onto a deed at its exit names none (types.ts accrueToDeed).
  if (paid > 0) logBooks(s, cat, paid, opts?.bbl, false, opts?.settlesAccrual);
  return paid;
}

/** Cover a negative cash balance from the line — same draw tickLoc used to do alone at month-end. */
/**
 * Draw the revolver into cash, in place, up to what is available. Returns
 * the amount drawn. For engine paths that already hold a mutable state (the
 * leasing desk drawing the line its mandate authorised).
 */
export function drawLineInPlace(s: GameState, parcels: ParcelTable, amount: number): number {
  const draw = Math.min(Math.max(0, Math.ceil(amount)), locAvailable(s, parcels));
  if (!(draw > 0)) return 0;
  if (!s.loc) s.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  s.loc.balance += draw;
  s.loc.drawnTotal += draw;
  s.cash += draw;
  unpark(s, draw);
  _locAvailCache = null;
  return draw;
}

export function coverCashShortfall(s: GameState, parcels: ParcelTable): number {
  if (s.cash >= 0) return 0;
  if (!s.loc) s.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  const need = Math.ceil(-s.cash);
  const draw = Math.min(need, locAvailable(s, parcels));
  if (draw <= 0) return 0;
  s.loc.balance += draw;
  s.loc.drawnTotal += draw;
  s.cash += draw;
  unpark(s, draw);
  _locAvailCache = null;
  // Micro-shorts still draw — a $8k interest hole is real — but they used to
  // spam "Short $0.01M" every month and drown the news while the firm died of
  // a thousand LOC cuts. Announce only when the cheque is big enough to read.
  if (need >= 25_000) {
    const fmt = locMoney;
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `Short ${fmt(need)} — the line covered ${fmt(draw)} at ${locRate(s).toFixed(2)}%.`,
    });
  }
  return draw;
}

export function drawLoc(s: GameState, parcels: ParcelTable, amount: number): { s: GameState; err?: string } {
  const next: GameState = cloneState(s);
  if (!next.loc) next.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  const avail = locAvailable(next, parcels);
  const amt = Math.round(amount);
  if (!Number.isFinite(amt) || amt <= 0) return { s, err: "Name an amount." };
  if (amt > avail) {
    const st = sponsorStanding(next);
    const cov = lineCovenant(next, parcels);
    return {
      s,
      err: (cov.binding === "leverage"
        ? `Total debt is held to ${Math.round(100 * cov.lev)}% of your assets: ${locMoney(cov.debt)} of mortgages, mezz and facility against ${locMoney(cov.gav)} of assets`
          + (cov.cut < 0.995 ? `, and the bank extends ${Math.round(100 * cov.cut)}% of the room under that today,` : "")
          + ` leave ${locMoney(avail)} on the line.`
        : `The line only has ${locMoney(avail)} left — the bank sizes it to what your income after the mortgages will carry.`)
        + (st.mark > 0.3 ? ` The bank cut your advance rate — ${st.label}.` : ""),
    };
  }
  next.loc.balance += amt;
  next.loc.drawnTotal += amt;
  next.cash += amt;
  unpark(next, amt);
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Drew ${locMoney(amt)} on the line at ${locRate(next).toFixed(2)}%. Balance ${locMoney(next.loc.balance)}.`,
  });
  return { s: next };
}

export function repayLoc(s: GameState, amount: number): { s: GameState; err?: string } {
  const next: GameState = cloneState(s);
  if (!next.loc?.balance) return { s, err: "Nothing drawn." };
  const amt = Math.min(Math.round(amount), next.loc.balance, Math.max(0, next.cash));
  if (amt <= 0) return { s, err: "No cash to pay it down with." };
  next.loc.balance -= amt;
  next.cash -= amt;
  parkCash(next, amt);
  next.news.unshift({
    q: next.month, kind: "info",
    text: `Paid ${locMoney(amt)} down on the line. Balance ${locMoney(next.loc.balance)}.`,
  });
  return { s: next };
}

// Monthly: accrue interest, sweep idle cash against the balance, and cover a
// shortfall automatically rather than letting the run die with credit unused.
export function tickLoc(s: GameState, parcels: ParcelTable) {
  if (!s.loc) s.loc = { balance: 0, drawnTotal: 0, interestPaid: 0 };
  // THE ANNUAL REVIEW re-appraises the borrowing base, deed by deed (see
  // lineBase). A save from before the line obeyed its covenant has no deed
  // values, so its first month reviews: a line drawn above the new limit goes
  // through the over-advance path below like any other.
  if (s.loc.reviewM === undefined || s.month - s.loc.reviewM >= 12 || !s.loc.reviewVals) {
    const migrated = s.loc.reviewNw !== undefined && !s.loc.reviewVals;
    const vals: Record<string, number> = {};
    for (const h of Object.values(s.holdings)) {
      if (purseOf(s, h) === "fund" || s.developments?.[h.bbl]) continue;
      vals[h.bbl] = Math.round(ownedHoldingValue(s, parcels, h));
    }
    s.loc.reviewVals = vals;
    s.loc.reviewM = s.month;
    delete s.loc.reviewNw;
    _locAvailCache = null;
    if (migrated) {
      const cov = lineCovenant(s, parcels);
      s.news.unshift({
        q: s.month, kind: "info",
        text: `Your bank re-underwrote the line on total leverage: every mortgage, the facility and the line together `
          + `within ${Math.round(100 * cov.lev)}% of your assets. Limit ${locMoney(cov.limit)}.`,
      });
    }
  }
  // Pin the line to its bank while it is drawn; release it once it is clear.
  if (s.loc.balance > 0 && !s.loc.lender) s.loc.lender = lineLender(s)?.name;
  else if (s.loc.balance <= 0 && s.loc.lender) delete s.loc.lender;
  const rate = locRate(s);

  if (s.loc.balance > 0) {
    const interest = Math.round((s.loc.balance * rate) / 100 / 12);
    s.cash -= interest;
    s.loc.interestPaid += interest;
    logBooks(s, "debtSvc", interest);
  }

  // a shortfall draws the line before it becomes insolvency (also called
  // earlier in the month, before workouts escalate — idempotent if already covered)
  coverCashShortfall(s, parcels);
  // idle cash pays the most expensive money down first
  sweepLocIdleCash(s);

  // a shrinking portfolio can put you over the line; the lender wants it back
  const over = s.loc.balance - locLimit(s, parcels);
  if (over > 0) {
    // THE MORTGAGES ARE PAID FIRST. This handed the bank every dollar in the
    // account, so a firm whose net worth dipped under its line cleared part of
    // the over-advance and then missed next month's mortgage payments — with
    // the line already maxed there was nothing to draw them from. A missed
    // mortgage puts a specific deed on the road to foreclosure; an
    // over-advance that runs a little longer accrues default interest and
    // starts the same insolvency clock it always did. No sponsor trades the
    // first for the second, so one month of scheduled debt service stays in
    // the account and only what is above it goes to the line.
    const holdBack = monthlyDebtService(s);
    const pay = Math.min(over, Math.max(0, s.cash - holdBack));
    if (pay > 0) {
      // Called back by the bank, not parked: this headroom no longer exists.
      s.loc.balance -= pay;
      s.cash -= pay;
      if (s.loc.parked) s.loc.parked = Math.min(s.loc.parked, s.loc.balance);
      _locAvailCache = null;
    }
    const stillOver = s.loc.balance - locLimit(s, parcels);
    if (stillOver > 1000) {
      // The bank does not accept "I'll pay you when a building sells." An
      // over-advance the borrower cannot clear in cash is a default on the
      // revolver, and it starts the insolvency clock like any other.
      s.locOverMs = (s.locOverMs ?? 0) + 1;
      s.news.unshift({
        q: s.month, kind: "warn",
        text: s.locOverMs >= 3
          ? `The line has been over-advanced for ${s.locOverMs} months. The bank wants ${locMoney(stillOver)} back and has stopped asking politely.`
          : `The line is over-advanced — the bank wants ${locMoney(stillOver)} back.`,
      });
      // After a quarter the shortfall is treated as cash owed — earlier than
      // the old six-month grace, because playthroughs showed firms dying on
      // micro-LOC while the street still said "expansion." Teeth belong here.
      //
      // AND IT IS A PAYMENT, SO IT GOES ON THE BOOKS. This took the cash and
      // told nobody: consecutive months of an over-advanced line moved money
      // out of the firm with no entry behind it, and `pnpm conserve` calls
      // that vanishing. It is default interest on a revolver the borrower
      // cannot clear — debt service, the expensive kind.
      //
      // AT A DEFAULT RATE, NOT A QUARTER OF THE HOLE A MONTH. This charged 25%
      // of the over-advance every month from the third — 300% a year, never
      // reducing the balance, and the charge cut net worth, which cut the
      // limit, which grew the over-advance. Measured: debt service $0.65M →
      // $3.2M a month on a $14.4M line over three years, net worth $28.9M →
      // −$117.8M. That was a thumb on the scale ("teeth"), not a price. A
      // revolver in default accrues the contract rate plus a default margin
      // (commonly +2–5% a year in the loan agreement; 5% here) on the amount
      // in default; the lender's remedy is the collateral, which is the
      // insolvency clock this default already starts.
      if (s.locOverMs >= 3) {
        const penalty = Math.round(stillOver * LOC_DEFAULT_MARGIN / 12);
        s.cash -= penalty;
        logBooks(s, "debtSvc", penalty);
      }
    } else s.locOverMs = 0;
  }
}
