//! WHY NO OFFICE EVER PAID (FINDINGS_OFFICES.md). A builder's sum for an office was wrong twice: it let against space that no
//! tenant can rent, and it left out feet that an office's tenants pay for.
#![cfg(feature = "typed-state")]

use engine_rs::month::{devplan, econ, lots, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}
fn town(m: &str) {
    assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&gz(&format!("conserve-550991-{m}.state.json.gz"))), "");
}
fn month() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!r.starts_with("error"), "{r}"); }
/// The largest empty lots, where a tower fits.
fn sites(s: &GameState, p: &JsMap<ParcelRecord>) -> Vec<String> {
    let mut snap = lots::TownSnap::new(s, p);
    let mut v: Vec<(f64, String)> = p.0.iter().filter_map(|(b, _)| lots::resolve_rec(p, s, &mut snap, b).filter(|r| r.class == AssetClass::Land && r.lotArea.0 >= 5000.0).map(|r| (r.lotArea.0, b.clone()))).collect();
    v.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
    v.into_iter().take(8).map(|x| x.1).collect()
}
fn plan(s: &GameState, p: &JsMap<ParcelRecord>, b: &str, use_: &str, floors: f64, player: Option<devplan::PlayerAsk>) -> devplan::Plan {
    let ask = devplan::Ask { by: None, use_: use_.into(), floors, coverage: 0.6, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false, player };
    devplan::plan_development(s, p, b, &ask).expect("a plan")
}
fn spare(s: &mut GameState, k: f64) {
    for u in ["office", "retail", "industrial"] { let st = s.econ.stock.get(u).unwrap().0; s.econ.sublet.get_or_insert_with(JsMap::new).set(u, JsNum(st * k)); }
}

/// The room tenants hold and do not need is on no list a tenant can rent from, so no plan may let against it, and no tenant is
/// slower to sign for a building going up on its account. On main a tenth of the offices held spare more than doubled the wait.
#[test]
fn space_nobody_can_rent_keeps_no_tenant_from_a_new_building() {
    town("m120");
    month();
    with_held(|s| {
        let read = |s: &GameState| lots::with_parcels(|p| {
            let b = &sites(s, p)[0];
            let x = plan(s, p, b, "office", 6.0, None);
            (x.lease_up_tau_m, x.yield_on_cost, econ::lease_up_months_of(&s.econ, "office", 20_000.0, 0.0, 0.1, true), econ::spare_offered(&s.econ, "office"))
        });
        spare(s, 0.0);
        let none = read(s);
        spare(s, 0.1);
        let tenth = read(s);
        println!("an office plan lets in {:.1} months with no spare room in town, {:.1} with a tenth", none.0, tenth.0);
        assert_eq!(none, tenth);
        // (and the plan's clock is the standing market's, stretched only by the space on its way)
        let v = s.econ.cityVac.get("office").unwrap().0;
        let stands = econ::lease_up_months_of(&s.econ, "office", 0.0, 0.0, v, false);
        let pipe = 1.0 + s.econ.pipeline.get("office").map_or(0.0, |x| x.0) / s.econ.stock.get("office").unwrap().0;
        let ahead = econ::lease_up_months_of(&s.econ, "office", 0.0, 0.0, v, true);
        assert!((ahead - stands * pipe).abs() < 1e-6 * ahead.max(1.0) || ahead == 240.0 || stands * pipe <= econ::relet_months("office"), "{ahead} months ahead, {stands} standing");
        Ok(())
    }).unwrap();
}

/// An office is let by its rentable feet, the common floor among them, for a firm and for the player alike. Flats and sheds are not.
#[test]
fn a_tower_lets_the_floor_its_tenants_pay_for() {
    town("m120");
    month();
    with_held(|s| {
        lots::with_parcels(|p| {
            for b in sites(s, p) {
                for floors in [4.0, 10.0, 20.0, 40.0] {
                    let firm = plan(s, p, &b, "office", floors, Some(devplan::PlayerAsk { ground_retail: Some(false), ..Default::default() }));
                    let old = engine_rs::land::value::new_net_share(firm.sf / firm.floors, firm.floors, 0.0);
                    let share = firm.rentable / firm.sf;
                    assert!(share > old && share <= 0.921, "{b}: {floors} floors let {share:.3} of themselves, {old:.3} by the working floor alone");
                    if firm.floors >= 40.0 { assert!(share > 0.78, "{b}: a tower lets {share:.3}"); }
                    // the working floor and at most 15% on it
                    assert!(share <= old * 1.151 + 1e-3, "{b}: {share:.3} on {old:.3}");
                    let player = plan(s, p, &b, "office", floors, Some(devplan::PlayerAsk { lender: Some("bank".into()), ground_retail: Some(false), ..Default::default() }));
                    assert_eq!((firm.net, firm.rentable), (player.net, player.rentable), "{b}: one building, two sizes");
                }
                for (u, floors) in [("multifamily", 20.0), ("industrial", 1.0), ("retail", 1.0)] {
                    let x = plan(s, p, &b, u, floors, Some(devplan::PlayerAsk { ground_retail: Some(false), ..Default::default() }));
                    let flats = if u == "multifamily" { 1.0 } else { 0.0 };
                    let own = engine_rs::land::value::new_net_share(x.sf / x.floors, x.floors, flats);
                    assert!((x.net - own).abs() < 1e-3, "{b}: {u} let {} of themselves, {own} by their own floor", x.net);
                }
            }
        });
        Ok(())
    }).unwrap();
}

/// Before the game opens both are read the old way: opening land prices are on hold.
#[test]
fn an_opening_town_is_read_as_it_was() {
    town("m000");
    with_held(|s| {
        spare(s, 0.1);
        assert!(econ::spare_offered(&s.econ, "office") > 0.0);
        lots::with_parcels(|p| {
            let x = plan(s, p, &sites(s, p)[0], "office", 20.0, Some(devplan::PlayerAsk { ground_retail: Some(false), ..Default::default() }));
            // (a plan's feet are rounded to the hundred)
            assert!((x.net - engine_rs::land::value::new_net_share(x.sf / x.floors, x.floors, 0.0)).abs() < 1e-4, "{}", x.net);
        });
        Ok(())
    }).unwrap();
}
