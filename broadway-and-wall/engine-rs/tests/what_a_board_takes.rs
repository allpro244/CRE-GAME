//! WHAT A FIRM'S BOARD TAKES (month/takeprivate.rs `without_you`): what its owners would have without the buyer, and not net
//! asset value whatever they could really get; the page's own lines for it; and a competitor that buys a firm pays the
//! transfer tax you pay and takes the same answer.
#![cfg(feature = "typed-state")]

use engine_rs::month::{lots, takeovers, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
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
    look(|s| s.cash = JsNum(1e9));
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn ask(name: &str, args: Value) -> Value {
    let out = engine_rs::iface_call(name, &args.to_string(), true);
    assert!(!out.starts_with("error"), "{name}: {out}");
    serde_json::from_str(out.split_once('\u{1}').unwrap().1).unwrap()
}
fn n(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap_or(f64::NAN) }
/// Every firm for sale, as its page reads it.
fn quotes() -> Vec<Value> {
    let ids: Vec<String> = look(|s| s.rivals.iter().filter(|r| r.failedM.is_none() && !r.bbls.is_empty()).map(|r| r.id.clone()).collect());
    ids.iter().map(|id| ask("takePrivateQuote", json!([id]))).filter(|q| q["available"] == true).collect()
}
/// An offer in cash: whether the firm is yours, from the state after it.
fn offer(id: &str, price: f64) -> bool {
    let out = engine_rs::actions::act_held("offerTakePrivate", &json!([id, price, "cash"]).to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    assert!(head["err"].is_null(), "{id}: {}", head["err"]);
    look(|s| s.rivals.iter().any(|r| r.id == id && r.takenPrivateM.is_some()))
}

#[cfg_attr(test, test)]
fn a_board_takes_what_beats_its_owners_other_choices() {
    town();
    let start = look(|s| s.clone());
    let qs = quotes();
    let (mut under, mut over) = (0, 0);
    for q in &qs {
        let (gross, nav, keep, asked, apart) = (n(q, "gross"), n(q, "nav"), n(q, "keep"), n(q, "ask"), n(q, "apart"));
        // (a building already listed under its value counts at its listing)
        if q["listed"] == 0 { assert!(asked >= nav.max(keep) && asked - nav.max(keep) <= 1000.0, "{}: asks {asked:.0}, worth {nav:.0}, keep {keep:.0}", q["name"]); }
        assert!(asked <= nav.max(keep) + 1000.0 && asked >= keep, "{}: asks {asked:.0}, worth {nav:.0}, keep {keep:.0}", q["name"]);
        // (what paying its loans off early costs is owed however it sells)
        assert!(apart < nav && nav - apart - n(q, "prepay") < 0.06 * gross, "{}: selling one by one leaves {apart:.0} of {nav:.0}", q["name"]);
        if keep < nav - 1000.0 { under += 1; }
        if keep > nav + 1000.0 { over += 1; }
    }
    println!("{} firms for sale: {under} would take less than net worth, {over} want more", qs.len());
    assert!(under > 0 && over > 0);
    // the least it takes is taken; a little less is not, and ends the talks
    let q = qs.iter().filter(|q| n(q, "keep") < n(q, "nav") - 20_000.0 && n(q, "keep") > 200_000.0).max_by(|a, b| n(a, "gross").total_cmp(&n(b, "gross"))).expect("a firm that would take less");
    let id = q["firmId"].as_str().unwrap();
    assert!(!offer(id, n(q, "keep") - 5_000.0), "sold for less than its owners have without a sale");
    // for a year it hears nothing under its asking price, which it still takes
    let after = ask("takePrivateQuote", json!([id]));
    assert!(after["available"] == true && n(&after, "coolM") == look(|s| s.month.0) + 12.0, "no year without lower offers: {}", after["coolM"]);
    look(|s| *s = start.clone());
    assert!(offer(id, n(q, "keep") + 1_000.0), "refused what beats every other choice its owners have");
}

#[cfg_attr(test, test)]
fn a_firm_in_arrears_goes_by_what_buyers_can_pay() {
    town();
    let start = look(|s| s.clone());
    let sum = |qs: &[Value]| qs.iter().map(|q| (n(q, "keep") + n(q, "debt") - n(q, "cash")) / n(q, "gross")).sum::<f64>() / qs.len() as f64;
    let calm = sum(&quotes());
    // (12 months behind: the lender takes the buildings before an ordinary sale would close)
    let arrears = |poor: bool| {
        look(|s| { *s = start.clone(); for r in s.rivals.iter_mut() { r.stressMs = Some(JsNum(12.0)); if poor { r.cash = JsNum(0.0); } } });
        let qs = quotes();
        assert!(qs.iter().all(|q| q["situation"] == "distressed"));
        sum(&qs)
    };
    let late = arrears(false);
    println!("the least a board takes, a dollar of buildings: {calm:.3} healthy, {late:.3} in arrears");
    assert!(late < calm);
}

#[cfg_attr(test, test)]
fn the_page_says_what_the_buildings_need() {
    town();
    let qs = quotes();
    let q = qs.iter().filter(|q| n(q, "partsDue") > 0.0).max_by(|a, b| n(a, "partsDue").total_cmp(&n(b, "partsDue"))).expect("a firm with parts past due");
    assert!(offer(q["firmId"].as_str().unwrap(), n(q, "ask")));
    let due = look(|s| lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        q["deeds"].as_array().unwrap().iter().map(|d| {
            let b = d["bbl"].as_str().unwrap();
            let rec = lots::resolve_rec(p, s, &mut snap, b).unwrap();
            engine_rs::month::devmonth::parts_past_due(s, &rec, s.holdings.get(b).unwrap()).iter().map(|x| x.1).sum::<f64>()
        }).sum::<f64>()
    }));
    println!("{}: {} said, {due} once yours", q["name"], n(q, "partsDue"));
    assert!((due - n(q, "partsDue")).abs() <= 0.01 * due, "said {}, and it is {due}", n(q, "partsDue"));
}

#[cfg_attr(test, test)]
fn a_competitor_pays_what_the_board_takes() {
    town();
    let quotes_now = quotes();
    // the firm with the most debt room of those with a mind of their own, given the plan that buys companies and the money
    let raider = look(|s| {
        s.month = JsNum((s.month.0 / 12.0).floor() * 12.0 + 6.0);
        let m = s.month.0;
        let i = (0..s.rivals.len()).filter(|&i| { let r = &s.rivals[i]; r.failedM.is_none() && r.builderProf.is_none() && r.mind.is_some() && r.bbls.len() > 3 && r.sellByM.is_none() && r.homeBy.is_none() })
            .max_by(|&a, &b| s.rivals[a].aum.map_or(0.0, |v| v.0).total_cmp(&s.rivals[b].aum.map_or(0.0, |v| v.0))).unwrap();
        for (k, r) in s.rivals.iter_mut().enumerate() { if k != i { r.stressMs = Some(JsNum(12.0)); } }
        // one loan of each has been sold to a note buyer
        for r in &s.rivals { if let Some(x) = r.bbls.iter().find_map(|b| s.cityLoans.as_ref()?.get(b).filter(|x| x.obligorId == r.id && x.balance.0 > 0.0).map(|_| b)) { s.cityLoans.as_mut().unwrap().get_mut(x).unwrap().heldBy = Some("a note buyer".into()); } }
        let r = &mut s.rivals[i];
        r.cash = JsNum(1e9);
        r.stressMs = None;
        r.heldSince = Some(engine_rs::state::JsMap::of(r.bbls.iter().map(|b| (b.clone(), JsNum(m - 60.0))).collect()));
        let mind = r.mind.as_mut().unwrap();
        mind.r#box.plans.push(serde_json::from_value(json!("buy_debt")).unwrap());
        mind.ltvMax = JsNum(0.9);
        r.id.clone()
    });
    let qs = quotes();
    let before = look(|s| s.clone());
    look(|s| lots::with_parcels(|p| takeovers::tick_rival_takeovers(s, p)));
    let (name, paid, cost, id, fees, rest) = look(|s| {
        let r = s.rivals.iter().find(|r| r.takenOverBy.as_deref() == Some(raider.as_str())).expect("nothing bought");
        let was = |id: &str| before.rivals.iter().find(|x| x.id == id).unwrap();
        let paid = r.distributed.map_or(0.0, |v| v.0) - was(&r.id).distributed.map_or(0.0, |v| v.0);
        let me = s.rivals.iter().find(|x| x.id == raider).unwrap();
        // its loans are paid off by new ones: the new lenders' fees, and what no lender lent again
        let owed = |s: &GameState, b: &str| s.cityLoans.as_ref().unwrap().get(b).cloned();
        let (mut fees, mut rest) = (0.0, 0.0);
        let sold: Vec<_> = was(&r.id).bbls.iter().filter_map(|b| owed(&before, b)).filter(|x| x.heldBy.is_some()).collect();
        assert!(!sold.is_empty());
        for x in sold {
            let now = owed(s, &x.bbl).expect("the sold loan is gone");
            assert!(now.obligorId == raider && now.originM == x.originM && now.balance == x.balance && now.heldBy == x.heldBy, "a loan somebody else holds was written again by {}", now.lender);
        }
        for b in &was(&r.id).bbls {
            let (Some(old), Some(new)) = (owed(&before, b).filter(|x| x.obligorId == r.id), owed(s, b)) else { continue };
            if new.originM != s.month { continue; }
            fees += engine_rs::month::rivaldebt::product_cost(&s.econ, new.product.as_deref(), new.balance.0, 0.0);
            rest += old.balance.0 - new.balance.0;
        }
        (r.name.clone(), paid, was(&raider).cash.0 + was(&r.id).cash.0 - me.cash.0 - paid, r.id.clone(), fees, rest)
    });
    let q = qs.iter().find(|q| q["firmId"] == id.as_str()).unwrap();
    let tax = look(|s| engine_rs::month::firmplans::transfer_tax_rate(s));
    println!("{name}: paid {paid:.0}, takes {:.0}, asks {:.0}, closing {cost:.0} with {:.0} to pay its loans off early, {fees:.0} in fees on new ones and {rest:.0} not lent again; {} firms for sale before", n(q, "keep"), n(q, "ask"), n(q, "prepay"), quotes_now.len());
    assert!(paid >= n(q, "keep") && paid <= n(q, "ask"), "not a price the board takes from you");
    let closing = look(|s| engine_rs::month::closingcost::package(s, n(q, "gross"), q["deeds"].as_array().unwrap().len()));
    assert!((cost - closing - n(q, "gross") * tax - n(q, "prepay") - fees - rest).abs() < 5.0, "a competitor's closing left something out: {cost:.0}");
}

#[cfg(not(test))]
fn main() {
    a_board_takes_what_beats_its_owners_other_choices();
    a_firm_in_arrears_goes_by_what_buyers_can_pay();
    the_page_says_what_the_buildings_need();
    a_competitor_pays_what_the_board_takes();
}
