//! ONE VALUE AND ONE CONDITION. A job on a building adds no more to its value than it costs, on the day it is ordered; a
//! firm's building has one condition, and the grade it is shown at is that condition's; a listing is asked at what stands
//! on the lot; an offer under a firm's own cash is refused like any other; and a building you inherit pays you nothing
//! before the game opens.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{appraise, holding, land, listings, lots, mark, parts, tables as T, value, with_held};
use engine_rs::state::types::{AssetClass, GameState, ParcelRecord};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn tables() -> String {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    table
}
/// The saved town in its tenth year.
fn town() {
    tables();
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}
fn cond_grade(idx: f64) -> &'static str { T::COND_BANDS.iter().find(|b| idx >= b.1).unwrap().0 }
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn buildings(s: &GameState) -> Vec<ParcelRecord> {
    lots::with_parcels(|p| {
        let mut sn = lots::TownSnap::new(s, p);
        p.0.iter().filter_map(|(b, _)| lots::resolve_rec(p, s, &mut sn, b)).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 1500.0 && s.developments.get(&r.bbl).is_none()).collect()
    })
}

#[cfg_attr(test, test)]
fn a_job_adds_no_more_than_it_costs() {
    town();
    look(|s| {
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let m = s.month.0;
        let all = buildings(s);
        let (mut read, mut paid_back, mut over) = (0, 0, Vec::new());
        for rec in all.iter().step_by((all.len() / 80).max(1)) {
            for q in [0.25, 0.4, 0.51, 0.53, 0.65, 0.8] {
                if q > engine_rs::month::rent::cond_ceiling(rec, m) { continue; }
                let d = holding::Disclosure { roll: Some(&[]), occ: Some(0.9), cond: Some(cond_grade(q)), cond_idx: Some(q), res_rent_psf: Some(20.0) };
                let mark = |job: Option<&'static str>| {
                    let mut v = holding::as_if_owned(s, &rec.bbl, 1e6, &d, rec);
                    (v.assessed, v.parts, v.program) = (Some(1e6), Some([q; 4]), job);
                    appraise::holding_value_parts(&lp, rec, &s.econ, &v, Some(m)).value
                };
                let was = mark(None);
                for (i, &(id, psf, _)) in T::PROGRAMS.iter().enumerate() {
                    if q >= parts::part_new(rec, m, i) - 0.005 { continue; }
                    let bill = engine_rs::month::dealview::program_area(rec, id) * psf * engine_rs::month::dealview::spec_cost_mult(parts::part_spec(rec, i)) * s.econ.costIdx.0;
                    let gain = mark(Some(id)) - was;
                    if gain > bill + 1.0 { over.push(((gain - bill) / was, format!("{} at {q}: {bill} of {id} adds {gain} to {was}", rec.address))); }
                    read += 1;
                    if gain >= bill * 0.99 { paid_back += 1; }
                }
            }
        }
        // (a building's score is a whole number, so its value steps a little as the score does: dealview::BUMP)
        over.sort_by(|a, b| b.0.total_cmp(&a.0));
        println!("{read} jobs priced, {paid_back} worth their bill, {} over it: {:?}", over.len(), over.first());
        assert!(over.first().is_none_or(|x| x.0 < 0.015) && over.len() * 100 < read, "{over:?}");
        assert!(read > 300 && paid_back > 20);
    });
}

#[cfg_attr(test, test)]
fn a_firms_building_has_one_condition() {
    town();
    look(|s| {
        let mut n = 0;
        for rec in buildings(s) {
            let Some(r) = s.rivals.iter().find(|r| r.failedM.is_none() && r.bbls.contains(&rec.bbl)) else { continue };
            let q = mark::deed_cond_idx(s, r, &rec);
            let grade = mark::asset_grade(s, r, &rec);
            assert_eq!(grade, cond_grade(q), "{}", rec.address);
            assert_eq!(grade, engine_rs::month::flats::grade_of(s, &rec));
            // what the deed conveys on, asked by its grade or by nothing, and what a buyer takes it at
            for g in [None, Some(grade)] { assert_eq!(appraise::conveyed_vessel(s, &rec, false, g).cond_idx, Some(q.max(0.30)), "{}", rec.address); }
            assert_eq!(engine_rs::month::buying::conveyed_cond_idx(s, &rec), holding::disclosure_for(s, &rec.bbl).and_then(|d| d.cond_idx).unwrap_or(q));
            n += 1;
        }
        println!("{n} firms' buildings");
        assert!(n > 50);
    });
}

#[cfg_attr(test, test)]
fn a_listing_is_asked_at_what_stands_there() {
    town();
    look(|s| {
        let (i, rec) = {
            let all = buildings(s);
            s.listings.iter().enumerate().filter(|(_, l)| l.cond.is_some() && l.halfBuilt.is_none()).find_map(|(i, l)| Some((i, all.iter().find(|r| r.bbl == l.bbl && s.built.get(&r.bbl).is_none())?.clone()))).expect("a listed building")
        };
        let was = s.listings[i].ask.0;
        s.built.set(&rec.bbl, serde_json::from_value(json!({ "class": "land", "bldgArea": 0, "floors": 0, "yearBuilt": 0 })).expect("a cleared lot"));
        engine_rs::month::heldviews::new_hold();
        lots::with_parcels(|p| listings::reprice_tape(s, p));
        let lot = lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, &rec.bbl) }).unwrap();
        assert!(!(lot.bldgArea.0 > 0.0));
        let l = s.listings.iter().find(|l| l.bbl == rec.bbl).expect("still for sale");
        let mk = land::market_of(&s.econ);
        let worth = value::LandPx::new(&s.econ, mk.as_ref()).value(&lot);
        println!("{}: asked {was} with its building, {} without, the lot worth {worth}", rec.address, l.ask.0);
        assert!(l.cond.is_none() && l.roll.is_none() && l.occ.is_none());
        assert!(l.ask.0 >= worth * 0.95 - 1000.0 && l.ask.0 <= worth * 2.0 + 1000.0);
    });
}

#[cfg_attr(test, test)]
fn an_offer_under_a_firms_cash_is_refused() {
    town();
    let firm = look(|s| {
        s.cash = JsNum(1e9);
        let building: Vec<String> = s.cityJobs.iter().flatten().filter_map(|j| j.firmId.clone()).collect();
        let i = s.rivals.iter().position(|r| r.failedM.is_none() && r.bbls.len() >= 2 && !building.contains(&r.id) && engine_rs::month::mind::source_of(r) != "owner_user").expect("a firm with nothing under way");
        s.rivals[i].cash = JsNum(s.rivals[i].debt.0 + 50e6);
        s.rivals[i].id.clone()
    });
    let act = |name: &str, args: Value| actions::act_held(name, &args.to_string()).unwrap();
    let out = act("offerTakePrivate", json!([firm, 20e6, "cash"]));
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    println!("{head}");
    assert!(head["err"].is_null(), "{head}");
    look(|s| {
        assert!(s.takePrivate.as_ref().and_then(|t| t.cool.as_ref()).and_then(|c| c.get(&firm)).is_some_and(|m| m.0 > s.month.0), "the board remembers");
        assert!(s.rivals.iter().any(|r| r.id == firm && r.failedM.is_none()));
        s.cash = JsNum(1e10);
    });
    // nothing less for a year or two, and its asking price any day
    let say = |name: &str, args: Value| -> Value { serde_json::from_str(act(name, args).split('\u{1}').next().unwrap()).unwrap() };
    let q: Value = serde_json::from_str(engine_rs::iface_call("takePrivateQuote", &json!([firm]).to_string(), true).split_once('\u{1}').unwrap().1).unwrap();
    assert_eq!(q["available"], true, "{}", q["why"]);
    let ask = q["ask"].as_f64().unwrap();
    let low = say("offerTakePrivate", json!([firm, ask - 1.0, "cash"]));
    assert!(low["err"].as_str().is_some_and(|e| e.contains("no new talks before")), "{low}");
    let full = say("offerTakePrivate", json!([firm, ask, "cash"]));
    assert!(full["err"].is_null(), "{full}");
    look(|s| assert!(s.rivals.iter().any(|r| r.id == firm && r.takenPrivateM.is_some()), "its asking price, and no deal"));
}

#[cfg_attr(test, test)]
fn an_inherited_building_pays_from_the_day_it_is_yours() {
    let n = serde_json::from_str::<Value>(&tables()).unwrap().as_object().unwrap().len();
    for seed in [73303, 4242] {
        let made = engine_rs::creation_json("newGame", &format!(r#"[{seed},5000000,{{"inherit":3,"home":"middle"}},{{"citySize":"city","cityLots":{n}}},true]"#), "null");
        let st: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
        let cash = serde_json::from_str::<Value>(&st).unwrap()["cash"].as_f64().unwrap();
        let open = engine_rs::creation_json("firstListings", "[]", &st);
        let g: Value = serde_json::from_str(open.split_once('\u{1}').expect(&open).0).unwrap();
        assert_eq!(g["holdings"].as_object().unwrap().len(), 3);
        assert_eq!(g["cash"].as_f64().unwrap(), cash, "seed {seed}");
        for y in ["books", "pnl"] { for b in g[y].as_array().into_iter().flatten() { assert!(b.get("y").or(b.get("yr")).and_then(Value::as_f64).is_none_or(|y| y >= 0.0), "seed {seed}: {b}"); } }
    }
}

/// A new building fills behind the space going up, in its appraisal as in the Build desk's reserve; a building that has stood for
/// years behind what is empty today. Neither fills behind the room tenants hold and do not need: nobody can rent it
/// (FINDINGS_OFFICES.md; it was thought to lengthen a new building's wait, and finished offices let five times as fast).
#[cfg_attr(test, test)]
fn a_new_building_waits_behind_what_is_going_up() {
    town();
    look(|s| {
        let office = buildings(s).into_iter().find(|r| r.class == AssetClass::Office).unwrap();
        let mut new = office.clone();
        new.yearBuilt = engine_rs::state::JsNum(T::START_YEAR + (s.month.0 / 12.0).floor());
        let mut old = office;
        old.yearBuilt = engine_rs::state::JsNum(1960.0);
        // (a town with room: in this one's tenth year every wait is the shortest there is)
        s.econ.bands = None;
        for v in [Some(&mut s.econ.cityVac), s.econ.streetVac.as_mut()].into_iter().flatten() { v.set("office", engine_rs::state::JsNum(0.2)); }
        let stock = s.econ.stock.get("office").unwrap().0;
        let mut waits = |going_up: f64, spare: f64| {
            s.econ.pipeline.set("office", engine_rs::state::JsNum(going_up));
            s.econ.sublet.get_or_insert_with(engine_rs::state::JsMap::new).set("office", engine_rs::state::JsNum(spare * stock));
            [&new, &old].map(|r| value::own_to_let_months(r, &s.econ, "office", Some(0.9), &[], None))
        };
        let ([new0, old0], [new1, old1]) = (waits(0.0, 0.0), waits(1e6, 0.0));
        println!("months to let: a new office {new0:.1}, and {new1:.1} with a million feet going up; an old one {old0:.1} and {old1:.1}");
        // (of a million feet going up, the share that will stand empty is in its way)
        assert!(new1 > new0 + 1.0, "a million feet of offices going up add nothing to a new one's wait");
        assert_eq!(old0, old1);
        assert_eq!(waits(0.0, 0.1), [new0, old0], "space nobody can rent keeps a building waiting");
    });
}

#[cfg(not(test))]
fn main() {
    a_job_adds_no_more_than_it_costs();
    a_firms_building_has_one_condition();
    a_listing_is_asked_at_what_stands_there();
    an_offer_under_a_firms_cash_is_refused();
    an_inherited_building_pays_from_the_day_it_is_yours();
}

/// The land under a standing building is worth no more than a builder could pay for it cleared, whatever its lot is priced
/// at; and leaving the builder's sum out where the building is worth more than its land changes no value.
#[cfg_attr(test, test)]
fn the_land_under_a_building_is_worth_what_a_builder_could_pay() {
    town();
    look(|s| {
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let (mut read, mut on_land, mut dear) = (0, 0, 0);
        for rec in buildings(s) {
            // a crowded roll and a ruin: the second is where the land decides
            for (q, occ) in [(0.8, 0.9), (0.25, 0.0)] {
                let d = holding::Disclosure { roll: Some(&[]), occ: Some(occ), cond: Some(cond_grade(q)), cond_idx: Some(q), res_rent_psf: Some(20.0) };
                let mut v = holding::as_if_owned(s, &rec.bbl, 1e6, &d, &rec);
                v.assessed = Some(1e6);
                let whole = appraise::holding_value_parts(&lp, &rec, &s.econ, &v, Some(s.month.0));
                assert_eq!(appraise::holding_value(&lp, &rec, &s.econ, &v, Some(s.month.0)), whole.value, "{} at {q}", rec.bbl);
                let (lot, builder) = (lp.value(&rec), lp.builder(&appraise::bare_lot(&rec)));
                assert!(whole.floor <= builder.min(lot) + 0.01, "{}: land under it at ${:.0}, a builder pays ${builder:.0}", rec.bbl, whole.floor);
                read += 1;
                if whole.floor > 0.0 && whole.value == whole.floor + whole.tAbPv { on_land += 1; }
                if lot > builder * 1.5 { dear += 1; }
            }
        }
        assert!(read > 200 && on_land >= 5 && dear > 10, "{read} values, {on_land} set by the land, {dear} on lots priced over a builder's sum");
    });
}
