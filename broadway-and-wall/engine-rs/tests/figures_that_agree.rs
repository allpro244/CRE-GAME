//! ONE BUILDING, ONE SET OF FIGURES: the rent roll an owner showed is the one the contract and the lenders read; a loan test's
//! paydown names every limit it pays for; a renewal's cash is read at each thing that can move it.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::with_held;
use engine_rs::state::types::GameState;
use engine_rs::state::{JsNum, Nullable};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn ask(name: &str, args: Value) -> Value {
    let out = engine_rs::iface_call(name, &args.to_string(), true);
    assert!(!out.starts_with("error"), "{name}: {out}");
    serde_json::from_str(out.split_once('\u{1}').unwrap().1).unwrap()
}
fn act(name: &str, args: Value) -> Result<(), String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(()) }
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
}

#[cfg_attr(test, test)]
fn the_roll_you_were_shown_is_the_one_you_sign_on() {
    town();
    let lots: Vec<String> = look(|s| engine_rs::month::lots::with_parcels(|p| p.0.iter().filter(|(b, r)| r.bldgArea.0 > 5_000.0 && s.holdings.get(b).is_none()
        && !s.listings.iter().any(|l| l.bbl == *b)).map(|(b, _)| b.clone()).take(400).collect()));
    let (mut signed, mut moved) = (0, 0);
    for b in lots {
        if signed >= 8 { break; }
        if act("approachOwner", json!([b])).is_err() { continue; }
        let Some((bid, est)) = look(|s| s.approaches.get(&b).filter(|a| !a.refused && a.ask.is_none() && a.roll.is_some()).and_then(|a| Some((a.reserve?.0, a.est)))) else { continue };
        let grade = ask("gradeOf", json!([b]));
        let shown = ask("marketAppraisal", json!([b, grade])).as_f64().unwrap();
        let noi = ask("inPlace", json!([b, bid]))["noi"].as_f64().unwrap();
        act("submitBlindBid", json!([b, bid])).unwrap();
        assert!(look(|s| s.talks.as_ref().unwrap().get(&b).unwrap().agreed == Some(true)));
        let ip = ask("inPlace", json!([b, bid]));
        assert_eq!((ip["disclosed"].as_bool(), ip["noi"].as_f64()), (Some(true), Some(noi)), "{b}: the contract forgot the rent roll");
        assert_eq!(ask("marketAppraisal", json!([b, grade])).as_f64(), Some(shown), "{b}: the appraisal moved because the owner said yes");
        let est = est.expect("what it was thought worth before");
        if (est.v.0 / shown - 1.0).abs() > 0.05 { moved += 1; }
        signed += 1;
        // and leaving the contract takes the papers with it
        if signed == 1 { act("walkAway", json!([b])).unwrap(); assert!(look(|s| s.approaches.get(&b).is_none())); }
    }
    assert!(signed >= 3 && moved >= 1, "{signed} signed, {moved} read differently once the books were open");
}

/// The one building it owns with a mortgage of its own, `ltv` of its lender's appraisal.
fn one_loan(edit: impl Fn(&mut engine_rs::state::types::Loan)) -> String {
    town();
    let b = look(|s| { s.facility = None; s.workouts = None; s.holdings.0[0].0.clone() });
    look(|s| {
        let (m, h) = (s.month.0, s.holdings.get_mut(&b).unwrap());
        (h.mezz, h.fundOwned, h.fundShare) = (None, None, None);
        let mut l: engine_rs::state::types::Loan = serde_json::from_value(json!({ "product": "harbor", "principal": 1e6, "balance": 1e6, "ratePct": 7, "originM": m - 40.0, "maturityM": m + 18.0,
            "ioUntilM": m - 40.0, "amortYears": 25, "monthlyPmt": 7_068, "minDSCR": 0, "maxLTV": 0.75, "recourse": false, "sweep": false, "cleanQs": 0, "spread": 2 })).unwrap();
        edit(&mut l);
        h.loan = Nullable::Val(l);
    });
    b
}

#[cfg_attr(test, test)]
fn a_paydown_names_every_limit_it_pays_for() {
    let b = one_loan(|_| ());
    // over its LTV by half a point, and far under a coverage test it failed last quarter: the next month tests the value alone
    let v = ask("lenderValue", json!([b])).as_f64().unwrap();
    look(|s| {
        s.month = JsNum(s.month.0 - s.month.0 % 3.0);
        let noi = s.holdings.get(&b).unwrap().noi12.as_ref().unwrap().iter().map(|x| x.0).sum::<f64>();
        let h = s.holdings.get_mut(&b).unwrap();
        let l = h.loan.val_mut().unwrap();
        l.balance = JsNum(v * 0.755);
        l.monthlyPmt = JsNum((l.balance.0 * 0.0848 / 12.0).ceil());
        (l.minDSCR, l.dscrFail) = (JsNum(1.1 * noi / (l.monthlyPmt.0 * 12.0)), Some(true));
    });
    let f = ask("loanTestAhead", json!([b]))["fails"].clone();
    assert!(!f.is_null(), "it fails");
    let gap = v * 0.005;
    println!("{f}, the value's own gap ${gap:.0}");
    assert!(f["need"].as_f64().unwrap() > gap * 2.0, "it asks for no more than the value's gap: nothing is tested here");
    assert_eq!((f["kind"].as_str(), f["also"]["kind"].as_str()), (Some("LTV"), Some("DSCR")), "${} asked for a gap of ${gap:.0}, and no word of the other test", f["need"]);
}

#[cfg_attr(test, test)]
fn a_renewal_is_read_at_each_thing_that_moves_it() {
    let mut worse = 0;
    for ltv in [0.3, 0.5, 0.6, 0.7, 0.8] {
        // (a town each: what is read of one state is kept for the next question)
        let b = one_loan(|_| ());
        let v = ask("lenderValue", json!([b])).as_f64().unwrap();
        let b = one_loan(|l| l.balance = JsNum((v * ltv).round()));
        let econ = look(|s| serde_json::to_string(&s.econ).unwrap());
        let r = ask("loansDue", json!([36])).as_array().unwrap().iter().find(|r| r["bbl"] == json!(b)).unwrap().clone();
        let bal = r["balance"].as_f64().unwrap();
        assert_eq!(bal, (v * ltv).round());
        let today = if r["renew"].is_null() { bal } else { let (most, fee) = (r["renew"]["most"].as_f64().unwrap(), r["renew"]["fee"].as_f64().unwrap()); if most >= bal { fee } else { bal + fee - most } };
        let of = |k: &str| r["ifs"][k].as_f64().unwrap();
        let (noi, value, rates) = (of("noi"), of("value"), of("rates"));
        println!("{ltv}: today {today:.0}, NOI {noi:.0}, value {value:.0}, rates {rates:.0}");
        assert!(noi >= value * 0.999 && noi.min(value).min(rates) >= 0.0, "a building that earns less is also worth less");
        if noi > today + 1.0 { worse += 1; }
        assert_eq!(econ, look(|s| serde_json::to_string(&s.econ).unwrap()), "and reading it moves nothing");
    }
    assert!(worse >= 2, "the fall in income shows at {worse} sizes of loan");
}

/// A renewal at $15K through every other fall stood at $258K once its two shops, let to a few months short of the loan, were empty.
#[cfg_attr(test, test)]
fn a_lease_that_ends_before_the_loan_is_in_its_renewal() {
    town();
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    for (b, px) in list { let _ = act("executePurchase", json!([b, px, "cash", true, 1])); }
    let b = look(|s| { s.facility = None; s.workouts = None; s.holdings.0.iter().find(|(_, h)| h.tenants.iter().map(|t| t.sf.0).sum::<f64>() > 5_000.0).unwrap().0.clone() });
    let v = ask("lenderValue", json!([b])).as_f64().unwrap().max(ask("ownedHoldingValue", json!([b])).as_f64().unwrap());
    let loan = |due: f64| look(|s| {
        let m = s.month.0;
        let mut l: engine_rs::state::types::Loan = serde_json::from_value(json!({ "product": "harbor", "principal": 1e6, "balance": 1e6, "ratePct": 7, "originM": m, "maturityM": m + due,
            "ioUntilM": m, "amortYears": 25, "monthlyPmt": 7_068, "minDSCR": 0, "maxLTV": 0.75, "recourse": false, "sweep": false, "cleanQs": 0, "spread": 2 })).unwrap();
        l.balance = JsNum((v * 0.6).round());
        let h = s.holdings.get_mut(&b).unwrap();
        for t in h.tenants.iter_mut() { t.endM = JsNum(m + 13.0); t.renewal = None; t.next = None; }
        h.loan = Nullable::Val(l);
    });
    let read = || ask("loansDue", json!([36])).as_array().unwrap().iter().find(|r| r["bbl"] == json!(b)).unwrap()["ifs"].clone();
    loan(18.0);
    let ends_first = read();
    println!("{ends_first}");
    assert!(ends_first["leases"].as_f64().unwrap() > ends_first["noi"].as_f64().unwrap(), "all its leases gone is worse than 15% of its income");
}

#[cfg(not(test))]
fn main() { the_roll_you_were_shown_is_the_one_you_sign_on(); a_paydown_names_every_limit_it_pays_for(); a_renewal_is_read_at_each_thing_that_moves_it(); a_lease_that_ends_before_the_loan_is_in_its_renewal(); a_building_just_bought_is_read_over_its_first_year(); }

/// A tenant with five free months left was counted as paying nothing all year in the DSCR of a building just bought: 1.32x on the
/// closing page, 1.04x and under its minimum on the next.
#[cfg_attr(test, test)]
fn a_building_just_bought_is_read_over_its_first_year() {
    use engine_rs::month::{credit, lots};
    use engine_rs::state::types::Holding;
    town();
    let mut seen = 0;
    look(|s| lots::with_parcels(|p| {
        let m = s.month.0;
        for (b, roll) in s.econ.streetRolls.as_ref().unwrap().0.iter().filter(|(_, r)| r.t.len() >= 2).take(12) {
            let Some(rec) = ({ let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, b) }) else { continue };
            let read = |free: f64| {
                let mut h: Holding = serde_json::from_value(json!({ "bbl": b, "boughtM": m, "costBasis": 1e6, "loan": null, "condition": "standard", "condIdx": 0.6,
                    "tenants": [], "service": 0, "svcIdx": 0.55, "stance": 0, "plan": 1, "cfHistory": [] })).unwrap();
                h.tenants = roll.t.clone();
                for t in &mut h.tenants { t.freeUntilM = None; }
                h.tenants[0].freeUntilM = (free > 0.0).then_some(JsNum(m + free));
                credit::covenant_noi_yr(s, &rec, &h)
            };
            // (the month it is bought in is the seller's: its first is the one after)
            let (paid, five, year) = (read(0.0), read(6.0), read(13.0));
            assert!(((paid - five) / (paid - year) - 5.0 / 12.0).abs() < 0.01, "{b}: {paid:.0} a year, {year:.0} with a tenant free all year, {five:.0} with it free for five months");
            seen += 1;
        }
    }));
    assert!(seen >= 3, "only {seen}");
}

/// "Acute shortage" needs less space on offer than the class's long-run average: rents climbing out of a slump, with a sixth of
/// the offices empty, were called one (the shares are tables.rs OPENING_VAC, 11.5% for offices).
#[cfg_attr(test, test)]
fn a_sixth_empty_is_no_shortage() {
    town();
    let state = |vac: f64| {
        look(|s| {
            let n = s.econ.history.len();
            let then = &mut s.econ.history[n - 13];
            then.avail.as_mut().unwrap().set("office", JsNum(vac + 0.03));
            let rent = then.effRent.as_ref().and_then(|r| r.get("office")).or_else(|| then.rent.as_ref().and_then(|r| r.get("office"))).unwrap().0;
            let cpi = s.econ.cpi.map_or(1.0, |c| c.0) / then.cpi.map_or(1.0, |c| c.0);
            s.econ.effRentIdx.as_mut().unwrap().set("office", JsNum(rent * cpi * 1.10));
            s.econ.cityVac.set("office", JsNum(vac));
            if let Some(x) = s.econ.sublet.as_mut() { x.set("office", JsNum(0.0)); }
        });
        ask("marketBalance", json!(["office"]))["state"].as_str().unwrap().to_string()
    };
    assert_eq!(state(0.155), "landlord's market");
    assert_eq!(state(0.08), "acute shortage");
}
