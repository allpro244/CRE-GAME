//! TWO MOVES ON ONE BUILDING (FINDINGS_BREAKAGES.md): the second move meets the first one as it stands. Land sold from
//! under a building stays sold when the building goes; a lot joined to another leaves its package, and a package never
//! sells a lot twice; a building being rebuilt takes no tenants and backs no second loan; a signed contract holds; and
//! nothing the player does leaves the account below zero.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{appraise, land, lots, mark, portfolio, sales, value::LandPx, with_held};
use engine_rs::state::types::{GameState, Loan, LOI};
use engine_rs::state::{JsNum, Nullable};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// The saved town in its tenth year, with money to buy in it.
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(1e8));
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
/// The player's move: what it said, or why it was refused.
fn act(name: &str, args: Value) -> Result<String, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head["msg"].as_str().unwrap_or("").to_string()) }
}
fn month() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}
/// Bought at its price with no loan.
fn buy(bbl: &str, price: f64) { act("executePurchase", json!([bbl, price, "cash", true, 1])).unwrap_or_else(|e| panic!("{bbl}: {e}")); }

const OFFICE: &str = "1002590002"; // an industrial building with three tenants
const SHOP: &str = "1001910011"; // an office building with three tenants
const LOTS: [&str; 3] = ["1000010001", "1000010002", "1000030001"]; // the first two touch

/// What moved the player's cash and is on no line of the books: nothing, ever.
fn unbooked(before: &GameState, after: &GameState) -> f64 {
    let side = |s: &GameState| {
        let v = serde_json::to_value(&s.books).unwrap();
        let mut booked = 0.0;
        for y in v.as_array().unwrap() {
            for k in ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"] { booked += y[k].as_f64().unwrap_or(0.0); }
            for k in ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"] { booked -= y[k].as_f64().unwrap_or(0.0); }
        }
        let deposits: f64 = s.holdings.0.iter().flat_map(|(_, h)| h.tenants.iter()).map(|t| t.deposit.map_or(0.0, |v| v.0)).sum();
        s.cash.0 - booked - s.loc.balance.0 - deposits
    };
    side(after) - side(before)
}
fn copy() -> GameState { look(|s| s.clone()) }

// ---------------------------------------------------------------- 1: the land, then the building

/// The most any firm in town would pay for the building today, and who.
fn best_buyer(bbl: &str) -> (f64, String) {
    lots::with_parcels(|p| look(|s| {
        let ids: Vec<String> = s.rivals.iter().filter(|r| r.failedM.is_none()).map(|r| r.id.clone()).collect();
        ids.into_iter().filter_map(|id| sales::walk_away_today(s, p, bbl, Some(&id), 1000.0).filter(|w| w.1).map(|w| (w.0, id)))
            .fold((0.0, String::new()), |a, b| if b.0 > a.0 { b } else { a })
    }))
}
/// A firm's signed offer, on its closing day.
fn sell_to(bbl: &str, firm: &str, price: f64) -> Result<String, String> {
    look(|s| {
        let m = s.month.0;
        let name = s.rivals.iter().find(|r| r.id == firm).unwrap().name.clone();
        s.holdings.get_mut(bbl).unwrap().sale = Some(serde_json::from_value(json!({ "ask": price, "listedM": m, "mode": "quiet",
            "offer": { "price": price, "expiresM": m, "from": name, "firmId": firm, "contract": true, "held": true } })).unwrap());
    });
    act("acceptSaleOffer", json!([bbl]))
}

#[cfg_attr(test, test)]
fn land_sold_from_under_a_building_stays_sold() {
    town();
    buy(SHOP, 5_000_000.0);
    // appraised this January
    let whole = lots::with_parcels(|p| look(|s| {
        let h = s.holdings.get(SHOP).unwrap().clone();
        let mut dv = engine_rs::month::streetmonth::DeskViews::new(p);
        let rec = lots::resolve_rec_only(p, s, SHOP).unwrap();
        let v = engine_rs::month::credit::live_holding_value(s, &mut dv, &rec, &h).round();
        let y = (s.month.0 / 12.0).floor();
        let h = s.holdings.get_mut(SHOP).unwrap();
        (h.yrApprY, h.yrApprV) = (Some(JsNum(y)), Some(JsNum(v)));
        v
    }));
    // (listed, so that the firms see its rent roll before and after)
    let listed = || { act("listForSale", json!([SHOP, whole, "quiet"])).unwrap(); let b = best_buyer(SHOP); act("delist", json!([SHOP])).unwrap(); b };
    let before = listed();
    assert!(before.0 > 0.0);
    act("sellLandLeaseBack", json!([SHOP])).unwrap();
    let (price, mark) = look(|s| { let h = s.holdings.get(SHOP).unwrap(); (h.groundRentOut.as_ref().unwrap().price.0, h.yrApprV.unwrap().0) });
    assert!((whole - mark - price).abs() < 0.05 * price, "land sold at {price:.0}: the building is still marked at {mark:.0}, of {whole:.0}");
    let after = listed();
    assert!(before.0 - after.0 > 0.8 * price, "the best buyer paid {:.0} for land and building, and pays {:.0} for the building, with the land worth {price:.0}", before.0, after.0);
    assert!(after.0 > 0.0, "nobody will have the building at all");
    // the lease goes with the building to the firm that buys it
    let lease = look(|s| s.holdings.get(SHOP).unwrap().groundRentOut.clone().unwrap());
    sell_to(SHOP, &after.1, after.0 * 0.9).unwrap();
    look(|s| {
        assert_eq!(s.econ.landLeases.as_ref().and_then(|l| l.get(SHOP)), Some(&lease), "the ground lease is gone with the sale");
        lots::with_parcels(|p| {
            let rec = lots::resolve_rec_only(p, s, SHOP).unwrap();
            let r = s.rivals.iter().find(|r| r.id == after.1).unwrap();
            let read = |s: &GameState| { let m = land::market_of(&s.econ); let lp = LandPx::new(&s.econ, m.as_ref()); let k = mark::mark_asset(s, &lp, r, &rec, true); (k.v, k.noi) };
            let leased = read(s);
            let pv = appraise::ground_on(s, &rec).pv;
            let mut own = s.clone();
            own.econ.landLeases = None;
            let free = read(&own);
            assert!((free.1 - leased.1 - lease.rentYr.0).abs() < 2.0, "its new owner does not pay the ground rent");
            assert!(pv > 0.0 && leased.0 < free.0 - 0.5 * pv, "its new owner carries it at {:.0}, and at {:.0} with the land", leased.0, free.0);
        });
    });
    // and comes back with it
    buy(SHOP, 1_000_000.0);
    look(|s| {
        assert_eq!(s.holdings.get(SHOP).unwrap().groundRentOut, Some(lease));
        assert!(s.econ.landLeases.is_none());
    });
}

// ---------------------------------------------------------------- 2 and 3: a package and a joined lot

/// These lots listed as a package, with a bid in from a firm that can pay for `of` them.
fn package(bbls: &[&str], of: &[&str]) {
    lots::with_parcels(|p| look(|s| {
        let m = s.month.0;
        let of: Vec<String> = of.iter().map(|b| b.to_string()).collect();
        let i = (0..s.rivals.len()).find(|&i| s.rivals[i].failedM.is_none() && portfolio::package_can_close(s, p, i, &of, 60_000.0, false)).expect("a firm that would buy them");
        let r = &s.rivals[i];
        s.portfolioSale = Some(serde_json::from_value(json!({ "bbls": bbls, "ask": 60_000, "listedM": m, "sumOfParts": 60_000,
            "bids": [{ "name": r.name, "price": 60_000, "expiresM": m + 3.0, "firmId": r.id, "limit": 1.1 }] })).unwrap());
    }));
}
/// The bid signed, and its closing day come.
fn close_package() {
    act("acceptPortfolioBid", json!([""])).unwrap();
    look(|s| { let m = s.month; s.portfolioSale.as_mut().unwrap().bids[0].signedM = Some(m); });
    act("acceptPortfolioBid", json!([""])).unwrap();
}
/// A save from before the check: two of the package's lots joined, the first the site.
fn joined() { look(|s| s.merged.get_or_insert_with(Default::default).set(LOTS[1], LOTS[0].to_string())); }

#[cfg_attr(test, test)]
fn a_lot_joined_to_another_leaves_its_package() {
    town();
    for b in LOTS { buy(b, 50_000.0); }
    package(&[LOTS[1], LOTS[2]], &[LOTS[1], LOTS[2]]);
    // joining one takes it out of the package, which has one lot left and is over
    act("assembleLots", json!([[LOTS[0], LOTS[1]], {}])).unwrap();
    look(|s| assert!(s.portfolioSale.is_none(), "a package of one lot is still for sale"));
    let kid = look(|s| if s.merged.as_ref().unwrap().get(LOTS[1]).is_some() { LOTS[1] } else { LOTS[0] });
    let why = act("listPortfolio", json!([[kid, LOTS[2]], 60_000])).unwrap_err();
    assert!(why.contains("larger site"), "{why}");
}

#[cfg_attr(test, test)]
fn a_package_sells_a_joined_site_once() {
    // both lots of the site in the package: they go together
    town();
    for b in LOTS { buy(b, 50_000.0); }
    package(&[LOTS[0], LOTS[1], LOTS[2]], &[LOTS[0], LOTS[2]]);
    joined();
    close_package();
    look(|s| assert!(LOTS.iter().all(|b| s.holdings.get(b).is_none())));
    // the joined lot alone in it: it stays with its site
    town();
    for b in LOTS { buy(b, 50_000.0); }
    package(&[LOTS[1], LOTS[2]], &[LOTS[2]]);
    joined();
    close_package();
    look(|s| assert!(s.holdings.get(LOTS[1]).is_some() && s.merged.as_ref().unwrap().get(LOTS[1]).is_some(), "the lot is sold and its land is still in your site"));
}

// ---------------------------------------------------------------- 4 and 5: a conversion

fn letter(bbl: &str) -> LOI {
    serde_json::from_value(json!({ "id": 990_001, "bbl": bbl, "kind": "new", "use": "industrial", "name": "Acme", "sector": "logistics", "credit": 0.8, "sf": 5_000, "rentPsf": 12,
        "termM": 60, "tiPsf": 1, "freeM": 1, "net": true, "recovery": "nnn", "arrivedM": 119, "expiresM": 123 })).unwrap()
}
fn converting() {
    town();
    buy(OFFICE, 2_876_000.0);
    act("buyOutTenants", json!([OFFICE])).unwrap();
    look(|s| s.lois.push(letter(OFFICE)));
    act("startAdaptiveReuse", json!([OFFICE, "multifamily"])).unwrap();
}

#[cfg_attr(test, test)]
fn a_conversion_takes_no_tenants() {
    converting();
    look(|s| {
        assert!(s.lois.iter().all(|l| l.bbl != OFFICE), "the letter is still open on a building being gutted");
        s.lois.push(letter(OFFICE));
        s.holdings.get_mut(OFFICE).unwrap().leasingHold = None;
    });
    act("respondLOI", json!([990_001, "accept"])).unwrap_err();
    look(|s| assert!(s.holdings.get(OFFICE).unwrap().tenants.is_empty()));
    // one signed before this was refused goes home with its deposit
    look(|s| {
        let m = s.month.0;
        s.developments.get_mut(OFFICE).unwrap().deliverM = JsNum(m + 1.0);
        s.holdings.get_mut(OFFICE).unwrap().tenants.push(serde_json::from_value(json!({ "name": "Acme", "use": "industrial", "sector": "logistics", "credit": 0.8, "sf": 5_000,
            "rentPsf": 12, "net": true, "recovery": "nnn", "startM": m - 2.0, "endM": m + 60.0, "deposit": 20_000 })).unwrap());
    });
    let mut was = copy();
    for _ in 0..3 {
        month();
        let now = copy();
        assert!(unbooked(&was, &now).abs() < 1.0, "month {}: {:.0} of cash with no line in the books", now.month.0, unbooked(&was, &now));
        was = now;
    }
    look(|s| assert!(s.developments.get(OFFICE).is_none(), "it never opened"));
}

#[cfg_attr(test, test)]
fn a_building_being_rebuilt_backs_no_portfolio_loan() {
    converting();
    buy(SHOP, 5_326_000.0);
    let offered = actions::call_held("pledgeable", "[]", true).unwrap();
    assert!(offered.contains(SHOP) && !offered.contains(OFFICE), "a building site is on the list to pledge");
    let why = act("openFacility", json!([[SHOP, OFFICE], "savings", 0.5])).unwrap_err();
    assert!(why.contains("construction"), "{why}");
}

// ---------------------------------------------------------------- 6: a contract

#[cfg_attr(test, test)]
fn a_signed_contract_holds() {
    town();
    buy(OFFICE, 2_876_000.0);
    buy(SHOP, 5_326_000.0);
    look(|s| {
        let m = s.month.0;
        let (id, name) = (s.rivals[0].id.clone(), s.rivals[0].name.clone());
        s.holdings.get_mut(SHOP).unwrap().sale = Some(serde_json::from_value(json!({ "ask": 6e6, "listedM": m, "mode": "marketed",
            "offer": { "price": 6e6, "expiresM": m + 2.0, "from": name, "firmId": id, "contract": true } })).unwrap());
    });
    for (what, args) in [("listPortfolio", json!([[SHOP, OFFICE], 7e6])), ("listStreetPortfolio", json!([[SHOP, OFFICE], 7e6])), ("listForSale", json!([SHOP, 9e6, "quiet"]))] {
        let why = act(what, args).unwrap_err();
        assert!(why.contains("Under contract"), "{what}: {why}");
    }
    act("delist", json!([SHOP])).unwrap();
    look(|s| assert!(s.holdings.get(SHOP).unwrap().sale.as_ref().is_some_and(|x| x.offer.is_some()), "the signed contract is gone"));
}

// ---------------------------------------------------------------- 7: the account

#[cfg_attr(test, test)]
fn no_move_leaves_the_account_overdrawn() {
    // the deposits go back with the buyout: money in the bank for the one and not the other, and the line pays the rest
    town();
    buy(OFFICE, 2_876_000.0);
    let cost = {
        let (was, held) = look(|s| (s.cash.0, s.holdings.get(OFFICE).unwrap().tenants.iter().map(|t| t.deposit.map_or(0.0, |d| d.0)).sum::<f64>()));
        assert!(held > 5_000.0, "deposits {held}");
        let before = copy();
        act("buyOutTenants", json!([OFFICE])).unwrap();
        let all = was - look(|s| s.cash.0);
        look(|s| *s = before);
        all - held
    };
    look(|s| { s.cash = JsNum(cost + 1_000.0); });
    act("buyOutTenants", json!([OFFICE])).unwrap();
    look(|s| assert!(s.cash.0 >= 0.0, "the account is at {:.0}", s.cash.0));
}

#[cfg_attr(test, test)]
fn a_sale_for_less_than_the_loan_is_paid_for_at_the_table() {
    town();
    buy(SHOP, 5_326_000.0);
    let buyer = { act("listForSale", json!([SHOP, 5e6, "quiet"])).unwrap(); let b = best_buyer(SHOP); act("delist", json!([SHOP])).unwrap(); b };
    let price = (buyer.0 * 0.8).round();
    look(|s| {
        let m = s.month.0;
        let mut loan: Loan = s.holdings.get("1002870008").unwrap().loan.val().unwrap().clone();
        (loan.principal, loan.balance, loan.originM, loan.recourse) = (JsNum(price + 2e6), JsNum(price + 2e6), JsNum(m), Some(true));
        s.holdings.get_mut(SHOP).unwrap().loan = Nullable::Val(loan);
        s.cash = JsNum(50_000.0);
    });
    let was = copy();
    let r = sell_to(SHOP, &buyer.1, price);
    look(|s| match &r {
        Ok(_) => assert!(s.cash.0 >= 0.0, "closed, and the account is at {:.0}", s.cash.0),
        Err(_) => assert!(s.cash.0 == was.cash.0 && s.holdings.get(SHOP).is_some(), "refused, and it moved the state"),
    });
}

#[cfg(not(test))]
fn main() {
    land_sold_from_under_a_building_stays_sold();
    a_lot_joined_to_another_leaves_its_package();
    a_package_sells_a_joined_site_once();
    a_conversion_takes_no_tenants();
    a_building_being_rebuilt_backs_no_portfolio_loan();
    a_signed_contract_holds();
    no_move_leaves_the_account_overdrawn();
    a_sale_for_less_than_the_loan_is_paid_for_at_the_table();
}
