//! The banks' and the agency's floating loans are in the town's comparison and the player's (month/quote.rs INCOME_SHEETS),
//! owners choose a loan on what it costs them a year (month/buy.rs all_in_cost_pct), and a desk that loses a loan for
//! want of room calls its parent once for it (month/quote.rs note_shut_out).
#![cfg(feature = "typed-state")]

use engine_rs::month::{balloon, dealview, lots, playerquote as pq, quote, rivaldebt, streetmonth, tables as T, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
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
/// What a loan costs a year, off its sheet: the coupon, and the points and a floater's rate cap over the term or seven years,
/// the shorter: the "All-in" your own loan table shows.
fn yearly(product: &str, rate_pct: f64) -> f64 {
    let p = quote::product_by_id(product).unwrap();
    rate_pct + 100.0 * (T::get(T::PRODUCT_POINTS, product).unwrap_or(0.0) + if p.floating { T::CAP_PREMIUM_PCT } else { 0.0 }) / (p.term_m / 12.0).min(7.0)
}
/// The game compares it to a basis point.
const BP: f64 = 0.0101;
/// Value, income and class.
const BUILDINGS: [(f64, f64, &str); 3] = [(4e6, 3.2e5, "multifamily"), (4e6, 3.2e5, "retail"), (2e7, 1.5e6, "office")];
/// The short rate from one point to six and a half, over a ten-year that stays put.
fn shorts() -> impl Iterator<Item = f64> { (0..23).map(|i| 1.0 + 0.25 * i as f64) }

#[cfg_attr(test, test)]
fn an_owner_is_quoted_the_banks_floating_loans() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        let mut floats: Vec<&str> = BUILDINGS.iter().flat_map(|(v, noi, k)| quote::desk_quotes(s, *v, *noi, Some(k), None, Some("standard")))
            .filter(|q| quote::product_by_id(q.product).is_some_and(|p| p.floating)).map(|q| q.lender).collect();
        floats.sort(); floats.dedup();
        assert_eq!(floats, ["Alden Savings & Trust", "Cordage Debt Partners", "First Harbor Bank", "Keystone Agency Finance"], "the desks quoting an owner floating money");
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn an_owner_takes_the_loan_that_costs_least_a_year() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        let (mut turned, mut wrong) = (0, Vec::new());
        for short in shorts() {
            s.econ.shortIndex = Some(JsNum(short));
            for (value, noi, k) in BUILDINGS {
                // the list a private owner goes down
                let qs = quote::desk_quotes(s, value, noi, Some(k), None, Some("standard"));
                for w in qs.windows(2) {
                    let (a, b) = (yearly(w[0].product, w[0].rate_pct), yearly(w[1].product, w[1].rate_pct));
                    if a > b + BP { wrong.push(format!("short {short}, {k}: {} at {a:.2} a year is listed before {} at {b:.2}", w[0].product, w[1].product)); }
                }
                // the desk a firm picks, with half of what the tightest sheet writes
                let amount = (qs.iter().fold(f64::INFINITY, |a, q| a.min(q.principal)) / 2.0).round();
                let ls = s.lenders.as_ref().unwrap();
                let offers: Vec<(&str, f64)> = qs.iter().filter(|q| rivaldebt::desk_room(s, ls.iter().find(|l| l.name == q.lender).unwrap(), "nobody", false) >= amount)
                    .map(|q| (q.product, q.rate_pct.min(dealview::street_rate_at(s, &quote::product_by_id(q.product).unwrap(), amount / value, Some(k))))).collect();
                let least = |f: &dyn Fn(&(&str, f64)) -> f64| offers.iter().min_by(|a, b| f(a).partial_cmp(&f(b)).unwrap()).copied();
                let (Some(best), Some(coupon)) = (least(&|o| yearly(o.0, o.1)), least(&|o| o.1)) else { continue };
                if best.0 != coupon.0 { turned += 1; }
                let ask = rivaldebt::Ask { klass: Some(k), stab: None, condition: Some("standard"), opening: false, record: false };
                let got = rivaldebt::pick_desk(s, "nobody", amount, value, noi, ask, None);
                let at = offers.iter().find(|o| o.0 == got.product).map_or(f64::INFINITY, |o| yearly(o.0, o.1));
                if at > yearly(best.0, best.1) + BP { wrong.push(format!("short {short}, {k}: a firm takes {} at {at:.2} a year with {} at {:.2}", got.product, best.0, yearly(best.0, best.1))); }
            }
        }
        assert!(turned > 0, "the lowest coupon is always the cheapest loan here: nothing to test");
        assert!(wrong.is_empty(), "{} times an owner is sent to a dearer loan, first {}", wrong.len(), wrong[0]);
        Ok(())
    })
    .unwrap();
}

fn call_of(s: &GameState, name: &str) -> f64 { s.lenders.as_ref().unwrap().iter().find(|l| l.name == name).unwrap().parentCall.map_or(0.0, |v| v.0) }
/// One loan of three million that First Harbor writes at 8, quoted on `sheets` by a desk with room for one million: what that
/// desk calls its parent for.
fn lost(sheets: &[(&'static str, f64)]) -> f64 {
    let (amount, mut called) = (3e6, 0.0);
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        let c = |product: &'static str, rate_pct: f64, room: f64| quote::Contest { lender: quote::product_by_id(product).unwrap().lender, product, rate_pct, principal: amount, room: Some(room) };
        let mut quotes = vec![c("harbor", 8.0, 1e9)];
        quotes.extend(sheets.iter().map(|(p, r)| c(p, *r, 1e6)));
        let name = quotes[1].lender;
        let was = call_of(s, name);
        quote::note_competition(s, &c("harbor", 8.0, 1e9), &quotes, amount, 5e6, Some("multifamily"));
        called = call_of(s, name) - was;
        Ok(())
    })
    .unwrap();
    called
}
#[cfg_attr(test, test)]
fn one_lost_loan_is_one_call_on_the_parent() {
    assert_eq!(lost(&[("agencyFixed", 6.5)]), 2e6, "the agency was two million short of a loan it would have won");
    assert_eq!(lost(&[("agencyFixed", 6.5), ("agencyArm", 6.0)]), 2e6, "the same loan, quoted fixed and floating, is still one loan");
}
#[cfg_attr(test, test)]
fn no_call_for_a_loan_the_desk_would_have_lost_anyway() {
    // a tenth under the bank's coupon, and nearly a point over it a year with two points and a rate cap over three years
    assert!(yearly("cordage", 7.9) > yearly("harbor", 8.0));
    assert_eq!(lost(&[("cordage", 7.9)]), 0.0, "the fund called its investors for a loan it cost more on");
}

#[cfg_attr(test, test)]
fn the_players_maturing_loan_has_the_same_choice() {
    hold(include_bytes!("../regress/conserve-550991-m239.state.json.gz"));
    with_held(|s| {
        let (_, h) = s.holdings.0.iter().find(|(_, h)| h.loan.val().is_some()).expect("a building with a loan").clone();
        let (balance, cond) = (2e5, h.condition.as_str());
        let (mut bank_floats, mut wrong) = (0, Vec::new());
        lots::with_parcels(|p| {
            for short in shorts() {
                s.econ.shortIndex = Some(JsNum(short));
                let mut snap = lots::TownSnap::new(s, p);
                let mut dv = streetmonth::DeskViews::new(p);
                let rec = lots::resolve_rec(p, s, &mut snap, &h.bbl).unwrap();
                let lad = balloon::balloon_ladder(s, &mut dv, p, &mut snap, &h, &rec, balance);
                assert!(lad.principal >= balance && !lad.coll.vacant_dirt && lad.coll.cost_cap.is_none());
                if lad.product.floating && lad.product.id != "cordage" { bank_floats += 1; }
                let at = yearly(lad.product.id, lad.rate_pct);
                let spec = rec.buildSpec.map(|v| v.0);
                for pr in quote::products().filter(|pr| quote::on_income(pr) && !pr.mezz) {
                    if !pq::product_open(s, &pr) || !quote::window_open(s, &pr) || !pq::condition_ok(&pr, Some(cond), spec) { continue; }
                    let q = pq::quote(s, &pr, lad.coll.value, lad.coll.noi, Some(&lad.coll.quote_class), lad.coll.stab, Some(cond), Some(lad.guarantor), Some(lad.coll.value));
                    if (q.principal * lad.coll.hair).round() < balance { continue; }
                    let other = yearly(pr.id, q.rate_pct);
                    if at > other + BP { wrong.push(format!("short {short}: renewed on {} at {at:.2} a year with {} at {other:.2}", lad.product.id, pr.id)); }
                }
            }
        });
        assert!(wrong.is_empty(), "{} times your maturing loan went to a dearer one, first {}", wrong.len(), wrong[0]);
        assert!(bank_floats > 0, "no bank's floating loan ever renewed yours");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    an_owner_is_quoted_the_banks_floating_loans();
    an_owner_takes_the_loan_that_costs_least_a_year();
    one_lost_loan_is_one_call_on_the_parent();
    no_call_for_a_loan_the_desk_would_have_lost_anyway();
    the_players_maturing_loan_has_the_same_choice();
}
