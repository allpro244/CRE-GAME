//! LONG GOALS THE TOWN NAMES (docs/many-players: IDLE-SAFE, a small town climbed with nothing to aim at): pass the firm just
//! above you, double what you are worth, own a whole block. Each is drawn from the town as it stands the day it is offered
//! and read off figures the game already keeps. Nothing here draws a random number or moves a dollar.
use crate::fmath::pow;
use crate::fmt::{to_fixed, to_locale_string};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{demand, econ::month_label, lots, mark, maturities::Town, monthclose, sale, summary};
use std::collections::BTreeMap;

type P = JsMap<ParcelRecord>;
/// A goal newly picked, its years from the one list of terms (actions/stories.rs GOALS).
pub fn blank(id: GoalId, m: f64) -> Goal {
    let years = crate::actions::stories::goal_def(id.as_str()).3;
    Goal { id, setM: JsNum(m), deadlineM: JsNum(m + years * 12.0), doneM: None, failedM: None, base: None, target: None, aim: None, label: None, detail: None, droppedM: None, result: None }
}
/// `f` on the state with today's net worth in the place of the month's close: a deal made since moves it, and the goal's line
/// said $2.52M beside a net worth of $2.50M. Every read of a goal asks through here; the month itself judges on its close.
pub fn today<R>(s: &mut GameState, p: &P, f: impl FnOnce(&mut GameState) -> R) -> R {
    let Some(closed) = s.nwHistory.last().copied() else { return f(s) };
    let nw = round(monthclose::portfolio_mark(s, p).0);
    *s.nwHistory.last_mut().unwrap() = JsNum(nw);
    let out = f(s);
    *s.nwHistory.last_mut().unwrap() = closed;
    out
}
fn nw_now(s: &GameState) -> f64 { s.nwHistory.last().map_or(s.cash.0, |v| v.0) }

/// Yours, on its own or as part of a site you joined. A fund's building is its investors'.
fn yours(s: &GameState, bbl: &str) -> bool {
    let root = s.merged.as_ref().and_then(|m| m.get(bbl)).filter(|r| !r.is_empty()).map_or(bbl, |r| r.as_str());
    s.holdings.get(bbl).or_else(|| s.holdings.get(root)).is_some_and(|h| !sale::purse_is_fund(s, h))
}
fn block_lots<'a>(model: &'a demand::DemandModel, block: &str) -> &'a [String] { model.block_ix.get(block).map_or(&[], |&i| &model.blocks[i].bbls) }

/// A lot nobody can sell you: a house, the city's own land, a city ground lease.
fn shut(s: &GameState, p: &P, b: &str) -> bool {
    p.get(b).is_none_or(|r| r.class == AssetClass::House) || s.civicLand.as_ref().is_some_and(|c| c.get(b).is_some())
        || s.cityGroundLeases.as_ref().is_some_and(|c| c.get(b).is_some())
}
/// What these lots are appraised at today, whoever owns them.
fn worth(s: &GameState, p: &P, lots: &[&String]) -> f64 {
    let town = Town::new(s, p);
    town.read(s, |lp, recs, _| lots.iter().filter_map(|b| recs(b)).map(|r| mark::deed_value(s, lp, &r)).sum())
}
fn of_nw(v: f64, nw: f64) -> String { if nw > 0.0 { if v < nw { format!("{}, {}% of net worth", demand::money(v), to_fixed(v / nw * 100.0, 0)) } else { format!("{}, {}x net worth", demand::money(v), to_fixed(v / nw, 1)) } } else { demand::money(v) } }

/// The block you are furthest into: the largest share of its lots yours, then the fewest left. With one lot to go it
/// is a purchase, not a goal, and so is one whose other lots together are worth no more than the dearest building you
/// already own: you have done a larger deal than that. One with a lot nobody can sell you is never offered.
fn block_offer(s: &GameState, p: &P) -> Option<Goal> {
    let model = demand::demand_model(p);
    let mut seen: BTreeMap<&str, usize> = BTreeMap::new();
    for (bbl, _) in &s.holdings.0 {
        let Some(r) = p.get(bbl) else { continue };
        if seen.contains_key(r.block.as_str()) { continue; }
        let lots = block_lots(&model, &r.block);
        let own = lots.iter().filter(|b| yours(s, b)).count();
        if own > 0 && lots.len() > own + 1 && !lots.iter().any(|b| shut(s, p, b)) { seen.insert(&r.block, own); }
    }
    if seen.is_empty() { return None; }
    let dearest = s.holdings.0.iter().filter(|(b, _)| yours(s, b)).map(|(b, _)| worth(s, p, &[b])).fold(0.0, max);
    let of = |b: &str| block_lots(&model, b).len();
    let rest = |b: &str| worth(s, p, &block_lots(&model, b).iter().filter(|b| !yours(s, b)).collect::<Vec<_>>());
    let (block, own, cost) = seen.into_iter().map(|(b, own)| (b, own, rest(b))).filter(|x| x.2 > dearest).reduce(|a, b| {
        let (x, y) = (a.1 * of(b.0), b.1 * of(a.0));
        if y > x || y == x && of(b.0) - b.1 < of(a.0) - a.1 { b } else { a }
    })?;
    let lots = block_lots(&model, block);
    // named by your largest building there
    let at = lots.iter().filter(|b| yours(s, b)).filter_map(|b| p.get(b)).reduce(|a, b| if b.bldgArea.0 > a.bldgArea.0 { b } else { a })?;
    Some(Goal { target: Some(block.to_string()), base: Some(JsNum(own as f64)), label: Some(format!("Own the block at {}", at.address)),
        detail: Some(format!("All {} lots on it, {own} yours in {}. The rest appraised at {}", lots.len(), month_label(s.month.0), of_nw(cost, nw_now(s)))),
        ..blank(GoalId::Block, s.month.0) })
}

/// The space you own, your part of each building, and what each firm does.
fn owned_sf(s: &GameState, p: &P) -> f64 {
    let mut snap = lots::TownSnap::new(s, p);
    s.holdings.0.iter().filter(|(_, h)| !sale::purse_is_fund(s, h)).filter_map(|(b, h)| Some(lots::resolve_rec(p, s, &mut snap, b)?.bldgArea.0 * (1.0 - sale::partner_share(s, h)))).fold(0.0, |a, x| a + x)
}
/// The least space a firm larger than you by it owns: the goal between your size and the standard list's 500,000 sf.
fn space_offer(s: &GameState, p: &P) -> Option<Goal> {
    let own = round(owned_sf(s, p));
    let mut snap = lots::TownSnap::new(s, p);
    let (aim, name) = s.rivals.iter().filter(|r| r.failedM.is_none())
        .map(|r| (round(r.bbls.iter().filter_map(|b| lots::resolve_rec(p, s, &mut snap, b)).map(|x| x.bldgArea.0).sum::<f64>()), &r.name))
        .filter(|x| x.0 > own).reduce(|a, b| if b.0 < a.0 { b } else { a })?;
    Some(Goal { aim: Some(JsNum(aim)), base: Some(JsNum(own)), label: Some(format!("Own {} sf", to_locale_string(aim))),
        detail: Some(format!("As much as {name} in {}. You own {} sf", month_label(s.month.0), to_locale_string(own))), ..blank(GoalId::Space, s.month.0) })
}
/// Your growth and the median competitor's from the January the goal counts from to the last one closed, and that January's
/// year: each firm against itself, on the net worth each January keeps (the review's "Median competitor").
fn growths(s: &GameState, from: f64) -> Option<(f64, f64, f64)> {
    let y = (s.month.0 / 12.0).floor();
    let at = |r: &Rival, y: f64| r.eqHist.iter().flatten().find(|x| x.0 .0 == y).map(|x| x.1 .0);
    let mut all: Vec<f64> = s.rivals.iter().filter_map(|r| Some((at(r, from).filter(|a| *a > 0.0)?, at(r, y)?))).map(|(a, z)| z / a - 1.0).collect();
    if all.is_empty() { return None; }
    all.sort_by(f64::total_cmp);
    let nw = |y: f64| s.nwHistory.get((y * 12.0) as usize).map(|v| v.0);
    Some((nw(y)? / nw(from).filter(|a| *a > 0.0)? - 1.0, all[(all.len() - 1) / 2], y))
}
fn beat_from(g: &Goal) -> f64 { (g.setM.0 / 12.0).floor() }
/// Whether you have outgrown the median competitor so far.
pub fn ahead(s: &GameState, g: &Goal) -> bool { growths(s, beat_from(g)).is_some_and(|(you, med, _)| you > med) }
/// To grow faster than the median competitor from one January to the same month five years on: open to a firm of any size.
fn beat_offer(s: &GameState) -> Option<Goal> {
    let y = (s.month.0 / 12.0).floor();
    growths(s, y)?;
    let g = blank(GoalId::Beat, s.month.0);
    let years = (g.deadlineM.0 - g.setM.0) / 12.0;
    Some(Goal { deadlineM: JsNum((y + years) * 12.0), detail: Some(format!("Net worth, {} to {}", month_label(y * 12.0), month_label((y + years) * 12.0))), ..g })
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
                detail: Some(format!("Net worth above theirs, {} in {when}", demand::money(*eq))), base: Some(JsNum(nw)), ..blank(GoalId::Firm, m) });
        }
    }
    if nw > 0.0 {
        let aim = round(nw * 2.0);
        out.push(Goal { aim: Some(JsNum(aim)), label: Some("Double your net worth".into()),
            detail: Some(format!("{}, from {} in {when}", demand::money(aim), demand::money(nw))), base: Some(JsNum(nw)), ..blank(GoalId::Double, m) });
    }
    out.extend(beat_offer(s));
    out.extend(space_offer(s, p));
    out.extend(block_offer(s, p));
    out
}

/// The lots of a block still to buy.
pub fn left(s: &GameState, g: &Goal, p: &P) -> Vec<String> {
    let (GoalId::Block, Some(t)) = (g.id, &g.target) else { return Vec::new() };
    block_lots(&demand::demand_model(p), t).iter().filter(|b| !yours(s, b)).cloned().collect()
}

/// Your net worth when you picked it (a goal picked before this was kept: as that month closed).
/// `base` was the buildings delivered on a $100M goal from before; one with its `aim` has your net worth there.
pub fn began(s: &GameState, g: &Goal) -> f64 { g.base.filter(|_| g.aim.is_some()).map(|v| v.0).unwrap_or_else(|| s.nwHistory.get(g.setM.0 as usize).map_or(0.0, |v| v.0)) }
/// The way covered from where you stood when you picked it, 0 to 1. Short of the target is never 1.
pub fn way(from: f64, now: f64, to: f64) -> f64 {
    if now >= to { 1.0 } else if to > from { max(0.0, min(1.0 - 1e-9, (now - from) / (to - from))) } else { 0.0 }
}
/// What the firm to pass is worth today. One that has closed is measured at what it was worth when you picked it.
fn theirs(s: &GameState, g: &Goal, p: &P) -> (f64, bool) {
    match s.rivals.iter().find(|r| r.failedM.is_none() && Some(&r.id) == g.target.as_ref()) {
        Some(r) => (Town::new(s, p).read(s, |lp, recs, _| mark::mark_rival(s, lp, recs, r).aum) - r.debt.0 + r.cash.0, true),
        None => (g.aim.map_or(0.0, |v| v.0), false),
    }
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
            (if of > 0 { way(g.base.map_or(0.0, |v| v.0), own as f64, of as f64) } else { 0.0 }, format!("{own} of {of} lots"))
        }
        GoalId::Firm => {
            let (eq, open) = theirs(s, g, p);
            // the gap there was, and how much of it is closed (a dollar short of them is short)
            let share = if nw > eq { 1.0 } else { min(1.0 - 1e-9, way(began(s, g) - aim, nw - eq, 0.0)) };
            (share, format!("{} against {}{}", demand::money(nw), demand::money(eq), if open { "" } else { " when picked, firm closed since" }))
        }
        GoalId::Space => { let own = round(owned_sf(s, p)); (way(g.base.map_or(0.0, |v| v.0), own, aim), format!("{} of {} sf", to_locale_string(own), to_locale_string(aim))) }
        // (the bar is the years gone: who is ahead is decided at the end of them)
        GoalId::Beat => match growths(s, beat_from(g)) {
            Some((you, med, y)) => (min(1.0 - 1e-9, (y - beat_from(g)) * 12.0 / (g.deadlineM.0 - beat_from(g) * 12.0)), format!("You {}, median competitor {}, since {}", signed(you), signed(med), month_label(beat_from(g) * 12.0))),
            None => (0.0, "No competitor on record that long".into()),
        },
        _ => (if aim > 0.0 { way(began(s, g), nw, aim) } else { 0.0 }, format!("{} of {}", demand::money(nw), demand::money(aim))),
    }
}

/// Whether a goal can still be met at the pace so far, in words. `out`: it cannot be done, or nobody here has done as much: another is offered.
pub struct Pace { pub text: String, pub out: bool }

fn pct(x: f64) -> String { format!("{}%", to_fixed(x.abs() * 100.0, if x.abs() < 0.0995 { 1 } else { 0 })) }
fn signed(x: f64) -> String { format!("{}{}", if x < 0.0 { "\u{2212}" } else { "+" }, pct(x)) }
fn span(m: f64) -> String { if m < 24.0 { format!("{} mo", to_fixed(m, 0)) } else { format!("{} yr", to_fixed((m / 12.0).floor(), 0)) } }
/// A year's growth, of `from` to `to` in `m` months.
fn yearly(from: f64, to: f64, m: f64) -> f64 { pow(to / from, 12.0 / m) - 1.0 }

/// The fastest a competitor has grown, a year, over `k` years, or gained on `on` over the same ones, and whether that is of
/// firms worth `nw` or more only: a shop worth $0.4M that doubled says nothing of one worth $10M. Where those are fewer than
/// half of the firms on record, as they are for one of the town's largest, it is every firm. Read off each January on a
/// record's index, which leaves out what investors paid in and took out (the last ten years are kept), and off your own net
/// worth. None until a competitor's record is that long.
fn fastest(s: &GameState, nw: f64, k: f64, on: Option<&Rival>) -> Option<(f64, bool)> {
    type Row = (f64, f64, f64);   // the month, what it was worth, the index
    let rows = |r: &Rival| r.record.as_ref().map_or_else(Vec::new, |r| r.yr.chunks_exact(3).map(|x| (x[0].0, x[1].0, x[2].0)).collect::<Vec<Row>>());
    let times = |h: &[Row], from: f64| {
        let at = |m: f64| h.iter().find(|x| x.0 == m).map(|x| x.2).filter(|v| *v > 0.0);
        Some(at(from + 12.0 * k)? / at(from)?)
    };
    let theirs = on.map(rows);
    let best = |h: &[Row], least: f64| h.iter().filter(|x| x.1 >= least).filter_map(|x| {
        let less = match &theirs { Some(t) => times(t, x.0)?, None => 1.0 };
        Some(times(h, x.0)? / less)
    }).reduce(max);
    let firms: Vec<Vec<Row>> = s.rivals.iter().filter(|r| on.is_none_or(|o| o.id != r.id)).map(rows).filter(|h| best(h, f64::NEG_INFINITY).is_some()).collect();
    let large: Vec<f64> = firms.iter().filter_map(|h| best(h, nw)).collect();
    let sized = 2 * large.len() >= firms.len();
    let others = if sized { large.into_iter().reduce(max) } else { firms.iter().filter_map(|h| best(h, f64::NEG_INFINITY)).reduce(max) }?;
    let own: Vec<Row> = s.nwHistory.iter().enumerate().step_by(12).map(|(m, v)| (m as f64, v.0, v.0)).collect();
    Some((pow(best(&own, f64::NEG_INFINITY).map_or(others, |o| max(o, others)), 1.0 / k) - 1.0, sized))
}

/// Net worth against `to`. `firm`: whose worth that is, and what it was when you picked it, where it moves too.
fn money_pace(s: &GameState, g: &Goal, to: f64, firm: Option<(&Rival, Option<f64>)>) -> Option<Pace> {
    let (nw, left, gone, from) = (nw_now(s), g.deadlineM.0 - s.month.0, s.month.0 - g.setM.0, began(s, g));
    if nw >= to || left <= 0.0 { return None; }
    if nw <= 0.0 { return Some(Pace { text: "Unlikely: net worth is below zero".into(), out: true }); }
    let year = left >= 12.0;
    let need = if year { yearly(nw, to, left) } else { to / nw - 1.0 };
    let by = if year { "a year".to_string() } else { format!("in {}", span(left)) };
    let ask = match firm { Some((r, _)) => format!("needs to gain {} {by} on {}", pct(need), r.name), None => format!("needs {} {by} from here", pct(need)) };
    // (the whole years left: shorter spells have the faster years in them, so this is never too strict)
    let years = max(1.0, (left / 12.0).floor());
    if let Some((best, sized)) = fastest(s, nw, years, firm.map(|f| f.0)).filter(|b| b.0 > 0.0 && need > b.0) {
        let who = if sized { "No firm your size or larger here" } else { "No firm here" };
        let rec = match firm { Some((r, _)) => format!("gained more than {} a year on {}", pct(best), r.name), None => format!("grown more than {} a year", pct(best)) };
        return Some(Pace { text: format!("Unlikely: {ask}. {who} has {rec} over {} yr", to_fixed(years, 0)), out: true });
    }
    // what you made so far, or gained on them
    let was = match firm { Some((_, then)) => then.filter(|t| *t > 0.0), None => Some(1.0) }.filter(|_| from > 0.0 && gone > 0.0);
    let Some(was) = was else { return Some(Pace { text: sentence(&ask), out: false }) };
    let (a, b) = if firm.is_some() { (from / was, nw / to) } else { (from, nw) };
    let made = if gone >= 12.0 { yearly(a, b, gone) } else { b / a - 1.0 };
    let word = match (made < 0.0, firm.is_some()) { (true, _) => "lost", (_, true) => "gained", _ => "made" };
    let so_far = if gone >= 12.0 { format!("you {word} {} a year", pct(made)) } else { format!("you {word} {} in {}", pct(made), span(gone)) };
    // under a year of it is no pace yet
    Some(Pace { text: if gone < 12.0 || !year { sentence(&format!("{ask}, {so_far}")) } else { format!("{}: {ask}, {so_far}", if made >= need { "On pace" } else { "Behind" }) }, out: false })
}
fn sentence(t: &str) -> String { let mut c = t.chars(); c.next().map_or_else(String::new, |f| f.to_uppercase().chain(c).collect()) }

/// So many of something still to get, against how many you got since you picked the goal (none where that is not on record).
fn count_pace(s: &GameState, g: &Goal, need: f64, got: Option<f64>, unit: &str, did: &str) -> Option<Pace> {
    let (left, gone) = (g.deadlineM.0 - s.month.0, s.month.0 - g.setM.0);
    if need <= 0.0 || left <= 0.0 { return None; }
    let ask = format!("needs {} more{unit} in {}", to_locale_string(round(need)), span(left));
    let Some(got) = got.filter(|_| gone > 0.0) else { return Some(Pace { text: sentence(&ask), out: false }) };
    let so_far = if got < 0.0 { format!("you lost {} in {}", to_locale_string(round(-got)), span(gone)) } else { format!("you {did} {} in {}", to_locale_string(round(got)), span(gone)) };
    Some(Pace { text: if gone < 12.0 { sentence(&format!("{ask}, {so_far}")) } else { format!("{}: {ask}, {so_far}", if got / gone >= need / left { "On pace" } else { "Behind" }) }, out: false })
}

/// The pace a goal needs from here beside the one so far. None where there is nothing to pace: met, over, or a fund's.
pub fn pace(s: &GameState, g: &Goal, p: &P, snap: &mut lots::TownSnap) -> Option<Pace> {
    if g.doneM.is_some() || g.failedM.is_some() { return None; }
    let base = g.base.map_or(0.0, |v| v.0);
    match g.id {
        GoalId::Double => money_pace(s, g, g.aim?.0, None),
        GoalId::Nw100 | GoalId::Nw500 => money_pace(s, g, summary::asks(g.id), None),
        GoalId::Firm => {
            let (eq, _) = theirs(s, g, p);
            let firm = s.rivals.iter().find(|r| r.failedM.is_none() && Some(&r.id) == g.target.as_ref());
            money_pace(s, g, eq, firm.map(|r| (r, g.aim.map(|v| v.0))))
        }
        GoalId::Street => {
            let b = monthclose::street_board(s, &Town::new(s, p), nw_now(s));
            let (name, eq, you) = &b.board[0];
            if *you { return Some(Pace { text: "Largest today, counted as each year closes".into(), out: false }); }
            money_pace(s, g, *eq, s.rivals.iter().find(|r| r.failedM.is_none() && r.name == *name).map(|r| (r, None)))
        }
        GoalId::Builder | GoalId::Developer => {
            let n = s.delivered.map_or(0.0, |v| v.0) - base;
            count_pace(s, g, summary::asks(g.id) - n, Some(n), "", "delivered")
        }
        GoalId::Landlord => { let sf = summary::let_sf(s, Some(p), Some(snap)); count_pace(s, g, summary::asks(g.id) - sf, g.base.map(|b| sf - b.0), " sf", "added") }
        GoalId::Block => {
            let todo = left(s, g, p);
            let refs: Vec<&String> = todo.iter().collect();
            if let Some(b) = todo.iter().find(|b| shut(s, p, b)) {
                return Some(Pace { text: format!("Out of reach: {} cannot be bought", p.get(b).map_or(b.as_str(), |r| r.address.as_str())), out: true });
            }
            let own = block_lots(&demand::demand_model(p), g.target.as_ref()?).len() - todo.len();
            let mut a = count_pace(s, g, todo.len() as f64, g.base.map(|b| own as f64 - b.0), if todo.len() == 1 { " lot" } else { " lots" }, "bought")?;
            a.text = format!("{}. Appraised at {}", a.text, of_nw(worth(s, p, &refs), nw_now(s)));
            Some(a)
        }
        GoalId::Space => { let own = round(owned_sf(s, p)); count_pace(s, g, g.aim?.0 - own, g.base.map(|b| own - b.0), " sf", "added") }
        GoalId::Beat | GoalId::Manager => None,
    }
}

/// THE GOAL IS DECIDED AS A MONTH CLOSES, whether or not the clock stops there: met in the month it was met, though it be
/// lost again the month after, and missed in the month it was due.
pub fn judge(s: &mut GameState, p: &P) {
    let Some(g) = s.goal.clone() else { return };
    let mut snap = lots::TownSnap::new(s, p);
    let Some(v) = summary::verdict_of(s, &g, Some(p), Some(&mut snap)) else { return };
    let stood = summary::progress_of(s, &g, Some(p), Some(&mut snap)).map(|x| x.1);
    let month = s.month.0;
    let g = s.goal.as_mut().unwrap();
    // (a save from before this may be past its month already)
    if v == "done" { g.doneM = Some(JsNum(month)); } else { g.failedM = Some(JsNum(min(month, g.deadlineM.0))); }
    g.result = stood;
}
