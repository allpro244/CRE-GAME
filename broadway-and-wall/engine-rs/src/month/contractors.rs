//! contractors.ts: the town's general contractors — the month's tenders, the
//! index markup a job is let at, their books, failures and entrants.
//!
//! `mleg` (types.ts) writes nothing to the state (it records legs only while
//! the money audit runs): it has no counterpart here yet.
use crate::fmath::{cos, log, tanh};
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{imul, max, min, round};
use crate::state::types::{Contractor, ContractorBook, ContractorBookLast, ContractorBookLastBidsItem, ContractorBookSignedItem, DevSetback, DevSetbackKind, GameState, NewsItem, NewsItemKind, WhyEventA};
use crate::state::{JsMap, JsNum};
use super::market::unshift_news;
use super::tables::{self as tb, get};
use super::why::{why, why_nation, why_once, Ev};

/// contractors.ts `hashNormal`: a deterministic standard normal from a key (its own hash, not value.ts's).
fn hash_normal(key: &str) -> f64 {
    let (mut h1, mut h2): (i32, i32) = (2166136261u32 as i32, 0x9e3779b9u32 as i32);
    for c in key.encode_utf16() { h1 = imul(h1 ^ c as i32, 16777619); h2 = imul(h2 ^ c as i32, 0x85ebca6bu32 as i32); }
    let u1 = ((h1 as u32) as f64 + 0.5) / 4294967296.0;
    let u2 = ((h2 as u32) as f64 + 0.5) / 4294967296.0;
    (-2.0 * log(u1)).sqrt() * cos(2.0 * std::f64::consts::PI * u2)
}
fn hash01(key: &str) -> f64 { 0.5 + 0.5 * tanh(hash_normal(key)) }
pub(super) fn hard_share() -> f64 { 1.0 / (1.0 + tb::SOFT_COST) }

/// siteSeason (value.ts): which control period of SITE_COST_TERM_M months, staggered by lot, `month` falls in.
pub fn site_season(bbl: &str, month: f64) -> f64 {
    let mut h: i32 = 2166136261u32 as i32;
    for c in bbl.encode_utf16() { h ^= c as i32; h = imul(h, 16777619); }
    let phase = ((h as u32) as f64) % tb::SITE_COST_TERM_M;
    ((month + phase) / tb::SITE_COST_TERM_M).floor()
}

/// A job on the town's books: a player's development or a city job, by its place.
#[derive(Clone, Copy, PartialEq)]
enum J { Dev(usize), City(usize) }
#[derive(Clone, Copy, PartialEq)]
enum Who { Player, Firm, Street }
impl Who { fn as_str(&self) -> &'static str { match self { Who::Player => "player", Who::Firm => "firm", Who::Street => "street" } } }

fn bbl(s: &GameState, j: J) -> String { match j { J::Dev(i) => s.developments.0[i].1.bbl.clone(), J::City(i) => s.cityJobs.as_ref().unwrap()[i].bbl.clone() } }
fn sf(s: &GameState, j: J) -> f64 { match j { J::Dev(i) => s.developments.0[i].1.sf.0, J::City(i) => s.cityJobs.as_ref().unwrap()[i].sf.0 } }
fn gc(s: &GameState, j: J) -> Option<f64> { match j { J::Dev(i) => s.developments.0[i].1.gc.map(|v| v.0), J::City(i) => s.cityJobs.as_ref().unwrap()[i].gc.map(|v| v.0) } }
fn gc_bid(s: &GameState, j: J) -> Option<f64> { match j { J::Dev(i) => s.developments.0[i].1.gcBid.map(|v| v.0), J::City(i) => s.cityJobs.as_ref().unwrap()[i].gcBid.map(|v| v.0) } }
fn months_of(s: &GameState, j: J) -> (f64, f64) {
    match j { J::Dev(i) => { let d = &s.developments.0[i].1; (d.startM.0, d.deliverM.0) } J::City(i) => { let c = &s.cityJobs.as_ref().unwrap()[i]; (c.startM.0, c.deliverM.0) } }
}
fn set_gc(s: &mut GameState, j: J, id: f64, bid: f64) {
    match j {
        J::Dev(i) => { let d = &mut s.developments.0[i].1; d.gc = Some(JsNum(id)); d.gcBid = Some(JsNum(bid)); }
        J::City(i) => { let c = &mut s.cityJobs.as_mut().unwrap()[i]; c.gc = Some(JsNum(id)); c.gcBid = Some(JsNum(bid)); }
    }
}
/// `max(0, j.sf ?? 0) / GC_JOB_SF`
pub(super) fn load_of(sf: f64) -> f64 { max(0.0, sf) / tb::GC_JOB_SF }

/// liveJobs (contractors.ts): every player's job, then every city job not orphaned and begun.
fn live_jobs(s: &GameState) -> Vec<(J, Who)> {
    let mut out: Vec<(J, Who)> = (0..s.developments.len()).map(|i| (J::Dev(i), Who::Player)).collect();
    for (i, j) in s.cityJobs.iter().flatten().enumerate() {
        if j.orphaned != Some(true) && j.startM.0 <= s.month.0 {
            out.push((J::City(i), if j.firmId.as_deref().is_some_and(|x| !x.is_empty()) { Who::Firm } else { Who::Street }));
        }
    }
    out
}

/// crewMonthValue (contractors.ts): what one crew bills in a month at direct cost.
pub(super) fn crew_month_value(s: &GameState) -> f64 {
    let e = &s.econ;
    tb::GC_JOB_SF * get(tb::HARD_COST_PSF, "office").unwrap() * e.costInputIdx.map_or(e.costIdx.0, |v| v.0) / tb::JOB_MONTHS
}
/// The region's crews (citygrowth.rs tick_crews), counted before there is a book.
fn workforce(s: &GameState) -> f64 { s.econ.crewWorkforce.map_or(1.0, |v| max(1.0, v.0)) }
fn or0(v: Option<JsNum>) -> f64 { max(0.0, v.map_or(0.0, |v| v.0)) }
/// What the contractors have on between them besides the town's jobs, each its share: the region's repair and fit-out, and its
/// building off the map.
fn elsewhere(s: &GameState) -> f64 { or0(s.econ.crewSteady) + or0(s.econ.crewAway) }

/// book (contractors.ts): the contractors' book, opened with N_GC firms if there is none.
fn book(s: &mut GameState) {
    if s.econ.gcs.is_some() { return; }
    let seed = number_to_string(s.seed.0);
    let n = tb::NAMES.len();
    let mut firms: Vec<Contractor> = Vec::new();
    for i in 0..tb::N_GC as usize {
        let w = 1.0 / (i as f64 + 1.6);
        let name = tb::NAMES[(hash01(&format!("{seed}|gc|{i}")) * n as f64).floor() as usize];
        firms.push(Contractor { id: JsNum(i as f64 + 1.0), name: name.into(), share: JsNum(w), cash: JsNum(0.0), foundedM: s.month, failedM: None, won: JsNum(0.0) });
    }
    let mut used: Vec<String> = Vec::new();
    for f in firms.iter_mut() {
        let mut k = 0;
        while used.contains(&f.name) {
            k += 1;
            let at = tb::NAMES.iter().position(|x| *x == f.name).map_or(-1i64, |p| p as i64);
            f.name = tb::NAMES[((at + k) as usize) % n].into();
        }
        used.push(f.name.clone());
    }
    let tot = firms.iter().fold(0.0, |a, f| a + f.share.0);
    for f in firms.iter_mut() { f.share.0 /= tot; }
    s.econ.gcs = Some(ContractorBook { firms, idx: JsNum(f64::NAN), seq: JsNum(tb::N_GC), lastEntryM: s.month, crewLoss: JsNum(0.0), funded: None, last: None, signed: None });
}

/// A contractor in the book by its place, or the out-of-town builder.
#[derive(Clone, Copy, PartialEq)]
enum Bidder { Firm(usize), Out }

fn estimate_error(key: &str) -> f64 { tb::BID_SD * hash_normal(key) }
fn bid_key(s: &GameState, bbl: &str, who: &str) -> String {
    format!("{}|bid|{bbl}|{}|{who}", number_to_string(s.seed.0), number_to_string(site_season(bbl, s.month.0)))
}
/// The month's order books: a live contractor's id and its load, in the book's order (a JavaScript Map).
pub(super) type Books = Vec<(f64, f64)>;
pub(super) fn booked_of(b: &Books, id: f64) -> Option<f64> { b.iter().find(|(k, _)| *k == id).map(|(_, v)| *v) }
fn book_set(b: &mut Books, id: f64, v: f64) { match b.iter_mut().find(|(k, _)| *k == id) { Some(x) => x.1 = v, None => b.push((id, v)) } }

/// backlogs (contractors.ts): the work each live contractor has on this month, in crew-loads.
pub(super) fn backlogs(s: &GameState) -> Books {
    let st = elsewhere(s);
    let b = s.econ.gcs.as_ref().unwrap();
    let mut m: Books = b.firms.iter().filter(|f| f.failedM.is_none()).map(|f| (f.id.0, f.share.0 * st)).collect();
    for (j, _) in live_jobs(s) {
        if let Some(g) = gc(s, j) { if let Some(v) = booked_of(&m, g) { book_set(&mut m, g, v + load_of(sf(s, j))); } }
    }
    m
}

/// Every bid on a job of `load`, before each estimate's error: the one rule for a tender let today (`lowest_bid`) and for the bid a
/// job is expected to draw (tenders.rs). A contractor prices how full the job would make its crews, on the work it has under
/// contract. Its surety counts the same work, and past that backing it does not bid.
/// BID_SLOPE agrees with the US record, 1965 to 2025: with 1% more building jobs (FRED USCONS) the Turner index moves 0.2% against
/// materials and site pay the same year, and 0.4% over two (census.gov/construction/c30/pdf/annindex.pdf and Turner's own releases;
/// FRED WPUSI012011, CES2000000008).
fn bidders(s: &GameState, booked: &Books, load: f64) -> Vec<(Bidder, f64)> {
    let b = s.econ.gcs.as_ref().unwrap();
    let (cap, unit) = (workforce(s), crew_month_value(s));
    let mut out = Vec::with_capacity(b.firms.len() + 1);
    for (i, f) in b.firms.iter().enumerate().filter(|(_, f)| f.failedM.is_none()) {
        let has = booked_of(booked, f.id.0).unwrap_or(0.0) + load;
        if b.funded == Some(true) && !(has * unit * tb::JOB_MONTHS <= tb::BOND_MULT * max(0.0, f.cash.0)) { continue; }
        out.push((Bidder::Firm(i), tb::OHP + tb::BID_SLOPE * (has / max(1e-6, f.share.0 * cap) - 1.0)));
    }
    out.push((Bidder::Out, tb::OHP + tb::TRAVEL + tb::SITE_TEAM_TRAVEL / max(1e-6, load)));
    out
}
/// The bids alone.
pub(super) fn bids_of(s: &GameState, booked: &Books, load: f64) -> Vec<f64> { bidders(s, booked, load).into_iter().map(|(_, m)| m).collect() }

/// lowestBid (contractors.ts): the lowest bid on a job of `load` today, each bidder's own estimating error in it.
fn lowest_bid(s: &GameState, booked: &Books, bbl: &str, load: f64) -> Option<(Bidder, f64)> {
    let id = |who| match who { Bidder::Firm(i) => number_to_string(s.econ.gcs.as_ref().unwrap().firms[i].id.0), Bidder::Out => "out".into() };
    let (mut best, mut bm) = (None, f64::INFINITY);
    for (who, mean) in bidders(s, booked, load) {
        let m = mean + estimate_error(&bid_key(s, bbl, &id(who)));
        if m < bm { bm = m; best = Some(who); }
    }
    best.map(|b| (b, bm))
}

/// tenderQuote (contractors.ts): the bid a job of `sf` would be let at today, against the index the
/// cost index carries (its `ratio`); None before the contractors have a book. Reads only.
pub fn tender_ratio(s: &GameState, bbl: &str, sf: f64) -> Option<f64> {
    let e = &s.econ;
    let b = e.gcs.as_ref()?;
    if !(sf > 0.0) { return None; }
    let (_, m) = lowest_bid(s, &backlogs(s), bbl, sf / tb::GC_JOB_SF)?;
    if !m.is_finite() { return None; }
    let at_index = match e.costInputIdx { Some(c) if c.0 > 0.0 => e.costIdx.0 / c.0, _ => 1.0 + b.idx.0 };
    if !(at_index > 0.0) || !at_index.is_finite() { return None; }
    Some((1.0 + m) / at_index)
}

/// tenderQuote (contractors.ts) whole: the contractor that would win a job of `sf` today, its name and its markup
/// over direct cost (the plan's `bid`), and the ratio `tender_ratio` gives. Reads only.
pub fn tender_quote(s: &GameState, bbl: &str, sf: f64) -> Option<(f64, String, f64, f64)> {
    let e = &s.econ;
    let b = e.gcs.as_ref()?;
    if !(sf > 0.0) { return None; }
    let (who, m) = lowest_bid(s, &backlogs(s), bbl, sf / tb::GC_JOB_SF)?;
    if !m.is_finite() { return None; }
    let at_index = match e.costInputIdx { Some(c) if c.0 > 0.0 => e.costIdx.0 / c.0, _ => 1.0 + b.idx.0 };
    if !(at_index > 0.0) || !at_index.is_finite() { return None; }
    let (gc, name) = match who { Bidder::Out => (tb::OUT_OF_TOWN, tb::OUT_OF_TOWN_NAME.to_string()), Bidder::Firm(i) => (b.firms[i].id.0, b.firms[i].name.clone()) };
    Some((gc, name, m, (1.0 + m) / at_index))
}

/// whyTrades (contractors.ts): the trades' month as a cause.
pub fn why_trades(s: &mut GameState) -> f64 {
    let key = format!("trades:{}", number_to_string(s.month.0));
    why_once(s, &key, |s| {
        let util = s.econ.crewUtil.map_or(1.0, |v| v.0);
        let b = s.econ.gcs.as_ref();
        let idx = b.map_or(0.0, |b| b.idx.0);
        let n = b.map_or(0.0, |b| b.firms.iter().filter(|f| f.failedM.is_none()).count() as f64);
        let mut ev = Ev::new("construction.month", format!("Construction trades {}% booked · winning bids {}% over direct cost", number_to_string(round(util * 100.0)), to_fixed(idx * 100.0, 1)));
        ev.a = Some(WhyEventA::Trade); ev.name = Some("construction".into());
        let mut m = JsMap::new(); m.set("util", JsNum(util)); m.set("markup", JsNum(idx)); m.set("contractors", JsNum(n));
        ev.n = Some(m);
        ev
    }, |s| vec![Some(why_nation(s))])
}

fn n_map(pairs: &[(&str, f64)]) -> JsMap<JsNum> { let mut m = JsMap::new(); for (k, v) in pairs { m.set(k, JsNum(*v)); } m }
/// `$${Math.round(x / 1000)}k`'s number
fn k_of(x: f64) -> String { number_to_string(round(x / 1000.0)) }

/// awardPlayer (contractors.ts): the player's job priced at its own bid; the difference is a change order or buyout savings.
fn award_player(s: &mut GameState, i: usize, name: &str, bm: f64, re_tender: bool, prev_bid: Option<f64>) {
    let idx = s.econ.gcs.as_ref().unwrap().idx.0;
    let rf = if re_tender { prev_bid.unwrap_or(idx) } else { idx };
    let rf = if rf.is_finite() { rf } else { bm };
    let ratio = (1.0 + bm) / (1.0 + rf) - 1.0;
    let month = s.month.0;
    let d = &mut s.developments.0[i].1;
    let span = max(1.0, d.deliverM.0 - d.startM.0);
    let left = if re_tender { max(0.0, 1.0 - (month - d.startM.0) / span) } else { 1.0 };
    let delta = round(d.hardCost.0 * left * ratio);
    if delta > 0.0 {
        let from_c = min(max(0.0, d.contingency.0 - d.contingencyUsed.0), delta);
        d.contingencyUsed.0 += from_c;
        let over = delta - from_c;
        d.costTotal.0 += over; d.hardCost.0 += over; d.equityBudget.0 += over;
        d.events.0 += 1.0;
        if let Some(log) = d.setbackLog.as_mut() {
            log.push(DevSetback { m: JsNum(month), kind: if re_tender { DevSetbackKind::Retender } else { DevSetbackKind::Bid }, cost: Some(JsNum(delta)), overrun: Some(JsNum(over)), months: None });
        }
    } else if delta < 0.0 {
        d.contingency.0 += -delta;
    }
    let bbl = d.bbl.clone();
    let cause = why_trades(s);
    let mut ev = Ev::new(if re_tender { "contractor.retender" } else { "contractor.award" }, format!(
        "{name} won your job at {}% over direct cost, against {}% in your budget · {}${}k", to_fixed(bm * 100.0, 1), to_fixed(rf * 100.0, 1),
        if delta >= 0.0 { "+" } else { "−" }, number_to_string(round(delta / 1000.0).abs())));
    ev.a = Some(WhyEventA::Firm); ev.name = Some(name.into()); ev.bbl = Some(bbl.clone());
    ev.n = Some(n_map(&[("markup", bm), ("index", rf), ("delta", delta)]));
    let id = why(s, ev, &[Some(cause)]);
    let text = if re_tender {
        format!("Re-tendered · {name} takes over the job at {} after its contractor failed · {}.", if bbl.is_empty() { "" } else { "your site" },
            if delta > 0.0 { format!("${}k more to finish", k_of(delta)) } else { "at no extra cost".into() })
    } else {
        format!("Contract awarded · {name} is building your job, {} the estimate (its bid against the market's).",
            if delta >= 0.0 { format!("${}k over", k_of(delta)) } else { format!("${}k under", k_of(-delta)) })
    };
    // `s.news.unshift(...)`, no cap here
    s.news.insert(0, NewsItem { q: JsNum(month), kind: if delta > 0.0 { NewsItemKind::Warn } else { NewsItemKind::Info }, text, bbl: None, why: Some(JsNum(id)), lease: None });
}

/// awardFirm (contractors.ts): a firm's job priced at its own bid; an overrun calls on its contingency first.
fn award_firm(s: &mut GameState, i: usize, bm: f64, idx: f64, re_tender: bool, prev_bid: Option<f64>) {
    let j = &mut s.cityJobs.as_mut().unwrap()[i];
    let cost = j.cost.map_or(0.0, |v| v.0);
    if cost == 0.0 || cost.is_nan() { return; }
    let rf = if re_tender { prev_bid.unwrap_or(idx) } else { idx };
    if !rf.is_finite() { return; }
    let to_finish = max(0.0, super::cityjobs::job_cost_now(j) - j.spent.map_or(0.0, |v| v.0));
    let delta = round(to_finish * hard_share() * ((1.0 + bm) / (1.0 + rf) - 1.0));
    if delta > 0.0 {
        let from_c = min(max(0.0, j.contingency.map_or(0.0, |v| v.0)), delta);
        if let Some(c) = j.contingency.as_mut() { c.0 -= from_c; }
        j.cost = Some(JsNum(round(cost + delta - from_c)));
    } else {
        j.cost = Some(JsNum(round(cost + delta)));
    }
}

/// `pushNewsPublic(s, kind, text, why)`
fn push_news(s: &mut GameState, kind: NewsItemKind, text: String, why: f64) {
    let q = s.month;
    unshift_news(s, NewsItem { q, kind, text, bbl: None, why: if why != 0.0 && !why.is_nan() { Some(JsNum(why)) } else { None }, lease: None });
}

/// fail (contractors.ts): a contractor out of capital — its jobs back out to tender, half its crews leave the trade.
fn fail(s: &mut GameState, fi: usize) {
    let month = s.month.0;
    let seed = number_to_string(s.seed.0);
    let (fid, fname, share, cash) = {
        let b = s.econ.gcs.as_mut().unwrap();
        let f = &mut b.firms[fi];
        f.failedM = Some(JsNum(month));
        let share = f.share.0;
        f.share = JsNum(0.0);
        b.crewLoss.0 += share * tb::CREW_LEAVE;
        let (id, name, cash) = (f.id.0, f.name.clone(), f.cash.0);
        let rs = b.firms.iter().filter(|x| x.failedM.is_none()).fold(0.0, |a, x| a + x.share.0);
        let n = b.firms.iter().filter(|x| x.failedM.is_none()).count() as f64;
        for x in b.firms.iter_mut().filter(|x| x.failedM.is_none()) { x.share = JsNum(if rs > 0.0 { x.share.0 / rs } else { 1.0 / n }); }
        (id, name, share, cash)
    };
    let mut mine = 0;
    for (j, who) in live_jobs(s) {
        if gc(s, j) != Some(fid) || who != Who::Player { continue; }
        let J::Dev(i) = j else { continue };
        let jb = bbl(s, j);
        let late = 2.0 + round(3.0 * hash01(&format!("{seed}|gcfail|{}|{jb}", number_to_string(fid))));
        let d = &mut s.developments.0[i].1;
        d.deliverM.0 += late;
        d.events.0 += 1.0;
        if let Some(log) = d.setbackLog.as_mut() { log.push(DevSetback { m: JsNum(month), kind: DevSetbackKind::Gc, cost: None, overrun: None, months: Some(JsNum(late)) }); }
        mine += 1;
    }
    let cause = why_trades(s);
    let mut ev = Ev::new("contractor.failed", format!("{fname} failed · ran out of capital carrying {}% of the region's crews", number_to_string(round(share * 100.0))));
    ev.a = Some(WhyEventA::Firm); ev.name = Some(fname.clone());
    ev.n = Some(n_map(&[("share", share), ("cash", round(cash)), ("workforceLost", share * tb::CREW_LEAVE)]));
    let id = why(s, ev, &[Some(cause)]);
    push_news(s, if mine > 0 { NewsItemKind::Warn } else { NewsItemKind::Info },
        format!("{fname}, the general contractor, has failed: it took on crews for a boom and could not feed them once the work dried up. Its jobs go back out to tender{}.",
            if mine > 0 { ", yours among them. Expect a delay while its insurer finds a contractor to finish" } else { "" }), id);
}

fn alive(s: &GameState) -> Vec<usize> { s.econ.gcs.as_ref().unwrap().firms.iter().enumerate().filter(|(_, f)| f.failedM.is_none()).map(|(i, _)| i).collect() }

/// The tenders: every job that broke ground and has no contractor let on the day's books, the job at its winner's price. The winning bids.
fn let_jobs(s: &mut GameState, booked: &mut Books) -> Vec<ContractorBookSignedItem> {
    let mut bids = Vec::new();
    for (j, who) in live_jobs(s) {
        let g = gc(s, j);
        if g == Some(tb::OUT_OF_TOWN) || g.is_some_and(|g| booked_of(booked, g).is_some()) { continue; }
        let load = load_of(sf(s, j));
        let Some((best, bm)) = lowest_bid(s, booked, &bbl(s, j), load) else { break };
        let re_tender = g.is_some();
        let prev_bid = gc_bid(s, j);
        let (bid_id, bid_name) = match best {
            Bidder::Out => (tb::OUT_OF_TOWN, tb::OUT_OF_TOWN_NAME.to_string()),
            Bidder::Firm(i) => {
                let f = &mut s.econ.gcs.as_mut().unwrap().firms[i];
                f.won.0 += 1.0;
                let id = f.id.0;
                let v = booked_of(booked, id).unwrap_or(0.0);
                book_set(booked, id, v + load);
                (id, f.name.clone())
            }
        };
        set_gc(s, j, bid_id, bm);
        bids.push(ContractorBookSignedItem { who: who.as_str().into(), gc: bid_name.clone(), markup: JsNum(bm), sf: JsNum(sf(s, j)), w: JsNum(load) });
        match (who, j) {
            (Who::Player, J::Dev(i)) => award_player(s, i, &bid_name, bm, re_tender, prev_bid),
            (Who::Firm, J::City(i)) => { let idx = s.econ.gcs.as_ref().unwrap().idx.0; award_firm(s, i, bm, idx, re_tender, prev_bid) }
            _ => {}
        }
    }
    bids
}

/// THE BOOK OPENS the month the region's crews are first counted (citygrowth.rs tick_crews): the frames standing get their
/// contractors, the contractors their capital, and the index is the bid a typical job is expected to draw on those books. An older
/// save's book was struck on the mapped town's crews alone (`was` of them): it is struck again on the region's, each crew with the
/// backing it had. What building costs is the same that day in both: the margin is read out of it, never put on top.
pub(super) fn strike_book(s: &mut GameState, was: f64) {
    if s.econ.gcs.is_none() {
        book(s);
        let mut booked = backlogs(s);
        let_jobs(s, &mut booked);
    }
    let live = alive(s);
    let cap = workforce(s);
    let funded = s.econ.gcs.as_ref().unwrap().funded == Some(true);
    if funded {
        let b = s.econ.gcs.as_mut().unwrap();
        for &i in &live { let f = &mut b.firms[i]; f.cash = JsNum(f.cash.0 * cap / was); }
    }
    let m = super::tenders::expected_bid(s, &backlogs(s), 1.0);
    s.econ.gcs.as_mut().unwrap().idx = JsNum(m);
    s.econ.costInputIdx = Some(JsNum(s.econ.costIdx.0 / (1.0 + m)));
    s.econ.bidPremium = None;
    if !funded {
        let unit = crew_month_value(s);
        let b = s.econ.gcs.as_mut().unwrap();
        for &i in &live { let f = &mut b.firms[i]; f.cash = JsNum(tb::CAPITAL_YEARS * 12.0 * f.share.0 * cap * unit); }
        b.funded = Some(true);
    }
}

/// tickContractors (contractors.ts): the month's tenders, the index, the books, failures and entrants. Nothing before the book opens
/// with its capital: an older save from a game's first month has contractors with none yet, and one lossmaking job would fail them.
pub fn tick_contractors(s: &mut GameState) {
    if s.econ.gcs.as_ref().and_then(|b| b.funded) != Some(true) { return; }
    let live = alive(s);
    let mut booked = backlogs(s);
    let cap = workforce(s);
    let unit = crew_month_value(s);
    let mut bids = s.econ.gcs.as_mut().unwrap().signed.take().unwrap_or_default();
    bids.extend(let_jobs(s, &mut booked));
    let seed = number_to_string(s.seed.0);
    let month = s.month.0;
    // ---- the index: the month's winning bids, and a typical job at the bid it is expected to draw (a month with no awards has a price)
    let rf = super::tenders::expected_bid(s, &booked, 1.0);
    let w_sum = bids.iter().fold(0.0, |a, b| a + b.w.0) + 1.0;
    let month_markup = (bids.iter().fold(0.0, |a, b| a + b.w.0 * b.markup.0) + rf) / w_sum;
    {
        let b = s.econ.gcs.as_mut().unwrap();
        b.idx = JsNum(b.idx.0 + tb::INDEX_RHO * (month_markup - b.idx.0));
        b.last = Some(ContractorBookLast { m: JsNum(month), bids: bids.iter().map(|x| ContractorBookLastBidsItem { who: x.who.clone(), gc: x.gc.clone(), markup: x.markup, sf: x.sf }).collect() });
    }
    // ---- the contractors' books
    let idx = s.econ.gcs.as_ref().unwrap().idx.0;
    let mut work: Books = Vec::new();
    for (j, _) in live_jobs(s) {
        let Some(g) = gc(s, j) else { continue };
        let (start, deliver) = months_of(s, j);
        let months = max(1.0, deliver - start);
        let wip = load_of(sf(s, j)) * tb::JOB_MONTHS / months;
        let v = booked_of(&work, g).unwrap_or(0.0);
        book_set(&mut work, g, v + wip * (gc_bid(s, j).unwrap_or(idx) - tb::OVERHEAD));
    }
    // ...and its share of the region's building off the map, let at the going margin
    let away = or0(s.econ.crewAway);
    for &i in &live {
        let f = &s.econ.gcs.as_ref().unwrap().firms[i];
        let v = booked_of(&work, f.id.0).unwrap_or(0.0);
        book_set(&mut work, f.id.0, v + f.share.0 * away * (idx - tb::OVERHEAD));
    }
    let tot = booked.iter().fold(0.0, |a, (_, v)| a + v);
    let crew_steady = s.econ.crewSteady.map_or(0.0, |v| v.0);
    let mut share_work = 0.0;
    {
        let b = s.econ.gcs.as_mut().unwrap();
        b.crewLoss = JsNum(0.0);
        for &i in &live {
            let f = &mut b.firms[i];
            let profit = booked_of(&work, f.id.0).unwrap_or(0.0) + tb::MAINT_NET * f.share.0 * crew_steady;
            f.cash.0 += profit * unit;
            let want = if tot > 0.0 { booked_of(&booked, f.id.0).unwrap_or(0.0) / tot } else { f.share.0 };
            f.share.0 += (want - f.share.0) / tb::SHARE_TAU_M;
            share_work += f.share.0;
        }
        for &i in &live { b.firms[i].share.0 /= max(1e-9, share_work); }
    }
    // ---- failures
    for &i in &live {
        if s.econ.gcs.as_ref().unwrap().firms[i].cash.0 >= 0.0 { continue; }
        fail(s, i);
    }
    // ---- an entrant, when the work is there and the town is short a builder
    let alive_now = alive(s);
    let util = tot / max(1e-6, cap);
    let last_entry = s.econ.gcs.as_ref().unwrap().lastEntryM.0;
    if alive_now.is_empty() || ((alive_now.len() as f64) < tb::N_GC && util > 0.9 && month - last_entry >= 6.0) {
        let n = tb::NAMES.len();
        let b = s.econ.gcs.as_mut().unwrap();
        b.seq.0 += 1.0;
        let seq = b.seq.0;
        let used: Vec<String> = b.firms.iter().map(|f| f.name.clone()).collect();
        let mut name: String = tb::NAMES[(hash01(&format!("{seed}|gcname|{}", number_to_string(seq))) * n as f64).floor() as usize].into();
        let mut k = 1;
        while used.contains(&name) && k < n {
            let at = tb::NAMES.iter().position(|x| *x == name).map_or(-1i64, |p| p as i64);
            name = tb::NAMES[((at + 1).rem_euclid(n as i64)) as usize].into();
            k += 1;
        }
        if used.contains(&name) { name = format!("{} & Sons {}", name.split(' ').next().unwrap_or(""), number_to_string(seq)); }
        let share = if alive_now.is_empty() { 1.0 } else { tb::ENTRANT_SHARE };
        for &i in &alive_now { b.firms[i].share.0 *= 1.0 - tb::ENTRANT_SHARE; }
        let cash = tb::CAPITAL_YEARS * 12.0 * share * cap * unit;
        b.firms.push(Contractor { id: JsNum(seq), name: name.clone(), share: JsNum(share), cash: JsNum(cash), foundedM: JsNum(month), failedM: None, won: JsNum(0.0) });
        b.lastEntryM = JsNum(month);
        let mut ev = Ev::new("contractor.entered", format!("{name} entered · the trades {}% booked", number_to_string(round(util * 100.0))));
        ev.a = Some(WhyEventA::Firm); ev.name = Some(name.clone());
        ev.n = Some(n_map(&[("util", util)]));
        let id = why(s, ev, &[]);
        push_news(s, NewsItemKind::Info, format!("{name} has opened as a general contractor in town, hiring crews away from a booked-up trade."), id);
    }
    // keep the book small: drop the long-failed
    let b = s.econ.gcs.as_mut().unwrap();
    b.firms.retain(|f| f.failedM.is_none_or(|m| month - m.0 < 120.0));
}

