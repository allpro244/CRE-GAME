//! LENDING, AS IT HAPPENED: the record the Lenders page draws (GameState.creditLog) and the news of it.
//!
//! The standards every loan of the player's is tested on (lenders.rs underwriting_standards) move each month and were
//! kept nowhere, and the news followed the credit window instead: 6 of 21 tight spells had no story, the rest came up
//! to seven months late, and nothing was ever said when lending eased (LENDING_REALISM_STUDY.md, row 9). The story is
//! now written the month the standards themselves cross into a band, and names what the numbers say did it.
//! It records; it never decides: nothing in the month reads any of this.
use crate::fmt::to_fixed;
use crate::jsnum::{fixed, max, min};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::lenders::{nat_win, underwriting_standards};
use super::market::nat_unemp_rise12;
use super::why::{why, why_nation, Ev};

/// The bands of the engine's own word for standards (actions/debtreads.rs standardsWord): tight from -0.15, very
/// tight from -0.5. A band is entered at its edge and left at the middle of the next one up, so a month's wobble is no story:
/// very tight is over above -0.325, the middle of tight, and tight above 0, the middle of ordinary, or after three months
/// in a row above -0.15.
const TIGHT: f64 = -0.15;
const VERY_TIGHT: f64 = -0.5;
const EASED: f64 = (TIGHT + VERY_TIGHT) / 2.0;
const ORDINARY: f64 = 0.0;
/// Under this share of its full appetite a lender counts as lending less (the mark the lender page has always warned
/// at), until it is back at 0.75, the appetite underwriting_standards takes as neither tight nor loose.
const LESS: f64 = 0.60;
const BACK: f64 = 0.75;
/// quote.rs window_open: a lender writes nothing under this, nor one that sells bonds with the national window here
const NONE: f64 = 0.12;
const BONDS_SHUT: f64 = 0.6;
/// A lender said to have stopped is said to be back at this appetite (lenders.rs shutNoted's own line).
const LENDS_AGAIN: f64 = 0.30;
/// ten years of months, both ends
const KEEP: usize = 121;

/// What holds a lender back: each factor of its appetite, with the number it was read off.
pub enum Brake {
    /// its capital over what it aims to hold
    Capital(f64),
    /// what its loans pay over its money, what it needs, and the part of that need that is the losses it expects, in points
    Margin(f64, f64, f64),
    /// the shares of its loans in default and at risk
    Late(f64, f64),
    /// its deposits' change in a year
    Savers(f64),
    /// the national window its bonds sell through
    Bonds(f64),
}
fn pct(x: f64) -> String { format!("{}%", to_fixed(x * 100.0, 0)) }
fn pct1(x: f64) -> String { format!("{}%", to_fixed(x * 100.0, 1)) }
impl Brake {
    fn said(&self, l: &Lender, month: f64) -> String {
        match *self {
            Brake::Capital(r) => {
                let lost = l.chargeOffsYr.0 + l.incPrevYr.as_ref().map_or(0.0, |p| p.chargeOffs.0);
                // this year's losses and last year's: its books close each January
                let from = max(0.0, ((month - 1.0) / 12.0).floor() * 12.0 - 12.0);
                if lost > 0.0 { format!("it has lost {} on bad loans since {} and holds {} of the capital it aims for", money(lost), super::econ::month_label(from), pct(r)) }
                else { format!("it holds only {} of the capital it aims for", pct(r)) }
            }
            Brake::Margin(keeps, needs, lost) => {
                // on a small book of bad loans the losses are most of the need, and the need itself says nothing
                if keeps >= 0.0 && lost > keeps && lost > needs / 2.0 { "it expects to lose more on its loans than they earn".into() }
                else if keeps < 0.0 { format!("its loans earn {} points less than its money costs", to_fixed(-keeps, 2)) }
                else { format!("its loans earn only {} points more than its money costs, short of the {} it needs", to_fixed(keeps, 2), to_fixed(needs, 2)) }
            }
            Brake::Late(dead, risk) => {
                if risk <= 0.0 { format!("{} of its loans are in default", pct1(dead)) }
                else if dead <= 0.0 { format!("{} of its loans are at risk", pct1(risk)) }
                else { format!("{} of its loans are in default and {} more are at risk", pct1(dead), pct1(risk)) }
            }
            // (a bank's deposits follow its own lending, lenders.rs core_need, so this is no word on who left)
            Brake::Savers(flow) => format!("its deposits are down {} in a year", pct(-flow)),
            Brake::Bonds(nat) => if nat < BONDS_SHUT { "investors have stopped buying its bonds".into() } else { "investors are buying fewer of its bonds than usual".into() },
        }
    }
}

fn blank(s: &GameState) -> CreditLog {
    CreditLog { m: s.month, st: Vec::new(), band: CreditBand::Normal, bandM: s.month, why: None, from: [JsNum(0.0), JsNum(0.0)],
        desks: JsMap::new(), q: Vec::new(), marks: JsMap::new(), refBbl: None }
}
fn desk<'a>(log: &'a mut CreditLog, name: &str) -> &'a mut CreditDesk {
    if log.desks.get(name).is_none() { log.desks.set(name, CreditDesk::default()); }
    log.desks.get_mut(name).unwrap()
}

/// lender_month, the month's appetite struck: why this lender lends less than all it could, from the factor that cuts
/// it most, and from any other that would by itself have it lending less.
pub fn held_back(s: &mut GameState, l: &Lender, parts: &[(f64, Brake)]) {
    let month = s.month.0;
    let mut cuts: Vec<&(f64, Brake)> = parts.iter().filter(|x| x.0 < 0.995).collect();
    super::firmops::js_sort_by(&mut cuts, |a, b| a.0 - b.0);
    let said: Vec<String> = cuts.iter().enumerate().filter(|(i, x)| *i == 0 || x.0 < LESS).map(|(_, x)| x.1.said(l, month)).collect();
    let why = if said.is_empty() { None } else { Some(said.join(", and ")) };
    if s.creditLog.is_none() { s.creditLog = Some(blank(s)); }
    desk(s.creditLog.as_mut().unwrap(), &l.name).why = why;
}

fn news(s: &mut GameState, kind: NewsItemKind, text: String, why: Option<f64>) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: why.map(JsNum), lease: None });
}
fn shut(l: &Lender, nat: f64) -> bool { l.failedM.is_some() || l.appetite.0 < NONE || (l.kind == LenderKind::Conduit && nat < BONDS_SHUT) }
/// credit_window's weight: a lender's capital, or for a closed one the capital its loans called for
fn held(l: &Lender) -> f64 { if l.failedM.is_some() { super::rivaldebt::target_capital(&l.name) * max(0.0, l.book.0) } else { max(0.0, l.capital.0) } }

/// tick_lenders' last act: each lender's standing, the band the standards are in, and the month's entry.
pub fn month(s: &mut GameState) {
    let fresh = s.creditLog.as_ref().is_none_or(|g| g.st.is_empty());
    if s.creditLog.is_none() { s.creditLog = Some(blank(s)); }
    let st = fixed(underwriting_standards(s), 3);
    desks_month(s, fresh);
    band_month(s, st, fresh);
    let month = s.month;
    let names: Vec<(String, f64)> = s.lenders.as_deref().unwrap_or(&[]).iter().map(|l| (l.name.clone(), if l.failedM.is_some() { 0.0 } else { l.appetite.0 })).collect();
    let g = s.creditLog.as_mut().unwrap();
    g.m = month;
    g.st.push(JsNum(st));
    if g.st.len() > KEEP { let k = g.st.len() - KEEP; g.st.drain(..k); }
    if month.0 % 3.0 == 0.0 { for (n, a) in names { let d = desk(g, &n); d.app.push(JsNum(fixed(a, 2))); if d.app.len() > 5 { d.app.remove(0); } } }
}

/// Who lends less, who stopped and who came back, and the news of a lender stopping or starting again. A closed lender
/// is told of by its closing (lenders.rs lender_month), not here.
fn desks_month(s: &mut GameState, fresh: bool) {
    let (month, nat) = (s.month, nat_win(s));
    for i in 0..s.lenders.as_ref().map_or(0, |v| v.len()) {
        let l = s.lenders.as_ref().unwrap()[i].clone();
        let app = l.appetite.0;
        let d = desk(s.creditLog.as_mut().unwrap(), &l.name);
        if let Some(f) = l.failedM { d.why = Some(format!("it was closed in {} and its loans are with a receiver", super::econ::month_label(f.0))); }
        let now = if shut(&l, nat) { Some(CreditDeskSt::Stopped) } else if app < LESS || (d.st.is_some() && app < BACK) { Some(CreditDeskSt::Less) } else { None };
        if now != d.st {
            if now.is_none() { d.backM = Some(month); } else { d.since = if fresh { None } else { Some(month) }; d.backM = None; }
            d.st = now;
        }
        let why = d.why.clone().unwrap_or_default();
        if l.failedM.is_some() { s.lenders.as_mut().unwrap()[i].shutNoted = None; continue; }
        let told = l.shutNoted == Some(true);
        if shut(&l, nat) && !told {
            s.lenders.as_mut().unwrap()[i].shutNoted = Some(true);
            if !fresh { news(s, NewsItemKind::Warn, format!("{} has stopped making new loans: {why}.", l.name), None); }
        } else if told && !shut(&l, nat) && app >= LENDS_AGAIN {
            s.lenders.as_mut().unwrap()[i].shutNoted = None;
            if !fresh { news(s, NewsItemKind::Event, format!("{} is making new loans again.", l.name), None); }
        }
    }
}

/// Each lender now: "lending", "less", "stopped" or "closed"; since when it is not lending as usual, and why; and when
/// it came back.
pub struct Standing { pub name: String, pub now: &'static str, pub since: Option<f64>, pub why: Option<String>, pub back: Option<f64> }
pub fn standing(s: &GameState) -> Vec<Standing> {
    let nat = nat_win(s);
    s.lenders.as_deref().unwrap_or(&[]).iter().map(|l| {
        let d = s.creditLog.as_ref().and_then(|g| g.desks.get(&l.name));
        let less = l.appetite.0 < LESS || d.is_some_and(|d| d.st.is_some() && l.appetite.0 < BACK);
        let now = if l.failedM.is_some() { "closed" } else if shut(l, nat) { "stopped" } else if less { "less" } else { "lending" };
        let usual = now == "lending";
        // a closed lender since it closed, not since it stopped lending
        let since = if l.failedM.is_some() { l.failedM } else { d.filter(|_| !usual).and_then(|d| d.since) };
        Standing { name: l.name.clone(), now, since: since.map(|v| v.0), why: d.filter(|_| !usual).and_then(|d| d.why.clone()), back: d.filter(|_| usual).and_then(|d| d.backM).map(|v| v.0) }
    }).collect()
}

/// The parts of the standards (lenders.rs underwriting_standards: 0.45 the credit window, 0.25 the lenders' balance
/// sheets, 0.30 the outlook): the lenders' own, and the national outlook's.
fn parts(s: &GameState, st: f64) -> [f64; 2] {
    let rise = nat_unemp_rise12(&s.econ);
    let outlook = 0.30 * max(-1.0, min(1.0, if rise > 0.0 { -rise / 0.01 } else { -rise / 0.02 }));
    [fixed(st - outlook, 3), fixed(outlook, 3)]
}

/// The lender whose pulling back took the most capital out of lending over the last year (with no year on record, the
/// one holding the most back now), and the next where it was a fifth or more of all that was pulled back: under that it
/// is not part of the story.
fn pulled_back(s: &GameState) -> Vec<Lender> {
    let g = s.creditLog.as_ref().unwrap();
    let year = |l: &Lender| g.desks.get(&l.name).and_then(|d| d.app.first()).map_or(1.0, |a| a.0);
    let mut v: Vec<(f64, &Lender)> = s.lenders.as_deref().unwrap_or(&[]).iter().map(|l| {
        let now = if l.failedM.is_some() { 0.0 } else { l.appetite.0 };
        (held(l) * (year(l) - now), l)
    }).filter(|x| x.0 > 0.0).collect();
    super::firmops::js_sort_by(&mut v, |a, b| b.0 - a.0);
    let all = v.iter().fold(0.0, |a, x| a + x.0);
    v.into_iter().take(2).enumerate().filter(|(i, x)| *i == 0 || x.0 >= all / 5.0).map(|(_, x)| x).map(|x| x.1.clone()).collect()
}

fn band_month(s: &mut GameState, st: f64, fresh: bool) {
    let was = s.creditLog.as_ref().unwrap().band;
    // three months in a row that the page calls normal (above TIGHT) end a tight spell too, or the next one has no story
    let calm = st > TIGHT && { let v = &s.creditLog.as_ref().unwrap().st; v.len() >= 2 && v[v.len() - 2..].iter().all(|x| x.0 > TIGHT) };
    let now = if st <= VERY_TIGHT { CreditBand::VeryTight } else {
        match was {
            CreditBand::Normal => if st <= TIGHT { CreditBand::Tight } else { CreditBand::Normal },
            CreditBand::Tight => if st > ORDINARY || calm { CreditBand::Normal } else { CreditBand::Tight },
            CreditBand::VeryTight => if st > ORDINARY || calm { CreditBand::Normal } else if st > EASED { CreditBand::Tight } else { CreditBand::VeryTight },
        }
    };
    if now == was { return; }
    let p = parts(s, st);
    let from = s.creditLog.as_ref().unwrap().from;
    let since = s.creditLog.as_ref().unwrap().bandM.0;
    let month = s.month;
    { let g = s.creditLog.as_mut().unwrap(); g.band = now; g.bandM = month; g.from = [JsNum(p[0]), JsNum(p[1])]; g.why = None; }
    // a record that opens in a tight market has no crossing to tell of
    if fresh { return; }
    let worse = matches!((was, now), (CreditBand::Normal, _) | (CreditBand::Tight, CreditBand::VeryTight));
    let rise = nat_unemp_rise12(&s.econ);
    let mut said: Vec<String> = Vec::new();
    let mut causes: Vec<Option<f64>> = Vec::new();
    let mut nation = false;
    if worse {
        // a cause is a part of the standards without which they would not have crossed; with none such alone, the larger
        let line = if now == CreditBand::VeryTight { VERY_TIGHT } else { TIGHT };
        let needed = |x: f64| x < 0.0 && st - x > line;
        let (mut lend, mut out) = (needed(p[0]), needed(p[1]));
        if !lend && !out { lend = p[0] <= p[1]; out = !lend; }
        if lend {
            for l in pulled_back(s) {
                let d = s.creditLog.as_ref().unwrap().desks.get(&l.name).cloned().unwrap_or_default();
                let does = match d.st { Some(CreditDeskSt::Stopped) => "is making no new loans", Some(CreditDeskSt::Less) => "is making smaller loans", None => "is less keen to lend than it was" };
                let why = d.why;
                said.push(match why { Some(w) => format!("{} {does}: {w}.", l.name), None => format!("{} {does}.", l.name) });
                causes.push(l.lossWhy.map(|v| v.0));
                causes.push(l.pitchWhy.map(|v| v.0));
            }
        }
        if out {
            nation = true;
            said.push(format!("Unemployment across the country is up {} points in a year, which makes lenders careful.", to_fixed(rise * 100.0, 1)));
        }
    } else {
        // what gained most since it began: the lenders who came back, or the outlook
        let (lend, out) = (p[0] - from[0].0, p[1] - from[1].0);
        if lend >= out {
            let g = s.creditLog.as_ref().unwrap();
            let mut back: Vec<&Lender> = s.lenders.as_deref().unwrap_or(&[]).iter()
                .filter(|l| g.desks.get(&l.name).is_some_and(|d| d.st.is_none() && d.backM.is_some_and(|m| m.0 >= since))).collect();
            super::firmops::js_sort_by(&mut back, |a, b| b.capital.0 - a.capital.0);
            let names: Vec<&str> = back.iter().take(2).map(|l| l.name.as_str()).collect();
            said.push(match names.len() {
                0 => "Lenders are keener to lend than when it began.".into(),
                1 => format!("{} is back to its usual lending.", names[0]),
                _ => format!("{} are back to their usual lending.", names.join(" and ")),
            });
        } else {
            nation = true;
            said.push(if rise <= 0.0 { "Unemployment across the country has stopped rising.".into() } else { "Unemployment across the country is rising more slowly.".to_string() });
        }
    }
    let head = match (now, worse) {
        (CreditBand::VeryTight, _) => "Loans are now very hard to get: lenders want much more income behind each one.",
        (CreditBand::Tight, true) => "Lending is getting tight: lenders want more income behind each loan.",
        (CreditBand::Tight, false) => "Loans are getting easier to get, but lending is still tight.",
        (CreditBand::Normal, _) => "Lending is back to normal: lenders want about the usual income behind a loan.",
    };
    if nation { let id = why_nation(s); causes.push(Some(id)); }
    let word = match now { CreditBand::Normal => "back to normal", CreditBand::Tight => "tight", CreditBand::VeryTight => "very tight" };
    let n = JsMap::of([("standards", st), ("lenders", p[0]), ("outlook", p[1])].iter().map(|(k, v)| (k.to_string(), JsNum(*v))).collect());
    let t = format!("Lending standards {word} at {} · the lenders' part {} · the national outlook's {}", to_fixed(st, 2), to_fixed(p[0], 2), to_fixed(p[1], 2));
    let id = why(s, Ev { k: "credit.band".into(), a: Some(WhyEventA::Bank), aid: None, name: None, bbl: None, n: Some(n), t, m: None }, &causes);
    let said = said.join(" ");
    let text = format!("{head} {said}");
    s.creditLog.as_mut().unwrap().why = Some(said);
    news(s, if worse { NewsItemKind::Warn } else { NewsItemKind::Event }, text, Some(id));
}
