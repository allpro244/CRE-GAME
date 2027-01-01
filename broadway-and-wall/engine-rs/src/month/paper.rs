//! Paper the desks sell and the firms buy (notes.ts): who may buy (`paperBuyers`), the borrower's odds of
//! curing (`pCure`), the record following the paper (`holdPaper`), and rivals.ts `fundCheque` with
//! `lineDrawFor` (a cheque the operating account cannot cover: the partners first, then the line).
use crate::jsnum::{fixed, max, min, round};
use crate::state::{JsMap, JsNum};
use crate::state::types::*;
use super::firmplans::{self, PlanOpts};
use super::maturities::Town;
use super::{mark, mind, position, rivaldebt, room, workout};

fn cl(lo: f64, hi: f64, x: f64) -> f64 { max(lo, min(hi, x)) }

/// notes.ts pCure: the odds a borrower in default cures (its stress, its leverage, its cash against the face,
/// the credit market).
pub fn p_cure(s: &GameState, r: Option<&Rival>, face: f64) -> f64 {
    let Some(r) = r.filter(|r| r.failedM.is_none()) else { return 0.02 };
    let aum = r.aum.map_or(0.0, |v| v.0);
    let ltv = if aum > 0.0 { r.debt.0 / aum } else { 2.0 };
    cl(0.03, 0.85,
        0.55
        - 0.45 * min(1.0, r.stressMs.map_or(0.0, |v| v.0) / 18.0)
        - 0.30 * max(0.0, (ltv - 0.75) / 0.35)
        + 0.25 * min(1.0, max(0.0, r.cash.0) / max(1.0, face))
        + 0.15 * (s.econ.creditIdx.0 - 1.0))
}

/// notes.ts holdPaper: the row stays on the record (the borrower still owes it), but it is no desk's paper now. `by`: the firm
/// that bought it, or you; None: investors out of town, for whom its lender goes on collecting it, as for the part it sells of
/// a loan it makes (rivaldebt.rs `sells_shares`). What was missed is in the balance its buyer paid for, and the buyer's note counts its own arrears (playernotes.rs). ITS LENDER IS OUT
/// WHAT THE PRICE FELL SHORT: a bank charges off what a loan it means to sell has come down by (the Federal Reserve, SR 01-12,
/// https://www.federalreserve.gov/boarddocs/srletters/2001/sr0112.htm), as it does when it sells yours (sellyourloan.rs), and
/// a default sold is a default settled at that loss. (A firm's loan cost its bank nothing to sell, and the default went down
/// as cured the month after.)
pub fn hold_paper(s: &mut GameState, bbl: &str, by: Option<&str>, px: f64) {
    let Some(x) = s.cityLoans.as_mut().and_then(|l| l.get_mut(bbl)) else { return };
    let was = x.clone();
    (x.heldBy, x.pastDue, x.arrearsMs, x.dflt, x.status) = (by.map(str::to_string), None, None, None, CityLoanStatus::Current);
    if by.is_none() { x.share = Some(JsNum(0.0)); }
    rivaldebt::moved(s, &was.lender, -rivaldebt::kept(was.balance.0, was.share));
    let loss = round(rivaldebt::kept(max(0.0, was.balance.0 - px), was.share));
    let i = obligor_ix(s, &was.obligorId);
    if s.lenders.iter().flatten().any(|l| l.name == was.lender && l.failedM.is_none()) {
        rivaldebt::charge_lender_loss(s, &was.lender, loss, Some(rivaldebt::Who { borrower: i.map_or_else(String::new, |i| s.rivals[i].name.clone()), id: Some(was.obligorId.clone()),
            bbl: Some(bbl.to_string()), cls: if was.klass == "land" { LossClass::Land } else { LossClass::Income }, how: Some("loan sold".into()), why: was.whyId.map(|v| v.0) }));
    }
    if was.dflt != Some(true) { return; }
    let rec = i.and_then(|i| s.rivals[i].creditRec.take());
    let rec = rivaldebt::note_resolved(s, rec, &mut was.dflt.clone(), rivaldebt::kept(was.balance.0, was.share), loss, false);
    if let Some(i) = i { s.rivals[i].creditRec = rec; }
}
/// Whether a loan its lender sold is one its buyer is paid nothing on: it counts what it misses itself.
pub(super) fn unpaid_note(s: &GameState, x: &CityLoan) -> bool {
    x.heldBy.is_some() && (s.notes.iter().flatten().any(|n| n.bbl == x.bbl && n.perf != NotePerf::Performing) || s.rivalNotes.iter().flatten().any(|n| n.bbl == x.bbl))
}

/// rivals.ts lineDrawFor: what the firm's line would advance toward a cheque of `need` (its marks, else read now).
pub fn line_draw_for(s: &GameState, town: &Town, r: &Rival, need: f64) -> f64 {
    if r.cash.0 >= need { return 0.0; }
    let (aum, noi, land_v) = match (r.aum, r.markNoi, r.markLand) {
        (Some(a), Some(n), Some(l)) => (a.0, n.0, l.0),
        _ => { let m = town.read(s, |lp, recs, _| mark::mark_rival(s, lp, recs, r)); (m.aum, m.noi, m.land_v) }
    };
    let room = max(0.0, workout::line_room(s, r, aum, noi, land_v));
    max(0.0, min(room, need - r.cash.0))
}

/// rivals.ts fundCheque: the partners' money first (a capital call), then the corporate line; moves only what
/// is short and returns what it raised.
pub fn fund_cheque(s: &mut GameState, town: &Town, i: usize, need: f64) -> f64 {
    let short = max(0.0, round(need - s.rivals[i].cash.0));
    if short <= 0.0 { return 0.0; }
    let call = room::call_for_short(s, &s.rivals[i], short);
    let got = if call > 0.0 { workout::call_capital(s, i, call) } else { 0.0 };
    let draw = line_draw_for(s, town, &s.rivals[i], need);
    if draw > 0.0 { rivaldebt::draw_line(s, i, draw); }
    got + draw
}

/// notes.ts paperBuyers: the firms that may buy paper at `px`: a mandate that buys debt (or a pension's separate
/// account, for a performing loan), the money for it (positionOf deployable) and room under its ceiling; a
/// loan-to-own buyer must also be one that would own the building (boxAdmits). By index, in the roster's order.
pub fn paper_buyers(s: &GameState, town: &Town, px: f64, performing: bool, obligor_id: Option<&str>, rec: Option<&ParcelRecord>) -> Vec<usize> {
    let mut out = Vec::new();
    for (i, r) in s.rivals.iter().enumerate() {
        if r.failedM.is_some() || super::room::buys_no_more(s, r) || r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) || Some(r.id.as_str()) == obligor_id { continue; }
        let m = mind::mind_of(s, r);
        let debt = m.r#box.plans.iter().any(|p| p.as_str() == "buy_debt");
        if !debt && !(performing && m.capital == CapitalSource::PensionSma) { continue; }
        let pos = position::position_of(s, Some(town), r);
        if pos.lev > m.ltvMax.0 || pos.deployable < px { continue; }
        if !performing { if let Some(rec) = rec { if !firmplans::box_admits(s, r, rec, None, &PlanOpts::default()) { continue; } } }
        out.push(i);
    }
    out
}

// ---------------------------------------------------------------- what paper is worth, and the desks selling it

const FILE_COST: f64 = 0.02;
const FILE_MIN_M: f64 = 9.0;
const FILE_MAX_M: f64 = 17.0;
const MAX_OFFERS: usize = 3;
/// A loan the bank has stopped counting on: ninety days or more behind (T::DEFAULT_DPD_M, the banks' own line for a
/// nonperforming loan). A watched loan is thinly covered and still paying.
fn in_default(x: &CityLoan) -> bool { x.arrearsMs.map_or(0.0, |v| v.0) >= super::tables::DEFAULT_DPD_M }
fn time_disc() -> f64 { crate::fmath::pow(1.13, -14.0 / 12.0) }
fn rng(s: &mut GameState) -> f64 { super::nation::draw(s, "econ") }
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * rng(s) }
fn n2s(x: f64) -> String { crate::fmt::number_to_string(x) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn obligor_ix(s: &GameState, id: &str) -> Option<usize> { s.rivals.iter().position(|r| r.id == id) }

/// notes.ts paperWorth(s, parcels, rec, bbl, buyer, obligor, face, perf, ratePct, maturityM): what the paper is
/// worth to one buyer. Non-performing: the cure (pCure) paid at face, else the deed at the buyer's own limit less
/// the legal, discounted at its cost of capital over the fourteen months the calendar takes. Performing: a bond
/// discounted at a new loan's rate on the building (uw.rd), never worth more than the building behind it.
#[allow(clippy::too_many_arguments)]
pub fn paper_worth(s: &GameState, town: &Town, rec: &ParcelRecord, bbl: &str, buyer: &Rival, obligor: Option<&Rival>,
    face: f64, performing: bool, rate_pct: f64, maturity_m: f64) -> f64 {
    let as_is = super::networth::collateral_as_is(rec, &s.econ, super::playernotes::owner_occ(obligor));
    town.read(s, |lp, recs, lot_for| {
        let Some(view) = super::dealview::deal_view(s, lp, rec, bbl, as_is, None, None, false, false, false, false) else { return 0.0 };
        let lot = lot_for(rec);
        let Some(lim) = firmplans::firm_limit(s, lp, recs, buyer, rec, Some(&view), &PlanOpts::default(), lot.as_ref()) else { return 0.0 };
        let deed = lim.max;
        if !(deed > 0.0) { return 0.0; }
        if performing {
            let n = max(1.0, maturity_m - s.month.0);
            let y = max(0.0001, lim.uw.rd) / 12.0;
            let c = (rate_pct / 100.0 / 12.0) * face;
            let pv = c * (1.0 - crate::fmath::pow(1.0 + y, -n)) / y + face * crate::fmath::pow(1.0 + y, -n);
            return min(pv, deed);
        }
        let cure = p_cure(s, obligor, face);
        let recover = cure * face + (1.0 - cure) * max(0.0, deed - face * FILE_COST);
        recover / crate::fmath::pow(1.0 + max(0.0, lim.uw.r), 14.0 / 12.0)
    })
}

/// notes.ts bestPaperBuyer: of the pool, the firm that values the paper over `px` most (ties: the first by id).
#[allow(clippy::too_many_arguments)]
pub fn best_paper_buyer(s: &GameState, town: &Town, rec: &ParcelRecord, bbl: &str, obligor_id: &str, face: f64, performing: bool,
    rate_pct: f64, maturity_m: f64, px: f64, pool: &[usize]) -> Option<usize> {
    let obligor = obligor_ix(s, obligor_id).map(|i| &s.rivals[i]);
    let (mut best, mut best_w): (Option<usize>, f64) = (None, px);
    for &i in pool {
        let r = &s.rivals[i];
        let w = paper_worth(s, town, rec, bbl, r, obligor, face, performing, rate_pct, maturity_m);
        if w > best_w || (w == best_w && best.is_none_or(|b| r.id < s.rivals[b].id)) { best = Some(i); best_w = w; }
    }
    best
}

/// An offer comes down with what it sells: the loan paid off, foreclosed on, sold or moved to another lender, and a
/// defaulted loan whose borrower has caught up. One still open is for what is owed today.
pub fn pull_dead_offers(s: &mut GameState) {
    let Some(mut offers) = s.noteOffers.take() else { return };
    offers.retain(|o| s.cityLoans.as_ref().and_then(|c| c.get(&o.bbl))
        .is_some_and(|x| x.lender == o.lender && x.obligorId == o.obligorId && x.heldBy.is_none() && (o.perf == NotePerf::Performing || in_default(x))));
    for o in &mut offers { if let Some(x) = s.cityLoans.as_ref().and_then(|c| c.get(&o.bbl)) { o.face = x.balance; } }
    s.noteOffers = Some(offers);
}

/// A firm has bought the defaulted loan `id` on a building to take the building: the months its file takes.
fn to_own(s: &mut GameState, i: usize, bbl: &str, id: &str, face: JsNum) {
    let take_m = s.month.0 + FILE_MIN_M + (super::demand::hash01(&format!("{}:lto-file:{id}", n2s(s.seed.0))) * (FILE_MAX_M - FILE_MIN_M + 1.0)).floor();
    let (id, name) = (s.rivals[i].id.clone(), s.rivals[i].name.clone());
    s.rivalNotes.get_or_insert_with(Vec::new).push(GameStateRivalNotesItem { bbl: bbl.to_string(), firmId: id, firm: name, takeM: JsNum(take_m), face });
}
/// notes.ts loanToOwnBids: a firm that hunts distress buys an open defaulted loan when the paper is worth the
/// ask to it (paperWorth), the one that values it most, on its line, and files on the deed.
pub fn loan_to_own_bids(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let n = s.noteOffers.as_ref().map_or(0, |v| v.len());
    if n == 0 { return; }
    for k in (0..n).rev() {
        let o = s.noteOffers.as_ref().unwrap()[k].clone();
        if o.perf == NotePerf::Performing { continue; }
        let px = round(o.face.0 * o.askPct.0);
        let town = Town::new(s, p);
        let Some(orec) = town.rec(s, &o.bbl) else { continue };
        let pool = paper_buyers(s, &town, px, false, Some(&o.obligorId), Some(&orec));
        let Some(b) = best_paper_buyer(s, &town, &orec, &o.bbl, &o.obligorId, o.face.0, false, o.ratePct.0, o.maturityM.0, px, &pool) else { continue };
        s.noteOffers.as_mut().unwrap().remove(k);
        let equity = min(max(0.0, s.rivals[b].cash.0), round(px * 0.35));
        s.rivals[b].cash = JsNum(s.rivals[b].cash.0 - equity);
        rivaldebt::add_to_line(s, b, px - equity);     // the paper is bought on the line
        let (bid, bname) = (s.rivals[b].id.clone(), s.rivals[b].name.clone());
        hold_paper(s, &o.bbl, Some(&bid), px);
        to_own(s, b, &o.bbl, &o.id, o.face);
        news(s, NewsItemKind::Event, format!("{} bought the defaulted loan on {} from {} at {} cents on the dollar before anyone else moved. Loan-to-own buyer. {} has about a year to repay.",
            bname, o.address, o.lender, crate::fmt::to_fixed(100.0 * o.askPct.0, 0), o.obligor));
    }
}

/// notes.ts noteFairPct: a performing loan a bond on thin or thick collateral; a defaulted one the cure at face or
/// the building as a receiver hands it over, discounted fourteen months.
pub fn note_fair_pct(s: &GameState, rec: &ParcelRecord, r: Option<&Rival>, face: f64, performing: bool) -> f64 {
    let as_is = super::networth::collateral_as_is(rec, &s.econ, super::playernotes::owner_occ(r));
    if performing {
        let cover = as_is / max(1.0, face);
        return cl(0.55, 1.0, 0.70 + 0.30 * min(1.0, cover / 1.15));
    }
    let cure = p_cure(s, r, face);
    cl(0.08, 1.0, (cure * face + (1.0 - cure) * min(face, as_is)) * time_disc() / max(1.0, face))
}
/// notes.ts noteAskPct: fair, moved by how badly the desk needs the money.
pub fn note_ask_pct(s: &GameState, rec: &ParcelRecord, r: Option<&Rival>, face: f64, performing: bool, lender: &str) -> f64 {
    let pr = super::firmops::lender_pressure(s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == lender));
    cl(0.08, 1.02, note_fair_pct(s, rec, r, face, performing) * (1.06 - 0.20 * pr))
}
/// notes.ts sellingBecause: why this is on the market at all, in words.
fn selling_because(s: &GameState, lender: &str, performing: bool) -> String {
    let Some(l) = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == lender) else { return String::new() };
    let p = super::firmops::lender_pressure(Some(l));
    if !performing && p < 0.15 {
        return format!("{lender} is well capitalized. It wants a nonperforming loan off its books before the next bank exam but does not have to sell, and the price reflects that.");
    }
    if p > 0.7 {
        return format!("{lender} has capital of only {}% of its loans, and {}% of them are nonperforming. It needs cash and will take a lower price.",
            crate::fmt::to_fixed(100.0 * (l.capital.0 / max(1.0, l.book.0)), 1), crate::fmt::to_fixed(l.delinquent.0 * 100.0, 1));
    }
    if p > 0.25 {
        return format!("{lender} is cutting its loan book: {}% of its loans are nonperforming and its capital is thin. Some room in the price.", crate::fmt::to_fixed(l.delinquent.0 * 100.0, 1));
    }
    format!("{lender} is well capitalized and does not need to sell. No discount in the price.")
}

/// notes.ts bringPaperToMarket: one offer a month at most, city-wide: a receiver emptying a failed desk's filing
/// cabinet, or a desk under pressure selling a defaulted loan (or, with capital thin, a performing one).
pub fn bring_paper_to_market(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.noteOffers.as_ref().map_or(0, |v| v.len()) >= MAX_OFFERS { return; }
    let lenders: Vec<Lender> = s.lenders.clone().unwrap_or_default();
    let month = s.month.0;
    let notes_has = |s: &GameState, b: &str| s.notes.as_deref().unwrap_or(&[]).iter().any(|n| n.bbl == b);
    let offers_has = |s: &GameState, b: &str| s.noteOffers.as_deref().unwrap_or(&[]).iter().any(|o| o.bbl == b);
    let rn_has = |s: &GameState, b: &str| s.rivalNotes.as_deref().unwrap_or(&[]).iter().any(|x| x.bbl == b);
    for l in &lenders {
        let receiving = l.failedM.is_some() || l.receiverUntilM.map_or(-1.0, |v| v.0) > month;
        if receiving {
            let rows: Vec<CityLoan> = s.cityLoans.as_ref().map_or(Vec::new(), |c| c.0.iter().map(|(_, x)| x.clone())
                .filter(|x| x.lender == l.name && (l.failedM.is_some() || x.status.as_str() != "current")).collect());
            let mut sale: Vec<CityLoan> = rows.into_iter().filter(|x| {
                obligor_ix(s, &x.obligorId).is_some_and(|i| s.rivals[i].failedM.is_none()) && x.balance.0 >= 750_000.0
                    && s.holdings.get(&x.bbl).is_none() && !notes_has(s, &x.bbl) && !offers_has(s, &x.bbl) && !rn_has(s, &x.bbl)
            }).collect();
            if sale.is_empty() { continue; }
            // TypeScript's comparator, as V8 runs it: not a consistent order ("watch" and "workout" each sort before
            // the other), so the order is the sort's own (firmops::js_sort_by, exact below 64 rows)
            super::firmops::js_sort_by(&mut sale, |a, b| if a.status == b.status { 0.0 } else if a.status.as_str() == "current" { 1.0 } else { -1.0 });
            let x = sale[(rng(s) * min(2.0, sale.len() as f64)).floor() as usize].clone();
            let ri = obligor_ix(s, &x.obligorId).unwrap();
            let Some(rec) = Town::new(s, p).rec(s, &x.bbl) else { continue };
            let performing = !in_default(&x);
            let id = s.nextNoteId.map_or(1.0, |v| v.0) + 1.0;
            s.nextNoteId = Some(JsNum(id));
            let ask = fixed(note_ask_pct(s, &rec, Some(&s.rivals[ri]), x.balance.0, performing, &l.name), 4);
            let cure = fixed(p_cure(s, Some(&s.rivals[ri]), x.balance.0), 3);
            let expires = month + round(rrange(s, 2.0, 4.0));
            let (rid, rname) = (s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
            s.noteOffers.get_or_insert_with(Vec::new).push(NoteOffer {
                id: format!("NO{}", n2s(id)), bbl: x.bbl.clone(), address: rec.address.clone(), lender: l.name.clone(), obligorId: rid, obligor: rname,
                face: x.balance, ratePct: x.ratePct, maturityM: x.maturityM, perf: if performing { NotePerf::Performing } else { NotePerf::Nonperforming },
                askPct: JsNum(ask), cure: JsNum(cure), offeredM: s.month, expiresM: JsNum(expires),
                why: format!("{} is in receivership. The receiver is liquidating its loans. Priced to sell.", l.name),
            });
            if let Some(f) = s.bankFails.as_mut().and_then(|v| v.iter_mut().rev().find(|b| b.lender == l.name && b.reopenedM.is_none())) {
                f.sold = Some(JsNum(f.sold.map_or(0.0, |v| v.0) + 1.0));
                f.soldFace = Some(JsNum(f.soldFace.map_or(0.0, |v| v.0) + round(x.balance.0)));
                f.soldAsk = Some(JsNum(f.soldAsk.map_or(0.0, |v| v.0) + round(x.balance.0 * ask)));
            }
            news(s, NewsItemKind::Deal, format!("The receiver for {} is selling the loan on {}: {} owed, asking {} cents on the dollar.",
                l.name, rec.address, super::demand::money(x.balance.0), crate::fmt::to_fixed(100.0 * ask, 0)));
            return;
        }
        let pr = super::firmops::lender_pressure(Some(l));
        // a bank sells what it holds: a defaulted loan is one of its own, to a firm still in business, that has stopped paying,
        // and one somebody could buy (a lot, a small balance or a loan already on offer leaves the month to the next)
        let bad: Vec<(usize, String)> = if l.delinquent.0 > 0.028 {
            let town = Town::new(s, p);
            s.cityLoans.as_ref().map_or(Vec::new(), |c| c.0.iter().map(|(_, x)| x)
                .filter(|x| x.lender == l.name && x.heldBy.is_none() && in_default(x) && x.balance.0 >= 750_000.0
                    && s.holdings.get(&x.bbl).is_none() && !notes_has(s, &x.bbl) && !offers_has(s, &x.bbl) && !rn_has(s, &x.bbl)
                    && town.rec(s, &x.bbl).is_some_and(|r| r.class != AssetClass::Land))
                .filter_map(|x| obligor_ix(s, &x.obligorId).filter(|&i| s.rivals[i].failedM.is_none() && s.rivals[i].bbls.contains(&x.bbl)).map(|i| (i, x.bbl.clone()))).collect())
        } else { Vec::new() };
        let performing = bad.is_empty();
        if performing && !(pr > 0.22) { continue; }
        let (ri, bbl) = if !performing { bad[(rng(s) * bad.len() as f64).floor() as usize].clone() } else {
            let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| { let r = &s.rivals[i]; r.failedM.is_none() && !r.bbls.is_empty() && r.aum.map_or(0.0, |v| v.0) > 0.0 }).collect();
            if live.is_empty() { return; }
            let ri = live[(rng(s) * live.len() as f64).floor() as usize];
            let r = &s.rivals[ri];
            let own = |current: bool| -> Vec<String> { r.bbls.iter().filter(|b| s.cityLoans.as_ref().and_then(|c| c.get(b))
                .is_some_and(|x| x.lender == l.name && !in_default(x) && (!current || x.status.as_str() == "current"))).cloned().collect() };
            let mut mine = own(true);
            if mine.is_empty() { mine = own(false); }
            if mine.is_empty() { continue; }
            let beat = s.beaten.as_deref().unwrap_or(&[]).iter().find(|b| b.firmId == r.id && mine.contains(&b.bbl)).map(|b| b.bbl.clone());
            let bbl = match beat { Some(b) => b, None => mine[(rng(s) * mine.len() as f64).floor() as usize].clone() };
            (ri, bbl)
        };
        let r = s.rivals[ri].clone();
        if s.holdings.get(&bbl).is_some() || notes_has(s, &bbl) { return; }
        if offers_has(s, &bbl) { return; }
        if rn_has(s, &bbl) { return; }
        let Some(rec) = Town::new(s, p).rec(s, &bbl) else { return };
        if rec.class == AssetClass::Land { return; }
        let Some(row) = s.cityLoans.as_ref().and_then(|c| c.get(&bbl)).cloned() else { return };
        let clean = {
            let mk = super::land::market_of(&s.econ);
            let lp = super::value::LandPx::new(&s.econ, mk.as_ref());
            super::value::asset_value(&lp, &rec, &s.econ, mark::asset_grade(s, &r, &rec), None)
        };
        if clean < 500_000.0 { continue; }
        let face = row.balance.0;
        if face < 750_000.0 { return; }
        let id = s.nextNoteId.map_or(1.0, |v| v.0) + 1.0;
        s.nextNoteId = Some(JsNum(id));
        let (rate, maturity) = (row.ratePct.0, max(month + 3.0, row.maturityM.0));
        let ask = fixed(note_ask_pct(s, &rec, Some(&r), face, performing, &l.name), 4);
        let cure = fixed(p_cure(s, Some(&r), face), 3);
        let expires = month + round(rrange(s, 3.0, 6.0));
        let why = selling_because(s, &l.name, performing);
        s.noteOffers.get_or_insert_with(Vec::new).push(NoteOffer {
            id: format!("NO{}", n2s(id)), bbl: bbl.clone(), address: rec.address.clone(), lender: l.name.clone(), obligorId: r.id.clone(), obligor: r.name.clone(),
            face: JsNum(face), ratePct: JsNum(rate), maturityM: JsNum(maturity), perf: if performing { NotePerf::Performing } else { NotePerf::Nonperforming },
            askPct: JsNum(ask), cure: JsNum(cure), offeredM: s.month, expiresM: JsNum(expires), why,
        });
        news(s, NewsItemKind::Deal, format!("{} is offering the {}loan on {}: {} owed, asking {} cents on the dollar. Borrower: {}.",
            l.name, if performing { "" } else { "defaulted " }, rec.address, super::demand::money(face), crate::fmt::to_fixed(100.0 * ask, 0), r.name.trim_end_matches('.')));
        return;   // one a month, city-wide
    }
}

// ------------------------------------------------------------------------------------------------
// The player's note desk (notes.ts buyNote, modifyNote, fileOnNote, noteBid, sellNote, payoffQuote,
// discountedPayoff): Ok(message) or Err(refusal).
use super::credit as cr;
use super::demand::money;
use super::econ::month_label;
use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;

fn liq_why(head: String, liq: (f64, f64, f64)) -> String {
    format!("{head}. You have {} ({} cash, {} available credit).", money(liq.2), money(liq.0), money(liq.1))
}

/// privateCredit.ts creditBookRoom
pub fn credit_book_room(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    let nw = max(0.0, super::networth::net_worth(s, dv, p, snap));
    max(0.0, (nw * 0.50 - super::privatecredit::credit_book_face(s)).floor())
}
/// privateCredit.ts releasePrivateStreetRecord: the street's row follows a sold note (renamed) or goes with a paid one
pub fn release_private_street_record(s: &mut GameState, n: &Note, new_lender: Option<&str>) {
    if n.privateOriginated != Some(true) { return; }
    let me = super::privatecredit::firm_short(s);
    let Some(row) = s.cityLoans.as_mut().and_then(|c| c.get_mut(&n.bbl)) else { return };
    if row.lender != me { return; }
    match new_lender { Some(l) => row.lender = l.to_string(), None => { s.cityLoans.as_mut().unwrap().remove(&n.bbl); } }
}

/// notes.ts buyNote: a desk's offered note bought (cash, then the line; never financed), inside the credit book.
pub fn buy_note(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, id: &str) -> Result<String, String> {
    let Some(o) = s.noteOffers.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).cloned() else { return Err("That loan is no longer for sale.".into()) };
    let px = round(o.face.0 * o.askPct.0);
    let liq = cr::spendable(s, dv, p, snap, true);
    if liq.2 < px {
        return Err(format!("It costs {}. You have {} ({} cash, {} available credit). A loan you buy cannot be financed.", money(px), money(liq.2), money(liq.0), money(liq.1)));
    }
    let room = credit_book_room(s, dv, p, snap);
    if px > room { return Err(format!("You can lend only {} more. Loans you make and buy together are limited to half your net worth.", money(room))); }
    cr::fund_and_book(s, dv, p, snap, px, "bought", true, None);
    if let Some(v) = s.noteOffers.as_mut() { v.retain(|x| x.id != o.id); }
    hold_paper(s, &o.bbl, Some("player"), px);
    let nid = s.nextNoteId.map_or(1.0, |v| v.0) + 1.0;
    s.nextNoteId = Some(JsNum(nid));
    let month = s.month;
    s.notes.get_or_insert_with(Vec::new).push(Note {
        id: format!("N{}", n2s(nid)), bbl: o.bbl.clone(), address: o.address.clone(), originator: o.lender.clone(), obligorId: o.obligorId.clone(),
        obligor: o.obligor.clone(), face: o.face, ratePct: o.ratePct, maturityM: o.maturityM, perf: o.perf, boughtM: month, basis: JsNum(px),
        collected: JsNum(0.0), mods: JsNum(0.0), privateOriginated: None, arrears: None, filedM: None, saleM: None, toldM: None,
    });
    let me = super::privatecredit::firm_short(s);
    news(s, NewsItemKind::Deal, format!("{me} has bought the loan on {} from {}: {} owed, for {}. {} now owes you.", o.address, o.lender, money(o.face.0), money(px), o.obligor));
    Ok(format!("Bought for {} cents on the dollar.", crate::fmt::to_fixed(100.0 * o.askPct.0, 0)))
}

/// notes.ts modifyNote: the one restructuring: a 5% paydown from the obligor, the coupon cut, the term extended.
pub fn modify_note(s: &mut GameState, id: &str) -> Result<String, String> {
    let Some(ni) = s.notes.as_ref().and_then(|v| v.iter().position(|x| x.id == id)) else { return Err("You do not hold that loan.".into()) };
    let n = s.notes.as_ref().unwrap()[ni].clone();
    if n.mods.0 >= 1.0 { return Err("This loan was already extended once. One extension per loan.".into()); }
    if n.filedM.is_some() { return Err("Foreclosure is already filed, so the loan cannot be extended.".into()); }
    let ri = obligor_ix(s, &n.obligorId);
    let paydown = round(n.face.0 * 0.05);
    let can_pay = ri.is_some_and(|i| s.rivals[i].failedM.is_none() && s.rivals[i].cash.0 > paydown);
    if !can_pay {
        news(s, NewsItemKind::Warn, format!("{} could not pay down 5% of the loan on {}, so it was not extended.", n.obligor, n.address));
        return Ok("They could not pay the 5%, so the loan was not extended. You can ask them again.".into());
    }
    let i = ri.unwrap();
    s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paydown);
    s.cash = JsNum(s.cash.0 + paydown);
    super::fund::log_books(s, "sold", paydown);
    let rid = s.rivals[i].id.clone();
    if s.cityLoans.as_ref().and_then(|c| c.get(&n.bbl)).is_some_and(|row| row.obligorId == rid) {
        let row = s.cityLoans.as_mut().unwrap().get_mut(&n.bbl).unwrap();
        row.balance = JsNum(max(0.0, row.balance.0 - paydown));
        rivaldebt::sync_debt(s, i);
    }
    let month = s.month.0;
    let ext = round(rrange(s, 24.0, 36.0));
    let nn = &mut s.notes.as_mut().unwrap()[ni];
    nn.face = JsNum(max(0.0, nn.face.0 - paydown));
    nn.ratePct = JsNum(fixed(max(1.0, nn.ratePct.0 - 1.5), 2));
    nn.maturityM = JsNum(month + ext);
    nn.perf = NotePerf::Performing;
    nn.toldM = None;
    nn.mods = JsNum(1.0);
    let (mat, rate) = (nn.maturityM.0, nn.ratePct.0);
    news(s, NewsItemKind::Info, format!("You extended {} on {} to {}: {} paid down, rate cut to {}%.", n.obligor, n.address, month_label(mat), money(paydown), crate::fmt::to_fixed(rate, 2)));
    Ok("Loan extended.".into())
}

/// notes.ts fileOnNote: foreclosure filed on a defaulted note: the legal fee (cash, then the line), July's sale.
pub fn file_on_note(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, id: &str) -> Result<String, String> {
    let Some(ni) = s.notes.as_ref().and_then(|v| v.iter().position(|x| x.id == id)) else { return Err("You do not hold that loan.".into()) };
    let n = s.notes.as_ref().unwrap()[ni].clone();
    if n.perf == NotePerf::Performing { return Err("The loan is current, so you cannot foreclose.".into()); }
    if n.filedM.is_some() { return Err("Foreclosure is already filed.".into()); }
    let cost = round(n.face.0 * FILE_COST);
    let liq = cr::spendable(s, dv, p, snap, true);
    if liq.2 < cost { return Err(liq_why(format!("Filing costs {} in legal fees", money(cost)), liq)); }
    cr::fund_and_book(s, dv, p, snap, cost, "ga", true, None);
    let month = s.month.0;
    let gap = round(rrange(s, FILE_MIN_M, FILE_MAX_M)) - 5.0;
    let sale = super::sale::next_july_after(month, gap);
    let nn = &mut s.notes.as_mut().unwrap()[ni];
    nn.filedM = Some(JsNum(month));
    nn.saleM = Some(JsNum(sale));
    news(s, NewsItemKind::Warn, format!("Foreclosure filed · {} · auction {}. No interest until then, and {} can still cure before the sale. At the auction you credit bid the loan and take the building. If it is worth more than you are owed, you pay the owner the difference.",
        n.address, month_label(sale), n.obligor));
    Ok("Filed.".into())
}

/// notes.ts noteBid: what the note fetches on the street today (fair less a spread) and the firm that would pay it.
pub fn note_bid(s: &GameState, town: &Town, n: &Note) -> (f64, Option<usize>) {
    let Some(rec) = town.read(s, |_, recs, _| recs(&n.bbl)) else { return (0.0, None) };
    let r = obligor_ix(s, &n.obligorId).map(|i| &s.rivals[i]);
    let perf = n.perf == NotePerf::Performing;
    let px = round(n.face.0 * note_fair_pct(s, &rec, r, n.face.0, perf) * 0.94);
    let pool = paper_buyers(s, town, px, perf, Some(&n.obligorId), Some(&rec));
    (px, best_paper_buyer(s, town, &rec, &n.bbl, &n.obligorId, n.face.0, perf, n.ratePct.0, n.maturityM.0, px, &pool))
}

/// notes.ts sellNote: the note sold to the street's best bid; the claim transfers, the obligor still owes it.
pub fn sell_note(s: &mut GameState, p: &JsMap<ParcelRecord>, id: &str) -> Result<String, String> {
    let Some(n) = s.notes.as_ref().and_then(|v| v.iter().find(|x| x.id == id)).cloned() else { return Err("You do not hold that loan.".into()) };
    let town = Town::new(s, p);
    let (px, bi) = note_bid(s, &town, &n);
    let Some(bi) = bi else { return Err("No firm will buy this loan this month.".into()) };
    let buyer = s.rivals[bi].name.clone();
    let i = s.rivals.iter().position(|x| x.name == buyer).unwrap();
    fund_cheque(s, &town, i, px);
    s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - px);
    s.cash = JsNum(s.cash.0 + px);
    super::fund::log_books(s, "sold", px);
    release_private_street_record(s, &n, Some(&buyer));
    if let Some(v) = s.notes.as_mut() { v.retain(|x| x.id != id); }
    // (one in default is bought for the building, as from a bank)
    if n.perf != NotePerf::Performing { to_own(s, i, &n.bbl, &n.id, n.face); }
    let g = px - n.basis.0;
    news(s, if g >= 0.0 { NewsItemKind::Deal } else { NewsItemKind::Warn }, format!("Loan sold · {} · {} · {}: a {} of {} on the {} it cost you.",
        n.address, buyer, money(px), if g >= 0.0 { "gain" } else { "loss" }, money(g.abs()), money(n.basis.0)));
    Ok(format!("Sold at {}.", money(px)))
}

/// notes.ts payoffQuote: what the senior desk takes today to be rid of your defaulted loan, and whether it will.
pub struct PayoffQuote { pub px: f64, pub bal: f64, pub why: String, pub open: bool }
pub fn payoff_quote(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Option<PayoffQuote> {
    let h = s.holdings.get(bbl)?.clone();
    let loan = h.loan.val()?.clone();
    let w = s.workouts.as_ref().and_then(|w| w.get(bbl))?;
    if w.junior == Some(true) { return None; }
    let rec = lots::resolve_rec(p, s, snap, bbl)?;
    let lender = super::playerloans::loan_lender(&loan);
    let pr = super::firmops::lender_pressure(s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == lender));
    let bal = round(loan.balance.0);
    if let Some(held) = s.firmHeldLoans.as_ref().and_then(|v| v.iter().find(|x| x.bbl == bbl && Some(&x.firmId) == loan.holderFirmId.as_ref())) {
        let px = min(bal, round(held.paid.0 * 1.35));
        return Some(PayoffQuote { px, bal, open: true, why: format!("{lender} paid {} for this loan to get the building. It will take a payoff of {}, up to 35% over what it paid, against {} owed.",
            money(held.paid.0), money(px), money(bal)) });
    }
    let value = cr::owned_holding_value(s, dv, p, snap, &h);
    let town = Town::new(s, p);
    let auction = town.read(s, |lp, recs, lot_for| super::bidround::forced_sale_price(s, lp, recs, &rec, bbl, value, lot_for(&rec).as_ref()));
    let open = pr > 0.25 || auction < bal;
    let px = round(min(bal, max(auction, bal * (0.98 - 0.26 * pr)) * (1.04 - 0.10 * pr)));
    let why = if !open { format!("{lender} has the capital to wait, and the building is worth more than the loan. No discount.") }
        else { format!("{lender} would get about {} at auction, two years from now. It will take {} today against {} owed: {}",
            money(round(auction)), money(px), money(bal), if pr > 0.5 { "it is short of capital." } else { "it prefers cash to the building." }) };
    Some(PayoffQuote { px, bal, why, open })
}

/// notes.ts discountedPayoff: the defaulted senior retired below par (cash, then the line); a credit event.
pub fn discounted_payoff(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Result<String, String> {
    let q = payoff_quote(s, dv, p, snap, bbl);
    let has = s.holdings.get(bbl).is_some_and(|h| h.loan.val().is_some()) && s.workouts.as_ref().is_some_and(|w| w.get(bbl).is_some());
    let (Some(q), true) = (q, has) else { return Err("No loan in default there.".into()) };
    if !q.open { return Err(q.why); }
    let liq = cr::spendable(s, dv, p, snap, true);
    if liq.2 < q.px { return Err(liq_why(format!("The discounted payoff is {}", money(q.px)), liq)); }
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return Err("Unknown parcel.".into()) };
    let (lender, share) = { let l = s.holdings.get(bbl).unwrap().loan.val().unwrap(); (super::playerloans::loan_lender(l), l.share) };
    let discount = q.bal - q.px;
    let paid = cr::fund_cash_need(s, dv, p, snap, q.px, true);
    super::playerloans::log_principal(s, -paid, bbl);
    if let Some(x) = s.firmHeldLoans.as_mut().and_then(|v| v.iter_mut().find(|x| x.bbl == bbl)) { x.payoff = Some(JsNum(q.px)); }
    s.holdings.get_mut(bbl).unwrap().loan = crate::state::Nullable::Null;
    if let Some(w) = s.workouts.as_mut() { w.remove(bbl); }
    rivaldebt::charge_lender_loss(s, &lender, rivaldebt::kept(discount, share), Some(rivaldebt::Who { borrower: "You".into(), id: Some("player".into()), bbl: Some(bbl.to_string()),
        cls: LossClass::Income, how: Some("discounted payoff".into()), why: None }));
    super::playerexit::mark_sponsor(s, SponsorEventKind::Dpo, &rec.address, discount);
    news(s, NewsItemKind::Deal, format!("Discounted payoff · {} · {lender} took {}, {} below the balance. Expect tighter terms from lenders.", rec.address, money(q.px), money(discount)));
    Ok(format!("Paid off for {} cents on the dollar.", crate::fmt::to_fixed(100.0 * q.px / q.bal, 0)))
}
