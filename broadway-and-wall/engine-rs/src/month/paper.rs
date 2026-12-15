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

/// notes.ts holdPaper: the row stays on the record (the borrower still owes it), but it is no desk's paper now.
pub fn hold_paper(s: &mut GameState, bbl: &str, by: &str) {
    if let Some(x) = s.cityLoans.as_mut().and_then(|l| l.get_mut(bbl)) { x.heldBy = Some(by.to_string()); }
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
        if r.failedM.is_some() || r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) || Some(r.id.as_str()) == obligor_id { continue; }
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
        hold_paper(s, &o.bbl, &bid);
        let take_m = s.month.0 + FILE_MIN_M + (super::demand::hash01(&format!("{}:lto-file:{}", n2s(s.seed.0), o.id)) * (FILE_MAX_M - FILE_MIN_M + 1.0)).floor();
        s.rivalNotes.get_or_insert_with(Vec::new).push(GameStateRivalNotesItem { bbl: o.bbl.clone(), firmId: bid, firm: bname.clone(), takeM: JsNum(take_m), face: o.face });
        news(s, NewsItemKind::Event, format!("{} bought the defaulted loan on {} off {} at {} cents before anyone else moved. Loan-to-own; {} has about a year.",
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
        return format!("{lender} is not in trouble — they simply will not carry a non-performing loan through an examination. They are pricing it like people who do not have to sell.");
    }
    if p > 0.7 {
        return format!("{lender} is at {}% capital with {}% of the book not paying. This is not a trade for them, it is a capital ratio. They will take a number.",
            crate::fmt::to_fixed(100.0 * (l.capital.0 / max(1.0, l.book.0)), 1), crate::fmt::to_fixed(l.delinquent.0 * 100.0, 1));
    }
    if p > 0.25 {
        return format!("{lender} is shrinking the book — {}% delinquent and the capital will not carry it. There is some room in the price.", crate::fmt::to_fixed(l.delinquent.0 * 100.0, 1));
    }
    format!("{lender} is comfortable and quoting like it. There is nothing in this for you at their number.")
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
            let performing = x.status.as_str() == "current";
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
                why: format!("{} is in receivership. This is not a desk pricing a loan — it is a receiver emptying a filing cabinet, and the ask is what that always is: the number that makes it somebody else's file.", l.name),
            });
            if let Some(f) = s.bankFails.as_mut().and_then(|v| v.iter_mut().rev().find(|b| b.lender == l.name && b.reopenedM.is_none())) {
                f.sold = Some(JsNum(f.sold.map_or(0.0, |v| v.0) + 1.0));
                f.soldFace = Some(JsNum(f.soldFace.map_or(0.0, |v| v.0) + round(x.balance.0)));
                f.soldAsk = Some(JsNum(f.soldAsk.map_or(0.0, |v| v.0) + round(x.balance.0 * ask)));
            }
            news(s, NewsItemKind::Deal, format!("The receiver for {} is selling the loan on {} — {} of face at {} cents.",
                l.name, rec.address, super::demand::money(x.balance.0), crate::fmt::to_fixed(100.0 * ask, 0)));
            return;
        }
        let pr = super::firmops::lender_pressure(Some(l));
        let npl = l.delinquent.0 > 0.028;
        let perf = !npl && pr > 0.22;
        if !npl && !perf { continue; }
        let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| { let r = &s.rivals[i]; r.failedM.is_none() && !r.bbls.is_empty() && r.aum.map_or(0.0, |v| v.0) > 0.0 }).collect();
        if live.is_empty() { return; }
        let pool: Vec<usize> = if npl {
            live.into_iter().filter(|&i| { let r = &s.rivals[i]; r.stressMs.map_or(0.0, |v| v.0) > 0.0 || r.debt.0 / max(1.0, r.aum.unwrap().0) > 0.62 }).collect()
        } else { live };
        if pool.is_empty() { return; }
        let ri = pool[(rng(s) * pool.len() as f64).floor() as usize];
        let r = s.rivals[ri].clone();
        let row_of = |s: &GameState, b: &str| s.cityLoans.as_ref().and_then(|c| c.get(b)).cloned();
        let beat = s.beaten.as_deref().unwrap_or(&[]).iter().find(|b| b.firmId == r.id && r.bbls.contains(&b.bbl)).map(|b| b.bbl.clone());
        let mine: Vec<String> = r.bbls.iter().filter(|b| row_of(s, b).is_some_and(|x| x.lender == l.name)).cloned().collect();
        let current_mine: Vec<String> = mine.iter().filter(|b| row_of(s, b).is_some_and(|x| x.status.as_str() == "current")).cloned().collect();
        let performing = !npl;
        let beat_held = beat.as_ref().is_some_and(|b| r.bbls.contains(b) && if performing { current_mine.contains(b) } else { mine.contains(b) });
        let bbl = if beat_held { beat.unwrap() }
            else if performing && !current_mine.is_empty() { current_mine[(rng(s) * current_mine.len() as f64).floor() as usize].clone() }
            else if !mine.is_empty() { mine[(rng(s) * mine.len() as f64).floor() as usize].clone() }
            else { r.bbls[(rng(s) * r.bbls.len() as f64).floor() as usize].clone() };
        if s.holdings.get(&bbl).is_some() || notes_has(s, &bbl) { return; }
        if offers_has(s, &bbl) { return; }
        if rn_has(s, &bbl) { return; }
        let Some(rec) = Town::new(s, p).rec(s, &bbl) else { return };
        if rec.class == AssetClass::Land { return; }
        let row = row_of(s, &bbl);
        let clean = {
            let mk = super::land::market_of(&s.econ);
            let lp = super::value::LandPx::new(&s.econ, mk.as_ref());
            super::value::asset_value(&lp, &rec, &s.econ, mark::asset_grade(&r, &rec), None)
        };
        if clean < 500_000.0 { return; }
        let ours = row.as_ref().filter(|x| x.lender == l.name);
        if performing && ours.is_none() { continue; }
        let face = match ours { Some(x) => x.balance.0, None => round(clean * min(1.4, r.debt.0 / max(1.0, r.aum.unwrap().0))) };
        if face < 750_000.0 { return; }
        let id = s.nextNoteId.map_or(1.0, |v| v.0) + 1.0;
        s.nextNoteId = Some(JsNum(id));
        let rate = match ours { Some(x) => x.ratePct.0, None => { let d = rrange(s, 1.6, 3.2); fixed(s.econ.indexRate.0 + d, 2) } };
        let maturity = match ours { Some(x) => max(month + 3.0, x.maturityM.0), None => month + round(rrange(s, 6.0, 84.0)) };
        let ask = fixed(note_ask_pct(s, &rec, Some(&r), face, performing, &l.name), 4);
        let cure = fixed(p_cure(s, Some(&r), face), 3);
        let expires = month + round(rrange(s, 3.0, 6.0));
        let why = selling_because(s, &l.name, performing);
        s.noteOffers.get_or_insert_with(Vec::new).push(NoteOffer {
            id: format!("NO{}", n2s(id)), bbl: bbl.clone(), address: rec.address.clone(), lender: l.name.clone(), obligorId: r.id.clone(), obligor: r.name.clone(),
            face: JsNum(face), ratePct: JsNum(rate), maturityM: JsNum(maturity), perf: if performing { NotePerf::Performing } else { NotePerf::Nonperforming },
            askPct: JsNum(ask), cure: JsNum(cure), offeredM: s.month, expiresM: JsNum(expires), why,
        });
        news(s, NewsItemKind::Deal, format!("{} is offering the {}loan on {} — {} of face at {} cents. Borrower: {}.",
            l.name, if performing { "" } else { "defaulted " }, rec.address, super::demand::money(face), crate::fmt::to_fixed(100.0 * ask, 0), r.name));
        return;   // one a month, city-wide
    }
}
