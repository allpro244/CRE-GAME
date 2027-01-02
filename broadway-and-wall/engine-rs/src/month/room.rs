//! A firm's money for one more deal, and the record its investors read
//! (RUST_PORT_PLAN.md phase 3, the bid round's pieces): reputation.ts
//! `rivalBand` (the record it is scored on), rivals.ts `sponsorShareOf`,
//! `dealLtvCap`, `dealCallable`, `callForShort`, plans.ts `buildEquityOf` and
//! dev.ts `openConstructionDesks`. Each is the TypeScript function of the same
//! name, line for line, its operations in the same order. Read only.

use crate::fmath::{cbrt, log2};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use super::tables as T;
use std::sync::{atomic::{AtomicU32, Ordering}, Mutex, OnceLock};
use super::{bidder, lenders, mind};

/// One piece of evidence on a firm's record (reputation.ts Evidence): its month, weight, size and whether
/// investors were in it.
pub(super) struct Ev { pub m: f64, pub ev: f64, pub size: f64, pub investor: bool,
    /// a loss on the firm's own money: the size it is weighed by, as yours is (reputation.rs Ev)
    pub thin: f64 }

/// reputation.ts priceLevel.
pub(super) fn price_level(e: &Econ) -> f64 { e.priceLevel.map_or(1.0, |v| v.0) * e.cpi.map_or(1.0, |v| v.0) }

/// reputation.ts outcomeEvidence.
pub(super) fn outcome_evidence(actual: Option<f64>, pitch: Option<f64>, multiple: f64) -> f64 {
    if multiple < 0.4 { return -60.0; }
    if multiple < 0.7 { return -45.0; }
    if multiple < 0.9 { return -30.0; }
    if multiple < 1.0 { return -20.0; }
    let (Some(a), Some(p)) = (actual, pitch) else { return 4.0 };
    if !a.is_finite() || !p.is_finite() { return 4.0; }
    let d = a - p;
    if d >= 0.05 && multiple >= 1.8 { return 8.0; }
    if d >= 0.02 { return 6.0; }
    if d > -0.02 { return 4.0; }
    if d > -0.05 { return -8.0; }
    -15.0
}

/// reputation.ts ownMoneyEvidence.
pub(super) fn own_money_evidence(multiple: f64) -> f64 {
    if multiple < 1.0 { return outcome_evidence(None, None, multiple); }
    if multiple >= 2.5 { return 8.0; }
    if multiple >= 1.6 { return 6.0; }
    4.0
}

/// reputation.ts sizeWeight.
pub(super) fn size_weight(equity: f64, level: f64) -> f64 {
    if equity > 0.0 { cbrt(equity / (T::REF_EQUITY * max(1e-6, level))) } else { 0.0 }
}

/// reputation.ts concentration.
pub(super) fn concentration(share: f64, promised: bool) -> f64 {
    let c = 0.6 + 1.4 * min(1.0, max(0.0, share));
    if promised { max(1.0, c) } else { c }
}

/// reputation.ts marketIndex: office rent over office cap at month m (the last history point by then).
fn market_index(s: &GameState, m: f64) -> Option<f64> {
    let mut best: Option<&EconHistoryPoint> = None;
    for p in &s.econ.history { if p.q.0 <= m { best = Some(p); } else { break; } }
    let b = best?;
    if !(b.capOffice.0 > 0.0) || !(b.rentOffice.0 > 0.0) { return None; }
    Some(b.rentOffice.0 / b.capOffice.0)
}

/// reputation.ts faultMult.
pub(super) fn fault_mult(s: &GameState, from_m: f64, to_m: f64) -> f64 {
    match (market_index(s, from_m), market_index(s, to_m)) {
        (Some(a), Some(b)) if a != 0.0 && b != 0.0 && b / a <= 0.9 => 0.5,
        _ => 1.0,
    }
}

/// reputation.ts rivalEvidence.
pub(super) fn rival_evidence(s: &GameState, r: &Rival) -> Vec<Ev> {
    let mut out: Vec<Ev> = Vec::new();
    let level = price_level(&s.econ);
    if r.bornM.0 <= 0.0 {
        let eq_now = max(0.0, r.aum.map_or(0.0, |v| v.0) - r.debt.0 + r.cash.0);
        let first_eq = max(0.0, match r.eqHist.as_ref() { Some(h) if !h.is_empty() => h[0].1 .0, _ => eq_now });
        let implied = implied_deals(first_eq, level);
        let size = size_weight(0.15 * first_eq, level);
        let mut i = 1.0;
        while i <= implied { out.push(Ev { m: -36.0 * i, ev: 4.0 * size, size, investor: false, thin: 0.0 }); i += 1.0; }
    }
    let rows: &[RivalRealisedItem] = r.realised.as_deref().unwrap_or(&[]);
    let ledger_of = |d: &'_ RivalRealisedItem| -> Option<(f64, f64)> {
        if d.lp == Some(true) { return None; }
        let c = d.deedCf.as_ref()?;
        if c.trusted.is_some_and(|t| t.0 != 0.0 && !t.0.is_nan()) { Some((c.r#in.0, c.out.0)) } else { None }
    };
    let eq_of = |d: &RivalRealisedItem| ledger_of(d).map_or(d.eq.0, |l| l.0);
    let mut managed = 0.0;
    for d in rows { managed += eq_of(d); }
    for d in rows {
        let led = ledger_of(d);
        let lp = d.lp == Some(true);
        // the firm's own money, and its own choice to sell
        let own_choice = !lp && d.forced != Some(true) && !d.mult.is_some_and(|m| m.0 == 0.0);
        let size = size_weight(eq_of(d), level);
        let mut ev = match led {
            Some((i, o)) => {
                let e = own_money_evidence(o / i);
                if d.forced == Some(true) || d.mult.is_some_and(|m| m.0 == 0.0) { min(e, -8.0) } else { e }
            }
            None => match d.mult {
                Some(m) => outcome_evidence(d.irr.map(|x| x.0), d.pitch.map(|x| x.0), m.0),
                None => if d.forced == Some(true) { -8.0 } else { 4.0 },
            },
        };
        if ev > 0.0 { ev *= size; } else {
            if !lp { ev *= size; }
            ev *= fault_mult(s, d.m.0 - 36.0, d.m.0);
            let c = concentration(eq_of(d) / max(1.0, managed), lp);
            ev *= if own_choice { min(1.0, c) } else { c };
            if lp || led.is_some() { ev *= 0.85; }
        }
        ev *= if lp { 1.0 } else { T::OWN_WEIGHT };
        out.push(Ev { m: d.m.0, ev, size: if ev > 0.0 { size } else { 0.0 }, investor: lp, thin: if ev < 0.0 && own_choice { size } else { 0.0 } });
    }
    if played(s) { still_held(s, r, level, managed, &mut out); }
    for h in r.heritage.as_deref().unwrap_or(&[]) { out.push(Ev { m: h.m.0, ev: h.ev.0, size: h.size.0, investor: false, thin: 0.0 }); }
    if r.stressMs.map_or(0.0, |v| v.0) >= 6.0 {
        out.push(Ev { m: s.month.0, ev: -15.0 * fault_mult(s, s.month.0 - 36.0, s.month.0), size: 0.0, investor: false, thin: 0.0 });
    }
    out
}

/// WHAT IT STILL OWNS COUNTS, AS YOURS DOES (reputation.rs player_evidence, the same rules and sizes): each building of its own
/// money held two years or more, at its last appraisal, and what its own returns have made of what it started with. A
/// competitor was judged on its sales alone, so a builder that had grown 25 times over by keeping what it built was known for
/// the few buildings it had let go badly. Outside money it has raised is no part of its growth: that is read off its return.
fn still_held(s: &GameState, r: &Rival, level: f64, managed: f64, out: &mut Vec<Ev>) {
    use super::reputation::{UNREALISED_MIN_Y, UNREALISED_WEIGHT};
    let month = s.month.0;
    let held: Vec<(f64, f64, f64)> = r.bbls.iter().filter_map(|b| {
        let from = r.heldSince.as_ref()?.get(b)?.0;
        let l = r.deedCf.as_ref()?.get(b)?;
        if l.pooled.is_some() || l.stamp.is_some() || !l.from.is_some_and(|f| f.0 <= from) { return None; }
        let (mut inn, mut back) = (0.0, 0.0);
        for w in l.cf.chunks(2) { if w[1].0 < 0.0 { inn -= w[1].0; } else { back += w[1].0; } }
        if !(inn > 0.0) { return None; }
        let debt = s.cityLoans.as_ref().and_then(|x| x.get(b)).filter(|x| x.obligorId == r.id).map_or(0.0, |x| x.balance.0);
        let now = max(0.0, r.marks.as_ref()?.get(b)?.v.0 - debt);
        Some((inn, (back + now) / inn, (month - from) / 12.0))
    }).collect();
    let book = held.iter().fold(0.0, |a, x| a + x.0);
    for (inn, mult, years) in held {
        if years < UNREALISED_MIN_Y || (0.9..1.0).contains(&mult) { continue; }
        let size = size_weight(inn, level);
        let mut ev = own_money_evidence(mult) * size * UNREALISED_WEIGHT * T::OWN_WEIGHT;
        if ev <= 0.0 { ev *= fault_mult(s, month - years * 12.0, month) * min(1.0, concentration(inn / max(1.0, managed + book), false)); }
        out.push(Ev { m: month, ev, size: if ev > 0.0 { size * UNREALISED_WEIGHT } else { 0.0 }, investor: false, thin: if ev < 0.0 { size * UNREALISED_WEIGHT } else { 0.0 } });
    }
    let start = max(0.0, r.eqHist.as_ref().and_then(|h| h.first()).map_or_else(|| super::rivalbook::raw_eq(r), |h| h.1 .0));
    let grown = start * r.record.as_ref().map_or(1.0, |x| x.idx.0);
    let fill = if grown > start { max(0.0, implied_deals(grown, level) - implied_deals(start, level)) } else { 0.0 };
    let size = size_weight(0.15 * grown, level);
    let mut i = 0.0;
    while i < fill { out.push(Ev { m: month, ev: 4.0 * size * T::OWN_WEIGHT, size, investor: false, thin: 0.0 }); i += 1.0; }
}
/// The deals a firm of this worth must have done.
pub(super) fn implied_deals(eq: f64, level: f64) -> f64 { if eq > T::REF_EQUITY * level { min(10.0, (2.0 * log2(eq / (T::REF_EQUITY * level))).floor()) } else { 0.0 } }

/// reputation.ts rivalBand: its band at the last quarterly ranking, or the floor its own record allows.
pub fn rival_band(s: &GameState, r: &Rival) -> &'static str {
    if let Some(b) = s.reputation.as_ref().and_then(|x| x.street.as_ref()).and_then(|st| st.get(&r.id)) { return b.as_str(); }
    super::reputation::record_band(rival_evidence(s, r), s.month.0)
}

/// rivals.ts raisesByDeal: the firm's kind of money raises deal by deal.
pub(super) fn raises_by_deal(r: &Rival) -> bool {
    let pool = match &r.mind { Some(m) => T::get(T::CAPITAL_POOL, m.capital.as_str()), None => T::get(T::CAPITAL_POOL, &mind::source_of(r)) };
    pool == Some("deal")
}

/// rivals.ts sponsorShareOf: the sponsor's own share of a deal's equity (1: no partners).
pub fn sponsor_share_of(s: &GameState, r: &Rival) -> f64 {
    if !raises_by_deal(r) { return 1.0; }
    if s.rivalDealTerms != Some(true) { return T::SPONSOR_COINVEST; }
    let per = T::get(T::BAND_PER_OWN, rival_band(s, r)).unwrap();
    if per > 0.0 { 1.0 / (1.0 + per) } else { 1.0 }
}

/// dev.ts openConstructionDesks: the construction desks open today (name, cap, appetite).
pub fn open_construction_desks(s: &GameState) -> Vec<(&'static str, f64, f64)> {
    T::CONSTRUCTION_DESK_CAP.iter().map(|&(n, cap)| (n, cap, lenders::lender_appetite(s, n))).filter(|d| d.2 >= 0.12).collect()
}

/// plans.ts buildEquityOf: a scheme's equity past the price, at the firm's own share.
pub fn build_equity_of(s: &GameState, r: &Rival, build: f64) -> f64 {
    if !(build > 0.0) { return 0.0; }
    let mut ltc = 0.0;
    for d in open_construction_desks(s) { ltc = max(ltc, d.1); }
    let ltc = min(ltc, mind::job_ltv(&mind::mind_of(s, r)));
    build * (1.0 - ltc) * sponsor_share_of(s, r)
}
/// THE SITES A FIRM ALREADY HAS COME FIRST. The equity its other sites still need before each can start: every lot it holds
/// that it would build on, and every site it has signed for, with what it still owes on the ground. A job under way is in
/// the year's bills (firmbills.rs committed_equity), and a lot it has up for sale needs nothing. A construction lender has
/// the equity shown before it closes, against "any actual or contingent liabilities" of the sponsor's (OCC Comptroller's Handbook, Commercial
/// Real Estate Lending, version 2.0, 2022, the borrower's global cash flow and equity), so the same dollar cannot stand
/// behind two sites. Each lot used to be read alone: at year 10 Great City's firms held sites needing nine times their cash.
pub fn sites_equity(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival, except: Option<&str>) -> f64 {
    let Some(mk) = lp.market() else { return 0.0 };
    if mind::mind_of(s, r).build == BuildMode::None { return 0.0; }
    let needs = |b: &str| -> f64 {
        // (most of a firm's deeds are buildings, which need none of it: told from the lot, before its record is made)
        if super::lots::built_on(s, b) == Some(true) {
            debug_assert!(recs(b).is_none_or(|x| x.class != AssetClass::Land && x.bldgArea.0 > 0.0), "{b} is a site");
            return 0.0;
        }
        recs(b).filter(|x| (x.class == AssetClass::Land || !(x.bldgArea.0 > 0.0)) && x.lotArea.0 > 0.0)
            .and_then(|rec| super::firmplans::cost_to_build(s, r, &rec, mk)).map_or(0.0, |c| build_equity_of(s, r, c))
    };
    let all = memo_of(s, r, Kept::Sites, || {
        let jobs = jobs_of(s, &r.id);
        let held = with_tape(s, r.bbls.len(), |listed| r.bbls.iter().map(|b| b.as_str())
            .filter(|b| !jobs.iter().any(|j| j.bbl == *b) && !listed(b)).fold(0.0, |a, b| a + needs(b)));
        plans_of(s, &r.id).into_iter().filter(|pl| !super::landclose::has_deed(s, pl)).fold(held, |a, pl| {
            a + needs(&pl.bbl) + pl.contract.as_ref().map(super::landclose::signed_for).map_or(0.0, |(px, dep)| max(0.0, px - dep)) * sponsor_share_of(s, r)
        })
    });
    // (the lot asked about, where it is one of them)
    match except { Some(b) if r.bbls.iter().any(|x| x == b) && !s.listings.iter().any(|l| l.bbl == b) => max(0.0, all - needs(b)), _ => all }
}
/// The equity a firm's schemes on file still need: the site where it is signed for and not paid, and the building.
fn schemes_equity(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival, except: &str) -> f64 {
    let Some(mk) = lp.market() else { return 0.0 };
    let need = |pl: &GameStateCityPlansItem| -> f64 {
        let build = recs(&pl.bbl).and_then(|rec| super::firmplans::cost_to_build(s, r, &rec, mk)).map_or(0.0, |c| build_equity_of(s, r, c));
        let owed = if super::landclose::has_deed(s, pl) { 0.0 } else { pl.contract.as_ref().map(super::landclose::signed_for).map_or(0.0, |(px, dep)| max(0.0, px - dep)) };
        build + owed * sponsor_share_of(s, r)
    };
    let plans = plans_of(s, &r.id);
    let all = memo_of(s, r, Kept::Schemes, || plans.iter().fold(0.0, |a, pl| a + need(pl)));
    match plans.iter().find(|pl| pl.bbl == except) { Some(pl) => max(0.0, all - need(pl)), None => all }
}
/// Whether the game is being played: not the two years a town lives before it, nor the day it opens.
pub(super) fn played(s: &GameState) -> bool { s.month.0 > 0.0 }
/// The equity a buyer keeps in hand past the price. One with a plan to build: the scheme's own, after its other sites'. Any
/// other: what its schemes on file still need. It kept nothing for them, so a builder with a site signed for
/// spent the building's money on something else for sale, and could not start (24 of 45 starts that still paid, over three
/// small towns and 25 years). (Until the game opens it is kept the old way: opening land prices are on hold.)
pub fn build_keep(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival, build: f64, bbl: &str) -> f64 {
    if !(build > 0.0) { return if played(s) { schemes_equity(s, lp, recs, r, bbl) } else { 0.0 }; }
    build_equity_of(s, r, build) + sites_equity(s, lp, recs, r, Some(bbl))
}

/// rivals.ts dealLtvCap: the leverage the firm puts on a deal.
pub fn deal_ltv_cap(s: &GameState, r: &Rival) -> f64 {
    let m = mind::mind_of(s, r);
    max(0.0, min(min(m.ltvTarget.0, m.ltvMax.0), super::fundlimits::firm_ltv(r)))
}

/// What a lender ordinarily puts on a building, and the least such a loan averages. Of the buildings institutions hold
/// (NCREIF, third quarter of 2026), 55% by value carry a loan, those near 50% of what they are worth, for 27% over all of
/// them; the average on the ones with a loan has run from 41% (2016) to 66% (2009).
/// https://ncreif.org/__static/jdj5jdewjhpevzdobzhqsg9drnuvmlho/3Q2026-NCREIF-Data-Review-Webinar-Slides.pdf
pub const WHOLE_LOAN: f64 = 0.5;
const LEAST_WHOLE_LOAN: f64 = 0.41;
/// How a firm borrows on its buildings. One that aims at an ordinary mortgage's share or more puts its target on each. One
/// that aims lower takes an ordinary loan on some and none on the rest, so its whole book holds the target: a small loan on
/// every building would cost each its own closing and tie each to a lender.
#[derive(Clone, Copy)]
pub struct Borrows { target: f64, most: f64, debt: f64, assets: f64,
    /// the part of a closing's costs that does not move with the price (closingcost.rs)
    bill: f64 }
pub fn borrows(s: &GameState, r: &Rival) -> Borrows {
    Borrows { target: deal_ltv_cap(s, r), most: mind::mind_of(s, r).ltvMax.0, debt: max(0.0, r.debt.0), assets: r.aum.map_or(0.0, |v| max(0.0, v.0)), bill: super::closingcost::bill(s) }
}
impl Borrows {
    /// A firm's on the first day, before any of its buildings has a loan: its dealt leverage, inside its mandate's most.
    pub fn opening(s: &GameState, r: &Rival) -> Borrows { Borrows { target: r.targetLtv.0, most: max(r.targetLtv.0, mind::mind_of(s, r).ltvMax.0), debt: 0.0, assets: 0.0, bill: super::closingcost::bill(s) } }
    /// The share it borrows on a building at `price`, new to its book.
    pub fn on_new(&self, price: f64) -> f64 { self.share(price, self.assets + max(0.0, price)) }
    /// The share it borrows on a building worth `v` it holds already, `owed` of its debt on it today.
    pub fn on_held(&self, v: f64, owed: f64) -> f64 { Borrows { debt: max(0.0, self.debt - owed), ..*self }.share(v, max(self.assets, v)) }
    fn share(&self, price: f64, assets: f64) -> f64 {
        if self.target >= LEAST_WHOLE_LOAN || !(self.target > 0.0) || !(price > 0.0) { return self.target; }
        // an ordinary loan where it leaves the book nearer the target than none would, inside the most it may owe
        let room = self.target * assets - self.debt;
        if room < WHOLE_LOAN * price / 2.0 { return 0.0; }
        max(0.0, min(WHOLE_LOAN, (self.most * assets - self.debt) / price))
    }
    /// THE MOST IT CAN PAY with `avail` in equity, where a lender goes to `debt_a` of the price and `debt_cap` in all:
    /// each price on the loan it takes at that price (on_new), up to `upto` where it asks about no more than that. Asked
    /// whether it borrows at the seller's ask, or at the most the building is worth to it, a firm that takes a loan on the
    /// smaller purchase it has the money for was told to pay that in cash.
    pub fn reach(&self, avail: f64, debt_a: f64, debt_cap: f64, upto: f64) -> f64 {
        let avail = max(0.0, avail - self.bill);
        if self.target >= LEAST_WHOLE_LOAN || !(self.target > 0.0) { return lent_price(avail, min(debt_a, self.target), debt_cap); }
        let pays = |p: f64| lent_equity(p, min(debt_a, self.on_new(p)), debt_cap) <= avail * (1.0 + 1e-9);
        let (lent, cash) = (self.lent(avail, debt_a, debt_cap), avail / (1.0 + T::BUY_CLOSING_SHARE));
        let most = if lent > cash && self.on_new(lent) > 0.0 && pays(lent) { lent } else { cash };
        // (a price it borrows for can lie over one it would have to find in cash)
        if most < upto || pays(upto) { most } else { cash }
    }
    /// The price it can pay with a loan: as far as the ordinary share goes, inside the most it may owe, and while the book
    /// still wants one. `avail`: past the closing's fixed bill.
    fn lent(&self, avail: f64, debt_a: f64, debt_cap: f64) -> f64 {
        let full = lent_price(avail, min(debt_a, WHOLE_LOAN), debt_cap);
        let owes = (avail + self.most * self.assets - self.debt) / max(0.05, 1.0 + T::BUY_CLOSING_SHARE - self.most);
        let wants = if self.target < WHOLE_LOAN / 2.0 { (self.target * self.assets - self.debt) / (WHOLE_LOAN / 2.0 - self.target) } else { f64::INFINITY };
        min(min(full, owes), wants * (1.0 - 1e-9))
    }
    /// No less than `reach` with this much equity or less, where a lender goes as far as this or less, but for a sum's own
    /// rounding. `reach` itself can fall as the money rises: whether the book of a firm that aims at a quarter and owes a
    /// quarter wants a loan turns on how a sum rounds. So this takes the loan wherever the book is within a dollar of wanting it.
    pub fn reach_most(&self, avail: f64, debt_a: f64, debt_cap: f64) -> f64 {
        let avail = max(0.0, avail - self.bill);
        if self.target >= LEAST_WHOLE_LOAN || !(self.target > 0.0) { return lent_price(avail, min(debt_a, self.target), debt_cap); }
        let (lent, cash) = (self.lent(avail, debt_a, debt_cap), avail / (1.0 + T::BUY_CLOSING_SHARE));
        if lent > cash && self.target * (self.assets + lent) - self.debt >= WHOLE_LOAN * lent / 2.0 - 1.0 { lent } else { cash }
    }
    /// The book with one more building in it.
    pub fn with(self, price: f64, loan: f64) -> Borrows { Borrows { debt: self.debt + loan, assets: self.assets + price, ..self } }
}

/// What the desks lend a firm toward one purchase: nothing under the smallest loan they write you (MIN_ACQ_LOAN,
/// month/buy.rs), so a firm that would borrow less pays cash.
pub fn purchase_loan(amt: f64) -> f64 { if amt < T::MIN_ACQ_LOAN { 0.0 } else { amt } }

/// The most a firm with `avail` in equity can pay at the table, borrowing `a` of the price up to `debt_cap`.
pub fn price_on(s: &GameState, avail: f64, a: f64, debt_cap: f64) -> f64 { lent_price(max(0.0, avail - super::closingcost::bill(s)), a, debt_cap) }
/// The equity a closing at `price` takes on the same loan: price_on's inverse.
pub fn equity_on(s: &GameState, price: f64, a: f64, debt_cap: f64) -> f64 { super::closingcost::bill(s) + lent_equity(price, a, debt_cap) }
/// price_on and equity_on past the closing's fixed bill.
fn lent_price(avail: f64, a: f64, debt_cap: f64) -> f64 {
    let p1 = avail / max(0.05, 1.0 + T::BUY_CLOSING_SHARE - a);
    if purchase_loan(min(a * p1, debt_cap)) == 0.0 { return avail / (1.0 + T::BUY_CLOSING_SHARE); }
    if a * p1 <= debt_cap { p1 } else { (avail + debt_cap) / (1.0 + T::BUY_CLOSING_SHARE) }
}
fn lent_equity(price: f64, a: f64, debt_cap: f64) -> f64 {
    if purchase_loan(min(a * price, debt_cap)) == 0.0 { return price * (1.0 + T::BUY_CLOSING_SHARE); }
    if a * price <= debt_cap { price * max(0.05, 1.0 + T::BUY_CLOSING_SHARE - a) } else { price * (1.0 + T::BUY_CLOSING_SHARE) - debt_cap }
}

/// rivals.ts dealCallable: its uncalled commitments, while its investment period runs.
pub fn deal_callable(s: &GameState, r: &Rival) -> f64 {
    match r.uncalled { Some(u) if u.0 > 0.0 && bidder::period_open(s, r) => u.0, _ => 0.0 }
}

/// rivals.ts callForShort: the capital call that covers a shortfall, at least a partnership's minimum.
pub fn call_for_short(s: &GameState, r: &Rival, short: f64) -> f64 {
    if !(short > 0.0) { return 0.0; }
    let c = min(deal_callable(s, r), max(short, 100_000.0));
    if c >= 100_000.0 { c } else { 0.0 }
}

// ── the room for one more closing ───────────────────────────────────────

/// A lot's record as the town resolves it (value.ts resolveRec), for the callers' own table.
pub type Recs<'a> = &'a dyn Fn(&str) -> Option<ParcelRecord>;

/// value.ts inPlace(rec, s, bbl, price).noi: the owner's roll, the disclosed roll, or the class's income.
pub fn in_place_noi(s: &GameState, rec: &ParcelRecord, bbl: &str, price: f64) -> f64 { in_place_noi_as(s, rec, bbl, price, false) }
/// inPlace's NOI with value.ts asOutsider read as `outside` (your undisclosed deed read as the street reads it).
pub fn in_place_noi_as(s: &GameState, rec: &ParcelRecord, bbl: &str, price: f64, outside: bool) -> f64 {
    use super::{dealview, holding};
    let e = &s.econ;
    let own = if dealview::hidden_from_street(s, bbl, outside) { None } else { s.holdings.get(bbl) };
    if let Some(o) = own {
        let h = holding::HoldView::of(o);
        if h.ground_leased { return s.groundLeases.as_ref().and_then(|g| g.get(bbl)).map_or(0.0, |g| max(0.0, g.rentYr.0)); }
        return holding::contract_noi_yr(rec, e, &h, s.month.0);
    }
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) {
        return dealview::noi_after_tax_yr(rec, e, "standard", price);
    }
    match holding::disclosure_for(s, bbl) {
        Some(d) => holding::contract_noi_yr(rec, e, &holding::as_if_owned(s, bbl, price, &d, rec), s.month.0),
        None => dealview::owners_noi_after_tax_yr(s, rec, holding::initial_condition(rec), price),
    }
}

/// value.ts ownedHoldingValueFromRec: the year's appraisal of a deed of yours, held all year, or what it cost
/// until its first January, else its live mark. Buyers in one read-only pass
/// see the same deed and the same lease roll until the books change.
pub(super) fn owned_holding_value(s: &GameState, rec: &ParcelRecord, h: &Holding) -> f64 {
    carried_value(s, h).unwrap_or_else(|| live_mark(s, rec, h))
}

fn carried_value(s: &GameState, h: &Holding) -> Option<f64> {
    let y = (s.month.0 / 12.0).floor();
    if h.yrApprY.is_some_and(|v| v.0 == y) { return h.yrApprV.map(|v| v.0); }
    if h.yrApprY.is_none() && super::credit::cost_paid(h) > 0.0 { return Some(super::credit::cost_paid(h)); }
    None
}

fn live_mark(s: &GameState, rec: &ParcelRecord, h: &Holding) -> f64 {
    memo_in(s, &h.bbl, |x| &mut x.owned, || super::credit::bid_value(s, rec, h))
}

/// rivals.ts acquisitionLoan(s, parcels, rec, price)(r): the loan the desks write a firm on a deed of yours at
/// a price, on the lesser of the price and the appraisal.
fn acquisition_loan(s: &GameState, rec: &ParcelRecord, price: f64, r: &Rival) -> f64 {
    use super::dealview;
    let read = super::balloon::read_bought(s, rec);
    let grade = read.condition.unwrap_or("standard");
    let h = s.holdings.get(&rec.bbl).expect("a deed in hand is always one of yours");
    let basis = |v: f64| if v > 0.0 { min(price, v) } else { price };
    let uw_basis = if let Some(v) = carried_value(s, h) { basis(v) }
        else if super::credit::price_clears(s, rec, h, price) {
            debug_assert_eq!(price.to_bits(), basis(live_mark(s, rec, h)).to_bits());
            price
        } else { basis(live_mark(s, rec, h)) };
    let noi = in_place_noi(s, rec, &rec.bbl, uw_basis);
    let stab = dealview::stab_view_for(rec, &s.econ, grade, uw_basis, None, super::appraise::ground_on(s, rec));
    let ask = super::rivaldebt::Ask { klass: Some(rec.class.as_str()), stab, read, uses: Some(super::closing::taken(s, price)), standing: true, ..Default::default() };
    purchase_loan(super::rivaldebt::most_lent(s, &r.id, uw_basis, noi, min(1.0, borrows(s, r).on_new(price)), ask, None).0)
}

/// rivals.ts contractCheque: the cheque a firm's closing on a deed of yours would write at `price`.
fn contract_cheque(s: &GameState, recs: Recs, r: &Rival, bbl: &str, price: f64) -> f64 {
    let debt = match recs(bbl) { Some(rec) => acquisition_loan(s, &rec, price, r), None => 0.0 };
    price - debt + super::closingcost::paid(s, price)
}

/// rivals.ts handPrice: a firm's highest live number on one of your buildings (0 for none).
pub(super) fn hand_price(h: &Holding, id: &str) -> f64 {
    let sale = h.sale.as_ref();
    let mut price = match sale.and_then(|x| x.offer.as_ref()) { Some(o) if o.firmId.as_deref() == Some(id) => o.price.0, _ => 0.0 };
    for b in sale.and_then(|x| x.bids.as_deref()).unwrap_or(&[]) {
        if b.dropped != Some(true) && b.firmId.as_deref() == Some(id) { price = max(price, b.price.0); }
    }
    price
}

/// What of a firm's other business on your buildings comes before the deal it is being asked about: every bid, offer and contract
/// where it has not signed for this one; only its contracts where it has, since a bid can be withdrawn and a contract costs its
/// deposit; and in the month this one is due, nothing that is due after it. So a buyer short of money closes what it can, first due
/// first, and loses the rest (closing_day.rs: each contract was refused for the sake of the others, and none closed).
#[derive(Clone, Copy, PartialEq)]
enum Before { All, Signed, Due }
fn before_of(s: &GameState, r: &Rival, except: Option<&str>) -> Before {
    let Some(b) = except.filter(|b| signed_on(s, r, b)) else { return Before::All };
    let due = s.holdings.get(b).and_then(|h| h.sale.as_ref()?.offer.as_ref()).is_some_and(|o| o.contract == Some(true) && (o.held == Some(true) || s.month.0 >= o.expiresM.0));
    if due { Before::Due } else { Before::Signed }
}
fn ahead_price(s: &GameState, h: &Holding, r: &Rival, before: Before) -> f64 {
    match before {
        Before::All => hand_price(h, &r.id),
        Before::Signed if signed_on(s, r, &h.bbl) => hand_price(h, &r.id),
        _ => 0.0,
    }
}

/// rivals.ts packageFinance(...).equity: one cheque for a whole book of yours, on its in-place income.
fn package_equity(s: &GameState, recs: Recs, r: &Rival, bbls: &[&str], price: f64) -> f64 { price - package_debt(s, recs, r, bbls, price, false) }
/// What the lenders put toward a book bought at one price: a loan on each building, at its share of the price by value.
pub fn package_debt<B: AsRef<str>>(s: &GameState, recs: Recs, r: &Rival, bbls: &[B], price: f64, outside: bool) -> f64 {
    let mk = super::land::market_of(&s.econ);
    let lp = super::value::LandPx::new(&s.econ, mk.as_ref());
    let deeds: Vec<(ParcelRecord, f64)> = bbls.iter().filter_map(|b| recs(b.as_ref())).map(|rec| { let v = max(1.0, super::mark::deed_value(s, &lp, &rec)); (rec, v) }).collect();
    let all: f64 = deeds.iter().fold(0.0, |a, d| a + d.1);
    let items: Vec<(f64, f64, Option<&str>, super::quote::Reading)> = deeds.iter().map(|(rec, v)| {
        let px = price * v / max(1.0, all);
        let noi = if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { 0.0 } else { in_place_noi_as(s, rec, &rec.bbl, px, outside) };
        let read = if super::dealview::hidden_from_street(s, &rec.bbl, outside) { super::quote::Reading::from(Some(super::holding::initial_condition(rec))) } else { super::balloon::read_bought(s, rec) };
        (px, noi, Some(rec.class.as_str()), read)
    }).collect();
    min(price, super::rivaldebt::package_loans(s, &r.id, borrows(s, r).on_new(price), 0.0, &items).iter().sum())
}

/// rivals.ts contractedEquity: the cheques the firm's offers, bids and contracts on your deeds hold, and an
/// indication on your book, other than on `except`; and what its clients have asked back (clients.rs), which it owes them
/// before it buys anything.
pub fn contracted_equity(s: &GameState, recs: Recs, r: &Rival, except: Option<&str>) -> f64 {
    // Most bids are on the street. Excluding a street deed cannot change the
    // contracts or package on the player's book. Only share across a read pass.
    let before = before_of(s, r, except);
    let read = || contracted_on(s, recs, r, except, before);
    if !s.holdings.is_empty() && before == Before::All && except.is_none_or(|b| s.holdings.get(b).is_none()) {
        memo_of(s, r, Kept::Contracted, read)
    } else { read() }
}

fn contracted_on(s: &GameState, recs: Recs, r: &Rival, except: Option<&str>, before: Before) -> f64 {
    let mut held = super::clients::due(r);
    for (_, h) in s.holdings.0.iter() {
        if Some(h.bbl.as_str()) == except { continue; }
        let price = ahead_price(s, h, r, before);
        if price > 0.0 { held += contract_cheque(s, recs, r, &h.bbl, price); }
    }
    if let Some(ps) = s.portfolioSale.as_ref() {
        if let Some(pb) = ps.bids.iter().find(|b| b.firmId.as_deref() == Some(r.id.as_str()) && s.month.0 <= b.expiresM.0 && (before == Before::All || b.signedM.is_some_and(|m| before == Before::Signed || m.0 <= s.month.0))) {
            let live: Vec<&str> = ps.bbls.iter().map(|b| b.as_str()).filter(|b| s.holdings.get(b).is_some() && Some(*b) != except).collect();
            if !live.is_empty() { held += package_equity(s, recs, r, &live, pb.price.0); }
        }
    }
    // a whole firm whose board has taken its bid
    for b in s.takePrivate.iter().filter_map(|t| t.bids.as_ref()).flatten().filter(|b| b.byId == r.id) { held += b.need.map_or(0.0, |v| max(0.0, v.0)); }
    held
}

/// rivals.ts noteReserve: the firm's reserve for the rest of the month, on the state (GameState.monthReserve).
pub fn note_reserve(s: &mut GameState, id: &str, v: f64) {
    let m = s.month;
    if s.monthReserve.as_ref().is_none_or(|x| x.m.0 != m.0) { s.monthReserve = Some(GameStateMonthReserve { m, by: crate::state::JsMap::new() }); }
    s.monthReserve.as_mut().unwrap().by.set(id, crate::state::JsNum(v));
}
/// rivals.ts reserveOf: the reserve tickRivals noted for the firm this month (GameState.monthReserve), else
/// read fresh (billsOf's reserve: what the firm keeps back). TS's second memo (positionOf's) is set only at the
/// month's close, so no step of the month reads it. Remembered in a scope (with_room_memo).
pub fn reserve_of(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival) -> f64 {
    if let Some(v) = s.monthReserve.as_ref().filter(|x| x.m.0 == s.month.0).and_then(|x| x.by.get(&r.id)) { return v.0; }
    memo_of(s, r, Kept::Reserve, || super::firmbills::bills_of(s, lp, recs, r).kept())
}

// ---- the street's rooms read once (propmarket.ts withRoomMemo, ROOM_MEMO; rivals.ts withTicketMemo, TICKET_MEMO) ----

/// The memo of a pass that only asks the street (the tape's rooms, the broker's survey, the opening's firm reviews):
/// each firm's line room, ticket and reserve, for the state the pass reads (TICKET_MEMO's `s`; ROOM_MEMO is keyed on
/// the firm object, which is the state's). TypeScript keys both on the firm object, which the passes never replace:
/// the firm's id here. With them, once a few firms are asked about: where each firm's rows stand in the books
/// (`on_books`); and what each party has seen of the comps, by class (firmplans.rs comps_cap_read), which are written
/// where the books are, by a sale or a round that closed or failed; and the names on the tape (`with_tape`).
#[derive(Default)]
pub(super) struct RoomMemo { nums: Mutex<Nums>, asks: AtomicU32, books: [OnceLock<Places>; 3], lent: OnceLock<(usize, Lent)>, tape: OnceLock<(usize, usize, TapeNames)>,
    prints: [OnceLock<(usize, Vec<super::firmplans::SalePrint>)>; 4] }
/// What each lender has out, by its name: the city's loans it has not sold on, and the firms' credit lines.
pub(super) type Lent = Vec<(String, f64)>;
#[derive(Default)]
struct Nums { at: usize, owned: crate::fxhash::FxMap<String, f64>, by: [crate::fxhash::FxMap<String, f64>; 10], comps: [crate::fxhash::FxMap<String, CompsRead>; 4], cycles: crate::fxhash::FxMap<String, Option<(f64, f64)>>, desks: crate::fxhash::FxMap<String, std::sync::Arc<Vec<f64>>> }
/// comps_cap_read's answer.
type CompsRead = Option<(f64, f64, f64)>;
/// Which number of a firm's a RoomMemo holds: its line's room, its ticket, its reserve, the least and the most its ticket
/// can be (ticket_over), the equity its sites still need, the closings a year its team is staffed for, and what it can put to work.
#[derive(Clone, Copy)]
enum Kept { Room, Ticket, Reserve, Least, Most, Sites, Schemes, Closes, Money, Contracted }
impl Nums {
    /// ticket_over as far as the numbers kept settle it.
    fn over(&self, id: &str, ask: f64) -> Option<bool> {
        let under = |k: Kept| self.by[k as usize].get(id).map(|&t| ask < t);
        under(Kept::Ticket).or_else(|| { let (a, b) = (under(Kept::Least)?, under(Kept::Most)?); (a == b).then_some(a) })
    }
}
pub(super) type SharedMemo = std::sync::Arc<RoomMemo>;
thread_local! { static ROOM_MEMO: std::cell::RefCell<Option<SharedMemo>> = const { std::cell::RefCell::new(None) }; }
/// What a lane reads and adds to (month::lanes): the memo itself.
pub(super) fn lend() -> Option<SharedMemo> { ROOM_MEMO.with(|m| m.borrow().clone()) }
pub(super) fn borrow(l: Option<SharedMemo>) { ROOM_MEMO.with(|m| *m.borrow_mut() = l); }
/// propmarket.ts withRoomMemo (with rivals.ts withTicketMemo): run `f` with each firm's line room and ticket read
/// once, for the state it reads; a scope inside another keeps the outer one. Only for passes that write no books.
pub fn with_room_memo<T>(f: impl FnOnce() -> T) -> T {
    let _g = room_memo_scope();
    f()
}
/// The scope of with_room_memo as a guard: open until it is dropped.
pub struct RoomMemoScope(bool);
impl Drop for RoomMemoScope { fn drop(&mut self) { if !self.0 { ROOM_MEMO.with(|m| *m.borrow_mut() = None); } } }
pub fn room_memo_scope() -> RoomMemoScope {
    let outer = ROOM_MEMO.with(|m| m.borrow().is_some());
    if !outer { ROOM_MEMO.with(|m| *m.borrow_mut() = Some(Default::default())); }
    RoomMemoScope(outer)
}
/// A scope's numbers kept from one pass to the next, by a caller that writes none of the books in between (rivalsmonth.rs:
/// one firm's deeds going on the tape one after another). A debug build works each number out again as it is read.
#[derive(Default)]
pub struct Carried(Option<SharedMemo>);
impl Carried {
    /// `f` in a room memo scope that starts with the numbers kept and leaves its own here. Inside another scope, just `f`.
    pub fn on<T>(&mut self, f: impl FnOnce() -> T) -> T {
        if lend().is_some() { return f(); }
        borrow(Some(self.0.take().unwrap_or_default()));
        let scope = RoomMemoScope(false);
        let out = f();
        self.0 = lend();
        drop(scope);
        // (the tape is not one of the books: what goes on it between the passes is what they are for)
        match self.0.as_mut().and_then(std::sync::Arc::get_mut) { Some(m) => m.tape = OnceLock::new(), None => self.0 = None }
        out
    }
}
/// The scope of a pass that reads `s`: a copy of the state a read makes on its way (owned_holding_value) keeps nothing.
pub(super) fn scope_on(s: &GameState) -> RoomMemoScope {
    let scope = room_memo_scope();
    if let Some(m) = lend() { let mut x = m.nums.lock().unwrap(); if x.at == 0 { x.at = s as *const GameState as usize; } }
    scope
}
/// A remembered number for this state and firm, else `f`'s (remembered while a scope is open). A debug build works
/// each remembered number out again and stops on a difference: the pass wrote a book after all.
fn memo_of(s: &GameState, r: &Rival, what: Kept, f: impl FnOnce() -> f64) -> f64 { memo_in(s, &r.id, |x| &mut x.by[what as usize], f) }
/// What a party (its id) has seen of a class's comps, remembered as memo_of remembers a firm's number.
pub(super) fn comps_seen(s: &GameState, id: &str, k: BuiltClass, f: impl FnOnce() -> CompsRead) -> CompsRead { memo_in(s, id, |x| &mut x.comps[k as usize], f) }
/// `f` on the last year's sales of a class as the tape prints them (firmplans.rs sale_prints), which every party's read of
/// the comps goes through: listed once a scope, for the scope's state.
pub(super) fn prints_seen<T>(s: &GameState, k: BuiltClass, list: impl Fn() -> Vec<super::firmplans::SalePrint>, f: impl FnOnce(&[super::firmplans::SalePrint]) -> T) -> T {
    let Some(memo) = lend() else { return f(&list()) };
    let at = s as *const GameState as usize;
    if { let mut x = memo.nums.lock().unwrap(); if x.at == 0 { x.at = at; } x.at != at } { return f(&list()); }
    let (of, out) = memo.prints[k as usize].get_or_init(|| (at, list()));
    if *of != at { return f(&list()); }
    debug_assert!(*out == list(), "room memo: a sale was written on the tape inside the pass");
    f(out)
}
/// `f` told of a lot whether it is on the tape. It asks of `n` lots: for more than a few the tape's names go in a set, made
/// once a scope, for the scope's state. (A new town's first listings go up inside a scope: the set is made again once the
/// tape is longer.)
fn with_tape<T>(s: &GameState, n: usize, f: impl Fn(&dyn Fn(&str) -> bool) -> T) -> T {
    if n <= 3 { return f(&|b| s.listings.iter().any(|l| l.bbl == b)); }
    let names = || -> TapeNames { s.listings.iter().map(|l| (l.bbl.clone(), ())).collect() };
    let (at, n) = (s as *const GameState as usize, s.listings.len());
    let memo = lend().filter(|m| { let mut x = m.nums.lock().unwrap(); if x.at == 0 { x.at = at; } x.at == at });
    match memo.as_ref().map(|m| m.tape.get_or_init(|| (at, n, names()))).filter(|t| (t.0, t.1) == (at, n)) {
        Some((_, _, set)) => { debug_assert!(*set == names(), "room memo: the tape changed inside the pass"); f(&|b| set.contains_key(b)) }
        None => { let set = names(); f(&|b| set.contains_key(b)) }
    }
}
type TapeNames = crate::fxhash::FxMap<String, ()>;
/// A class's cap record (beliefs.rs cap_cycle), which every firm's exit cap reads, remembered so too.
pub(super) fn cycle_seen(s: &GameState, k: &str, f: impl FnOnce() -> Option<(f64, f64)>) -> Option<(f64, f64)> { memo_in(s, k, |x| &mut x.cycles, f) }
/// What each desk has left for a borrower past the opening (rivaldebt.rs desk_rooms): a firm asks it for every building it
/// bids on.
pub(super) fn desks_seen(s: &GameState, id: &str, f: impl FnOnce() -> Vec<f64>) -> std::sync::Arc<Vec<f64>> { memo_in(s, id, |x| &mut x.desks, || f().into()) }
/// `f` on what each lender has out on `s`, added up by `sum` once a scope; None outside one, and for any state but the scope's.
pub(super) fn lent_out<T>(s: &GameState, sum: impl Fn() -> Lent, f: impl FnOnce(&Lent) -> T) -> Option<T> {
    let (memo, at) = (lend()?, s as *const GameState as usize);
    { let mut x = memo.nums.lock().unwrap(); if x.at == 0 { x.at = at; } if x.at != at { return None; } }
    let (of, out) = memo.lent.get_or_init(|| (at, sum()));
    debug_assert!(*of != at || *out == sum(), "room memo: a loan was written inside the pass");
    (*of == at).then(|| f(out))
}
fn memo_in<V: Clone + std::fmt::Debug>(s: &GameState, id: &str, kept: impl Fn(&mut Nums) -> &mut crate::fxhash::FxMap<String, V>, f: impl FnOnce() -> V) -> V {
    let Some(memo) = lend() else { return f() };
    let at = s as *const GameState as usize;
    let hit = { let mut x = memo.nums.lock().unwrap(); if x.at == 0 || x.at == at { kept(&mut x).get(id).cloned() } else { None } };
    if let Some(v) = hit {
        #[cfg(debug_assertions)]
        assert_eq!(format!("{v:?}"), format!("{:?}", f()), "room memo: a number of {id} moved inside the pass");
        return v;
    }
    let v = f();
    let mut x = memo.nums.lock().unwrap();
    if x.at == 0 { x.at = at; }
    if x.at == at { kept(&mut x).insert(id.to_string(), v.clone()); }
    v
}
/// The books a firm has rows in: s.rivals, s.cityPlans and s.cityJobs (its loans, on s.cityLoans, are found by the map: rows_of).
#[derive(Clone, Copy)]
enum Book { Rivals, Plans, Jobs }
/// Each firm's rows in one book of the state at `at`, by their places in it, in its order.
struct Places { at: usize, by: crate::fxhash::FxMap<String, Vec<u32>> }
impl Places {
    fn of(s: &GameState, book: Book) -> Places {
        let mut by: crate::fxhash::FxMap<String, Vec<u32>> = Default::default();
        let mut put = |id: &str, i: usize| match by.get_mut(id) { Some(b) => b.push(i as u32), None => { by.insert(id.to_string(), vec![i as u32]); } };
        match book {
            Book::Rivals => for (i, r) in s.rivals.iter().enumerate() { put(&r.id, i); },
            Book::Plans => for (i, p) in s.cityPlans.iter().flatten().enumerate() { if let Some(id) = &p.firmId { put(id, i); } },
            Book::Jobs => for (i, j) in s.cityJobs.iter().flatten().enumerate() { if let Some(id) = &j.firmId { put(id, i); } },
        }
        Places { at: s as *const GameState as usize, by }
    }
}
/// `f` on the firm's places in a book, or None where the caller walks the book itself. Found once a scope, each book when
/// it is first asked for: a room scope is only for passes that write no books, so no loan, plan, job or firm is written,
/// added or taken away while it is open. Only of the held state, whose address no other state can take meanwhile; a scope
/// that asks of a firm or two walks.
fn on_books<T>(s: &GameState, id: &str, book: Book, f: impl FnOnce(&[u32]) -> T) -> Option<T> {
    ROOM_MEMO.with(|m| {
        let m = m.borrow();
        let memo = m.as_ref()?;
        super::heldviews::held_key(s)?;
        let places = &memo.books[book as usize];
        if places.get().is_none() && memo.asks.fetch_add(1, Ordering::Relaxed) < 8 { return None; }
        let b = places.get_or_init(|| Places::of(s, book));
        if b.at != s as *const GameState as usize { return None; }
        Some(f(b.by.get(id).map_or(&[], |b| b)))
    })
}
/// The rows of `list` that are the firm's, in its order: at their places in the book, or by walking it.
fn rows_at<'a, X>(s: &GameState, id: &str, list: &'a [X], book: Book, mine: impl Fn(&X) -> bool) -> Vec<&'a X> {
    let walk = || list.iter().filter(|x| mine(x)).collect::<Vec<&X>>();
    let Some(out) = on_books(s, id, book, |b| b.iter().map(|&i| &list[i as usize]).collect::<Vec<&X>>()) else { return walk() };
    debug_assert!({ let w = walk(); w.len() == out.len() && w.iter().zip(&out).all(|(a, b)| std::ptr::eq(*a, *b)) });
    out
}
/// The firm's loans on the city's book, by their deeds.
pub(super) fn loans_of<'a>(s: &'a GameState, id: &str) -> Vec<&'a (String, CityLoan)> {
    let Some(l) = &s.cityLoans else { return Vec::new() };
    l.rows_of(id, |x| &x.obligorId)
}
/// The firm's plans and its jobs under way (an orphaned one too).
pub(super) fn plans_of<'a>(s: &'a GameState, id: &str) -> Vec<&'a GameStateCityPlansItem> { rows_at(s, id, s.cityPlans.as_deref().unwrap_or(&[]), Book::Plans, |x| x.firmId.as_deref().is_some_and(|f| same_id(f, id))) }
pub(super) fn jobs_of<'a>(s: &'a GameState, id: &str) -> Vec<&'a GameStateCityJobsItem> { rows_at(s, id, s.cityJobs.as_deref().unwrap_or(&[]), Book::Jobs, |x| x.firmId.as_deref().is_some_and(|f| same_id(f, id))) }
/// The firms of this name (one, or none for a name off the street's list).
pub(super) fn rivals_named<'a>(s: &'a GameState, id: &str) -> Vec<&'a Rival> { rows_at(s, id, &s.rivals, Book::Rivals, |x| same_id(&x.id, id)) }
/// a == b, for names that mostly differ in their last letters ("r101", "r102").
#[inline]
pub(super) fn same_id(a: &str, b: &str) -> bool { a.len() == b.len() && a.as_bytes().last() == b.as_bytes().last() && a == b }

/// propmarket.ts roomOf: the firm's room on its line (rivals.ts lineRoom on its marks), remembered in a scope.
pub fn room_of(s: &GameState, r: &Rival) -> f64 {
    memo_of(s, r, Kept::Room, || line_to_buy(s, r, super::workout::line_room(s, r, r.aum.map_or(0.0, |v| v.0), r.markNoi.map_or(0.0, |v| v.0), r.markLand.map_or(0.0, |v| v.0))))
}
/// THE PART OF ITS CREDIT LINE A FIRM BUYS WITH: as far as the debt it aims at. The line lends to the most its lenders allow, and
/// what it lends is debt like any other: pension accounts that aim at 2% to 5% bought on it until they owed 15% to 23%, and
/// had no cash to pay it down. For bills, and to close on what it has signed, it still draws to the line's own limit
/// (workout.rs line_room).
pub(super) fn line_to_buy(s: &GameState, r: &Rival, line: f64) -> f64 {
    if !played(s) { return line; }
    min(line, max(0.0, deal_ltv_cap(s, r) * r.aum.map_or(0.0, |v| v.0) - max(0.0, r.debt.0)))
}

/// propmarket.ts equityRoom: the equity the firm has for one more closing, as far as its fund's limits go; may be negative.
pub fn equity_room(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival, except: Option<&str>) -> f64 {
    let reserve = reserve_of(s, lp, recs, r);
    let room = max(0.0, room_of(s, r));
    let have = r.cash.0 - contracted_equity(s, recs, r, except) + deal_callable(s, r) + room - reserve;
    if super::fundlimits::firm_size(r).is_none() { return have; }
    let land = except.and_then(recs).is_some_and(|x| x.class == AssetClass::Land || !(x.bldgArea.0 > 0.0));
    min(have, super::fundlimits::firm_deal_room(s, r, land))
}

// ---- the firm's ticket and its team's room (rivals.ts minEquity, ticketOf, dealRoom; devTeam.ts devRoom) ----

/// rivals.ts staffOf's (N, slots): the team as staffed, else the one its plan calls for now.
pub fn staff_of(s: &GameState, r: &Rival) -> (f64, f64) {
    match &r.team { Some(t) => (t.N.0, t.slots.0), None => { let t = super::team::team_of(s, r); (t.n, t.slots) } }
}

/// rivals.ts staffOf(...).L: the deals the team looks at a month.
pub fn staff_l(s: &GameState, r: &Rival) -> f64 {
    match &r.team { Some(t) => t.L.0, None => super::team::team_of(s, r).l }
}

/// rivals.ts dealLog: (m, to) per deal; from the deeds held (heldSince) for a firm with no log yet.
fn deal_log(r: &Rival) -> impl Iterator<Item = (f64, f64)> + '_ {
    let since = if r.deals.is_some() { None } else { r.heldSince.as_ref() };
    r.deals.iter().flatten().map(|x| (x.m.0, x.to.0)).chain(since.into_iter().flat_map(|h| h.0.iter().map(|(_, m)| (m.0, m.0 + T::DEAL_WORK_M))))
}

/// The month a deal with this firm on this deed would close: a signed contract's, else as many months on as its bid or offer
/// says it needs (closing.rs closing_months), or the usual two before it has made one.
pub fn closes_at(s: &GameState, bbl: &str, firm: Option<&str>) -> f64 {
    let Some(sale) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()) else { return s.month.0 };
    if let Some(o) = sale.offer.as_ref().filter(|o| o.contract == Some(true)) { return o.expiresM.0; }
    let its = |id: &Option<String>| firm.is_some() && id.as_deref() == firm;
    let takes = sale.offer.iter().filter(|o| its(&o.firmId)).find_map(|o| o.closeM)
        .or_else(|| sale.bids.iter().flatten().filter(|b| b.dropped != Some(true) && its(&b.firmId)).find_map(|b| b.closeM));
    s.month.0 + takes.map_or(T::CONTRACT_CLOSE_M, |v| v.0)
}

/// rivals.ts dealsInHand(...).length: the firm's live numbers on your buildings other than on `except`.
fn deals_in_hand(s: &GameState, r: &Rival, except: Option<&str>) -> f64 {
    let before = before_of(s, r, except);
    s.holdings.0.iter().filter(|(_, h)| Some(h.bbl.as_str()) != except && ahead_price(s, h, r, before) > 0.0).count() as f64
}

/// rivals.ts inHandCounts: every firm's deals in hand other than on `except`, off one walk of your desks.
pub fn in_hand_counts(s: &GameState, except: Option<&str>) -> std::collections::HashMap<String, f64> {
    let mut out = std::collections::HashMap::new();
    for (_, h) in s.holdings.0.iter() {
        if Some(h.bbl.as_str()) == except { continue; }
        let mut ids: Vec<&str> = Vec::new();
        let sale = h.sale.as_ref();
        if let Some(id) = sale.and_then(|x| x.offer.as_ref()).and_then(|o| o.firmId.as_deref()) { ids.push(id); }
        for b in sale.and_then(|x| x.bids.as_deref()).unwrap_or(&[]) {
            if b.dropped != Some(true) { if let Some(id) = b.firmId.as_deref() { if !ids.contains(&id) { ids.push(id); } } }
        }
        for id in ids { if hand_price(h, id) > 0.0 { *out.entry(id.to_string()).or_insert(0.0) += 1.0; } }
    }
    out
}

/// rivals.ts teamLoad: (n, slots, yr, recent) in month `at`.
fn team_load(s: &GameState, r: &Rival, except: Option<&str>, at: f64, in_hand_by: Option<&std::collections::HashMap<String, f64>>) -> (f64, f64, f64, f64) {
    let (sn, slots) = staff_of(s, r);
    let n = sn.floor();
    let (mut yr, mut recent) = (0.0, 0.0);
    for (m, to) in deal_log(r) {
        if at - m < 12.0 { yr += 1.0; }
        if at < to { recent += 1.0; }
    }
    let in_hand = match in_hand_by { Some(by) => by.get(&r.id).copied().unwrap_or(0.0), None => deals_in_hand(s, r, except) };
    (n, slots, yr + in_hand, recent + in_hand)
}

/// devTeam.ts teamFor's slots: the development team as stored; none for a firm gone or whose mind does not build.
fn dev_team_slots(s: &GameState, r: &Rival) -> Option<f64> {
    if r.failedM.is_some() || r.retiredM.is_some() { return None; }
    if mind::mind_of(s, r).build == BuildMode::None { return None; }
    match &r.devTeam { Some(t) => Some(t.slots.0), None => dev_team_sized(s, r).map(|t| t.slots) }
}

/// proforma.ts dominantOf(j.mix ?? devMix(j.use)): the first leg holding the largest share ("mixed" is office-led).
fn job_class(mix: Option<&crate::state::JsMap<crate::state::JsNum>>, use_: &str) -> String {
    match mix {
        Some(m) => {
            let (mut best, mut bv): (Option<&str>, f64) = (None, f64::NEG_INFINITY);
            for (k, v) in m.0.iter() { let v = if v.0.is_nan() { 0.0 } else { v.0 }; if best.is_none() || v > bv { best = Some(k); bv = v; } }
            best.unwrap_or("office").to_string()
        }
        None => if use_ == "mixed" { "office".into() } else { use_.to_string() },
    }
}
/// devTeam.ts median: the middle of the sorted list (NaN when empty).
fn median_of(mut a: Vec<f64>) -> f64 {
    if a.is_empty() { return f64::NAN; }
    super::appr::js_sort_numbers(&mut a);
    (a[(a.len() - 1) >> 1] + a[a.len() >> 1]) / 2.0
}
/// Jobs one development manager runs at once [S~: practitioners quote 2 to 4 for each, from the plans to the opening (ULI and
/// NAIOP job descriptions and staffing guides); D: the middle of that].
pub const PROJECTS_PER_PM: f64 = 3.0;
/// devTeam.ts devTeamOf's team: its managers, places, looks a month, pace (months), cheque, and the jobs of that cheque its
/// money would pay for.
pub struct SizedTeam { pub p: f64, pub slots: f64, pub l: f64, pub d: f64, pub e: f64, pub funds: f64 }
/// How many jobs of the size builders here are starting a firm's own money would pay its share of, of those that would leave
/// it enough for as many as keep one manager busy. (Of all it could pay for, a firm with more money picks larger ones, and
/// fewer of them: that kept the richest from ever counting enough.) None: none have started.
pub fn jobs_it_could_pay_for(s: &GameState, r: &Rival, town: &super::maturities::Town) -> Option<f64> {
    dev_team_for(s, r, Some(town), PROJECTS_PER_PM).filter(|t| t.e > 0.0).map(|t| t.funds)
}
/// devTeam.ts devTeamOf with no parcel table (teamFor; sizeDevTeam(s, null, r)): None for a firm gone or that does not build.
pub fn dev_team_sized(s: &GameState, r: &Rival) -> Option<SizedTeam> { dev_team_sized_with(s, r, None) }
/// devTeam.ts devTeamOf(s, parcels, r): the firm's money read with the parcel table where it is given (its balloons'
/// gaps, its line, the cheques it holds), as tickDevTeams, jobDelivered and a groundbreak size it.
pub fn dev_team_sized_with(s: &GameState, r: &Rival, town: Option<&super::maturities::Town>) -> Option<SizedTeam> {
    if r.failedM.is_some() || r.retiredM.is_some() { return None; }
    if mind::mind_of(s, r).build == BuildMode::None { return None; }
    dev_team_of(s, r, town)
}
fn dev_team_of(s: &GameState, r: &Rival, with: Option<&super::maturities::Town>) -> Option<SizedTeam> { dev_team_for(s, r, with, 1.0) }
/// dev_team_of, planning on jobs that its money would pay for at least `at_once` of.
fn dev_team_for(s: &GameState, r: &Rival, with: Option<&super::maturities::Town>, at_once: f64) -> Option<SizedTeam> {
    let m = mind::mind_of(s, r);
    let month = s.month.0;
    let box_: Option<Vec<String>> = match &m.r#box.classes { crate::state::Nullable::Val(c) => Some(c.iter().map(|x| x.as_str().to_string()).collect()), _ => None };
    let in_box = |k: &str| box_.as_ref().is_none_or(|b| b.iter().any(|x| x == k));
    let mid_build = |k: &str| { let b = T::get(T::BUILD_MONTHS, k).unwrap(); (b[0] + b[1]) / 2.0 };
    let mut committed: Vec<(String, f64)> = Vec::new();
    for e in s.why.as_ref().map_or(&[][..], |w| &w.ev[..]) {
        if e.k == "dev.commit" { if let (Some(a), Some(b)) = (e.aid.as_deref().filter(|x| !x.is_empty()), e.bbl.as_deref().filter(|x| !x.is_empty())) {
            let key = format!("{a}|{b}");
            match committed.iter_mut().find(|x| x.0 == key) { Some(x) => x.1 = e.m.0, None => committed.push((key, e.m.0)) }
        } }
    }
    // (firm, at, D, class)
    let mut held: Vec<(Option<&str>, f64, f64, String)> = Vec::new();
    for p in s.cityPlans.as_deref().unwrap_or(&[]) {
        let k = match &p.lead { Some(l) => l.as_str().to_string(), None => if p.r#use == "mixed" { "office".into() } else { p.r#use.clone() } };
        held.push((p.firmId.as_deref(), p.decidedM.0, T::CLOSE_WINDOW_M + mid_build(&k), k));
    }
    let jobs = s.cityJobs.as_deref().unwrap_or(&[]);
    for j in jobs {
        if j.orphaned == Some(true) { continue; }
        let k = job_class(j.mix.as_ref(), &j.r#use);
        let key = format!("{}|{}", j.firmId.as_deref().unwrap_or("undefined"), j.bbl);
        let at = committed.iter().find(|x| x.0 == key).map_or(j.startM.0, |x| x.1);
        let a = min(at, j.startM.0);
        held.push((j.firmId.as_deref(), a, max(1.0, j.deliverM.0 - a), k));
    }
    let mut own: Vec<&(Option<&str>, f64, f64, String)> = held.iter().filter(|h| h.0 == Some(r.id.as_str())).collect();
    own.sort_by(|a, b| { let d = b.1 - a.1; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    own.truncate(3);
    let town: Vec<f64> = held.iter().filter(|h| h.1 >= month - 24.0 && in_box(&h.3)).map(|h| h.2).collect();
    let d = if !own.is_empty() { median_of(own.iter().map(|h| h.2).collect()) }
        else if !town.is_empty() { median_of(town) }
        else { let ks: Vec<String> = box_.clone().unwrap_or_else(|| vec!["multifamily".into()]); median_of(ks.iter().map(|k| T::CLOSE_WINDOW_M + mid_build(k)).collect()) };
    let d = max(1.0, d);
    let share = sponsor_share_of(s, r);
    let eq_of = |j: &GameStateCityJobsItem| max(0.0, j.cost.map_or(0.0, |v| v.0) - j.commitment.map_or(0.0, |v| v.0)) * share;
    let priced: Vec<&GameStateCityJobsItem> = jobs.iter().filter(|j| j.cost.map_or(0.0, |v| v.0) > 0.0 && j.orphaned != Some(true)).collect();
    let mut own_j: Vec<&&GameStateCityJobsItem> = priced.iter().filter(|j| j.firmId.as_deref() == Some(r.id.as_str())).collect();
    own_j.sort_by(|a, b| { let d = b.startM.0 - a.startM.0; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    own_j.truncate(3);
    let town_j: Vec<f64> = priced.iter().filter(|j| j.startM.0 >= month - 24.0 && in_box(&job_class(j.mix.as_ref(), &j.r#use))).map(|j| eq_of(j)).collect();
    let every = || priced.iter().map(|j| eq_of(j)).collect::<Vec<f64>>();
    // THE JOB A BUILDER PLANS ON. It was the middle of its own last three, so one that had grown rich on small jobs hired
    // managers for many more small ones. It plans on the jobs being started here that its money could pay its share of: half
    // of those dollars are in jobs this size or larger (team.rs deal_price, the same for a purchase). The firms a town opens
    // with are staffed for the jobs they have.
    let e_of = |money: f64| {
        if played(s) { if !town_j.is_empty() { super::team::half_the_dollars(town_j.clone(), money) } else if !priced.is_empty() { super::team::half_the_dollars(every(), money) } else { f64::NAN } }
        else if !own_j.is_empty() { median_of(own_j.iter().map(|j| eq_of(j)).collect()) }
        else if !town_j.is_empty() { median_of(town_j.clone()) }
        else if !priced.is_empty() { median_of(every()) }
        else { f64::NAN }
    };
    // positionOf(s, parcels, r).deployable (TS reads it while the team is being sized, so the position's team room
    // is none, `sizing`; its deployable does not read the team): with no parcel table (teamFor), no balloon gaps in
    // the bills, no line room and no contracted cheques
    let dep = match with {
        Some(town) => town.read(s, |lp, recs, _| deployable(s, lp, recs, r)),
        None => {
            let lp = super::value::LandPx::new(&s.econ, None);
            let none = |_: &str| -> Option<ParcelRecord> { None };
            let bills = super::firmbills::bills_of(s, &lp, &none, r);
            max(0.0, r.cash.0 + deal_callable(s, r) - bills.home - bills.reserve)
        }
    };
    let mut returning = 0.0;
    for j in jobs {
        if j.firmId.as_deref() != Some(r.id.as_str()) || j.orphaned == Some(true) || j.repudiatedM.is_some() || j.deliverM.0 > month + d { continue; }
        let cost = j.cost.map_or(0.0, |v| v.0);
        if !(cost > 0.0) { continue; }
        let cap = s.econ.capRate.get(&job_class(j.mix.as_ref(), &j.r#use)).map_or(0.0, |v| v.0);
        let value = match j.yoc { Some(y) if y.0 != 0.0 && !y.0.is_nan() && cap > 0.0 => cost * (y.0 / 100.0) / (cap / 100.0), _ => cost };
        let loan = max(j.debt.map_or(0.0, |v| v.0), j.commitment.map_or(0.0, |v| v.0));
        let back = if m.build == BuildMode::ToSell { value - super::firmplans::street_sale_cost(value, s) - loan } else { value * m.ltvTarget.0 - loan };
        returning += max(0.0, back) * share;
    }
    let e = e_of((dep + returning) / at_once);
    let money_cap = if e > 0.0 { (dep + returning) / e } else { 0.0 };
    let since = month - 12.0;
    let mut sites: Vec<String> = Vec::new();
    let mut add = |b: &str| if !sites.iter().any(|x| x == b) { sites.push(b.to_string()) };
    for p in s.cityPlans.as_deref().unwrap_or(&[]) { if p.firmId.as_deref() == Some(r.id.as_str()) && p.decidedM.0 > since { add(&p.bbl); } }
    for j in jobs { if j.firmId.as_deref() == Some(r.id.as_str()) && j.startM.0 > since { add(&j.bbl); } }
    let pre = format!("{}|", r.id);
    for (key, at) in &committed { if *at > since && key.starts_with(&pre) { add(&key[pre.len()..]); } }
    for x in r.pencils.as_deref().unwrap_or(&[]) { if x.m.0 > since { add(&x.bbl); } }
    let mut pencils12 = sites.len() as f64;
    if pencils12 == 0.0 && (r.lastPencilM.map_or(f64::NEG_INFINITY, |v| v.0) > since || r.bornM.0 > since) { pencils12 = 1.0; }
    let pencil_cap = pencils12 * d / 12.0;
    let pm = max(1.0, (min(money_cap, pencil_cap) / PROJECTS_PER_PM).ceil());
    let slots = pm * PROJECTS_PER_PM;
    let n = slots * 12.0 / d;
    Some(SizedTeam { p: pm, slots, l: (n * T::LOOKS_PER_CLOSE / 12.0).ceil(), d, e, funds: money_cap })
}

/// devTeam.ts devRoom: places free in the development team in month `at`.
pub fn dev_room(s: &GameState, r: &Rival, at: f64, except: Option<&str>) -> f64 {
    let Some(slots) = dev_team_slots(s, r) else { return 0.0 };
    let mut held = 0.0;
    for p in plans_of(s, &r.id) { if Some(p.bbl.as_str()) != except { held += 1.0; } }
    for j in jobs_of(s, &r.id) { if j.orphaned != Some(true) && Some(j.bbl.as_str()) != except && j.deliverM.0 > at { held += 1.0; } }
    slots - held
}

/// Whether a firm buys nothing new: it is winding down, or it is a fund whose investment period is over. From then on a
/// fund's money finishes and leases what it holds, pays its debts and goes back to its investors: a fund agreement ends new
/// investments with the investment period (ILPA's model term sheet,
/// https://ilpa.org/wp-content/uploads/2020/07/ILPA-Model-LPA-Term-Sheet-WOF-Version.pdf). Only new
/// calls on its investors stopped; it went on buying with rents, its credit line and what its sales brought in, for years.
pub fn buys_no_more(s: &GameState, r: &Rival) -> bool {
    r.runOffM.is_some() || played(s) && bidder::invest_end_m(s, r).is_some_and(|end| r.fundEndM.is_some() || s.month.0 >= end)
}

/// Whether the firm has signed for this deed and not closed: yours under contract to it, or another owner's.
fn signed_on(s: &GameState, r: &Rival, bbl: &str) -> bool {
    s.holdings.get(bbl).and_then(|h| h.sale.as_ref()?.offer.as_ref()).is_some_and(|o| o.contract == Some(true) && o.firmId.as_deref() == Some(r.id.as_str()))
        || signed_talk(s, r, bbl)
}
/// Whether the firm's talk on this deed is a signed contract. A firm has one talk a deed, under the deed's name and its own, so it is
/// looked up and not looked for among the town's.
fn signed_talk(s: &GameState, r: &Rival, bbl: &str) -> bool {
    let Some(negs) = s.negs.as_ref() else { return false };
    let signed = negs.get(&super::tapetalk::firm_neg_id(bbl, &r.id)).is_some_and(|n| n.state == NegotiationState::Psa);
    debug_assert_eq!(signed, negs.0.iter().any(|(_, n)| n.bbl == bbl && n.state == NegotiationState::Psa && n.buyer.get("id").and_then(|x| x.as_str()) == Some(r.id.as_str())), "{} on {bbl}: a signed talk under another name", r.id);
    signed
}

/// rivals.ts packageRoom: whether the firm's team can take a book of `k` deeds on (a builder's development team, else
/// the acquisitions team's year and its open slots).
/// A book is one deal: Cortland bought 19 apartment communities from Elme for $1.6bn in one sale
/// (https://www.law360.com/real-estate-authority/articles/2410700). So it asks for one deal left in the year and a slot to start in.
/// Each building's own work is paid in the team's time (notePackage): every deed counts in the year once bought, and
/// the team starts nothing else until all are worked. (Each deed had to fit in the year beforehand, so a firm with six deals a
/// year and $1.9bn in cash could not buy 13 buildings at any price: owner, 2026-12-31.)
pub fn package_room(s: &GameState, r: &Rival, k: f64) -> bool {
    if buys_no_more(s, r) { return false; }
    if r.builderProf.is_some() {
        // builderRoom(s, r)
        if dev_team_slots(s, r).is_none() { return true; }
        return max(0.0, dev_room(s, r, s.month.0, None) - deals_in_hand(s, r, None)) >= k;
    }
    let (n, slots, yr, recent) = team_load(s, r, None, s.month.0, None);
    n - yr >= 1.0 && slots - recent >= 1.0
}

/// rivals.ts dealRoom: the deals the firm's team can still take on, read in the month the deal would close.
pub fn deal_room(s: &GameState, r: &Rival, except: Option<&str>, in_hand: Option<&std::collections::HashMap<String, f64>>) -> f64 {
    deal_room_at(s, r, except, in_hand, match except { None => s.month.0, Some(b) => closes_at(s, b, Some(&r.id)) })
}
/// deal_room in the month `at`.
pub fn deal_room_at(s: &GameState, r: &Rival, except: Option<&str>, in_hand: Option<&std::collections::HashMap<String, f64>>, at: f64) -> f64 {
    // (what it signed for while it could buy, it closes on)
    if buys_no_more(s, r) && (r.runOffM.is_some() || !except.is_some_and(|b| signed_on(s, r, b))) { return 0.0; }
    if r.builderProf.is_some() {
        // builderRoom
        if dev_team_slots(s, r).is_none() { return f64::INFINITY; }
        let held = match in_hand { Some(by) => by.get(&r.id).copied().unwrap_or(0.0), None => deals_in_hand(s, r, except) };
        return max(0.0, dev_room(s, r, at, except) - held);
    }
    let (n, slots, yr, recent) = team_load(s, r, except, at, in_hand);
    max(0.0, min(n - yr, slots - recent))
}

/// rivals.ts yearLeft: the deals its team can still close in the rolling year, and its rate N.
pub fn year_left(s: &GameState, r: &Rival) -> Option<(f64, f64)> {
    if r.builderProf.is_some() || buys_no_more(s, r) { return None; }
    let (n, _) = staff_of(s, r);
    if !(n > 0.0) { return None; }
    let yr = deal_log(r).filter(|(m, _)| *m < s.month.0 && s.month.0 - m < 12.0).count() as f64;
    Some((max(0.0, n.floor() - yr), n))
}

/// rivals.ts positionOf(...).deployable: cash, the line's room and the callable capital, less the cheques it
/// holds and the reserve it keeps.
pub fn deployable(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival) -> f64 {
    memo_of(s, r, Kept::Money, || {
        let rows = super::firmbills::rows_of(s, &r.id);
        Purse::of(s, recs, r, &rows).on(|| super::firmbills::gaps_of(s, lp, recs, r, &rows))
    })
}

/// What a firm can put to work, before the gaps on its balloons are read: they are the dear part, an appraisal and the
/// desks' quotes for each. A gap lies between nothing and its loan's balance, so a question that the two ends answer
/// alike needs none of them read.
pub(super) struct Purse { money: f64, bills: super::firmbills::Owing, owed: f64 }
impl Purse {
    /// `rows`: the firm's own (firmbills::rows_of).
    pub fn of(s: &GameState, recs: Recs, r: &Rival, rows: &[&CityLoan]) -> Purse {
        let bills = super::firmbills::Owing::of(s, r, rows);
        let line = line_to_buy(s, r, max(0.0, super::workout::line_room_with_rows(s, r, r.aum.map_or(0.0, |v| v.0), bills.noi12, r.markLand.map_or(0.0, |v| v.0), Some(rows))));
        let committed = contracted_equity(s, recs, r, None);
        let owed = rows.iter().filter(|x| super::firmbills::falls_due(s, r, x)).fold(0.0, |sum, x| sum + x.balance.0);
        Purse { money: r.cash.0 + line + deal_callable(s, r) - committed, bills, owed }
    }
    /// deployable, with the gaps coming to `gaps`.
    pub fn after(&self, gaps: f64) -> f64 { max(0.0, self.money - self.bills.home - self.bills.reserve(gaps)) }
    /// deployable, its gaps read (`gaps`) only where they can move it.
    pub fn on(&self, gaps: impl Fn() -> Vec<f64>) -> f64 {
        let whole = || self.after(super::firmbills::total(&gaps()));
        let (least, most) = (self.least(), self.most());
        if least.to_bits() != most.to_bits() { return whole(); }
        debug_assert_eq!(most.to_bits(), whole().to_bits(), "a balloon's gap is over its balance");
        most
    }
    /// All it could pay today, with nothing kept back for the bills to come.
    pub fn all(&self) -> f64 { max(0.0, self.money) }
    pub fn least(&self) -> f64 { self.after(self.owed) }
    pub fn most(&self) -> f64 { self.after(0.0) }
}

/// deployable for each of these firms (their places in s.rivals), shared out over the cores.
pub fn deployables_of(s: &GameState, lp: &super::value::LandPx, recs: Recs, firms: &[usize]) -> Vec<f64> {
    let _books = scope_on(s);
    super::lanes::read(s, lp, recs, firms.len(), 4, |lp, recs, k| deployable(s, lp, recs, &s.rivals[firms[k]]))
}

/// rivals.ts minEquity: the firm's smallest cheque, its deployable equity over the closes its team can still make.
pub fn min_equity(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival) -> f64 {
    let closes = closes_of(s, r);
    if closes > 0.0 { cheque_on(deployable(s, lp, recs, r), closes) } else { 0.0 }
}
/// The cheque that spreads `dep` over the closes.
fn cheque_on(dep: f64, closes: f64) -> f64 { if dep > 0.0 && closes > 0.0 { dep / closes } else { 0.0 } }
/// The closes a firm's team can still make (none for a firm that buys for its own use).
fn closes_of(s: &GameState, r: &Rival) -> f64 {
    let m = mind::mind_of(s, r);
    if m.capital == CapitalSource::OwnerUser { return 0.0; }
    let n = match &r.team { Some(t) => t.N.0, None => memo_of(s, r, Kept::Closes, || staff_of(s, r).0) };
    let closed = m.horizon.get("kind").and_then(|x| x.as_str()) == Some("closed_end");
    let end = if closed { bidder::period_end_m(s, r) } else { None };
    let years = match end {
        Some(e) => max(1.0 / 12.0, (e - s.month.0) / 12.0),
        None => mind::keeps_yr(&m),
    };
    n * years
}

/// ticketOf for each of these firms (their places in s.rivals): a bid round's dearest read, each firm's own books, so
/// the ones no scope remembers are shared out over the cores.
pub fn tickets_of(s: &GameState, lp: &super::value::LandPx, recs: Recs, firms: &[usize]) -> Vec<f64> {
    let _books = scope_on(s);
    let known: Vec<Option<f64>> = match lend() {
        None => vec![None; firms.len()],
        Some(memo) => { let (x, at) = (memo.nums.lock().unwrap(), s as *const GameState as usize); firms.iter().map(|&i| if x.at == at { x.by[Kept::Ticket as usize].get(&s.rivals[i].id).copied() } else { None }).collect() }
    };
    let ask: Vec<usize> = firms.iter().zip(&known).filter(|(_, k)| k.is_none()).map(|(&i, _)| i).collect();
    let mut found = super::lanes::read(s, lp, recs, ask.len(), 4, |lp, recs, k| ticket_of(s, lp, recs, &s.rivals[ask[k]])).into_iter();
    known.into_iter().map(|k| k.unwrap_or_else(|| found.next().unwrap())).collect()
}
/// rivals.ts ticketOf (ticketNow): the smallest price the firm will close on, its smallest cheque grossed up by
/// its target leverage.
pub fn ticket_of(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival) -> f64 {
    memo_of(s, r, Kept::Ticket, || ticket_with(s, r, deployable(s, lp, recs, r)))
}
/// ticket_of a firm that can deploy `dep`.
pub(super) fn ticket_with(s: &GameState, r: &Rival, dep: f64) -> f64 { ticket_on(s, r, cheque_on(dep, closes_of(s, r))) }
/// The ticket of a firm whose smallest cheque is `e`. A fund held to a share of itself a deal goes no higher than the purchase
/// it took its people on for, which its limit lets it close (team.rs): an even share of its money can be more than the limit,
/// and at the limit itself every building was either too small for the fund or too large for its agreement.
fn ticket_on(s: &GameState, r: &Rival, e: f64) -> f64 {
    let keep = 1.0 - mind::mind_of(s, r).ltvTarget.0;
    let price = if e > 0.0 && keep > 0.0 { e / keep } else { e };
    let most = super::fundlimits::firm_deal_price(s, r);
    if most.is_infinite() { return price; }
    min(price, match &r.team { Some(t) => t.deal.map_or(most, |v| min(v.0, most)), None => most })
}

/// No firm's ticket is over this: the ticket on its cash, its uncalled money and its line at the covenant on all it holds
/// (workout.rs line_room_with_rows), with nothing committed and no reserve kept. It reads the firm alone, none of its
/// loans, jobs or bills.
/// No less than the equity a firm could put in a deal (equity_room), off its own numbers alone: its cash, its covenant's
/// room and its uncalled money, nothing owed or kept.
pub(super) fn most_money(s: &GameState, r: &Rival) -> f64 {
    let aum = r.aum.map_or(0.0, |v| v.0);
    let gav = aum + max(0.0, r.cash.0 - r.lineBal.map_or(0.0, |v| v.0));
    let covenant = round(min(mind::mind_of(s, r).ltvMax.0 * max(0.0, aum), T::LOC_LTV * gav));
    max(0.0, r.cash.0 + max(0.0, covenant - r.debt.0) + deal_callable(s, r))
}
fn most_ticket(s: &GameState, r: &Rival) -> f64 {
    let most = most_money(s, r);
    // (a sum that is no number bounds nothing)
    if most.is_nan() { f64::INFINITY } else { ticket_with(s, r, most) }
}
/// Whether the firm will not close as small as `ask` (`ask < ticket_of(..)`): the firm's own money settles most, and its
/// books most of the rest. The ticket only falls as the gaps on its balloons grow, so where the ticket with no gap and
/// the ticket with every balance a gap agree, no gap is asked for.
pub(super) fn ticket_over(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival, ask: f64) -> bool {
    if !(ask < most_ticket(s, r)) { debug_assert!(!(ask < ticket_of(s, lp, recs, r))); return false; }
    let closes = closes_of(s, r);
    if !(closes > 0.0) { return ask < memo_of(s, r, Kept::Ticket, || ticket_on(s, r, 0.0)); }
    let books = std::cell::OnceCell::new();
    let books = || books.get_or_init(|| { let rows = super::firmbills::rows_of(s, &r.id); (Purse::of(s, recs, r, &rows), rows) });
    let ticket = |dep: f64| ticket_on(s, r, cheque_on(dep, closes));
    let least = memo_of(s, r, Kept::Least, || ticket(books().0.least()));
    let most = memo_of(s, r, Kept::Most, || ticket(books().0.most()));
    let over = if (ask < least) == (ask < most) { ask < most } else {
        ask < memo_of(s, r, Kept::Ticket, || { let (purse, rows) = books(); ticket(purse.after(super::firmbills::total(&super::firmbills::gaps_of(s, lp, recs, r, rows)))) })
    };
    debug_assert_eq!(over, ask < ticket_of(s, lp, recs, r));
    over
}
/// ticket_over for each of these firms (their places in s.rivals), those no scope's numbers settle shared out over the cores.
pub(super) fn tickets_over(s: &GameState, lp: &super::value::LandPx, recs: Recs, firms: &[usize], ask: f64) -> Vec<bool> {
    let _books = scope_on(s);
    let known: Vec<Option<bool>> = match lend() {
        None => vec![None; firms.len()],
        Some(memo) => { let (x, at) = (memo.nums.lock().unwrap(), s as *const GameState as usize); firms.iter().map(|&i| if x.at == at { x.over(&s.rivals[i].id, ask) } else { None }).collect() }
    };
    let known: Vec<Option<bool>> = known.into_iter().zip(firms).map(|(k, &i)| k.or_else(|| (!(ask < most_ticket(s, &s.rivals[i]))).then_some(false))).collect();
    let open: Vec<usize> = firms.iter().zip(&known).filter(|(_, k)| k.is_none()).map(|(&i, _)| i).collect();
    let mut found = super::lanes::read(s, lp, recs, open.len(), 6, |lp, recs, k| ticket_over(s, lp, recs, &s.rivals[open[k]], ask)).into_iter();
    known.into_iter().map(|k| k.unwrap_or_else(|| found.next().unwrap())).collect()
}

#[test]
fn no_money_reaches_further_than_the_most() {
    let mut seed = 7u64;
    let mut u = || { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; (seed >> 11) as f64 / (1u64 << 53) as f64 };
    let mut more_reached_less = 0;
    for i in 0..400_000 {
        let target = [0.25, 0.25, 0.24, 0.26, 0.1, 0.4, 0.5, 0.0][i % 8];
        let assets = (u() * 2e7).round() * 4.0;
        // (the books that owe just what they aim at, to the dollar or the cent, and the rest)
        let debt = match i % 5 { 0 | 1 => target * assets, 2 => (target * assets).round(), 3 => target * assets + (u() - 0.5) * 2.0, _ => u() * 0.6 * assets };
        let b = Borrows { target, most: target + u() * 0.3, debt: max(0.0, debt), assets, bill: u() * 2e5 };
        let (avail, debt_a, cap) = (1e5 + u() * 6e7, u() * 0.8, if i % 3 == 0 { f64::INFINITY } else { u() * 4e7 });
        let most = b.reach_most(avail, debt_a, cap) * (1.0 + 1e-9);
        let less = |x: f64, k: f64| if k < 0.4 { x } else { x * k };
        let (k, a, c) = (u(), u(), u());
        for upto in [f64::INFINITY, u() * 8e7] {
            let got = b.reach(less(avail, k), less(debt_a, a), less(cap, c), upto);
            assert!(got <= most, "{target} {assets} {debt} {avail} {debt_a} {cap}: {got} over {most}");
        }
        if b.reach(less(avail, k), debt_a, cap, f64::INFINITY) > b.reach(avail, debt_a, cap, f64::INFINITY) * (1.0 + 1e-9) { more_reached_less += 1; }
    }
    // (the case this is here for does come up)
    assert!(more_reached_less > 100, "{more_reached_less}");
}
