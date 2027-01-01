//! SPACE AND THE TENANTS IN IT LEAVE THE TOWN TOGETHER (month/citygrowth.rs `retire_building`). A building that came down took its
//! floors off the town's stock that day and left its tenants in the occupied feet until the next month's count, so a full shed cleared in
//! a tight market left more space occupied than there was. A building of yours left its floors in the stock for good.
#![cfg(feature = "typed-state")]
use engine_rs::actions;
use engine_rs::month::{citygrowth, devplan, groundbreak, lots, with_held};
use engine_rs::state::types::{GameState, ParcelRecord};
use engine_rs::state::{JsMap, JsNum};
use serde_json::{json, Value};
use std::io::Read;

const USES: [&str; 4] = ["office", "retail", "multifamily", "industrial"];
fn inflate(data: &[u8]) -> String { let mut s = String::new(); flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap(); s }
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<(), String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    head["err"].as_str().map_or(Ok(()), |e| Err(e.to_string()))
}
fn month() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}
fn town() {
    engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz")));
    engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz")));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
}
fn rec_of(s: &GameState, p: &JsMap<ParcelRecord>, b: &str) -> ParcelRecord { lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b).unwrap() }
fn stock(s: &GameState, k: &str) -> f64 { s.econ.stock.get(k).unwrap().0 }
fn occupied(s: &GameState, k: &str) -> f64 { s.econ.occupied.get(k).unwrap().0 }
/// The feet let of a use on a street building's roll.
fn let_on(s: &GameState, b: &str, k: &str) -> f64 {
    if k == "multifamily" { return s.econ.flatRolls.as_ref().unwrap().get(b).map_or(0.0, |r| r.occ.0); }
    s.econ.streetRolls.as_ref().unwrap().get(b).map_or(0.0, |r| r.t.iter().filter(|t| t.r#use.map_or("office", |u| u.as_str()) == k).map(|t| t.sf.0).sum())
}
/// From count to count, the change in occupied feet is the month's absorption.
fn absorbed(k: &str) -> (f64, f64) {
    look(|s| { let h = &s.econ.history; let (a, b) = (&h[h.len() - 1], &h[h.len() - 2]);
        let of = |m: &Option<JsMap<JsNum>>| m.as_ref().unwrap().get(k).unwrap().0;
        (of(&a.occupied) - of(&b.occupied), of(&a.abs)) })
}

/// A firm clears each use's fullest building for a new one, in a town where that use has no other empty floor.
#[test]
fn a_teardown_takes_its_tenants_off_the_count() {
    town();
    for k in USES {
        let start = look(|s| s.clone());
        look(|s| lots::with_parcels(|p| {
            // the fullest building of the use a firm owns, and the firm
            let (b, ri, rec, let_) = s.rivals.iter().enumerate().filter(|(_, r)| r.failedM.is_none()).flat_map(|(i, r)| r.bbls.iter().map(move |b| (b.to_string(), i)))
                .map(|(b, i)| { let r = rec_of(s, p, &b); let l = let_on(s, &b, k); (b, i, r, l) })
                .filter(|(b, _, r, l)| r.class.as_str() == k && *l > 5000.0 && !s.cityJobs.iter().flatten().any(|j| &j.bbl == b))
                .max_by(|a, b| (a.3 / lots::use_rentable_sf(&a.2, k)).total_cmp(&(b.3 / lots::use_rentable_sf(&b.2, k)))).unwrap_or_else(|| panic!("no {k} building with tenants"));
            let sf = lots::use_rentable_sf(&rec, k);
            // every other floor of the use is taken
            // (leases are in whole feet, so a full floor's can come to a foot more than it has)
            s.econ.occupied.set(k, JsNum(stock(s, k) - (sf - let_.min(sf))));
            s.rivals[ri].cash = JsNum(1e9);
            let (was_stock, was_let): (Vec<f64>, Vec<f64>) = USES.iter().map(|u| (stock(s, u), occupied(s, u))).unzip();
            let in_it: Vec<(f64, f64)> = USES.iter().map(|u| (lots::use_rentable_sf(&rec, u), let_on(s, &b, u))).collect();
            let plan = devplan::underwrite_development(s, p, &b, "multifamily", 6.0, 0.6, None, 0.0, None, 0.5, None, None).expect("a plan").plan;
            groundbreak::break_ground(s, p, ri, &b, &rec, "multifamily", &plan, true, false, None);
            println!("{k}: {b}, {let_:.0} of {sf:.0} sf let: {:.0} occupied of {:.0}", occupied(s, k), stock(s, k));
            assert!(occupied(s, k) <= stock(s, k) + 0.01, "{k}: {:.0} sf occupied of {:.0} once {b} is down", occupied(s, k), stock(s, k));
            for (i, u) in USES.iter().enumerate() {
                assert!((was_stock[i] - stock(s, u) - in_it[i].0).abs() < 0.01, "{k}: {u} stock");
                assert!((was_let[i] - occupied(s, u) - in_it[i].1.min(in_it[i].0)).abs() < 0.01, "{k}: {u} occupied fell {:.0}, {:.0} was let", was_let[i] - occupied(s, u), in_it[i].1);
            }
        }));
        look(|s| *s = start);
    }
}

/// The tenants a teardown sends away are in the next count's absorption, once.
#[test]
fn absorption_counts_the_tenants_who_left() {
    town();
    month();
    let gone = look(|s| lots::with_parcels(|p| {
        let (b, rec) = s.econ.streetRolls.as_ref().unwrap().keys().map(|b| (b.to_string(), rec_of(s, p, b)))
            .filter(|(b, r)| r.class.as_str() == "industrial" && let_on(s, b, "industrial") > 5000.0).max_by(|a, b| let_on(s, &a.0, "industrial").total_cmp(&let_on(s, &b.0, "industrial"))).unwrap();
        let gone = let_on(s, &b, "industrial");
        citygrowth::clear_lot(s, p, &rec, "industrial", "demolished".into(), String::new());
        gone
    }));
    month();
    let (change, abs) = absorbed("industrial");
    println!("{gone:.0} sf of tenants sent away; the count moved {change:.0} sf and absorption says {abs:.0}");
    assert!(gone > 5000.0 && (change - abs).abs() <= 1.0, "occupied moved {change:.0} sf from count to count, absorption says {abs:.0}");
    month();
    let (change, abs) = absorbed("industrial");
    assert!((change - abs).abs() <= 1.0, "the month after: {change:.0} against {abs:.0}");
}

/// Yours: bought out and demolished in one press, or emptied to be converted, its floors and its tenants both leave the town.
#[test]
fn your_own_building_leaves_with_its_tenants() {
    town();
    look(|s| s.cash = JsNum(2e9));
    let on: Vec<(String, f64)> = look(|s| lots::with_parcels(|p| s.listings.iter().filter(|l| l.ask.0 > 2e6 && rec_of(s, p, &l.bbl).bldgArea.0 > 0.0).map(|l| (l.bbl.clone(), l.ask.0)).collect()));
    let mine: Vec<String> = on.into_iter().filter(|(b, px)| act("executePurchase", json!([b, px, "cash", true, 1])).is_ok()).map(|x| x.0).take(12).collect();
    month();
    let mut tried = [0, 0];
    for b in &mine { for (i, (press, args)) in [("clearAndDemolish", json!([b])), ("clearAndConvert", json!([b, "multifamily"]))].into_iter().enumerate() {
        let start = look(|s| s.clone());
        let (rec, before) = look(|s| lots::with_parcels(|p| (rec_of(s, p, b), s.clone())));
        if act(press, args).is_err() { look(|s| *s = start); continue; }
        look(|s| for k in USES {
            let sf = lots::use_rentable_sf(&rec, k);
            // (what you held as the month was counted)
            let let_ = if k == "multifamily" { sf * before.econ.heldFlats.as_ref().unwrap().get(b).map_or(0.0, |v| v.0) }
                else { before.econ.heldTenants.as_ref().unwrap().get(b).map_or(0.0, |t| t.iter().filter(|t| t.r#use.map_or(rec.class.as_str(), |u| u.as_str()) == k).map(|t| t.sf.0).sum::<f64>()) };
            assert!((stock(&before, k) - stock(s, k) - sf).abs() < 0.01, "{press} {b}: {k} stock fell {:.0} of {sf:.0}", stock(&before, k) - stock(s, k));
            assert!((occupied(&before, k) - occupied(s, k) - let_.min(sf)).abs() < 0.01, "{press} {b}: {k} occupied fell {:.0} of {let_:.0}", occupied(&before, k) - occupied(s, k));
        });
        tried[i] += 1;
        look(|s| *s = start);
    } }
    println!("{} buildings of yours: {} demolished, {} converted", mine.len(), tried[0], tried[1]);
    assert!(tried[0] > 2 && tried[1] > 0);
}
