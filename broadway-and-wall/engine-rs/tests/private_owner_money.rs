//! Private owners only sell (month/streetloans.rs): none ever buys a building or bids on one. A sale's money is the owner's to the
//! dollar, the building's rent goes with the building, and what an owner does not need for its buildings goes home.
#![cfg(feature = "typed-state")]

use engine_rs::month::{dealview, firmplans, land, listings, lots, streetloans as sl, transfer, value, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}
/// The town as saved, and its lots.
fn read<T>(f: impl FnOnce(&mut GameState, &JsMap<ParcelRecord>) -> T) -> T {
    let mut out = None;
    with_held(|s| { out = Some(lots::with_parcels(|p| f(s, p))); Ok(()) }).unwrap();
    out.unwrap()
}
fn act(name: &str, args: serde_json::Value) -> Result<(), String> {
    let out = engine_rs::actions::act_held(name, &args.to_string()).unwrap();
    let head: serde_json::Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    head["err"].as_str().map_or(Ok(()), |e| Err(e.to_string()))
}
fn deeds_of(s: &GameState, id: &str) -> Vec<String> { s.streetDeedHolder.iter().flat_map(|d| d.0.iter()).filter(|(_, who)| who == id).map(|(b, _)| b.clone()).collect() }
/// The owners the register reads, each with its buildings, in the order met.
fn owners(s: &GameState) -> Vec<(String, Vec<String>)> {
    let mut out: Vec<(String, Vec<String>)> = Vec::new();
    for (b, id) in s.streetDeedHolder.iter().flat_map(|d| d.0.iter()) {
        match out.iter_mut().find(|x| x.0 == *id) { Some(x) => x.1.push(b.clone()), None => out.push((id.clone(), vec![b.clone()])) }
    }
    out.retain(|(id, _)| s.holderCfads.as_ref().is_some_and(|c| c.get(id).is_some()));
    out
}
fn play() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]); }

/// A PRIVATE OWNER NEVER BUYS (owner's rule). In six years no building a firm, a lender or you held is a private owner's but one
/// a firm's trust or its people were left when it wound up, no owner takes another's, and none bids on what you have for sale.
#[cfg_attr(test, test)]
fn private_owners_never_buy() {
    town();
    // buildings of your own, for sale at under what you paid
    let on: Vec<(String, f64)> = read(|s, _| { s.cash = JsNum(2e9); s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect() });
    let mine: Vec<String> = on.into_iter().filter(|(b, px)| act("executePurchase", serde_json::json!([b, px, "cash", true, 1])).is_ok()
        && act("listForSale", serde_json::json!([b, (px * 0.9).round(), "marketed"])).is_ok()).map(|x| x.0).collect();
    assert!(mine.len() >= 10, "only {} of your own for sale", mine.len());
    let held = || read(|s, _| s.streetDeedHolder.as_ref().unwrap().0.iter().map(|(b, id)| (b.to_string(), id.clone())).collect::<std::collections::HashMap<String, String>>());
    let (mut was, mut firm_sales, mut offers) = (held(), 0, 0);
    for _ in 0..72 {
        play();
        let now = held();
        read(|s, _| {
            for c in s.comps.iter().flatten().filter(|c| c.m.0 == s.month.0) {
                firm_sales += 1;
                assert!(now.get(&c.bbl).is_none(), "{} was sold in month {} and {} has it", c.bbl, s.month.0, now[&c.bbl]);
            }
            for (b, id) in &now {
                if was.get(b) == Some(id) { continue; }
                assert!(was.get(b).is_none() && s.deedHolder.as_ref().is_some_and(|d| d.get(b).is_some()), "{b} went from {:?} to {id} in month {}", was.get(b), s.month.0);
            }
            for h in s.holdings.0.iter().filter_map(|(_, h)| h.sale.as_ref()) {
                for who in h.bids.iter().flatten().map(|b| b.firmId.clone()).chain(h.offer.iter().map(|o| o.firmId.clone())) {
                    offers += 1;
                    assert!(who.as_deref().is_some_and(|w| s.rivals.iter().any(|r| r.id == w)), "{who:?} bids on your building and is no firm");
                }
            }
        });
        was = now;
    }
    println!("{firm_sales} sales, {offers} offers on your buildings");
    assert!(firm_sales >= 100 && offers >= 20, "{firm_sales} sales and {offers} offers: the test has nothing to hold");
}

/// A save from when they could: what one had put by is in its account, and its bid and contract on your buildings are gone.
#[cfg_attr(test, test)]
fn an_older_save_loses_their_bids() {
    town();
    let on: Vec<(String, f64)> = read(|s, _| { s.cash = JsNum(1e9); s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect() });
    let mine: Vec<String> = on.into_iter().filter(|(b, px)| act("executePurchase", serde_json::json!([b, px, "cash", true, 1])).is_ok()
        && act("listForSale", serde_json::json!([b, px, "marketed"])).is_ok()).map(|x| x.0).take(3).collect();
    read(|s, _| {
        let (id, _) = owners(s).remove(0);
        let had = sl::purse(s, &id);
        s.holderSaved = Some(JsMap::new());
        s.holderSaved.as_mut().unwrap().set(&id, GameStateHolderSavedEntry { usd: JsNum(750_000.0), near: None });
        let (who, firm) = (format!("holder:{id}"), s.rivals[0].clone());
        let m = s.month.0;
        let a = s.holdings.get_mut(&mine[0]).unwrap().sale.as_mut().unwrap();
        a.offer = Some(serde_json::from_value(serde_json::json!({ "price": 1_000_000, "expiresM": m + 2.0, "from": "An owner", "firmId": who, "contract": true })).unwrap());
        let b = s.holdings.get_mut(&mine[1]).unwrap().sale.as_mut().unwrap();
        b.bids = Some(serde_json::from_value(serde_json::json!([
            { "name": "An owner", "firmId": who, "price": 1_000_000, "credibility": 0.9, "note": "" }, { "name": firm.name, "firmId": firm.id, "price": 900_000, "credibility": 0.9, "note": "" }])).unwrap());
        b.offer = Some(serde_json::from_value(serde_json::json!({ "price": 900_000, "expiresM": m + 2.0, "from": firm.name, "firmId": firm.id, "cover": { "from": "An owner", "price": 1_000_000, "id": who } })).unwrap());
        let c = s.holdings.get_mut(&mine[2]).unwrap().sale.as_mut().unwrap();
        c.offer = Some(serde_json::from_value(serde_json::json!({ "price": 1_000_000, "expiresM": m + 2.0, "from": "An owner", "firmId": who, "contract": true, "cover": { "from": firm.name, "price": 980_000, "id": firm.id } })).unwrap());
        engine_rs::creation::load::load_save(s).unwrap();
        assert!(s.holderSaved.is_none() && sl::purse(s, &id) == had + 750_000.0, "{} of {}", sl::purse(s, &id), had + 750_000.0);
        let sale = |b: &String| s.holdings.get(b).unwrap().sale.as_ref().unwrap();
        assert!(sale(&mine[0]).offer.is_none(), "its contract still stands");
        assert_eq!(sale(&mine[1]).bids.as_ref().unwrap().iter().map(|b| b.name.clone()).collect::<Vec<_>>(), vec![firm.name.clone()]);
        assert!(sale(&mine[1]).offer.as_ref().is_some_and(|o| o.cover.is_none() && o.firmId.as_ref() == Some(&firm.id)), "a firm's offer went with it");
        assert!(sale(&mine[2]).offer.as_ref().is_some_and(|o| o.price.0 == 980_000.0 && o.firmId.as_ref() == Some(&firm.id) && o.contract != Some(true)), "the firm behind it is not next in line");
    });
}

/// An owner that sells its last building is paid every dollar of it, and holds none back as a reserve for a building it has sold.
#[cfg_attr(test, test)]
fn the_last_building_sold_is_paid_for_whole() {
    town();
    read(|s, p| {
        // (the town's owners hold several each: all but one that has no loan on it goes first)
        let last: Vec<(String, String)> = owners(s).into_iter().filter(|x| x.1.len() <= 12).filter_map(|(id, b)| {
            let keep = b.iter().find(|b| s.streetLoans.as_ref().unwrap().get(b).is_none())?.clone();
            Some((id, b, keep))
        }).take(5).collect::<Vec<_>>().into_iter().map(|(id, b, keep)| {
            for x in b.iter().filter(|x| **x != keep) { transfer::owner_sells(s, p, x, 1_500_000.0); }
            s.holderCash.as_mut().unwrap().set(&id, JsNum(0.0));
            s.holderCfads.as_mut().unwrap().get_mut(&id).unwrap().cap = JsNum(200_000.0);
            (id, keep)
        }).collect();
        assert!(last.len() >= 3, "only {} owners with a building that has no loan", last.len());
        for (id, bbl) in last {
            let (had, px) = (sl::purse(s, &id), 2_000_000.0);
            let who = transfer::owner_sells(s, p, &bbl, px);
            assert_eq!(who, format!("holder:{id}"));
            let got = sl::purse(s, &id) - had;
            assert!(got > 0.5 * px && got <= px - firmplans::street_sale_cost(px, s), "{id} got {got} of {px}");
            assert!(s.holderCfads.as_ref().unwrap().get(&id).is_none(), "{id} holds a reserve for a building it has sold");
        }
    });
}

/// Money borrowed on its other buildings for a loan that falls due within the year stays in the owner's account until then: it
/// went home the month after as money nobody needed, and the loan was not repaid.
#[cfg_attr(test, test)]
fn money_borrowed_for_a_loan_due_is_kept_for_it() {
    town();
    let raised: Vec<(String, f64, f64, f64)> = read(|s, p| {
        let m = s.month.0;
        let mut out = Vec::new();
        for (id, b) in owners(s) {
            // (a loan for more than any lender will now write on the building, with no more time to be had, and eleven months left)
            let Some(due) = b.iter().find(|b| s.streetLoans.as_ref().unwrap().get(b).is_some_and(|x| x.status == StreetLoanStatus::Current && x.balloonM.is_none())).cloned() else { continue };
            for (k, x) in s.streetLoans.as_mut().unwrap().0.iter_mut().filter(|(_, x)| x.holderId == id) { if *k != due { x.leadM = Some(JsNum(m)); } }
            let x = s.streetLoans.as_mut().unwrap().get_mut(&due).unwrap();
            x.balance = JsNum((x.value.0 * 0.9).round()); x.maturityM = JsNum(m + 11.0); x.leadM = None; x.extensions = Some(JsNum(99.0));
            let (had, keeps) = (sl::purse(s, &id), s.holderCfads.as_ref().unwrap().get(&id).unwrap().cap.0);
            listings::maturity_reviews(s, p, &mut lots::TownSnap::new(s, p));
            let up = sl::purse(s, &id) - had;
            // what a month's rent and loan payments leave of it
            let owes: f64 = s.streetLoans.as_ref().unwrap().0.iter().filter(|(_, x)| x.holderId == id).map(|(_, x)| { let (i, a) = sl::street_debt_service(s, x); i + a }).sum();
            let left = had + up + s.holderCfads.as_ref().unwrap().get(&id).unwrap().cfads.0 / 12.0 - owes;
            if up > 50_000.0 && left > 1.1 * keeps.max(0.5 * up) { out.push((id, up, left, keeps)); }
            if out.len() == 5 { break; }
        }
        out
    });
    assert!(raised.len() >= 3, "only {} owners borrowed for a loan due", raised.len());
    play();
    read(|s, _| for (id, up, left, keeps) in &raised {
        let now = sl::purse(s, id);
        println!("{id}: borrowed {up:.0}, {left:.0} after the month's bills over a reserve of {keeps:.0}, and has {now:.0}");
        assert!(now >= 0.9 * left, "{id} borrowed {up} for a loan due in eleven months, had {left} after the month's bills, and has {now}");
    });
}

/// The rent goes with the building: its seller is not paid it until the next quarterly read.
#[cfg_attr(test, test)]
fn a_building_sold_pays_its_seller_no_more() {
    town();
    read(|s, p| {
        let (id, deeds) = owners(s).into_iter().filter(|x| x.1.len() >= 3).max_by_key(|x| x.1.len()).expect("an owner of three buildings");
        sl::read_again(s, p, &id);
        let was = s.holderCfads.as_ref().unwrap().get(&id).unwrap().cfads.0;
        for b in &deeds[1..] { transfer::owner_sells(s, p, b, 1_500_000.0); }
        let one = s.holderCfads.as_ref().unwrap().get(&id).expect("it still owns one").cfads.0;
        // what the one it kept pays is what an owner of that one is paid
        let m = land::market_kept(&s.econ);
        let lp = value::LandPx::new(&s.econ, m.as_deref());
        let rec = lots::resolve_rec_only(p, s, &deeds[0]).unwrap();
        let v = s.streetDeedValue.as_ref().unwrap().get(&deeds[0]).unwrap().0;
        let noi = dealview::lot_noi_after_tax_yr(s, &lp, &rec, engine_rs::month::flats::grade_of(s, &rec), v);
        println!("{id}: {} buildings paid {was:.0} a year, the one it kept pays {one:.0} of {noi:.0} before its own costs", deeds.len());
        assert!(one <= noi.max(0.0) && one < was, "{id} is still paid {one} a year, having kept a building that earns {noi}");
    });
}

/// What its lender's sale of a building clears over the debt is the owner's, whether or not it owns another; and a deposit handed
/// back after the owner has taken it home leaves the buyer whole and the account at nothing, not in the red.
#[cfg_attr(test, test)]
fn what_a_foreclosure_leaves_is_the_owners() {
    town();
    read(|s, _| {
        let (id, bbl) = ("x-gone".to_string(), s.listings[0].bbl.clone());
        let x: ReoSurplus = serde_json::from_value(serde_json::json!({ "claim": 500_000, "owner": format!("holder:{id}") })).unwrap();
        engine_rs::month::portfolios::settle_reo_surplus(s, &bbl, Some(&x), 800_000.0);
        let over = sl::purse(s, &id);
        assert!(over > 200_000.0, "{over} of $300,000 over the debt");
        let firm = s.rivals[0].cash.0;
        engine_rs::month::firmreview::deposit_leg(s, 0, &id, 5_000.0);
        assert_eq!((s.rivals[0].cash.0, sl::purse(s, &id)), (firm - 5_000.0, over + 5_000.0));
        s.holderCash.as_mut().unwrap().set(&id, JsNum(1_000.0));
        engine_rs::month::firmreview::deposit_leg(s, 0, &id, -5_000.0);
        assert_eq!((s.rivals[0].cash.0, s.holderCash.as_ref().unwrap().get(&id).unwrap().0), (firm, 0.0));
    });
}

/// The tax on a sale that leaves nothing over its loan comes out of what the owner has, and no further.
#[cfg_attr(test, test)]
fn a_sales_tax_is_paid_out_of_what_there_is() {
    town();
    let taxed = read(|s, p| {
        let all: Vec<(String, Vec<String>)> = owners(s).into_iter().take(40).collect();
        let (mut taxed, mut short) = (0, 0);
        for (id, deeds) in all {
            let Some(b) = deeds.iter().find(|b| s.streetLoans.as_ref().unwrap().get(b).is_some()) else { continue };
            for had in [3_000_000.0, 1_000.0] {
                if deeds_of(s, &id).iter().all(|x| x != b) { continue; }
                let was = serde_json::to_value((&s.streetLoans, &s.streetDeedHolder, &s.holderCfads)).unwrap();
                s.holderCash.as_mut().unwrap().set(&id, JsNum(had));
                let px = 4.0 * s.streetDeedValue.as_ref().unwrap().get(b).map_or(1e6, |v| v.0);
                s.streetLoans.as_mut().unwrap().get_mut(b).unwrap().balance = JsNum(px);
                transfer::owner_sells(s, p, b, px);
                let cash = s.holderCash.as_ref().unwrap().get(&id).map_or(0.0, |v| v.0);
                assert!(cash >= 0.0, "{id} is {cash} in the red");
                if cash < had { taxed += 1; if cash == 0.0 { short += 1; } }
                (s.streetLoans, s.streetDeedHolder, s.holderCfads) = serde_json::from_value(was).unwrap();
            }
        }
        println!("{taxed} sales taxed out of the account, {short} of them for all there was");
        taxed
    });
    assert!(taxed >= 5, "only {taxed} sales left their owner a tax to find");
}

/// Heirs who keep the buildings as a firm take the rent with them: the old owner's account is not paid it until its next read.
#[cfg_attr(test, test)]
fn heirs_who_start_a_firm_take_the_rent() {
    town();
    let firms = read(|s, p| {
        let all: Vec<(String, Vec<String>)> = owners(s).into_iter().filter(|x| x.1.len() >= 2).collect();
        let mut firms = 0;
        for (id, deeds) in all {
            let Some(h) = engine_rs::month::owners::holder_by_id(s, p, &id) else { continue };
            if engine_rs::month::heirfirm::seat_heir_firm(s, p, &h, &deeds).is_none() { continue; }
            firms += 1;
            assert!(s.holderCfads.as_ref().unwrap().get(&id).is_none_or(|f| f.cfads.0 == 0.0), "{id} is still paid the rent of {} buildings its heirs' firm owns", deeds.len());
        }
        firms
    });
    assert!(firms > 0, "no owner's heirs could start a firm");
}

/// A building you buy from a private owner is recorded as bought from that owner.
#[cfg_attr(test, test)]
fn you_buy_from_an_owner_by_name() {
    town();
    let on: Vec<(String, f64, String)> = read(|s, p| s.listings.iter().filter(|l| l.receiverFor.is_none()).filter_map(|l| {
        let id = s.streetDeedHolder.as_ref()?.get(&l.bbl)?;
        Some((l.bbl.clone(), l.ask.0, engine_rs::month::owners::holder_by_id(s, p, id)?.name))
    }).collect());
    read(|s, _| s.cash = JsNum(1e9));
    let mut bought = 0;
    for (b, px, name) in on {
        if act("executePurchase", serde_json::json!([b, px, "cash", false, 1])).is_err() { continue; }
        let from = read(|s, _| s.propertyLog.as_ref().unwrap().get(&b).unwrap().iter().filter(|e| e.amount.is_some_and(|a| a.0 == px)).last().and_then(|e| e.otherParty.clone()));
        assert_eq!(from.as_deref(), Some(name.as_str()), "{b}");
        bought += 1;
        if bought == 5 { break; }
    }
    assert!(bought >= 3, "only {bought} bought from private owners");
}
