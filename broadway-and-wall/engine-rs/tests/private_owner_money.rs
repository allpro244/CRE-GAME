//! What a private owner does with its money (month/privatebuyers.rs, streetloans.rs): a sale's money is its own to the dollar,
//! the building's rent goes with the building, and what it has put by is there for what it owes before it buys again.
#![cfg(feature = "typed-state")]

use engine_rs::month::{dealview, firmplans, land, lots, privatebuyers as pb, streetloans as sl, transfer, value, with_held};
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
fn put_by(s: &mut GameState, id: &str, usd: f64) {
    let near = s.streetDeedHolder.as_ref().unwrap().0.iter().find(|(_, who)| who == id).map(|(b, _)| b.clone());
    let near = near.and_then(|b| lots::with_parcels(|p| p.get(&b).map(|r| r.district.clone())));
    s.holderSaved = Some(JsMap::new());
    s.holderSaved.as_mut().unwrap().set(id, GameStateHolderSavedEntry { usd: JsNum(usd), near });
}

/// An owner that sells its last building keeps every dollar of it. What its books still held back for the building went with
/// its account at the next quarterly read.
#[cfg_attr(test, test)]
fn the_last_building_sold_is_paid_for_whole() {
    town();
    let sold = read(|s, p| {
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
        last.into_iter().map(|(id, bbl)| {
            let (had, px) = (pb::purse(s, &id), 2_000_000.0);
            let who = transfer::owner_sells(s, p, &bbl, px);
            assert_eq!(who, format!("holder:{id}"));
            let got = pb::purse(s, &id) - had;
            assert!(got > 0.5 * px && got <= px - firmplans::street_sale_cost(px, s), "{id} got {got} of {px}");
            assert_eq!(s.holderCash.as_ref().unwrap().get(&id).map_or(0.0, |v| v.0), 0.0, "{id} holds a reserve for a building it has sold");
            (id, had + got)
        }).collect::<Vec<_>>()
    });
    assert!(sold.len() >= 3, "only {} owners with a building that has no loan", sold.len());
    read(|s, p| { s.month = JsNum(s.month.0 + 3.0); sl::tick_street_loans(s, p); });
    for (id, had) in sold {
        let now = read(|s, _| if deeds_of(s, &id).is_empty() { Some(pb::purse(s, &id)) } else { None });
        // (the register gives some of them another building)
        if let Some(now) = now { assert_eq!(now, had, "{id} lost money over a quarter in which it owned nothing"); }
    }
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

/// Buildings that lose money are paid for out of what their owner has put by, not out of nowhere.
#[cfg_attr(test, test)]
fn savings_pay_for_an_empty_building() {
    town();
    read(|s, p| {
        let (id, _) = owners(s).into_iter().find(|(_, b)| b.iter().all(|b| s.streetLoans.as_ref().unwrap().get(b).is_none())).expect("an owner with no loan");
        s.holderCash.as_mut().unwrap().set(&id, JsNum(0.0));
        put_by(s, &id, 4_000_000.0);
        s.holderCfads.as_mut().unwrap().set(&id, GameStateHolderCfadsEntry { cfads: JsNum(-240_000.0), cap: JsNum(0.0) });
        sl::pay_month(s, p);
        assert_eq!(pb::purse(s, &id), 3_980_000.0, "a building that loses $240,000 a year took its owner's savings nowhere");
    });
}

/// An owner selling everything it has is no buyer; partners who bought a late partner's share out are. What an owner owes soon
/// is not money to buy with.
#[cfg_attr(test, test)]
fn who_has_money_to_buy_with() {
    town();
    read(|s, p| {
        let ids: Vec<String> = owners(s).into_iter().map(|x| x.0).collect();
        let id = ids.into_iter().find(|id| {
            s.holderCash.as_mut().unwrap().set(id, JsNum(0.0));
            put_by(s, id, 30e6);
            !pb::Buyers::of(s, p, None).none() && s.streetLoans.as_ref().unwrap().0.iter().any(|(_, x)| x.holderId == *id)
        }).expect("an owner with a loan that could buy");
        // wound up: everything it has is for sale
        s.holderExit.get_or_insert_with(JsMap::new).set(&id, s.month);
        assert!(pb::Buyers::of(s, p, None).none(), "{id} is selling everything it owns and buying too");
        // sold up, and given other buildings since: a buyer again
        s.month = JsNum(s.month.0 + 6.0);
        assert!(!pb::Buyers::of(s, p, None).none(), "{id} sold up six months ago and can never buy again");
        s.month = JsNum(s.month.0 - 6.0);
        s.holderExit.as_mut().unwrap().remove(&id);
        // a partner bought out by the rest: they carry on
        if let Some(l) = s.holderLife.as_mut().and_then(|m| m.get_mut(&id)) { l.dissolvedM = Some(s.month); }
        assert!(!pb::Buyers::of(s, p, None).none(), "{id} can never buy again once a partner has been bought out");
        // a loan falls due and no lender covers all of it
        let h = engine_rs::month::owners::holder_by_id(s, p, &id).unwrap();
        let free = pb::free(s, &h, None);
        let b = s.streetLoans.as_ref().unwrap().0.iter().find(|(_, x)| x.holderId == id).unwrap().0.clone();
        let due = |s: &mut GameState, in_m: f64| {
            let m = s.month.0 + in_m;
            let x = s.streetLoans.as_mut().unwrap().get_mut(&b).unwrap();
            (x.gap, x.maturityM) = (Some(JsNum(25e6)), JsNum(m));
        };
        due(s, 6.0);
        let left = pb::free(s, &h, None);
        assert!(left <= 30e6 - 25e6 && left < free, "{left} of {free} still to spend with $25M to find for a loan");
        // paid, and the loan that replaced it runs ten years
        due(s, 120.0);
        assert_eq!(pb::free(s, &h, None), free, "{id} still holds back money for a loan it has paid");
    });
}

/// The most an owner can pay is the most it can pay, on both sides of the price where a lender first lends on it. And who sold
/// you a building is not back for it under what you paid.
#[cfg_attr(test, test)]
fn an_owners_limit_is_its_own() {
    town();
    read(|s, p| {
        let ids: Vec<String> = owners(s).into_iter().filter(|(id, _)| !id.is_empty()).map(|x| x.0).collect();
        let bbls: Vec<String> = s.listings.iter().filter(|l| l.ask.0 < 3e6).map(|l| l.bbl.clone()).collect();
        let (mut asked, mut stepped, mut refused) = (0, 0, 0);
        for (k, bbl) in bbls.iter().enumerate() {
            let Some(rec) = lots::resolve_rec_only(p, s, bbl).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0) else { continue };
            let view = {
                let m = land::market_kept(&s.econ);
                let lp = value::LandPx::new(&s.econ, m.as_deref());
                dealview::deal_view(s, &lp, &rec, bbl, 250_000.0, None, None, false, false, false, false)
            };
            let Some(view) = view else { continue };
            for usd in [60_000.0, 90_000.0, 115_000.0, 140_000.0, 200_000.0] {
                let id = &ids[k % ids.len()];
                put_by(s, id, usd);
                let Some((_, most, _)) = pb::number(s, p, id, &rec, &view, 1.0) else { continue };
                asked += 1;
                let pays = |px: f64| pb::number(s, p, id, &rec, &view, px).unwrap().2;
                let best = (1..=60).map(|i| i as f64 * 10_000.0).filter(|&px| pays(px)).fold(0.0, f64::max);
                assert!(most >= best - 1000.0, "{id} with {usd} says it can pay {most} and can pay {best}");
                assert!(most < 1000.0 || pays(most), "{id} with {usd} cannot pay the {most} it says it can");
                if (1..=60).map(|i| i as f64 * 10_000.0).any(|px| px < best && !pays(px)) { stepped += 1; }
            }
            // it sold you this one: it is a bidder only where the building is worth what you paid
            let id = &ids[k % ids.len()];
            put_by(s, id, 50e6);
            s.holderSaved.as_mut().unwrap().get_mut(id).unwrap().near = Some(rec.district.clone());
            let buyers = pb::Buyers::of(s, p, None);
            let Some(o) = buyers.offers(s, &rec, &view, 250_000.0, None, None, 0, 0.0).pop() else { continue };
            let name = engine_rs::month::owners::holder_by_id(s, p, id).unwrap().name;
            assert!(buyers.offers(s, &rec, &view, 250_000.0, None, Some(&(name.clone(), o.limit + 1.0)), 0, 0.0).is_empty(), "{id} bids {} to have back a building it sold for more than it is worth to it", o.price);
            assert_eq!(buyers.offers(s, &rec, &view, 250_000.0, None, Some(&(name, o.limit - 1.0)), 0, 0.0).len(), 1);
            refused += 1;
        }
        println!("{asked} limits asked, {stepped} past a price no lender lends under, {refused} sellers asked back");
        assert!(asked >= 20 && stepped >= 1 && refused >= 3, "{asked} limits, {stepped} past the step, {refused} sellers");
    });
}

/// What its lender's sale of a building clears over the debt is the owner's, whether or not it owns another; and a deposit it
/// has put by goes back out of what it has put by, not out of an account with nothing in it.
#[cfg_attr(test, test)]
fn what_a_foreclosure_leaves_is_put_by() {
    town();
    read(|s, _| {
        let (id, bbl) = ("x-gone".to_string(), s.listings[0].bbl.clone());
        let x: ReoSurplus = serde_json::from_value(serde_json::json!({ "claim": 500_000, "owner": format!("holder:{id}") })).unwrap();
        engine_rs::month::portfolios::settle_reo_surplus(s, &bbl, Some(&x), 800_000.0);
        let over = pb::saved(s, &id);
        assert!(over > 200_000.0 && over == pb::purse(s, &id), "{over} of {} put by", pb::purse(s, &id));
        let firm = s.rivals[0].cash.0;
        engine_rs::month::firmreview::deposit_leg(s, 0, &id, 5_000.0);
        assert_eq!((pb::saved(s, &id), pb::purse(s, &id)), (over + 5_000.0, over + 5_000.0), "a deposit is part of a price, and was not put by");
        engine_rs::month::firmreview::deposit_leg(s, 0, &id, -5_000.0);
        assert_eq!((s.rivals[0].cash.0, pb::purse(s, &id)), (firm, over));
        assert!(s.holderCash.as_ref().unwrap().get(&id).unwrap().0 >= 0.0, "an owner with money put by has an account in the red");
    });
}

/// The tax on a sale that leaves nothing over its loan comes out of what the owner has, and no further: one paid it out of an
/// account with nothing in it, and kept its savings.
#[cfg_attr(test, test)]
fn a_sales_tax_is_paid_out_of_savings() {
    town();
    let taxed = read(|s, p| {
        let all: Vec<(String, Vec<String>)> = owners(s).into_iter().take(40).collect();
        let (mut taxed, mut short) = (0, 0);
        for (id, deeds) in all {
            let Some(b) = deeds.iter().find(|b| s.streetLoans.as_ref().unwrap().get(b).is_some()) else { continue };
            for saved in [3_000_000.0, 1_000.0] {
                if deeds_of(s, &id).iter().all(|x| x != b) { continue; }
                let was = serde_json::to_value((&s.streetLoans, &s.streetDeedHolder, &s.holderCfads)).unwrap();
                s.holderCash.as_mut().unwrap().set(&id, JsNum(0.0));
                put_by(s, &id, saved);
                let px = 4.0 * s.streetDeedValue.as_ref().unwrap().get(b).map_or(1e6, |v| v.0);
                s.streetLoans.as_mut().unwrap().get_mut(b).unwrap().balance = JsNum(px);
                transfer::owner_sells(s, p, b, px);
                let cash = s.holderCash.as_ref().unwrap().get(&id).map_or(0.0, |v| v.0);
                assert!(cash >= 0.0, "{id} is {cash} in the red and has {} put by", pb::saved(s, &id));
                if pb::purse(s, &id) < saved { taxed += 1; if pb::purse(s, &id) == 0.0 { short += 1; } }
                (s.streetLoans, s.streetDeedHolder, s.holderCfads) = serde_json::from_value(was).unwrap();
            }
        }
        println!("{taxed} sales taxed out of savings, {short} of them for all there was");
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

/// A building you buy from a private owner is recorded as bought from that owner, so it is not back for it under your price.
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
