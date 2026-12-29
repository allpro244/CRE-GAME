//! SMALL FAULTS FROM THE DECEMBER 2026 REPORTS (FINDINGS_LATE_GAME.md, FINDINGS_FIRST_TIME_PLAYER.md,
//! FINDINGS_NUMBER_MISMATCHES.md): a bankruptcy stops the player only for a tenant that matters to him, an owner names a
//! real month to call in, a buyer says why it withdrew, a loan's reason counts what it says it counts, builders never run
//! out of names, and a groundbreaking's loan is a share of the budget beside it.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{balloon, founders, lots, with_held};
use engine_rs::state::types::{GameState, NewsItem, Tenant};
use engine_rs::state::JsNum;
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
fn act(name: &str, args: Value) -> Result<String, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head["msg"].as_str().unwrap_or("").to_string()) }
}
fn month() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}
fn buy(bbl: &str, price: f64) { act("executePurchase", json!([bbl, price, "cash", true, 1])).unwrap_or_else(|e| panic!("{bbl}: {e}")); }

const OFFICE: &str = "1002590002"; // an industrial building with three tenants
const SHOP: &str = "1001910011"; // an office building with three tenants

/// Every tenant sound and long settled, on books of its own (a firm of the town's reads its cash off the town's); those
/// named by (building, place) out of money.
fn ruin(which: &[(&str, usize)]) {
    look(|s| {
        let m = s.month.0;
        for bbl in [OFFICE, SHOP] {
            for (i, t) in s.holdings.get_mut(bbl).unwrap().tenants.iter_mut().enumerate() {
                t.startM = JsNum(m - 24.0);
                t.endM = JsNum(m + 60.0);
                t.fid = None;
                let f = t.fin.as_mut().expect("its books");
                (f.own, f.cash) = (None, JsNum(if which.contains(&(bbl, i)) { -1e12 } else { 1e9 }));
            }
        }
        s.alerts = Some(Vec::new());
    });
}
/// The player's own leasing month, on its own: the town's books would hand every tenant a firm of theirs again.
fn leasing() { look(|s| lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); engine_rs::month::leasingmonth::tick_leasing(s, p, &mut snap); })); }
fn cards() -> Vec<String> { look(|s| s.alerts.iter().flatten().filter(|a| a.kind.as_str() == "tenant").map(|a| a.title.clone()).collect()) }
fn news_of(what: &str) -> Vec<String> { look(|s| { let m = s.month; s.news.iter().filter(|n: &&NewsItem| n.q == m && n.text.contains(what)).map(|n| n.text.clone()).collect() }) }

#[cfg_attr(test, test)]
fn a_bankruptcy_is_judged_by_your_whole_rent_roll() {
    town();
    buy(OFFICE, 2_876_000.0);
    buy(SHOP, 5_326_000.0);
    month();
    let names = |bbl: &str| look(|s| s.holdings.get(bbl).unwrap().tenants.iter().map(|t| t.name.clone()).collect::<Vec<_>>());
    // a third of a building at a token rent is small beside the largest lease of the other one
    look(|s| for t in s.holdings.get_mut(OFFICE).unwrap().tenants.iter_mut() { t.rentPsf = JsNum(0.5); });
    let small = names(OFFICE);
    let top = look(|s| { let t = &s.holdings.get(SHOP).unwrap().tenants; (0..t.len()).max_by(|a, b| (t[*a].rentPsf.0 * t[*a].sf.0).total_cmp(&(t[*b].rentPsf.0 * t[*b].sf.0))).unwrap() });
    let big = names(SHOP)[top].clone();
    let start = look(|s| s.clone());

    ruin(&[(OFFICE, 0), (OFFICE, 1)]);
    leasing();
    assert_eq!(cards(), Vec::<String>::new(), "a tenant too small to matter stopped the player");
    let told = news_of("smaller tenants went bankrupt");
    assert_eq!(told.len(), 1, "{told:?}");
    assert!(told[0].starts_with("2 smaller tenants") && small[..2].iter().all(|n| told[0].contains(n)), "{}", told[0]);
    assert_eq!(look(|s| s.holdings.get(OFFICE).unwrap().tenants.iter().filter(|t| small[..2].contains(&t.name)).count()), 0);

    look(|s| *s = start.clone());
    ruin(&[(OFFICE, 0)]);
    leasing();
    assert!(cards().is_empty());
    let told = news_of(&small[0]);
    assert_eq!(told.iter().filter(|t| t.contains("bankrupt")).count(), 1, "{}: {told:?}, {:?}", small[0], news_of("bankrupt"));

    look(|s| *s = start.clone());
    look(|s| s.holdings.get_mut(SHOP).unwrap().tenants[top].rentPsf = JsNum(150.0));
    ruin(&[(SHOP, top)]);
    leasing();
    assert!(cards().iter().any(|t| t.contains(&big)), "{big}, the tenant that carries the firm, went without a card: {:?}, {:?}", cards(), news_of("bankrupt"));

    // a small owner is still stopped for each tenant of his one building
    look(|s| { *s = start; s.holdings.remove(SHOP); });
    look(|s| { let m = s.month.0; let t = &mut s.holdings.get_mut(OFFICE).unwrap().tenants[0]; (t.startM, t.endM, t.fid) = (JsNum(m - 24.0), JsNum(m + 60.0), None);
        t.rentPsf = JsNum(150.0); let f = t.fin.as_mut().unwrap(); (f.own, f.cash) = (None, JsNum(-1e12)); s.alerts = Some(Vec::new()); });
    leasing();
    assert!(cards().iter().any(|t| t.contains(&small[0])), "a small owner was not told: {:?}", news_of("bankrupt"));
}

#[cfg_attr(test, test)]
fn an_owner_names_a_real_month_to_call() {
    town();
    let lots: Vec<String> = look(|s| s.econ.streetRolls.as_ref().unwrap().0.iter().map(|(b, _)| b.clone()).collect());
    let mut dated = 0;
    for b in &lots {
        let _ = act("approachOwner", json!([b]));
    }
    look(|s| {
        for (b, a) in &s.approaches.0 {
            let said = serde_json::to_string(a).unwrap();
            assert!(!said.contains("undefined"), "{b}: {said}");
            if let Some(m) = a.callM { assert_eq!(m.0.fract(), 0.0, "{b}: call in month {}", m.0); dated += 1; }
        }
        assert!(!s.news.iter().any(|n| n.text.contains("undefined")));
    });
    println!("{} owners rung, {dated} named a month", lots.len());
    assert!(dated > 0, "nobody named a month, so nothing was checked");
}

#[cfg_attr(test, test)]
fn a_buyer_says_why_it_withdrew() {
    let withdraws = |change: &dyn Fn(&mut GameState, usize)| {
        town();
        buy(SHOP, 5_326_000.0);
        look(|s| {
            let m = s.month.0;
            let i = s.rivals.iter().position(|r| r.failedM.is_none()).unwrap();
            let (id, name) = (s.rivals[i].id.clone(), s.rivals[i].name.clone());
            s.holdings.get_mut(SHOP).unwrap().sale = Some(serde_json::from_value(json!({ "ask": 6e6, "listedM": m, "mode": "marketed",
                "bids": [{ "name": name, "firmId": id, "price": 6e6, "credibility": 0.9, "note": "" }] })).unwrap());
            change(s, i);
        });
        let said = act("acceptBid", json!([SHOP, 0])).unwrap();
        let note = look(|s| s.holdings.get(SHOP).unwrap().sale.as_ref().unwrap().bids.as_ref().unwrap()[0].note.clone());
        (said, note)
    };
    let (said, note) = withdraws(&|s, i| { let m = s.month; s.rivals[i].failedM = Some(m); });
    assert!(said.contains("withdrew: it has gone out of business"), "{said}");
    assert_eq!(note, "Withdrew: it has gone out of business.");
    let (said, _) = withdraws(&|s, i| s.rivals[i].stressMs = Some(JsNum(3.0)));
    assert!(said.contains("behind on its own debts"), "{said}");
    let (said, _) = withdraws(&|s, i| { let r = &mut s.rivals[i]; (r.stressMs, r.runOffM) = (None, None); r.cash = JsNum(-1e9); r.uncalled = Some(JsNum(0.0)); });
    assert!(said.contains("withdrew: it ") && !said.contains("out of business"), "{said}");
}

#[cfg_attr(test, test)]
fn a_loan_reason_counts_what_it_says() {
    town();
    let (tenants, recs) = look(|s| lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let t: Tenant = s.econ.streetRolls.as_ref().unwrap().0.iter().find_map(|(_, r)| r.t.first().cloned()).unwrap();
        let mut mixed = None;
        let mut plain = None;
        for (b, _) in &p.0 {
            let Some(r) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
            if !(r.bldgArea.0 > 0.0) { continue; }
            let c = lots::commercial_share(&r);
            if c > 0.2 && c < 0.8 && mixed.is_none() { mixed = Some(r) } else if c >= 1.0 && plain.is_none() { plain = Some(r) }
        }
        (vec![t], [mixed.unwrap(), plain.unwrap()])
    }));
    let why = |r| look(|s| { let mut t = tenants.clone(); let m = s.month.0; t[0].endM = JsNum(m + 40.0); t[0].credit = JsNum(0.0);
        balloon::collateral_haircut_why(&t, m, &s.econ, r).1.expect("a cut has a reason") });
    let (mixed, plain) = (why(&recs[0]), why(&recs[1]));
    assert!(mixed.contains("of the commercial rent"), "{mixed}");
    assert!(plain.contains("of the rent"), "{plain}");
}

#[cfg_attr(test, test)]
fn builders_do_not_run_out_of_names() {
    town();
    look(|s| {
        let mut seen: std::collections::HashSet<String> = s.rivals.iter().map(|r| r.name.clone()).chain(s.builders.iter().flatten().map(|b| b.name.clone())).collect();
        let model = s.rivals[0].clone();
        for n in 0..900 {
            let (name, founder) = founders::builder_name(s, n as f64);
            assert!(!name.contains("No.") && founder != "unknown", "builder {n} is {name}, founded by {founder}");
            assert!(seen.insert(name.clone()), "two builders called {name}");
            let mut r = model.clone();
            (r.id, r.name) = (format!("x{n}"), name);
            s.rivals.push(r);
        }
        println!("the last three: {:?}", s.rivals.iter().rev().take(3).map(|r| &r.name).collect::<Vec<_>>());
    });
}

#[cfg_attr(test, test)]
fn a_groundbreaking_says_what_the_loan_covers() {
    town();
    // the first lot in town a lender will back a building on
    let bare: Vec<(String, f64)> = look(|s| lots::with_parcels(|p| p.0.iter().filter(|(b, r)| !(r.bldgArea.0 > 0.0) && s.holdings.get(b).is_none()).map(|(b, r)| (b.clone(), r.lotArea.0)).collect()));
    let mut seen = 0;
    for (b, _) in bare {
        if act("executePurchase", json!([b, 100_000.0, "cash", true, 1])).is_err() { continue; }
        for u in ["multifamily", "industrial", "retail"] {
            if act("startDevelopment", json!([b, u, 3, 0.6, "gmp"])).is_ok() { break; }
        }
        let Some((loan, cost)) = look(|s| s.developments.get(&b).map(|d| (d.commitment.0, d.costTotal.0))) else { continue };
        let said = news_of("Groundbreaking").remove(0);
        let want = if loan > 0.0 { format!("budget, {:.0}% funded by ", loan / cost * 100.0) } else { "budget, all equity, ".to_string() };
        assert!(said.contains(&want), "loan {loan} of {cost}: {said}");
        if loan > 0.0 { seen += 1; println!("{said}"); }
        if seen >= 2 { break; }
    }
    assert!(seen > 0, "no job took a loan, so nothing was checked");
}

#[cfg(not(test))]
fn main() {
    a_bankruptcy_is_judged_by_your_whole_rent_roll();
    an_owner_names_a_real_month_to_call();
    a_buyer_says_why_it_withdrew();
    a_loan_reason_counts_what_it_says();
    builders_do_not_run_out_of_names();
    a_groundbreaking_says_what_the_loan_covers();
}

/// A new house policy moves the buildings that stood at the old one, each setting on its own; what the player set on a building stays,
/// until he includes it.
#[test]
fn a_house_policy_leaves_a_buildings_own_settings_alone() {
    let run = |all: bool| {
        town();
        buy(OFFICE, 5e6); buy(SHOP, 5e6);
        act("setOpsPolicy", json!([{ "service": 0, "plan": 1, "stance": 0 }, true, true])).unwrap();
        act("setStance", json!([OFFICE, 1.25])).unwrap();
        act("setStance", json!([SHOP, 0.5, "office"])).unwrap();
        act("setOps", json!([SHOP, { "service": 1 }])).unwrap();
        act("setOpsPolicy", json!([{ "service": -1, "plan": 0, "stance": -0.5 }, true, all])).unwrap();
        look(|s| [OFFICE, SHOP].map(|b| {
            let h = s.holdings.get(b).unwrap();
            (h.stance.unwrap().0, h.stanceBy.is_some(), h.service.unwrap().0, h.plan.unwrap().0)
        }))
    };
    assert_eq!(run(false), [(1.25, false, -1.0, 0.0), (0.0, true, 1.0, 0.0)]);
    assert_eq!(run(true), [(-0.5, false, -1.0, 0.0), (-0.5, false, -1.0, 0.0)]);
}
