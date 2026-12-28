//! LONG GOALS THE TOWN NAMES (docs/many-players: IDLE-SAFE, a small town climbed with nothing to aim at): pass the firm just
//! above you, double what you are worth, own a whole block. Each is drawn from the town as it stands the day it is offered
//! and read off figures the game already keeps. Nothing here draws a random number or moves a dollar.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{demand, maturities::Town, monthclose, sale};
use std::collections::BTreeMap;

type P = JsMap<ParcelRecord>;
/// Years allowed: terms of the goal, like those of stories.rs GOALS. Twice in ten years is 7.2% a year; five buildings left
/// alone in five small towns made 2% to 4% (FINDINGS_DETAIL.md, IDLE-SAFE).
const FIRM_YRS: f64 = 10.0;
const DOUBLE_YRS: f64 = 10.0;
const BLOCK_YRS: f64 = 20.0;
/// The lots a block offered as a goal may hold: two would be one purchase, and past a dozen the list no longer reads.
const BLOCK_LOTS: std::ops::RangeInclusive<usize> = 3..=12;

pub fn blank(id: GoalId, m: f64, years: f64) -> Goal {
    Goal { id, setM: JsNum(m), deadlineM: JsNum(m + years * 12.0), doneM: None, failedM: None, base: None, target: None, aim: None, label: None, detail: None, droppedM: None }
}
fn nw_now(s: &GameState) -> f64 { s.nwHistory.last().map_or(s.cash.0, |v| v.0) }

/// Yours, on its own or as part of a site you joined. A fund's building is its investors'.
fn yours(s: &GameState, bbl: &str) -> bool {
    let root = s.merged.as_ref().and_then(|m| m.get(bbl)).filter(|r| !r.is_empty()).map_or(bbl, |r| r.as_str());
    s.holdings.get(bbl).or_else(|| s.holdings.get(root)).is_some_and(|h| !sale::purse_is_fund(s, h))
}
fn block_lots<'a>(model: &'a demand::DemandModel, block: &str) -> &'a [String] { model.block_ix.get(block).map_or(&[], |&i| &model.blocks[i].bbls) }

/// The block you are furthest into: the largest share of its lots yours, then the fewest left. One with a house or the
/// city's own land on it cannot be bought whole.
fn block_offer(s: &GameState, p: &P) -> Option<Goal> {
    let model = demand::demand_model(p);
    let mut seen: BTreeMap<&str, usize> = BTreeMap::new();
    for (bbl, _) in &s.holdings.0 {
        let Some(r) = p.get(bbl) else { continue };
        if seen.contains_key(r.block.as_str()) { continue; }
        let lots = block_lots(&model, &r.block);
        let shut = |b: &String| p.get(b).is_none_or(|r| r.class == AssetClass::House) || s.civicLand.as_ref().is_some_and(|c| c.get(b).is_some());
        let own = lots.iter().filter(|b| yours(s, b)).count();
        if BLOCK_LOTS.contains(&lots.len()) && own > 0 && own < lots.len() && !lots.iter().any(shut) { seen.insert(&r.block, own); }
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
        detail: Some(format!("All {} lots on it, {own} yours today", lots.len())), ..blank(GoalId::Block, s.month.0, BLOCK_YRS) })
}

/// The goals this town offers today.
pub fn offers(s: &GameState, p: &P) -> Vec<Goal> {
    if s.setup.as_ref().is_some_and(|g| g.sandbox) { return Vec::new(); }
    let (m, nw) = (s.month.0, nw_now(s));
    let mut out = Vec::new();
    let b = monthclose::street_board(s, &Town::new(s, p), nw);
    if let Some((name, eq, _)) = b.i.checked_sub(1).map(|i| &b.board[i]) {
        if let Some(r) = s.rivals.iter().find(|r| r.failedM.is_none() && r.name == *name) {
            out.push(Goal { target: Some(r.id.clone()), aim: Some(JsNum(round(*eq))), label: Some(format!("Pass {name}")),
                detail: Some(format!("Net worth above theirs, {} today", demand::money(*eq))), ..blank(GoalId::Firm, m, FIRM_YRS) });
        }
    }
    if nw > 0.0 {
        let aim = round(nw * 2.0);
        out.push(Goal { aim: Some(JsNum(aim)), label: Some("Double your net worth".into()),
            detail: Some(format!("{}, from {} today", demand::money(aim), demand::money(nw))), ..blank(GoalId::Double, m, DOUBLE_YRS) });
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
