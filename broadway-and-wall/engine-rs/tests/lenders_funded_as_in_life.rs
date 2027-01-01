//! What a lender's money costs it and what it keeps: a bank pays its owners out of what it earns and grows on the rest;
//! the apartment agency borrows on its own guaranteed bonds and stays open; the bond lender pays for every class of a
//! pool; and a bad record costs a borrower whoever comes second.
#![cfg(feature = "typed-state")]

use engine_rs::month::{lenders, playerloans, pricing, quote, rivaldebt, tables as T, with_held};
use engine_rs::state::types::{CreditRecord, GameState, Lender, LenderKind};
use engine_rs::state::JsNum;
use std::io::Read;

const AGENCY: &str = "Keystone Agency Finance";
const BONDS: &str = "Meridian Street Capital";
const HARBOR: &str = "First Harbor Bank";
const LOCAL: [&str; 3] = [HARBOR, "Alden Savings & Trust", "Tidewater Community Bank"];

fn with_town(f: impl FnOnce(&mut GameState)) {
    let mut text = String::new();
    flate2::read::GzDecoder::new(&include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..]).read_to_string(&mut text).unwrap();
    assert_eq!(engine_rs::state_hold(&text), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}
fn of<'a>(s: &'a GameState, name: &str) -> &'a Lender { s.lenders.as_ref().unwrap().iter().find(|l| l.name == name).unwrap() }
fn of_mut<'a>(s: &'a mut GameState, name: &str) -> &'a mut Lender { s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == name).unwrap() }
fn month(s: &mut GameState) { lenders::tick_lenders(s); s.month = JsNum(s.month.0 + 1.0); }
/// Plays to the month whose books close a year; `each` sees every month's end.
fn year(s: &mut GameState, mut each: impl FnMut(&GameState)) {
    loop { let closes = s.month.0 % 12.0 == 0.0; month(s); each(s); if closes { return; } }
}
/// The national unemployment and the shock to bonds, in points.
fn nation(s: &mut GameState, unemp: f64, shock: f64) {
    s.econ.nat.as_mut().unwrap().unemp = JsNum(unemp / 100.0);
    let z = |k: &str| (k.to_string(), serde_json::json!(if k == "sp" { shock / 100.0 } else { 0.0 }));
    s.econ.natSw = Some(serde_json::from_value(["c", "k", "f", "q", "g", "x", "sp", "oil", "p", "infl"].map(z).into_iter().collect()).unwrap());
}
/// What a lender asks over its benchmark on a building with tenants.
fn asks(s: &GameState, name: &str) -> f64 { pricing::live_spread(&pricing::desk_pricing(s, of(s, name)), "income", None) }

#[cfg_attr(test, test)]
fn a_bank_grows_on_what_it_keeps() {
    with_town(|s| {
        year(s, |_| {});
        for name in LOCAL { let l = of_mut(s, name); l.capital = JsNum(l.capital.0 * 3.0); } // far past what its loans need
        year(s, |_| {});
        for name in LOCAL {
            let l = of(s, name);
            let y = l.incPrevYr.as_ref().unwrap();
            assert!(y.netIncome.0 > 0.0, "{name} earned nothing");
            let share = y.dividends.0 / y.netIncome.0;
            assert!((share - T::BANK_PAYOUT).abs() < 0.01, "{name} paid out {share:.2} of what it earned");
        }
        // two years of losses behind it: the law holds this year's dividends to nothing
        let l = of_mut(s, HARBOR);
        l.keptPrev2 = Some(JsNum(-1e9));
        year(s, |s| assert!(s.month.0 % 12.0 == 1.0 || of(s, HARBOR).divYr.map_or(0.0, |v| v.0) == 0.0, "dividends paid against past losses"));
    });
}

#[cfg_attr(test, test)]
fn the_least_a_bank_holds_rises_with_prices() {
    with_town(|s| {
        let floor = |s: &GameState| T::DE_NOVO_CAPITAL * T::BANK_CRE_SHARE * s.econ.priceLevel.map_or(1.0, |v| v.0) * s.econ.cpi.map_or(1.0, |v| v.0);
        s.econ.cpi = Some(JsNum(4.0));
        let (m, name) = (s.month.0, "Tidewater Community Bank");
        let l = of_mut(s, name);
        (l.failedM, l.reopenM) = (Some(JsNum(m - 24.0)), Some(JsNum(12.0)));
        lenders::tick_lenders(s);
        let (l, least) = (of(s, name), floor(s));
        assert!(l.failedM.is_none(), "still closed");
        assert!(l.capital.0 >= least * 1.14, "reopened on {} where a new bank needs {least}", l.capital.0);
    });
}

#[cfg_attr(test, test)]
fn the_agency_pays_for_its_own_bonds() {
    with_town(|s| {
        of_mut(s, AGENCY).kind = LenderKind::Life; // as an older save has it
        month(s);
        assert_eq!(of(s, AGENCY).kind, LenderKind::Agency);
        let fund = |s: &GameState, n: &str| pricing::desk_pricing(s, of(s, n)).fund.0;
        let usual = 100.0 * T::SPREAD_U_MEAN;
        nation(s, usual, 0.0);
        let calm = [AGENCY, "Pelican Life Insurance", BONDS].map(|n| fund(s, n));
        assert!((calm[0] - 0.34).abs() < 0.01 && calm[1] > 1.0 && calm[2] > 1.0, "a calm month's money: {calm:?}");
        // the worst of 2008: company bonds 5.7 over the ten-year. The agency paid about 3 and the pools' buyers were gone
        nation(s, usual, 5.68 - pricing::CORP_SPREAD_USUAL);
        let bad = [AGENCY, "Pelican Life Insurance", BONDS].map(|n| fund(s, n));
        assert!(bad[0] > 2.0 && bad[0] < 3.1 && bad[0] < bad[1] && bad[1] < bad[2], "a panic's money: {bad:?}");
        // it loses all it has, and lends on: the government fills it up again
        let l = of_mut(s, AGENCY);
        l.capital = JsNum(-l.book.0 * 0.03);
        month(s);
        let l = of(s, AGENCY);
        assert!(l.failedM.is_none() && l.capital.0 >= l.book.0 * T::get(T::LENDER_CAPITAL_RATIO, AGENCY).unwrap() * 0.99, "the agency was left at {} on {}", l.capital.0, l.book.0);
    });
}

#[cfg_attr(test, test)]
fn the_bond_lender_pays_for_the_whole_pool() {
    with_town(|s| {
        month(s);
        nation(s, 100.0 * T::SPREAD_U_MEAN, 0.0);
        let px = pricing::desk_pricing(s, of(s, BONDS));
        let top = pricing::bond_buyers_spread(pricing::CORP_SPREAD_USUAL);
        assert!(px.fund.0 > 1.3 * top && px.fund.0 < 1.42 * top, "all classes at {} where the safest costs {top}", px.fund.0);
        let first_loss = px.cap.get("income").unwrap().0 / (T::get(T::HURDLE, "conduit").unwrap() - s.econ.indexRate.0 - px.fund.0);
        assert!((first_loss - 0.085).abs() < 0.001, "{first_loss} of the pool stands under the bonds");
        // insurers are the cheapest on a building anyone lends on, by about half a point (Fed, 2.18 against 2.64)
        let gap = asks(s, BONDS) - asks(s, "Ashford Life & Annuity");
        assert!(gap > 0.1, "the bond lender is {gap:.2} dearer than an insurer");
    });
}

#[cfg_attr(test, test)]
fn coverage_and_leverage_as_published() {
    with_town(|s| {
        month(s);
        // easy lending
        s.econ.creditIdx = JsNum(1.3); s.econ.creditIdxMean = Some(JsNum(1.0)); s.bankApp = Some(JsNum(1.0));
        assert!(lenders::underwriting_standards(s) > 0.5, "not an easy month");
        let p = |id: &str| quote::product_by_id(id).unwrap();
        assert_eq!(quote::required_dscr(s, &p("agencyFixed"), None), 1.25);
        assert_eq!(quote::required_dscr(s, &p("agencyArm"), None), 1.15);
        assert!(quote::required_dscr(s, &p("conduit"), None) < 1.25);
        for id in ["agencyFixed", "conduit"] {
            let (loan, _) = quote::street_quote(s, &p(id), 2e7, 3.2e6, Some("multifamily"), None, Some("good"));
            assert!(loan > 0.7 * 2e7 && loan <= 0.8 * 2e7 + 1.0, "{id} lends {loan} on 20,000,000");
        }
        // a First Harbor loan made at 1.25 is held to 1.15 after, and the agency tests nothing
        assert_eq!(p("harbor").min_dscr, 1.25);
        assert_eq!(playerloans::coverage_test(s, &p("harbor"), 1.25, 1.25).0, 1.15);
        assert_eq!(playerloans::coverage_test(s, &p("harbor"), 1.10, 1.10).0, 1.10);
        assert_eq!(playerloans::coverage_test(s, &p("agencyFixed"), 1.25, 1.25).0, 0.0);
    });
}

#[cfg_attr(test, test)]
fn a_bad_record_costs_wherever_the_second_lender_is() {
    with_town(|s| {
        month(s);
        let rec = |loans: f64, defaults: f64| CreditRecord { loans: JsNum(loans), defaults: JsNum(defaults) };
        for p in quote::products().filter(|p| p.id != "mezz") {
            assert!(rivaldebt::rel_discount_at(s, &p, Some(&rec(6.0, 4.0))) < -0.1, "{} does not read the record", p.id);
        }
        let mut rate = |r: &CreditRecord| rivaldebt::pick_desk(s, "nobody", 9e6, 2e7, 1.7e6, rivaldebt::Ask { klass: Some("office"), read: Some("good").into(), ..Default::default() }, Some(r)).unwrap();
        let (good, bad) = (rate(&rec(6.0, 0.0)), rate(&rec(6.0, 4.0)));
        assert!(bad.rate_pct > good.rate_pct + 0.1, "{} at {} with four defaults, {} at {} with none", bad.lender, bad.rate_pct, good.lender, good.rate_pct);
    });
}
