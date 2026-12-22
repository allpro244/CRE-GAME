//! A private owner weighs new borrowing on a building as a firm does (month/streetloans.rs levered_spread): what the
//! building yields and the growth it counts on, over the coupon, against what the new money costs at the table. On the
//! yield alone it turned down every loan whose coupon was above it.
#![cfg(feature = "typed-state")]

use engine_rs::month::{flats, holderlife as hl, lots, owners, quote, rivaldebt, streetloans as sl, with_held, workout};
use engine_rs::state::types::{GameState, ParcelRecord, Rival, SellerKind, StreetLoan};
use engine_rs::state::{JsMap, JsNum};
use std::collections::HashMap;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn hold(state: &[u8]) {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}
/// A firm with no view of its own on rents: it expects what the town does (workout.rs held_growth).
fn plain_firm(s: &GameState) -> Rival {
    let mut r = s.rivals.iter().find(|r| r.mind.is_some()).expect("a firm with a mind").clone();
    let o = &mut r.mind.as_mut().unwrap().outlook;
    (o.optimism, o.extrapolation) = (JsNum(0.0), JsNum(0.0));
    r
}
/// The firms' rule on this loan (maturities.rs tick_maturities): the new money, its spread, its gain over the term and its
/// cost. None when there is nothing more to lend, or no room for it.
fn firms_rule(s: &GameState, p: &JsMap<ParcelRecord>, firm: &Rival, x: &StreetLoan) -> Option<(f64, f64, f64, f64)> {
    let mut snap = lots::TownSnap::new(s, p);
    let h = owners::holder_of(s, p, &mut snap, &x.bbl)?;
    if h.id != x.holderId || h.kind == SellerKind::Lender || hl::estate_death_m(s, &h).is_some() { return None; }
    let rec = lots::resolve_rec(p, s, &mut snap, &x.bbl)?;
    let q = quote::desk_quotes(s, x.value.0, x.noiYr.0, Some(&x.klass), None, None).into_iter().find(|c| c.lender == x.lender && c.product == x.product)?;
    let take = ((hl::holder_mind(s, &h).ltv_target * x.value.0).min(q.principal) - x.balance.0).round();
    if !(take > 0.0) || !sl::desk_has_room(s, &x.lender, &x.holderId, x.balance.0 + take, &HashMap::new(), x.balance.0, None) { return None; }
    let y = x.noiYr.0 / x.value.0;
    let spread = y + workout::held_growth(s, firm, &rec, y) - x.ratePct.0 / 100.0;
    let term_y = (x.maturityM.0 - s.month.0) / 12.0;
    Some((take, spread, spread * take * term_y, rivaldebt::product_cost(Some(&x.product), take, take)))
}

#[derive(Default)]
struct Seen { under: usize, unpaid: usize, dear: usize }
/// Each private loan in town, half paid down and renewed for `term_m` months: the owner borrows when a firm would, and
/// pays for the new money what a firm would.
fn renew_all(s: &mut GameState, term_m: f64) -> Seen {
    let firm = plain_firm(s);
    let (mut seen, mut decided, mut charged) = (Seen::default(), Vec::new(), Vec::new());
    let loans: Vec<StreetLoan> = s.streetLoans.as_ref().unwrap().0.iter().filter(|(_, x)| x.klass != "land" && x.value.0 > 0.0 && x.share.is_none()).map(|(_, x)| x.clone()).collect();
    for x0 in &loans {
        let mut x = x0.clone();
        x.balance = JsNum((x.balance.0 / 2.0).round());
        x.maturityM = JsNum(s.month.0 + term_m);
        s.streetLoans.as_mut().unwrap().set(&x.bbl, x.clone());
        if let Some((take, spread, gain, cost)) = lots::with_parcels(|p| firms_rule(s, p, &firm, &x)) {
            let cash0 = s.holderCash.as_ref().unwrap().get(&x.holderId).copied();
            lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); sl::cash_out_at_renewal(s, p, &mut sn, &x.bbl) });
            let pays = spread > 0.0 && gain > cost;
            let drew = s.streetLoans.as_ref().unwrap().get(&x.bbl).unwrap().balance.0 - x.balance.0;
            let got = s.holderCash.as_ref().unwrap().get(&x.holderId).map_or(0.0, |v| v.0) - cash0.map_or(0.0, |v| v.0);
            if drew != if pays { take } else { 0.0 } {
                decided.push(format!("{}: a firm would borrow {} (gain {gain:.0}, cost {cost:.0}) and the owner drew {drew:.0}", x.bbl, if pays { take } else { 0.0 }));
            } else if pays && (got - (take - cost)).abs() > 1.0 {
                charged.push(format!("{}: {take:.0} costs a firm {cost:.0} at the table and cost the owner {:.0}", x.bbl, take - got));
            }
            if pays && x.noiYr.0 / x.value.0 <= x.ratePct.0 / 100.0 { seen.under += 1; }
            if spread > 0.0 && !pays { seen.dear += 1; }
            if !(spread > 0.0) { seen.unpaid += 1; }
            if let Some(c) = cash0 { s.holderCash.as_mut().unwrap().set(&x.holderId, c); }
        }
        s.streetLoans.as_mut().unwrap().set(&x0.bbl, x0.clone());
    }
    assert!(decided.is_empty(), "{} of {} private owners decide otherwise than a firm on the same loan, first {}", decided.len(), loans.len(), decided[0]);
    assert!(charged.is_empty(), "{} of {} private owners pay otherwise than a firm for the same money, first {}", charged.len(), loans.len(), charged[0]);
    seen
}

#[cfg_attr(test, test)]
fn a_private_owner_borrows_when_a_firm_would() {
    hold(include_bytes!("../regress/conserve-550991-m239.state.json.gz"));
    with_held(|s| {
        // seven years to earn it: loans whose coupon is over the yield are worth having once growth is counted
        let long = renew_all(s, 84.0);
        assert!(long.under >= 5, "{} loans turn on the growth: too few to test it", long.under);
        // three months: the same loans do not earn back what they cost at the table
        let short = renew_all(s, 3.0);
        assert!(short.dear >= 5, "{} loans turn on the cost: too few to test it", short.dear);
        // rents the town expects to fall: the growth that carried those loans is gone
        for (_, g) in s.econ.growthExp.as_mut().unwrap().0.iter_mut() { *g = JsNum(-0.06); }
        let falling = renew_all(s, 84.0);
        assert!(falling.unpaid > long.unpaid, "falling rents put off no owner: {} against {}", falling.unpaid, long.unpaid);
        Ok(())
    })
    .unwrap();
}

/// The first day's notes: an owner that rolled its loan before the game began re-levered it by the same rule.
#[cfg_attr(test, test)]
fn the_opening_book_rolled_by_the_same_rule() {
    hold(include_bytes!("../regress/conserve-550991-m000.state.json.gz"));
    with_held(|s| {
        let firm = plain_firm(s);
        s.streetLoans = None;
        lots::with_parcels(|p| sl::read_holders(s, p));
        let loans: Vec<StreetLoan> = s.streetLoans.as_ref().unwrap().0.iter().map(|(_, x)| x.clone()).collect();
        let (mut turned, mut wrong) = (0, Vec::new());
        lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            for x in loans.iter().filter(|x| x.klass != "land") {
                let (Some(h), Some(rec)) = (owners::holder_of(s, p, &mut snap, &x.bbl), lots::resolve_rec(p, s, &mut snap, &x.bbl)) else { continue };
                if hl::estate_death_m(s, &h).is_some() { continue; }
                let (v, noi, grade) = (x.value.0, x.noiYr.0, flats::grade_of(s, &rec));
                let Some(q) = quote::desk_quotes(s, v, noi, Some(&x.klass), None, Some(grade)).into_iter().next() else { continue };
                let pr = quote::product_by_id(q.product).unwrap();
                // the note written on the sheet the rule was read on, and rolled at least once
                let age = s.month.0 - hl::holder_basis_month(s, &h, &x.bbl);
                let into = age % q.term_m;
                if x.product != q.product || !(age - into > 0.0) { continue; }
                let n = pr.amort_years * 12.0;
                let first = (sl::buyer_advance(s, &h, false) * v).min(q.principal);
                let rolled = sl::amortised(first, q.rate_pct, n, age - into);
                let y = noi / v;
                let (take, spread) = (first - rolled, y + workout::held_growth(s, &firm, &rec, y) - q.rate_pct / 100.0);
                let pays = spread > 0.0 && spread * take * q.term_m / 12.0 > rivaldebt::product_cost(Some(q.product), take, take);
                let want = sl::amortised(if pays { first } else { rolled }, x.ratePct.0, n, (into - pr.io_m).max(0.0));
                if pays && y <= q.rate_pct / 100.0 { turned += 1; }
                if (x.balance.0 - want).abs() > 0.002 * v { wrong.push(format!("{}: owes {:.0}, and by the firms' rule {want:.0}", x.bbl, x.balance.0)); }
            }
        });
        assert!(turned >= 5, "{turned} opening notes turn on the growth: too few to test it");
        assert!(wrong.is_empty(), "{} opening notes were not rolled by the firms' rule, first {}", wrong.len(), wrong[0]);
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_private_owner_borrows_when_a_firm_would();
    the_opening_book_rolled_by_the_same_rule();
}
