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
fn pace(s: &GameState, g: &Goal) -> Option<towngoals::Pace> { lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); towngoals::pace(s, g, p, &mut sn) }) }
fn share(s: &GameState, g: &Goal) -> f64 { lots::with_parcels(|p| towngoals::progress(s, g, Some(p)).0) }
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
        c.nwHistory.pop();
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

/// The bar starts empty, and the pace is said beside it.
#[cfg_attr(test, test)]
fn a_goal_is_measured_from_where_you_started_and_says_its_pace() {
    town();
    look(|s| {
        let mut c = s.clone();
        c.nwHistory.pop();
        worth(&mut c, 7e6);
        let g = offer(&c, GoalId::Double).unwrap();
        assert_eq!((c.nwHistory.len() as f64 - 1.0, share(&c, &g)), (g.setM.0, 0.0), "nothing done on the day it is picked");
        assert_eq!(pace(&c, &g).unwrap().text, "Needs 7.2% a year from here");
        // two years on, 4% a year made
        let later = |nw: f64, months: usize| { let mut d = c.clone(); for _ in 0..months { worth(&mut d, nw); } d.month = JsNum(g.setM.0 + months as f64); d };
        let d = later(7e6 * 1.04 * 1.04, 24);
        assert!((share(&d, &g) - 0.0816).abs() < 1e-6, "{}", share(&d, &g));
        let a = pace(&d, &g).unwrap();
        assert_eq!((a.text.as_str(), a.out), ("Behind: needs 8.0% a year from here, you made 4.0% a year", false));
        assert!(pace(&later(9e6, 24), &g).unwrap().text.starts_with("On pace: "));
        // worth less than on the day: nothing covered
        let low = later(6e6, 24);
        assert_eq!(share(&low, &g), 0.0);
        assert!(pace(&low, &g).unwrap().text.ends_with("you lost 7.4% a year"), "{}", pace(&low, &g).unwrap().text);
        // nobody in town ever did it
        let gone = pace(&later(1e6, 108), &g).unwrap();
        assert!(gone.out && gone.text.starts_with("Unlikely: needs 1300% a year from here. No firm ") && gone.text.contains(" here has grown more than ") && gone.text.ends_with(" a year over 1 yr"), "{}", gone.text);
    });
}

#[cfg_attr(test, test)]
fn a_goal_is_decided_in_its_own_month() {
    town();
    look(|s| {
        let mut c = s.clone();
        c.nwHistory.pop();
        worth(&mut c, 7e6);
        let g = offer(&c, GoalId::Double).unwrap();
        let judge = |s: &mut GameState| lots::with_parcels(|p| towngoals::judge(s, p));
        c.goal = Some(g.clone());
        judge(&mut c);
        assert_eq!(c.goal, Some(g.clone()), "open: nothing written");
        // met in the middle of a run, lost the month after
        let mut met = c.clone();
        met.month = JsNum(g.setM.0 + 30.0);
        worth(&mut met, 15e6);
        judge(&mut met);
        met.month = JsNum(g.setM.0 + 31.0);
        worth(&mut met, 8e6);
        judge(&mut met);
        let done = met.goal.unwrap();
        assert_eq!((done.doneM, done.failedM, done.result.as_deref()), (Some(JsNum(g.setM.0 + 30.0)), None, Some("$15.00M of $14.00M")));
        // due, and missed, in the same month
        c.month = JsNum(g.deadlineM.0 - 1.0);
        judge(&mut c);
        assert_eq!(c.goal, Some(g.clone()));
        c.month = g.deadlineM;
        judge(&mut c);
        assert_eq!(c.goal.unwrap().failedM, Some(g.deadlineM));
    });
}

#[cfg_attr(test, test)]
fn the_month_itself_decides_the_goal() {
    town();
    look(|s| { let mut g = lots::with_parcels(|p| towngoals::offers(s, p)).into_iter().find(|g| g.id == GoalId::Double).unwrap(); g.aim = Some(JsNum(1.0)); s.goal = Some(g); });
    let at = look(|s| s.month.0);
    assert_eq!(serde_json::from_str::<Value>(&engine_rs::month_run_held("{}", 0)).unwrap()["at"], Value::Null);
    assert_eq!(look(|s| s.goal.as_ref().unwrap().doneM), Some(JsNum(at + 1.0)));
}

/// Six lots at $5K each beside a $2M building is not a goal.
#[cfg_attr(test, test)]
fn a_block_worth_less_than_your_dearest_building_is_not_offered() {
    town();
    look(|s| s.cash = JsNum(3e8));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    for (b, px) in list { buy(&b, px); }
    look(|s| {
        let g = offer(s, GoalId::Block).expect("a block is begun");
        assert_eq!(share(s, &g), 0.0, "the lots you had count for nothing");
        let p = pace(s, &g).unwrap();
        assert!(p.text.contains(" more lots in 20 yr. Appraised at $") && p.text.ends_with(" net worth"), "{}", p.text);
        lots::with_parcels(|p| {
            let town = engine_rs::month::maturities::Town::new(s, p);
            let v = |b: &str| town.read(s, |lp, recs, _| recs(b).map_or(0.0, |r| engine_rs::month::mark::deed_value(s, lp, &r)));
            let rest: f64 = towngoals::left(s, &g, p).iter().map(|b| v(b)).sum();
            assert!(s.holdings.0.iter().all(|(b, _)| v(b) < rest), "the rest of it outweighs every building held");
        });
    });
}

/// Said only on the town's record: no verdict from your own bad years, or from fewer years than are left.
#[cfg_attr(test, test)]
fn out_of_reach_is_read_off_the_firms_of_the_town() {
    town();
    look(|s| {
        let mut c = s.clone();
        for r in c.rivals.iter_mut() { r.record = None; }
        let big = Goal { deadlineM: JsNum(c.month.0 + 60.0), ..towngoals::blank(GoalId::Nw500, 0.0) };
        for v in c.nwHistory.iter_mut() { v.0 = 480e6; }
        worth(&mut c, 420e6);
        assert!(!pace(&c, &big).unwrap().out, "your own decline alone says nothing");
        // one competitor that grew 5% a year for ten years: 3.5% a year is in reach, 30% is not, and twelve years are not judged
        let mut r = s.rivals.iter().find_map(|r| r.record.clone()).unwrap();
        let m = (c.month.0 / 12.0).floor() * 12.0;
        r.yr = (0..=10).flat_map(|k| [JsNum(m - 120.0 + 12.0 * k as f64), JsNum(1e6), JsNum(1.05f64.powi(k))]).collect();
        c.rivals[0].record = Some(r);
        assert!(!pace(&c, &big).unwrap().out);
        for v in c.nwHistory.iter_mut() { v.0 = 100e6; }
        let p = pace(&c, &big).unwrap();
        assert!(p.out && p.text.ends_with("No firm here has grown more than 5.0% a year over 5 yr"), "{}", p.text);
        assert!(!pace(&c, &Goal { deadlineM: JsNum(c.month.0 + 150.0), ..big.clone() }).unwrap().out);
        // a small shop that doubled every year is no measure where the others are your size or larger
        c.rivals[1].record = c.rivals[0].record.clone();
        let (big_firm, shop) = (&mut c.rivals[0].record.as_mut().unwrap().yr, 1);
        for x in big_firm.chunks_exact_mut(3) { x[1] = JsNum(200e6); }
        for (k, x) in c.rivals[shop].record.as_mut().unwrap().yr.chunks_exact_mut(3).enumerate() { x[2] = JsNum(2f64.powi(k as i32)); }
        let p = pace(&c, &big).unwrap();
        assert!(p.out && p.text.contains("No firm your size or larger here has grown more than 5.0% a year"), "{}", p.text);
        // for the largest firm in town it is all there is to go by
        for x in c.rivals[0].record.as_mut().unwrap().yr.chunks_exact_mut(3) { x[1] = JsNum(1e6); }
        assert!(!pace(&c, &big).unwrap().out);
    });
}

/// A GOAL STARTS FROM WHAT YOU ARE WORTH THE DAY YOU PICK IT, a deal made that month in it, and its line says the same figure
/// as the top bar: $2.52M stood beside a net worth of $2.50M.
#[cfg_attr(test, test)]
fn a_goal_reads_todays_net_worth() {
    town();
    look(|s| s.cash = JsNum(s.cash.0 + 7e6));
    let nw = ask("netWorth", json!([])).as_f64().unwrap().round();
    let closed = look(|s| s.nwHistory.last().unwrap().0);
    assert!(nw > closed + 6e6, "{nw} against {closed}");
    let g = ask("newGoal", json!(["double", 120, true]));
    assert_eq!((g["base"].as_f64(), g["aim"].as_f64()), (Some(nw), Some(nw * 2.0)));
    look(|s| s.goal = Some(serde_json::from_value(g).unwrap()));
    let p = ask("goalProgress", json!([]));
    assert_eq!(p["share"].as_f64(), Some(0.0), "{p}");
    assert!(p["text"].as_str().unwrap().starts_with(&engine_rs::month::demand::money(nw)), "{p}");
    assert_eq!(look(|s| s.nwHistory.last().unwrap().0), closed, "the reading moves nothing");
}

/// Between the firm above and the standard list: outgrow the median competitor over five years, and as much space as the next
/// larger firm. Both are drawn from the town's firms and from you.
#[cfg_attr(test, test)]
fn goals_for_a_firm_in_the_middle() {
    town();
    look(|s| {
        let mut c = s.clone();
        let g = offer(&c, GoalId::Beat).expect("ten years on record");
        assert_eq!((g.deadlineM.0 % 12.0, g.deadlineM.0 - (c.month.0 / 12.0).floor() * 12.0), (0.0, 60.0));
        // five Januaries on: every firm half as large again, and you more, then less
        let y0 = (c.month.0 / 12.0).floor();
        for r in c.rivals.iter_mut() { if let Some(h) = r.eqHist.as_mut() { if let Some(a) = h.iter().find(|x| x.0 .0 == y0).map(|x| x.1 .0) { h.push((JsNum(y0 + 5.0), JsNum(a * 1.5))); } } }
        let from = c.nwHistory[(y0 * 12.0) as usize].0;
        c.nwHistory.resize(((y0 + 5.0) * 12.0) as usize + 1, JsNum(from));
        c.month = g.deadlineM;
        assert!(from > 0.0);
        *c.nwHistory.last_mut().unwrap() = JsNum(from * 1.6);
        assert_eq!(verdict(&c, &g), Some("done"));
        assert_eq!(text(&c, &g).split(", since").next(), Some("You +60%, median competitor +50%"));
        *c.nwHistory.last_mut().unwrap() = JsNum(from * 1.4);
        assert_eq!(verdict(&c, &g), Some("failed"));
        c.month = JsNum(g.deadlineM.0 - 1.0);
        *c.nwHistory.last_mut().unwrap() = JsNum(from * 9.0);
        assert_eq!(verdict(&c, &g), None, "decided at the end of its years, not before");
    });
    look(|s| {
        let c = s.clone();
        let g = offer(&c, GoalId::Space).expect("a larger firm");
        assert!(g.aim.unwrap().0 > g.base.unwrap().0);
        assert_eq!((share(&c, &g), verdict(&c, &g)), (0.0, None));
        assert_eq!(verdict(&c, &Goal { aim: g.base, ..g.clone() }), Some("done"));
    });
}

/// A fund already running does not count towards a new fund, and the line says so: it said "no fund raised yet" beside Fund I.
#[cfg_attr(test, test)]
fn a_fund_from_before_the_goal_is_named() {
    town();
    look(|s| {
        let mut c = s.clone();
        let g = towngoals::blank(GoalId::Manager, c.month.0);
        let say = |c: &GameState| summary::progress_of(c, &g, None, None).unwrap().1;
        c.fund = None;
        assert_eq!(say(&c), "no fund raised yet");
        c.fund = Some(serde_json::from_value(json!({ "raisedM": 60, "size": 1e7, "called": 0, "distributed": 0, "cash": 0, "uncalled": 1e7, "gpCommit": 1e5, "investUntilM": 100, "endM": 180, "prefAccrued": 0, "feePct": 1.5 })).unwrap());
        assert_eq!(say(&c), "only a fund raised after you picked this counts");
    });
}
