//! LONG GOALS THE TOWN NAMES (month/towngoals.rs; docs/many-players/FINDINGS_DETAIL.md IDLE-SAFE): the firm above you, twice
//! your net worth, a block bought whole. Each is offered with its terms, measured, met and kept in the save.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{lots, summary, towngoals, with_held};
use engine_rs::state::types::{GameState, Goal, GoalId};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn buy(bbl: &str, px: f64) { actions::act_held("executePurchase", &json!([bbl, px, "cash", true, 1]).to_string()).unwrap(); }
fn ask(name: &str, args: Value) -> Value {
    let out = actions::call_held(name, &args.to_string(), true).unwrap();
    serde_json::from_str(out.split('\u{1}').nth(1).unwrap()).unwrap()
}
/// The saved town in its tenth year.
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}
fn verdict(s: &GameState, g: &Goal) -> Option<&'static str> {
    lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); summary::verdict_of(s, g, Some(p), Some(&mut sn)) })
}
fn text(s: &GameState, g: &Goal) -> String { lots::with_parcels(|p| towngoals::progress(s, g, Some(p)).1) }
fn offer(s: &GameState, id: GoalId) -> Option<Goal> { lots::with_parcels(|p| towngoals::offers(s, p)).into_iter().find(|g| g.id == id) }
fn worth(s: &mut GameState, nw: f64) { s.nwHistory.push(JsNum(nw)); }

#[cfg_attr(test, test)]
fn the_firm_above_you_is_named_and_passed() {
    town();
    look(|s| {
        let mut c = s.clone();
        worth(&mut c, 3e6);
        let g = offer(&c, GoalId::Firm).expect("a firm stands above $3M");
        let aim = g.aim.unwrap().0;
        assert!(aim >= 3e6);
        assert_eq!(verdict(&c, &g), None);
        // the next firm up, not the largest
        let nearer = lots::with_parcels(|p| c.rivals.iter().filter(|r| r.failedM.is_none()).any(|r| {
            let t = engine_rs::month::maturities::Town::new(&c, p);
            let eq = t.read(&c, |lp, recs, _| engine_rs::month::mark::mark_rival(&c, lp, recs, r).aum) - r.debt.0 + r.cash.0;
            eq > 3e6 && eq < aim - 1.0
        }));
        assert!(!nearer, "no firm stands between");
        worth(&mut c, aim - 1000.0);
        assert_eq!(verdict(&c, &g), None, "just short is short");
        worth(&mut c, aim + 1000.0);
        assert_eq!(verdict(&c, &g), Some("done"));
        // it closes, with nothing left: measured at what it was worth then, not given away
        worth(&mut c, aim * 0.6);
        let i = c.rivals.iter().position(|r| Some(&r.id) == g.target.as_ref()).unwrap();
        c.rivals[i].failedM = Some(c.month);
        c.rivals[i].cash = JsNum(-1e9);
        assert_eq!(verdict(&c, &g), None);
        assert!(text(&c, &g).ends_with("firm closed since"), "{}", text(&c, &g));
        c.month = JsNum(g.deadlineM.0 + 1.0);
        assert_eq!(verdict(&c, &g), Some("failed"));
    });
}

#[cfg_attr(test, test)]
fn double_is_twice_the_day_it_is_picked() {
    town();
    look(|s| {
        let mut c = s.clone();
        worth(&mut c, 7e6);
        let g = offer(&c, GoalId::Double).unwrap();
        assert_eq!((g.aim.unwrap().0, g.deadlineM.0 - g.setM.0), (14e6, 120.0));
        worth(&mut c, 10.5e6);
        assert_eq!((verdict(&c, &g), text(&c, &g).as_str()), (None, "$10.50M of $14.00M"));
        worth(&mut c, 14e6);
        assert_eq!(verdict(&c, &g), Some("done"));
        worth(&mut c, -1.0);
        assert!(offer(&c, GoalId::Double).is_none(), "nothing to double");
    });
}

#[cfg_attr(test, test)]
fn a_block_is_met_lot_by_lot() {
    town();
    look(|s| s.cash = JsNum(3e8));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    for (b, px) in list { buy(&b, px); }
    look(|s| {
        let mut c = s.clone();
        let g = offer(&c, GoalId::Block).expect("every listing bought: a block is begun");
        let left = lots::with_parcels(|p| towngoals::left(&c, &g, p));
        assert!(!left.is_empty() && verdict(&c, &g).is_none());
        let any = c.holdings.0.iter().next().unwrap().1.clone();
        for b in &left[1..] { let mut h = any.clone(); h.bbl = b.clone(); c.holdings.set(b, h); }
        assert_eq!(verdict(&c, &g), None, "one lot short");
        // the last lot joined to a site of yours is yours
        c.merged.get_or_insert_with(Default::default).set(&left[0], any.bbl.clone());
        assert_eq!(verdict(&c, &g), Some("done"));
    });
}

#[cfg_attr(test, test)]
fn a_goal_picked_is_the_one_offered_and_is_kept() {
    town();
    look(|s| worth(s, 3e6));
    let open = ask("goalsOpen", json!([]));
    let row = open.as_array().unwrap().iter().find(|g| g["id"] == "firm").cloned().expect("offered");
    assert!(open.as_array().unwrap().iter().any(|g| g["id"] == "nw500" && g["years"] == 40.0), "the standing goals are still there");
    let picked = ask("newGoal", json!(["firm", look(|s| s.month.0), true]));
    assert_eq!((&picked["label"], &picked["detail"]), (&row["label"], &row["detail"]));
    let goal: Goal = serde_json::from_value(picked.clone()).unwrap();
    assert_eq!(serde_json::to_value(&goal).unwrap(), picked, "it comes back from a save as it went in");
    look(|s| s.goal = Some(goal));
    let open = ask("goalsOpen", json!([]));
    assert!(open.as_array().unwrap().iter().all(|g| g["id"] != "firm"), "not offered while it is yours");
    // a save from before keeps its goal, and writes nothing new
    let old = json!({ "id": "nw100", "setM": 0.0, "deadlineM": 300.0 });
    assert_eq!(serde_json::to_value(serde_json::from_value::<Goal>(old.clone()).unwrap()).unwrap(), old);
}
