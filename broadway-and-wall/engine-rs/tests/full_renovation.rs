//! A FULL RENOVATION, AND WHAT THE PAGE SAYS OF ANY JOB BEFORE IT STARTS (FINDINGS_RENOVATIONS.md, month/renovation.rs).
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{appraise, holding::HoldView, land, lots, mark, rent, value, with_held};
use engine_rs::state::types::{GameState, ParcelRecord};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<(), String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(()) }
}
fn read(name: &str, args: Value) -> Value {
    let out = actions::call_held(name, &args.to_string(), true).unwrap();
    serde_json::from_str(out.split('\u{1}').nth(1).unwrap_or("null")).unwrap_or(Value::Null)
}
fn rec(b: &str) -> ParcelRecord { look(|s| lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b)).unwrap()) }
/// The saved town in its fifth year, and the buildings of it that are for sale, bought and emptied.
fn bought() -> Vec<String> {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e9));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    let mine: Vec<String> = list.into_iter().filter(|(b, px)| act("executePurchase", json!([b, px, "cash", true, 1])).is_ok()).map(|x| x.0)
        .filter(|b| rec(b).bldgArea.0 > 0.0).collect();
    for b in &mine { let _ = act("buyOutTenants", json!([b])); }
    assert!(mine.len() > 5, "{} buildings bought", mine.len());
    mine
}
fn cash() -> f64 { look(|s| s.cash.0) }
/// What the work alone cost a foot, the months it took, and the building it left.
fn renovate(b: &str) -> Option<(f64, f64, f64)> {
    let before = cash();
    act("startRenovation", json!([b])).ok()?;
    let paid = look(|s| s.holdings.get(b).unwrap().renovationInProgress.unwrap().0);
    assert!(before - cash() >= paid - 1.0);
    let months = look(|s| { let m = s.month.0; s.holdings.get(b).unwrap().renovatingUntilM.unwrap().0 - m });
    look(|s| { let m = s.month; s.holdings.get_mut(b).unwrap().renovatingUntilM = Some(m); engine_rs::month::devmonth::finish_renovations(s) });
    Some((paid / rec(b).bldgArea.0, months, look(|s| s.holdings.get(b).unwrap().condIdx.unwrap().0)))
}

/// All but the bones is new, and the bones are 37% of a building: one a hundred years old is as sound as one of 37. It was
/// as sound as its age allows, however new what had been put into it.
#[test]
fn an_old_building_done_up_is_not_an_old_building() {
    let mut old = 0;
    for b in bought() {
        let r = rec(&b);
        let month = look(|s| s.month.0);
        let age = 2000.0 + (month / 12.0).floor() - r.yearBuilt.0;
        if age < 60.0 { continue; }
        let Some((_, _, q)) = renovate(&b) else { continue };
        let mut younger = rec(&b);
        younger.yearBuilt = JsNum(2000.0 + (month / 12.0).floor() - 0.37 * age);
        let best = rent::cond_ceiling(&younger, month);
        assert!(q > best - 0.03, "{b}, built {}, is at {q:.2} of 1 once done, and a building of {:.0} years stands at {best:.2}", r.yearBuilt.0, 0.37 * age);
        assert_eq!(rec(&b).yearBuilt.0, r.yearBuilt.0, "the year it was built is a fact");
        old += 1;
    }
    assert!(old > 2, "{old} old buildings");
}

/// The bill is the parts it replaces at what this building costs to build, and it takes that share of the time: one price a
/// foot and six months did for a shed and a tower alike.
#[test]
fn it_costs_and_takes_what_the_building_would() {
    let mut read = Vec::new();
    for b in bought() {
        let r = rec(&b);
        let whole = look(|s| value::replacement_cost_psf(&r, &s.econ));
        let u = ["office", "retail", "multifamily", "industrial"].iter().position(|c| *c == r.class.as_str()).unwrap();
        let build = engine_rs::land::value::build_months(u, r.floors.0);
        if let Some((psf, months, _)) = renovate(&b) { read.push((b, psf / whole, months / build)); }
    }
    assert!(read.len() > 2);
    for (b, share, time) in &read {
        // (63% of it, up to a grade above ordinary: 73% in Connecticut, 55% to 81% in Britain)
        assert!((0.62..0.82).contains(share), "{b}: {:.0}% of building it again", 100.0 * share);
        assert!((0.55..0.72).contains(time), "{b}: {:.0}% of the months to build it", 100.0 * time);
    }
}

/// What the page says a job leaves is what the building is then worth over what it was, less the bill.
#[test]
fn what_is_left_is_said_before_it_starts() {
    let as_it_stands = |b: &str| {
        let r = rec(b);
        look(|s| { let mk = land::market_of(&s.econ); let lp = value::LandPx::new(&s.econ, mk.as_ref());
            let h = s.holdings.get(b).unwrap();
            appraise::value_left(&lp, &r, &s.econ, &HoldView::of(h), Some(s.month.0)).value * mark::market_adj(s, &r) })
    };
    let (mut gains, mut losses, mut jobs) = (0, 0, 0);
    for b in bought() {
        for (id, part) in [("lobby", "lobby"), ("facade", "facade")] {
            let said = read("programEffect", json!([b, { "id": id, "part": part }, null]));
            let left = said["left"].as_f64().unwrap_or_else(|| panic!("the page says nothing of what a new {id} leaves: {said}"));
            let (was, before) = (as_it_stands(&b), cash());
            if act("startProgram", json!([b, id])).is_err() { continue; }
            let bill = before - cash();
            look(|s| { let m = s.month; s.holdings.get_mut(&b).unwrap().program.as_mut().unwrap().untilM = m; engine_rs::month::devmonth::tick_programs(s) });
            let got = as_it_stands(&b) - was - bill;
            // (some months' yield on what it adds, for the wait)
            assert!((got - left).abs() <= 0.05 * (got + bill).abs() + 2.0, "{b}, a new {id}: ${left:.0} was to be left, and it is ${got:.0} (bill ${bill:.0})");
            if left > 0.0 { gains += 1 } else { losses += 1 }
            jobs += 1;
        }
    }
    assert!(jobs > 8 && gains > 0 && losses > 0, "{jobs} jobs, {gains} that pay and {losses} that do not");
}

/// A lobby started in the month a building is bought added its own gain to every other job there: a facade that lost $111K gained $212K.
#[test]
fn a_job_under_way_is_not_in_the_gain_of_the_next() {
    let mut tried = 0;
    for b in bought() {
        look(|s| s.holdings.get_mut(&b).unwrap().parts = None);   // as the first month of a building leaves it
        let left = |id: &str| read("programEffect", json!([b, { "id": id, "part": id }, null]))["left"].as_f64().unwrap();
        let (lobby, facade) = (left("lobby"), left("facade"));
        if lobby < 20_000.0 || act("startProgram", json!([b, "lobby"])).is_err() { continue; }
        let then = left("facade");
        assert!((then - facade).abs() < 0.5 * lobby, "{b}: a new facade left ${facade:.0}, and ${then:.0} once a lobby that leaves ${lobby:.0} was under way");
        tried += 1;
    }
    assert!(tried > 2, "only {tried} lobbies pay");
}
