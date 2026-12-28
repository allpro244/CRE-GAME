//! LONG GOALS THE TOWN NAMES (docs/many-players: IDLE-SAFE, a small town climbed with nothing to aim at): pass the firm just
//! above you, double what you are worth, own a whole block. Each is drawn from the town as it stands the day it is offered
//! and read off figures the game already keeps. Nothing here draws a random number or moves a dollar.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{demand, econ::month_label, maturities::Town, monthclose, sale};
use std::collections::BTreeMap;

type P = JsMap<ParcelRecord>;
/// A goal newly picked, its years from the one list of terms (actions/stories.rs GOALS).
pub fn blank(id: GoalId, m: f64) -> Goal {
    let years = crate::actions::stories::goal_def(id.as_str()).3;
    Goal { id, setM: JsNum(m), deadlineM: JsNum(m + years * 12.0), doneM: None, failedM: None, base: None, target: None, aim: None, label: None, detail: None, droppedM: None }
}
fn nw_now(s: &GameState) -> f64 { s.nwHistory.last().map_or(s.cash.0, |v| v.0) }

/// Yours, on its own or as part of a site you joined. A fund's building is its investors'.
fn yours(s: &GameState, bbl: &str) -> bool {
    let root = s.merged.as_ref().and_then(|m| m.get(bbl)).filter(|r| !r.is_empty()).map_or(bbl, |r| r.as_str());
    s.holdings.get(bbl).or_else(|| s.holdings.get(root)).is_some_and(|h| !sale::purse_is_fund(s, h))
}
fn block_lots<'a>(model: &'a demand::DemandModel, block: &str) -> &'a [String] { model.block_ix.get(block).map_or(&[], |&i| &model.blocks[i].bbls) }

/// The block you are furthest into: the largest share of its lots yours, then the fewest left. With one lot to go it
/// is a purchase, not a goal; one with a house, the city's own land or a city ground lease on it cannot be bought whole.
fn block_offer(s: &GameState, p: &P) -> Option<Goal> {
    let model = demand::demand_model(p);
    let mut seen: BTreeMap<&str, usize> = BTreeMap::new();
    for (bbl, _) in &s.holdings.0 {
        let Some(r) = p.get(bbl) else { continue };
        if seen.contains_key(r.block.as_str()) { continue; }
        let lots = block_lots(&model, &r.block);
        let shut = |b: &String| p.get(b).is_none_or(|r| r.class == AssetClass::House) || s.civicLand.as_ref().is_some_and(|c| c.get(b).is_some())
            || s.cityGroundLeases.as_ref().is_some_and(|c| c.get(b).is_some());
        let own = lots.iter().filter(|b| yours(s, b)).count();
        if own > 0 && lots.len() > own + 1 && !lots.iter().any(shut) { seen.insert(&r.block, own); }
    }
    let of = |b: &str| block_lots(&model, b).len();
    let (block, own) = seen.into_iter().reduce(|a, b| {
        let (x, y) = (a.1 * of(b.0), b.1 * of(a.0));
        if y > x || y == x && of(b.0) - b.1 < of(a.0) - a.1 { b } else { a }
    })?;
    let lots = block_lots(&model, block);
    // named by your largest building there
    let at = lots.iter().filter(|b| yours(s, b)).filter_map(|b| p.get(b)).reduce(|a, b| if b.bldgArea.0 > a.bldgArea.0 { b } else { a })?;
    Some(Goal { target: Some(block.to_string()), label: Some(format!("Own the block at {}", at.address)),
        detail: Some(format!("All {} lots on it, {own} yours in {}", lots.len(), month_label(s.month.0))), ..blank(GoalId::Block, s.month.0) })
}

/// The goals this town offers today.
pub fn offers(s: &GameState, p: &P) -> Vec<Goal> {
    if s.setup.as_ref().is_some_and(|g| g.sandbox) { return Vec::new(); }
    let (m, nw) = (s.month.0, nw_now(s));
    let (mut out, when) = (Vec::new(), month_label(m));
    let b = monthclose::street_board(s, &Town::new(s, p), nw);
    if let Some((name, eq, _)) = b.i.checked_sub(1).map(|i| &b.board[i]) {
        if let Some(r) = s.rivals.iter().find(|r| r.failedM.is_none() && r.name == *name) {
            out.push(Goal { target: Some(r.id.clone()), aim: Some(JsNum(round(*eq))), label: Some(format!("Pass {name}")),
                detail: Some(format!("Net worth above theirs, {} in {when}", demand::money(*eq))), ..blank(GoalId::Firm, m) });
        }
    }
    if nw > 0.0 {
        let aim = round(nw * 2.0);
        out.push(Goal { aim: Some(JsNum(aim)), label: Some("Double your net worth".into()),
            detail: Some(format!("{}, from {} in {when}", demand::money(aim), demand::money(nw))), ..blank(GoalId::Double, m) });
    }
    out.extend(block_offer(s, p));
    out
}

/// The lots of a block still to buy.
pub fn left(s: &GameState, g: &Goal, p: &P) -> Vec<String> {
    let (GoalId::Block, Some(t)) = (g.id, &g.target) else { return Vec::new() };
    block_lots(&demand::demand_model(p), t).iter().filter(|b| !yours(s, b)).cloned().collect()
}

/// How far along a goal of the town's is (summary.rs progress_of).
pub fn progress(s: &GameState, g: &Goal, p: Option<&P>) -> (f64, String) {
    let nw = nw_now(s);
    let aim = g.aim.map_or(0.0, |v| v.0);
    let Some(p) = p else { return (0.0, String::new()) };
    match g.id {
        GoalId::Block => {
            let of = g.target.as_ref().map_or(0, |t| block_lots(&demand::demand_model(p), t).len());
            let own = of - left(s, g, p).len();
            (if of > 0 { own as f64 / of as f64 } else { 0.0 }, format!("{own} of {of} lots"))
        }
        GoalId::Firm => {
            let firm = s.rivals.iter().find(|r| r.failedM.is_none() && Some(&r.id) == g.target.as_ref());
            // a firm that has closed is measured at what it was worth when you picked it
            let theirs = firm.map_or(aim, |r| Town::new(s, p).read(s, |lp, recs, _| super::mark::mark_rival(s, lp, recs, r).aum) - r.debt.0 + r.cash.0);
            // (short of it by a dollar is short of it)
            let share = if nw > theirs { 1.0 } else if theirs > 0.0 { min(1.0 - 1e-9, max(0.0, nw / theirs)) } else { 0.0 };
            (share, format!("{} against {}{}", demand::money(nw), demand::money(theirs), if firm.is_none() { " when picked, firm closed since" } else { "" }))
        }
        _ => (if aim > 0.0 { max(0.0, min(1.0, nw / aim)) } else { 0.0 }, format!("{} of {}", demand::money(nw), demand::money(aim))),
    }
}
