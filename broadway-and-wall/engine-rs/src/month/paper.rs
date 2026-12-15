//! Paper the desks sell and the firms buy (notes.ts): who may buy (`paperBuyers`), the borrower's odds of
//! curing (`pCure`), the record following the paper (`holdPaper`), and rivals.ts `fundCheque` with
//! `lineDrawFor` (a cheque the operating account cannot cover: the partners first, then the line).
use crate::jsnum::{max, min, round};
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
