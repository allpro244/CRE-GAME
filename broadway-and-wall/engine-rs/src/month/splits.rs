//! LOT SPLITS RECORDED (lotsplit.ts `tickSplits`, RUST_PORT_PLAN.md phase 3 item 5).
//!
//! Splits are no longer filed; a save from before they were removed can still
//! hold some on file, and they finish here: the board's vote on a major one (a
//! draw keyed to the application), then the recording. The player's
//! recording writes the new deeds, divides the basis, the assessment and the
//! loan by relative value, and pays the lender's release in cash, all or
//! nothing. A firm's recording puts the lots in its book.
//!
//! THE PARCEL TABLE CHANGES HERE, the one step that writes it. The table is
//! `state::PARCELS`, read everywhere through `lots::with_parcels` (a shared
//! borrow). So the new records are built from a copy of the parent, written
//! in one short exclusive borrow (`JsMap::set`: JavaScript's key order), and
//! every view kept on the table is forgotten (`forget_caches`, as TS
//! `bumpTable`) before anything reads it again. No borrow is held across a
//! call. The step returns the lots it added to the BBL list, in order: Rust
//! keeps no list, and until the month moves to Rust the caller writes them
//! into its own table and list (TS stays the page's table).
use crate::fmt::{number_to_string as ns, to_fixed};
use crate::fmath::pow;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable, PARCELS};
use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;
use super::tables as T;

fn truthy(x: &Option<String>) -> bool { x.as_deref().is_some_and(|v| !v.is_empty()) }

/// Every view kept on the table (TS tableVersion.ts `bumpTable`).
pub fn forget_caches() {
    lots::forget_table();
    super::demand::forget_table();
}

/// lotsplit.ts pieceAddress: "16 Cortland St" -> "16A Cortland St"; without a number, "... lot B".
fn piece_address(addr: &str, k: usize) -> String {
    let l = char::from(65 + min(25.0, k as f64) as u8);
    // /^(\d+)([A-Z]?)(\s.*)$/: digits, an optional capital, then whitespace and a line with no terminator
    let b: Vec<char> = addr.chars().collect();
    let mut i = 0;
    while i < b.len() && b[i].is_ascii_digit() { i += 1; }
    let digits = i;
    let fits = |j: usize| -> bool {
        j < b.len() && is_js_space(b[j]) && b[j..].iter().all(|&c| !matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}'))
    };
    if digits > 0 {
        // the optional capital is greedy, then backtracks
        if digits < b.len() && b[digits].is_ascii_uppercase() && fits(digits + 1) {
            let rest: String = b[digits + 1..].iter().collect();
            return format!("{}{}{}{}", b[..digits].iter().collect::<String>(), b[digits], l, rest);
        }
        if fits(digits) {
            let rest: String = b[digits..].iter().collect();
            return format!("{}{}{}", b[..digits].iter().collect::<String>(), l, rest);
        }
    }
    format!("{addr} lot {l}")
}
/// JavaScript's `\s`.
fn is_js_space(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}'
        | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}

/// lotsplit.ts splitRecords: one split's lots as parcel records, from the parent's record and the recipe.
pub fn split_records(p: &ParcelRecord, sp: &SplitRecord) -> Vec<ParcelRecord> {
    let mut k = 0;
    sp.pieces.iter().map(|pc| {
        let keep = pc.bbl == sp.parent;
        let share = pc.a.0 / max(1.0, p.lotArea.0);
        let land = round(p.assessedLand.0 * share);
        let usable = max(1.0, pc.a.0 - pc.burden.map_or(0.0, |v| v.0));
        let lost = p.corner == Some(true) && pc.corner != Some(true);
        let mut r = p.clone();
        if lost {
            r.locPremium = p.locPremium.map(|v| JsNum(to_fixed(v.0 / T::SPLIT_CORNER_K, 4).parse::<f64>().unwrap()));
            r.demandScore = JsNum(max(4.0, min(100.0, round(p.demandScore.0 * pow(T::SPLIT_CORNER_K, -T::SPLIT_DEMAND_GAMMA)))));
        }
        r.bbl = pc.bbl.clone();
        r.lotArea = JsNum(usable);
        r.lotFront = Some(pc.f);
        r.lotDepth = Some(pc.d);
        r.centroid = pc.c;
        r.corner = Some(pc.corner == Some(true));
        r.assessedLand = JsNum(land);
        r.assessedTotal = JsNum(if keep { max(land, round(p.assessedTotal.0 - p.assessedLand.0 * (1.0 - share))) } else { land });
        r.landPsfHistory = p.landPsfHistory.clone();
        r.imputed = p.imputed.clone();
        r.split = Some(sp.id);
        r.flag = if truthy(&pc.over) { Some(true) } else { None };
        if keep { return r; }
        k += 1;
        r.address = piece_address(&p.address, k);
        r.lot = format!("{}-{k}", p.lot);
        r.bldgClass = "V1".into();
        r.class = AssetClass::Land;
        r.mix = None; r.suites = None; r.product = None;
        r.bldgArea = JsNum(0.0); r.floors = JsNum(0.0); r.yearBuilt = JsNum(0.0); r.unitsRes = JsNum(0.0);
        r.buildSpec = None;
        r
    }).collect()
}

/// lotsplit.ts materializeSplit: one recorded split's lots into the table (and `added`, the BBL list's new tail).
pub(crate) fn materialize_split(sp: &SplitRecord, added: &mut Vec<String>) {
    if sp.done != Some(true) { return; }
    let recs = PARCELS.with(|t| {
        let t = t.borrow();
        let t = t.as_ref().expect("no parcel table loaded (parcels_load)");
        let p = t.get(&sp.parent)?;
        if p.split.map_or(0.0, |v| v.0) >= sp.id.0 { return None; }
        Some(split_records(p, sp))
    });
    let Some(recs) = recs else { return };
    PARCELS.with(|t| {
        let mut t = t.borrow_mut();
        let t = t.as_mut().unwrap();
        for r in recs {
            if r.bbl != sp.parent && t.get(&r.bbl).is_some() { continue; }
            let is_new = !t.get(&r.bbl).is_some();
            let b = r.bbl.clone();
            t.set(&b, r);
            if is_new { added.push(b); }
        }
    });
    forget_caches();
}
/// lotsplit.ts materializeSplits: every recorded split's lots, in the order they were recorded.
pub(crate) fn materialize_splits(s: &GameState, added: &mut Vec<String>) {
    for sp in s.splits.iter().flatten() { materialize_split(sp, added); }
}

fn sp(s: &GameState, i: usize) -> &SplitRecord { &s.splits.as_ref().unwrap()[i] }
fn spm(s: &mut GameState, i: usize) -> &mut SplitRecord { &mut s.splits.as_mut().unwrap()[i] }

fn news(s: &mut GameState, kind: &str, text: String) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl: None, why: None, lease: None });
}
fn planning_event(s: &mut GameState, bbl: &str, amount: f64, outcome: String) {
    let m = s.month;
    super::signing::record_property_event(s, bbl, PropertyEvent { m, kind: PropertyEventKind::from_js("planning").unwrap(), r#use: None, sf: None, floors: None,
        party: None, otherParty: None, amount: Some(JsNum(amount)), outcome: Some(outcome) });
}

/// lotsplit.ts lapse.
fn lapse(s: &mut GameState, i: usize, why: &str, player: bool) {
    spm(s, i).lapsed = Some(why.to_string());
    if player {
        let parent = sp(s, i).parent.clone();
        news(s, "warn", format!("The split at {parent} lapsed: {why}. The fees are spent."));
    }
}

/// lotsplit.ts landHolding: a vacant lot's deed cut from its parent's.
fn land_holding(parent: &Holding, rec: &ParcelRecord, basis: f64) -> Holding {
    let mut v = serde_json::json!({
        "bbl": rec.bbl, "boughtM": parent.boughtM.0, "costBasis": basis, "assessed": 0, "loan": null,
        "condition": super::holding::initial_condition(rec), "tenants": [], "cfHistory": [],
    });
    if parent.fundOwned == Some(true) { v["fundOwned"] = true.into(); }
    if let Some(sh) = parent.fundShare.filter(|v| v.0 != 0.0 && !v.0.is_nan()) { v["fundShare"] = serde_json::to_value(sh).unwrap(); }
    serde_json::from_value(v).expect("land holding")
}

/// recordSplit's release payment the cash could not make (TS `SplitShort`).
struct Short(f64);

/// lotsplit.ts recordSplit: the deeds, the money, the loan.
fn record_split(s: &mut GameState, i: usize, added: &mut Vec<String>) -> Result<(), Short> {
    let parent = sp(s, i).parent.clone();
    let have_p = lots::with_parcels(|p| p.get(&parent).is_some());
    let Some(h) = s.holdings.get(&parent) else {
        let by = truthy(&sp(s, i).by);
        lapse(s, i, "the deed changed hands before it was recorded", !by);
        return Ok(());
    };
    if !have_p {
        let by = truthy(&sp(s, i).by);
        lapse(s, i, "the deed changed hands before it was recorded", !by);
        return Ok(());
    }
    if s.developments.get(&parent).is_some() || h.sale.is_some() || s.facility.as_ref().is_some_and(|f| f.bbls.contains(&parent)) {
        lapse(s, i, "the lot was built on, listed or pledged before the split was recorded", true);
        return Ok(());
    }
    let built_now = lots::with_parcels(|p| {
        let mut snap = TownSnap::new(s, p);
        lots::resolve_rec(p, s, &mut snap, &parent).is_some_and(|b| b.class != AssetClass::Land && b.bldgArea.0 > 0.0)
    });
    let n_pieces = sp(s, i).pieces.len();
    if !sp(s, i).pieces.iter().any(|pc| pc.bbl == parent) || (built_now && n_pieces < 2) {
        lapse(s, i, "the planned lots no longer fit the land", true);
        return Ok(());
    }
    let id = sp(s, i).id.0;
    spm(s, i).done = Some(true);
    s.cutOrder.get_or_insert_with(Vec::new).push(format!("s:{}", ns(id)));
    materialize_splits(s, added);
    let piece_bbls: Vec<String> = sp(s, i).pieces.iter().map(|pc| pc.bbl.clone()).collect();
    let recs: Vec<ParcelRecord> = lots::with_parcels(|p| piece_bbls.iter().map(|b| p.get(b).cloned().unwrap_or_else(|| panic!("tickSplits: no record for piece {b}"))).collect());
    let ph = s.holdings.get(&parent).unwrap().clone();
    for r in &recs { if r.bbl != parent { s.holdings.set(&r.bbl, land_holding(&ph, r, 0.0)); } }
    // the land's other per-deed facts follow the dirt
    for r in &recs {
        if r.bbl == parent { continue; }
        if let Some(a) = s.landAdj.get(&parent).copied() { s.landAdj.set(&r.bbl, a); }
    }
    let month = s.month.0;
    let cost = sp(s, i).cost.0;
    let debt_mode = sp(s, i).debt.as_ref().map(|d| d.mode);
    let out = lots::with_parcels(|p| -> Result<Vec<f64>, Short> {
        let mut dv = DeskViews::new(p);
        let mut snap = TownSnap::new(s, p);
        let mut vals = Vec::with_capacity(recs.len());
        for r in &recs {
            let hh = s.holdings.get(&r.bbl).unwrap().clone();
            vals.push(max(0.0, super::credit::owned_holding_value(s, &mut dv, p, &mut snap, &hh)));
        }
        let mut v_sum = vals.iter().fold(0.0, |a, b| a + b);
        if v_sum == 0.0 || v_sum.is_nan() { v_sum = 1.0; }
        // COST AND ASSESSMENT BY RELATIVE VALUE (ASC 970-360-30-1)
        let h = s.holdings.get(&parent).unwrap();
        let swap0 = h.swapGain.map(|g| g.0);
        let mut swap_left = swap0;
        let (basis0, assessed0) = (h.costBasis.0, h.assessed.map_or(0.0, |v| v.0));
        let (mut b_left, mut a_left) = (basis0, assessed0);
        let keep_i = piece_bbls.iter().position(|b| *b == parent).unwrap();
        for (k, r) in recs.iter().enumerate() {
            if k == keep_i { continue; }
            let sh = vals[k] / v_sum;
            let hb = s.holdings.get_mut(&r.bbl).unwrap();
            hb.costBasis = JsNum(round(basis0 * sh)); b_left -= hb.costBasis.0;
            if let Some(g) = swap0 { let part = round(g * sh); hb.swapGain = Some(JsNum(part)); swap_left = swap_left.map(|x| x - part); }
            hb.assessed = Some(JsNum(round(assessed0 * sh))); a_left -= hb.assessed.unwrap().0;
        }
        let h = s.holdings.get_mut(&parent).unwrap();
        h.costBasis = JsNum(b_left); h.swapGain = swap_left.map(JsNum); h.assessed = Some(JsNum(a_left));
        let loan = h.loan.val().cloned();
        if let Some(l) = loan.filter(|l| l.balance.0 > 0.0) {
            let allocate = match debt_mode { Some(m) => m == SplitRecordDebtMode::Allocate, None => super::quote::product_by_id(&l.product).is_some_and(|p| !super::quote::on_income(&p)) };
            let b = l.balance.0;
            let mut paydown = 0.0;
            if allocate { paydown = max(0.0, round(b - l.maxLTV.0 * v_sum)); } else {
                for k in 0..recs.len() { if k != keep_i { paydown += round(T::RELEASE_PREMIUM * b * (vals[k] / v_sum)); } }
                paydown = min(b, paydown);
                paydown = min(b, paydown + max(0.0, round(b - paydown - l.maxLTV.0 * vals[keep_i])));
            }
            let penalty = if paydown > 0.0 {
                super::holderfloor::prepay_penalty(l.prepay.map_or("open", |x| x.as_str()), l.prepayUntilM.map_or(0.0, |v| v.0), paydown, l.ratePct.0,
                    l.floating == Some(true), month, &s.econ)
            } else { 0.0 };
            if paydown > 0.0 {
                let due = round(paydown + penalty);
                // could not pay: the caller puts the deed back as it was and the split lapses
                if s.cash.0.floor() < due { return Err(Short(due)); }
                if super::credit::fund_cash_need(s, &mut dv, p, &mut snap, due, false) < due { return Err(Short(due)); }
                // the release paydown is principal; only the prepayment is a cost
                if -paydown != 0.0 && (-paydown).is_finite() { super::fund::log_books_deed(s, "borrowed", -paydown, &parent, false); }
                if due - paydown > 0.0 { super::fund::log_books_deed(s, "debtSvc", due - paydown, &parent, false); }
                let lm = s.holdings.get_mut(&parent).unwrap().loan.val_mut().unwrap();
                lm.balance = JsNum(max(0.0, lm.balance.0 - paydown));
            }
            let l = s.holdings.get(&parent).unwrap().loan.val().unwrap().clone();
            if allocate && l.balance.0 > 0.0 {
                // THE NOTE FOLLOWS THE LAND INTO ITS LOTS, by value, to the dollar
                let (bk, pk) = (l.balance.0, l.principal.0);
                let (mut left_b, mut left_p) = (bk, pk);
                for (k, r) in recs.iter().enumerate() {
                    if k == keep_i { continue; }
                    let sh = vals[k] / v_sum;
                    let (bb, pr) = (round(bk * sh), round(pk * sh));
                    left_b -= bb; left_p -= pr;
                    let mut ln = l.clone();
                    ln.balance = JsNum(bb); ln.principal = JsNum(pr); ln.monthlyPmt = JsNum(round(l.monthlyPmt.0 * sh * 100.0) / 100.0);
                    super::signing::recast_payment(&mut ln, month);
                    s.holdings.get_mut(&r.bbl).unwrap().loan = Nullable::Val(ln);
                }
                let lm = s.holdings.get_mut(&parent).unwrap().loan.val_mut().unwrap();
                lm.balance = JsNum(left_b); lm.principal = JsNum(left_p);
            }
            let h = s.holdings.get_mut(&parent).unwrap();
            if h.loan.val().unwrap().balance.0 <= 0.5 { h.loan = Nullable::Null; }
            else { super::signing::recast_payment(h.loan.val_mut().unwrap(), month); }
        }
        Ok(vals)
    })?;
    let n = recs.len();
    planning_event(s, &parent, cost, format!("Split into {n} lots"));
    let p_addr = lots::with_parcels(|p| p.get(&parent).map(|r| r.address.clone()));
    // TS reads `P.address` off the parent's record as it was before the recording; the keeping lot keeps it
    let p_addr = p_addr.unwrap_or_default();
    for r in &recs { if r.bbl != parent { planning_event(s, &r.bbl, 0.0, format!("Split from {p_addr}")); } }
    if !truthy(&sp(s, i).by) {
        let kids: Vec<String> = recs.iter().filter(|r| r.bbl != parent).map(|r| r.address.clone()).collect();
        let each: Vec<String> = out.iter().map(|v| super::demand::money(*v)).collect();
        news(s, "deal", format!("Recorded: {p_addr} is now {n} lots. New deeds: {}. The lots are worth {} on today's market.", kids.join(", "), each.join(" / ")));
    }
    Ok(())
}

/// lotsplit.ts recordRivalSplit.
fn record_rival_split(s: &mut GameState, i: usize, added: &mut Vec<String>) {
    let (parent, by) = (sp(s, i).parent.clone(), sp(s, i).by.clone().unwrap_or_default());
    let ri = s.rivals.iter().position(|x| x.id == by);
    let gone = match ri {
        None => true,
        Some(ri) => !s.rivals[ri].bbls.contains(&parent) || s.cityLoans.as_ref().is_some_and(|m| m.get(&parent).is_some())
            || s.developments.get(&parent).is_some() || s.listings.iter().any(|l| l.bbl == parent),
    };
    if gone { lapse(s, i, "the deed changed before recording", false); return; }
    let ri = ri.unwrap();
    spm(s, i).done = Some(true);
    let id = sp(s, i).id.0;
    s.cutOrder.get_or_insert_with(Vec::new).push(format!("s:{}", ns(id)));
    materialize_splits(s, added);
    let pieces: Vec<String> = sp(s, i).pieces.iter().map(|p| p.bbl.clone()).collect();
    if super::room::played(s) {
        let areas: Vec<(String, f64)> = sp(s, i).pieces.iter().map(|p| (p.bbl.clone(), max(0.0, p.a.0))).collect();
        let all = max(1.0, areas.iter().fold(0.0, |a, x| a + x.1));
        let r = &mut s.rivals[ri];
        let cost = super::seller::drop_cost(r, &parent, true);
        for (b, a) in &areas { super::seller::add_cost(r, b, cost * a / all, true); }
    }
    for b in &pieces { if *b != parent && !s.rivals[ri].bbls.contains(b) { s.rivals[ri].bbls.push(b.clone()); } }
    let (n, name, cost) = (pieces.len(), s.rivals[ri].name.clone(), sp(s, i).cost.0);
    planning_event(s, &parent, cost, format!("Split into {n} lots by {name}"));
}

/// lotsplit.ts tickSplits: the month's splits, the staff's sign-offs and the board's decisions.
/// Returns the BBLs added to the list, in order.
pub fn tick_splits(s: &mut GameState) -> Vec<String> {
    let mut added: Vec<String> = Vec::new();
    let n = s.splits.as_ref().map_or(0, |v| v.len());
    if n == 0 { return added; }
    for i in 0..n {
        {
            let x = sp(s, i);
            if x.done == Some(true) || truthy(&x.lapsed) || s.month.0 < x.doneM.0 { continue; }
        }
        if sp(s, i).kind == SplitRecordKind::Major {
            // the board: a draw keyed to the application, not the month's random stream
            let x = sp(s, i);
            let key = format!("split:{}:{}:{}", ns(s.seed.0), x.parent, ns(x.id.0));
            let yes = super::demand::hash01(&key) < x.odds.0;
            let (parent, cost, np) = (x.parent.clone(), x.cost.0, x.pieces.len());
            planning_event(s, &parent, cost, if yes { format!("Subdivision approved: {np} lots") } else { "Subdivision refused".into() });
            if !yes {
                let m = s.month;
                s.splitRefusedM.get_or_insert_with(JsMap::new).set(&parent, m);
                let by = truthy(&sp(s, i).by);
                lapse(s, i, "the board refused it", !by);
                continue;
            }
        }
        if truthy(&sp(s, i).by) { record_rival_split(s, i, &mut added); continue; }
        // all or nothing: a release the cash cannot pay leaves the deed as it was
        let holdings0 = s.holdings.clone();
        let before: Vec<(String, Option<ParcelRecord>)> = lots::with_parcels(|p| sp(s, i).pieces.iter().map(|pc| (pc.bbl.clone(), p.get(&pc.bbl).cloned())).collect());
        let bb_n = added.len();
        if let Err(Short(due)) = record_split(s, i, &mut added) {
            s.holdings = holdings0;
            PARCELS.with(|t| {
                let mut t = t.borrow_mut();
                let t = t.as_mut().unwrap();
                for (b, r) in before { match r { Some(r) => t.set(&b, r), None => { t.remove(&b); } } }
            });
            forget_caches();
            added.truncate(bb_n);
            spm(s, i).done = None;
            let id = sp(s, i).id.0;
            if s.cutOrder.as_ref().and_then(|c| c.last()).is_some_and(|c| *c == format!("s:{}", ns(id))) { s.cutOrder.as_mut().unwrap().pop(); }
            lapse(s, i, &format!("you did not have the lender's release payment of {} in cash", super::demand::money(due)), true);
        }
    }
    added
}

#[cfg(test)]
mod tests {
    use super::piece_address;
    #[test]
    fn addresses() {
        // as lotsplit.ts writes them (checked against JavaScript): the first new lot is k = 1, "B"
        assert_eq!(piece_address("16 Cortland St", 1), "16B Cortland St");
        assert_eq!(piece_address("16B Cortland St", 2), "16BC Cortland St");
        assert_eq!(piece_address("Pier 4", 1), "Pier 4 lot B");
        assert_eq!(piece_address("16", 1), "16 lot B");
        assert_eq!(piece_address("16Bx St", 1), "16Bx St lot B");
        assert_eq!(piece_address("16 A\nB", 1), "16 A\nB lot B");
        assert_eq!(piece_address("7\u{a0}Main", 3), "7D\u{a0}Main");
    }
}
