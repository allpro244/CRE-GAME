//! Who buys the small buildings, and what they cost a firm that has many (month/staff.rs, closingcost.rs, privatebuyers.rs).
//! Five firms held most of a town: nobody but a firm ever bought, and the two hundredth building cost its owner no more to
//! buy or to look after than the second.
#![cfg(feature = "typed-state")]

use engine_rs::month::{closingcost, dealview, firmbills, firmplans, lots, maturities::Town, mind, monthclose, staff, tables as T, tape, with_held};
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
fn read<T>(f: impl FnOnce(&mut GameState) -> T) -> T {
    let mut out = None;
    with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}
fn play() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]); }

/// What a firm sells, a private owner may buy: in six years some of it goes to one, and it is the owner's on the register.
#[cfg_attr(test, test)]
fn private_owners_buy_from_firms() {
    town();
    let firms = |s: &GameState| -> std::collections::HashMap<String, String> { s.rivals.iter().flat_map(|r| r.bbls.iter().map(|b| (b.clone(), r.name.clone()))).collect() };
    let (mut sold, mut private, mut small) = (0, 0, 0);
    let mut was = read(|s| firms(s));
    for _ in 0..72 {
        play();
        was = read(|s| {
            let now = firms(s);
            for c in s.comps.iter().flatten().filter(|c| c.m.0 == s.month.0) {
                if !was.contains_key(&c.bbl) || now.get(&c.bbl) == was.get(&c.bbl) { continue; }
                sold += 1;
                let to_owner = !now.contains_key(&c.bbl) && s.holdings.get(&c.bbl).is_none() && s.streetDeedHolder.as_ref().is_some_and(|m| m.get(&c.bbl).is_some());
                if to_owner { private += 1; if lots::with_parcels(|p| lots::resolve_rec_only(p, s, &c.bbl)).is_some_and(|r| r.bldgArea.0 < 20_000.0) { small += 1; } }
            }
            now
        });
    }
    println!("{private} of {sold} buildings firms sold went to private owners, {small} of them under 20,000 sf");
    assert!(sold >= 20, "only {sold} sales by firms in six years: the test has nothing to hold");
    assert!(private * 20 >= sold, "{private} of {sold} buildings firms sold went to private owners");
}

/// The same building is worth less to a firm that has to pay somebody to look after it, and the smaller it is the more so.
#[cfg_attr(test, test)]
fn a_small_building_costs_a_big_firm_more_of_its_worth() {
    town();
    let (small, large) = read(|s| {
        let i = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).max_by_key(|&i| s.rivals[i].bbls.len()).unwrap();
        let mut few = s.rivals[i].clone();
        (few.bldgs, few.deals) = (Some(JsNum(2.0)), Some(Vec::new()));
        let mut many = few.clone();
        many.bldgs = Some(JsNum(200.0));
        let (mut small, mut large) = (Vec::new(), Vec::new());
        lots::with_parcels(|p| Town::new(s, p).read(s, |lp, recs, lot_for| {
            for (b, _) in p.0.iter() {
                let Some(rec) = recs(b).filter(|r| r.bldgArea.0 > 0.0 && r.class != AssetClass::Land && s.holdings.get(&r.bbl).is_none() && !few.bbls.contains(&r.bbl)) else { continue };
                let into = if rec.bldgArea.0 < 8_000.0 { &mut small } else if rec.bldgArea.0 > 60_000.0 { &mut large } else { continue };
                if into.len() >= 40 { continue; }
                let v = tape::market_appraisal_as(s, lp, &rec, b, None);
                let Some(view) = dealview::deal_view(s, lp, &rec, b, v, None, None, false, false, false, false) else { continue };
                let at = |r: &Rival| firmplans::firm_limit(s, lp, recs, r, &rec, Some(&view), &Default::default(), lot_for(&rec).as_ref()).map(|l| l.max);
                let (Some(a), Some(n)) = (at(&few), at(&many)) else { continue };
                if a > 0.0 { into.push(1.0 - n / a); }
            }
        }));
        let mean = |v: &[f64]| { assert!(v.len() >= 5, "only {} to read", v.len()); v.iter().sum::<f64>() / v.len() as f64 };
        (mean(&small), mean(&large))
    });
    println!("{:.1}% less for a small building, {:.1}% for a large one", 100.0 * small, 100.0 * large);
    assert!(small > 0.02 && small > 3.0 * large, "{:.1}% less for a small building, {:.1}% for a large one", 100.0 * small, 100.0 * large);
}

/// An institution pays less for a building that is not Class A than it would for the same one if it were; other money, the
/// same (firmplans.rs off_grade). A point under the line costs next to nothing: at a step there it bought a building a point
/// over as Class A for good, and sold it a year later.
#[cfg_attr(test, test)]
fn an_institution_asks_more_of_an_ordinary_building() {
    let more = |short: f64| firmplans::off_grade("core_open_end", "office", short);
    assert!(more(0.0) == 0.0 && more(1.0) < 0.002 && more(5.0) < more(15.0) && more(15.0) < more(70.0) && more(70.0) <= 0.04, "{} {} {}", more(1.0), more(15.0), more(70.0));
    town();
    read(|s| {
        let firm = |s: &GameState, institution: bool| {
            let i = (0..s.rivals.len()).find(|&i| s.rivals[i].failedM.is_none() && match mind::mind_of(s, &s.rivals[i]).capital {
                CapitalSource::PensionSma | CapitalSource::CoreOpenEnd | CapitalSource::ReitListed => institution,
                CapitalSource::Syndicator | CapitalSource::PrivateOperator | CapitalSource::ValueAddFund => !institution,
                _ => false,
            });
            s.rivals[i.unwrap()].clone()
        };
        for (r, institution) in [(firm(s, true), true), (firm(s, false), false)] {
            let mut ratio = Vec::new();
            lots::with_parcels(|p| Town::new(s, p).read(s, |lp, recs, lot_for| {
                for (b, _) in p.0.iter() {
                    if ratio.len() >= 40 { break; }
                    let Some(rec) = recs(b).filter(|x| x.bldgArea.0 > 0.0 && x.class != AssetClass::Land && s.holdings.get(&x.bbl).is_none() && !r.bbls.contains(&x.bbl)) else { continue };
                    let v = tape::market_appraisal_as(s, lp, &rec, b, None);
                    let Some(view) = dealview::deal_view(s, lp, &rec, b, v, None, None, false, false, false, false).filter(|v| v.short_a > 0.0) else { continue };
                    let better = dealview::DealView { short_a: 0.0, ..view.clone() };
                    let at = |v: &dealview::DealView| firmplans::firm_limit(s, lp, recs, &r, &rec, Some(v), &Default::default(), lot_for(&rec).as_ref()).map(|l| l.max);
                    if let (Some(a), Some(n)) = (at(&better), at(&view)) { ratio.push(n / a); }
                }
            }));
            assert!(ratio.len() >= 10, "only {} buildings to read", ratio.len());
            let mean = ratio.iter().sum::<f64>() / ratio.len() as f64;
            println!("{}: {mean:.2} of what it would pay for Class A", r.name);
            assert!(if institution { mean < 0.95 } else { ratio.iter().all(|x| *x == 1.0) }, "{} pays {mean:.3} of its Class A price", r.name);
        }
    });
}

/// Your firm and a competitor pay the same people for the same buildings and closings, and close on the same terms.
#[cfg_attr(test, test)]
fn you_pay_what_they_pay() {
    town();
    read(|s| {
        // (a firm with no investors who want an outside appraisal of every building)
        let i = (0..s.rivals.len()).find(|&i| s.rivals[i].failedM.is_none() && matches!(mind::mind_of(s, &s.rivals[i]).capital, CapitalSource::ReitListed | CapitalSource::Syndicator)).unwrap();
        s.rivals[i].deals = Some(Vec::new());
        let office = |s: &mut GameState, n: f64| { s.rivals[i].bldgs = Some(JsNum(n)); firmbills::office_cost_monthly(s, &s.rivals[i], 50e6) };
        let theirs = 12.0 * (office(s, 46.0) - office(s, 16.0));
        let yours = staff::payroll_yr(s, 46.0, 0.0) - staff::payroll_yr(s, 16.0, 0.0);
        assert!((theirs - yours).abs() <= 12.0, "{theirs} a year for 30 more buildings, yours {yours}");
        assert!(yours > 0.0 && staff::payroll_yr(s, T::ASSETS_PER_AM, T::CLOSES_PER_PRO) == 0.0, "the first few are the owner's own work");
        // yours is charged with the month
        let (people, all) = lots::with_parcels(|p| (monthclose::your_payroll_yr(s, p), monthclose::firm_overhead_monthly(s, p)));
        assert!(all * 12.0 >= people, "{people} a year of staff in {all} a month of overhead");
        // a closing's reports and lawyer are one bill: a share of a small price, next to nothing of a large one
        let share = |px: f64| closingcost::cost(s, px) / px;
        assert!(share(1e6) > 2.0 * share(1e7) && share(1e8) < 0.01, "{} {} {}", share(1e6), share(1e7), share(1e8));
    });
}

fn act(name: &str, args: serde_json::Value) -> Result<(), String> {
    let out = engine_rs::actions::act_held(name, &args.to_string()).unwrap();
    let head: serde_json::Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(()) }
}
/// A private owner bids on a building of yours, you take the bid, and it closes: its money pays you, its lender's with it, and
/// the building is its own.
#[cfg_attr(test, test)]
fn a_private_owner_can_buy_yours() {
    town();
    // the buildings on the market yours, and every owner in town with money put by from a sale
    let on: Vec<(String, f64)> = read(|s| {
        s.cash = JsNum(2e9);
        let ids: std::collections::BTreeSet<String> = s.streetDeedHolder.iter().flat_map(|d| d.0.iter()).map(|(_, id)| id.clone()).collect();
        let put = s.holderSaved.get_or_insert_with(JsMap::new);
        for id in ids { put.set(&id, GameStateHolderSavedEntry { usd: JsNum(1.5e6), near: None }); }
        s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect()
    });
    let mine: Vec<(String, f64)> = on.into_iter().filter(|(b, px)| act("executePurchase", serde_json::json!([b, px, "cash", true, 1])).is_ok()).collect();
    for (b, px) in &mine { let _ = act("listForSale", serde_json::json!([b, (px * 0.9).round(), "marketed"])); }
    // half are looked at to the dollar, their month brought forward to this one, and half close by themselves on the month they name
    let (mut at_once, mut later) = (0, Vec::<(String, String)>::new());
    for turn in 0..8 {
        play();
        for (b, _) in mine.iter().filter(|_| turn < 4) {
            let Some((k, who)) = read(|s| s.holdings.get(b)?.sale.as_ref()?.bids.as_ref()?.iter().enumerate().filter(|(_, x)| x.dropped != Some(true)).find_map(|(k, x)| Some((k, x.firmId.as_deref()?.strip_prefix("holder:")?.to_string())))) else { continue };
            act("acceptBid", serde_json::json!([b, k])).unwrap();
            let Some(px) = read(|s| s.holdings.get(b)?.sale.as_ref()?.offer.clone()).filter(|o| o.contract == Some(true)).map(|o| o.price.0) else { continue };
            // (it is not a firm that has failed)
            let gone = read(|s| { let mut c = s.clone(); lots::with_parcels(|p| engine_rs::attention::attention_items(&mut c, Some(p))) }).into_iter().find(|a| a.key.starts_with("sale-off:"));
            assert!(gone.is_none(), "{}", gone.unwrap().label);
            if (at_once + later.len()) % 2 == 1 { later.push((b.clone(), who)); continue; }
            let all = |s: &GameState| engine_rs::month::privatebuyers::purse(s, &who);
            // (nobody can be made to pay before the month they signed for)
            assert!(act("acceptSaleOffer", serde_json::json!([b])).unwrap_err().contains("cannot close sooner"));
            read(|s| { let m = s.month; let o = s.holdings.get_mut(b).unwrap().sale.as_mut().unwrap().offer.as_mut().unwrap();
                assert!((1.0..=3.0).contains(&o.closeM.expect("an owner's bid says when it closes").0) && o.expiresM.0 == m.0 + o.closeM.unwrap().0);
                o.expiresM = m; });
            let (cash, had) = read(|s| (s.cash.0, all(s)));
            act("acceptSaleOffer", serde_json::json!([b])).unwrap();
            at_once += 1;
            read(|s| {
                assert!(s.holdings.get(b).is_none() && s.streetDeedHolder.as_ref().unwrap().get(b) == Some(&who), "{b} is not {who}'s");
                assert!(s.cash.0 > cash, "you were not paid for {b}");
                let (paid, loan) = (had - all(s), s.streetLoans.as_ref().and_then(|l| l.get(b)));
                let (lent, points) = loan.map_or((0.0, 0.0), |l| (l.balance.0, engine_rs::month::rivaldebt::product_cost(&s.econ, Some(&l.product), l.balance.0, 0.0)));
                assert!((paid - (px + closingcost::paid(s, px) + points - lent)).abs() <= 2.0, "{who} paid {paid} of its own for {b} at {px} with {lent} lent");
                assert!(all(s) >= 0.0, "{who} spent more than it had");
            });
        }
    }
    let closed = later.iter().filter(|(b, who)| read(|s| s.streetDeedHolder.as_ref().unwrap().get(b) == Some(who))).count();
    println!("{} buildings for sale: {at_once} sold to private owners with the money checked, {closed} of {} on the day of the contract", mine.len(), later.len());
    // (an owner's own money is promised to one building at a time, privatebuyers.rs free: when it was not, one signed for eight
    // and closed on none. A few fall through, where so many sales in a month leave its lender short.)
    assert!(at_once >= 5 && closed * 10 >= later.len() * 8, "{at_once} checked, {closed} of {} later", later.len());
}

/// An owner with money put by pays its loan out of it before its lender takes a building worth more than is owed, and pays an
/// estate's debts with it (privatebuyers.rs purse).
#[cfg_attr(test, test)]
fn an_owner_pays_from_what_it_has_put_by() {
    town();
    use engine_rs::month::privatebuyers as pb;
    read(|s| {
        let id = s.streetDeedHolder.as_ref().unwrap().0[0].1.clone();
        s.holderCash.get_or_insert_with(JsMap::new).set(&id, JsNum(100_000.0));
        s.holderSaved.get_or_insert_with(JsMap::new).set(&id, GameStateHolderSavedEntry { usd: JsNum(500_000.0), near: None });
        pb::spend(s, &id, 60_000.0);
        assert_eq!((pb::purse(s, &id), pb::saved(s, &id)), (540_000.0, 500_000.0), "its reserve pays first");
        pb::spend(s, &id, 240_000.0);
        assert_eq!((pb::purse(s, &id), pb::saved(s, &id)), (300_000.0, 300_000.0));
        assert_eq!(pb::from_saved(s, &id, 900_000.0), 300_000.0, "no more than it has");
        assert_eq!(pb::purse(s, &id), 0.0);
    });
}
