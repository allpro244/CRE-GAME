//! A study tool, not a step of the month (FINDINGS_TOWN_MARKET.md): what traded, who holds what, and why a firm that
//! could sell does not. It reads the state and writes nothing. Driven by src/bin/town-market.rs.
use std::collections::{BTreeMap, HashMap, HashSet};
use serde_json::{json, Value};
use crate::state::types::*;
use crate::state::{JsMap, Nullable};
use super::maturities::Town;
use super::{appraise, bidround, firmplans, mark, mind, seller, tables as T};

/// A year's flows, gathered month by month.
#[derive(Default)]
pub struct Tally {
    listed: HashMap<String, &'static str>,
    dead: HashSet<String>,
    seen: HashSet<String>,
    flows: BTreeMap<String, f64>,
    psf: Vec<f64>,
    caps: Vec<f64>,
    held: Vec<f64>,
    since: HashMap<String, (String, f64)>,
    started: bool,
}
fn med(v: &mut [f64]) -> f64 { if v.is_empty() { return f64::NAN; } v.sort_by(f64::total_cmp); v[v.len() / 2] }
fn r3(x: f64) -> f64 { (x * 1000.0).round() / 1000.0 }
fn alive(r: &Rival) -> bool { r.failedM.is_none() && r.retiredM.is_none() }
fn planned(s: &GameState, r: &Rival) -> Option<f64> { match &mind::mind_of(s, r).holdYears { Nullable::Val(v) => Some(v.0), _ => None } }

impl Tally {
    fn add(&mut self, k: &str, x: f64) { *self.flows.entry(k.to_string()).or_default() += x; }
    /// After each month: the sales, the listings that came and went, the firms that came and went.
    pub fn month(&mut self, s: &GameState) {
        let m = s.month.0;
        let firms: HashSet<&str> = s.rivals.iter().map(|r| r.name.as_str()).collect();
        let mut sold: HashSet<&str> = HashSet::new();
        for c in s.comps.iter().flatten().filter(|c| c.m.0 == m) {
            if !sold.insert(&c.bbl) { continue; }
            let (a, b) = (if firms.contains(c.seller.as_str()) { "firm" } else { "other" }, if firms.contains(c.buyer.as_str()) { "firm" } else { "other" });
            self.add(if c.cls == "land" { "soldLand" } else { "sold" }, 1.0);
            if c.cls != "land" {
                self.add(&format!("sold:{a}>{b}"), 1.0);
                if c.distress == Some(true) || c.forced == Some(true) { self.add("soldForced", 1.0); }
                self.add("soldValue", c.price.0 / s.econ.costIdx.0);
                if c.psf.0 > 0.0 { self.psf.push(c.psf.0 / s.econ.costIdx.0); }
                if c.capRate.0 > 0.0 { self.caps.push(c.capRate.0); }
                if let Some((_, h)) = self.since.get(&c.bbl) { self.held.push((m - h) / 12.0); }
            }
        }
        let now: HashMap<String, &'static str> = s.listings.iter().map(|l| (l.bbl.clone(),
            if l.sellerId.as_ref().is_some_and(|i| s.rivals.iter().any(|r| r.id == *i)) { "firm" } else if l.holder.is_some() { "private" } else { "lender" })).collect();
        if self.started {
            for (b, k) in &now { if !self.listed.contains_key(b) { *self.flows.entry(format!("listed:{k}")).or_default() += 1.0; } }
            for (b, k) in &self.listed { if !now.contains_key(b) && !sold.contains(b.as_str()) { *self.flows.entry(format!("unsold:{k}")).or_default() += 1.0; } }
        }
        self.listed = now;
        for r in &s.rivals {
            if self.seen.insert(r.id.clone()) && self.started {
                let k = mind::source_of(r);
                *self.flows.entry("founded".into()).or_default() += 1.0;
                *self.flows.entry(format!("founded:{k}")).or_default() += 1.0;
            }
            if !alive(r) && self.dead.insert(r.id.clone()) && self.started {
                *self.flows.entry(format!("ended:{}", r.endReason.map_or("?", |x| x.as_str()))).or_default() += 1.0;
            }
        }
        self.since = s.rivals.iter().filter(|r| alive(r)).flat_map(|r| r.bbls.iter().map(move |b| (b.clone(), (r.id.clone(), r.heldSince.as_ref().and_then(|h| h.get(b)).map_or(r.bornM.0, |v| v.0))))).collect();
        self.started = true;
    }
    /// The year's row; `every`: the census reads each `every`th deed (0: none).
    pub fn year(&mut self, s: &GameState, p: &JsMap<ParcelRecord>, every: usize) -> Value {
        let live: Vec<&Rival> = s.rivals.iter().filter(|r| alive(r)).collect();
        let sum = |f: &dyn Fn(&Rival) -> f64| live.iter().map(|r| f(r)).sum::<f64>();
        let mut kinds: BTreeMap<String, [f64; 4]> = BTreeMap::new();
        let (mut held, mut over) = (Vec::new(), Vec::new());
        for r in &live {
            let k = kinds.entry(mind::source_of(r).to_string()).or_default();
            k[0] += 1.0; k[1] += r.bbls.len() as f64; k[2] += r.cash.0 / 1e6; k[3] += r.aum.map_or(0.0, |v| v.0) / 1e6;
            let plan = planned(s, r);
            for b in r.bbls.iter() {
                let h = seller::deed_held_m(s, r, b) / 12.0;
                held.push(h);
                if let Some(y) = plan { over.push(h - y); }
            }
        }
        let built = p.0.iter().filter(|(b, x)| s.built.get(b).map_or(x.bldgArea.0, |y| y.bldgArea.0) > 0.0).count() as f64;
        let mut deeds: Vec<f64> = live.iter().map(|r| r.bbls.len() as f64).collect();
        deeds.sort_by(|a, b| b.total_cmp(a));
        let e = &s.econ;
        let by = |m: &dyn Fn(&str) -> f64| json!({ "off": r3(m("office")), "ret": r3(m("retail")), "apt": r3(m("multifamily")), "ind": r3(m("industrial")) });
        let mut ages: BTreeMap<&str, f64> = BTreeMap::new();
        for l in &s.listings { *ages.entry(self.listed.get(&l.bbl).copied().unwrap_or("?")).or_default() += 1.0; }
        let ep = super::firmentry::firm_entry_pitch(s);
        let row = json!({
            "y": s.month.0 / 12.0, "listings": s.listings.len(), "listingsBy": ages, "firms": live.len(), "builtLots": built,
            "firmDeeds": sum(&|r| r.bbls.len() as f64), "top1": deeds.first().copied().unwrap_or(0.0), "top3": deeds.iter().take(3).sum::<f64>(),
            "cashM": r3(sum(&|r| r.cash.0) / 1e6 / e.costIdx.0), "aumM": r3(sum(&|r| r.aum.map_or(0.0, |v| v.0)) / 1e6 / e.costIdx.0),
            "debtM": r3(sum(&|r| r.debt.0) / 1e6 / e.costIdx.0), "costIdx": r3(e.costIdx.0), "kinds": kinds,
            "heldMed": r3(med(&mut held)), "overN": over.iter().filter(|x| **x > 0.0).count(), "planN": over.len(),
            "cap": by(&|k| e.capRate.get(k).map_or(f64::NAN, |v| v.0)), "stockM": r3(["office", "retail", "multifamily", "industrial"].iter().map(|k| e.stock.get(k).map_or(0.0, |v| v.0)).sum::<f64>() / 1e6),
            "pop": e.population.map(|v| v.0), "unemp": e.unemployment.map(|v| v.0), "index": e.indexRate.0,
            "psfMed": r3(med(&mut self.psf)), "capMed": r3(med(&mut self.caps)), "soldHeldMed": r3(med(&mut self.held)),
            "pitch": { "lev": r3(ep.leverage), "product": r3(ep.product), "thin": r3(ep.thin), "pitch": r3(ep.pitch), "slots": r3(ep.slots) },
            "flows": self.flows, "census": if every > 0 { census(s, p, every) } else { Value::Null },
        });
        self.flows.clear(); self.psf.clear(); self.caps.clear(); self.held.clear();
        row
    }
}

/// One deed's sale as its firm reads it, a share of the seller's own read of the market.
struct Read { worth: f64, short: bool, lots: usize, group: &'static str, in_use: f64, tax: f64, cost: f64, pen: f64, redeploy: f64, reserve: f64, top: f64, second: f64, bids: usize }

fn census(s: &GameState, p: &JsMap<ParcelRecord>, every: usize) -> Value {
    let town = Town::new(s, p);
    let mut out: Vec<Read> = Vec::new();
    let mut at = 0;
    let _books = super::room::room_memo_scope();
    for r in s.rivals.iter().filter(|r| alive(r)) {
        let plan = planned(s, r);
        for b in r.bbls.iter() {
            at += 1;
            if at % every != 0 { continue; }
            let Some(rec) = town.rec(s, b) else { continue };
            if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) || s.listings.iter().any(|l| l.bbl == *b) { continue; }
            let grade = mark::asset_grade(r, &rec);
            let x = town.read(s, |lp, recs, lot_for| {
                let v = appraise::conveyed_value(s, lp, &rec, false, Some(grade));
                if !(v > 0.0) { return None; }
                let lot = lot_for(&rec);
                let t = seller::seller_terms(s, lp, recs, r, &rec, b, v, seller::SaleWhy::Voluntary, Some(grade), lot.as_ref());
                if !(t.read > 0.0) { return None; }
                let li = bidround::RoundListing { bbl: b.clone(), ask: t.read, floor: Some(0.0), ..Default::default() };
                let (bids, _, _) = bidround::bid_round(s, lp, recs, &rec, &li, lot.as_ref(), None);
                let worth = bids.iter().map(|x| x.max).fold(0.0, f64::max);
                let mut tops: Vec<f64> = bids.iter().map(|x| crate::jsnum::min(x.max, x.afford)).collect();
                tops.sort_by(|a, b| b.total_cmp(a));
                let h = seller::deed_held_m(s, r, b) / 12.0;
                let group = match plan { None => "keeper", Some(y) if h > y => "past", Some(_) => "inPlan" };
                Some(Read { worth: worth / t.read, short: worth >= t.reserve && tops.first().copied().unwrap_or(0.0) < t.reserve, lots: (t.read / s.econ.costIdx.0 / 1e5) as usize, group, in_use: t.in_use / t.read, tax: seller::gains_tax_on(s, lp, r, b, Some(&rec), t.in_use) / t.read,
                    cost: firmplans::street_sale_cost(t.in_use, s) / t.read, pen: super::rivaldebt::exit_penalty(s, r, b) / t.read,
                    redeploy: seller::redeploy_cost(s, r, t.in_use) / t.read, reserve: t.reserve / t.read,
                    top: tops.first().copied().unwrap_or(0.0) / t.read, second: tops.get(1).copied().unwrap_or(0.0) / t.read, bids: bids.len() })
            });
            out.extend(x);
        }
    }
    let mut by = serde_json::Map::new();
    for g in ["keeper", "past", "inPlan"] {
        let xs: Vec<&Read> = out.iter().filter(|x| x.group == g).collect();
        let m = |f: &dyn Fn(&Read) -> f64| r3(med(&mut xs.iter().map(|x| f(x)).collect::<Vec<_>>()));
        let n = |f: &dyn Fn(&Read) -> bool| xs.iter().filter(|x| f(x)).count();
        by.insert(g.into(), json!({ "n": xs.len(), "inUse": m(&|x| x.in_use), "tax": m(&|x| x.tax), "cost": m(&|x| x.cost), "pen": m(&|x| x.pen), "redeploy": m(&|x| x.redeploy),
            "reserve": m(&|x| x.reserve), "top": m(&|x| x.top), "second": m(&|x| x.second), "bids": m(&|x| x.bids as f64),
            // why it is not for sale: it would list; else keeping beats its own read of the market before any cost; else the costs of selling
            "lists": n(&|x| x.reserve <= 1.0), "keepWins": n(&|x| x.reserve > 1.0 && x.in_use >= 1.0), "costsBlock": n(&|x| x.reserve > 1.0 && x.in_use < 1.0),
            "blockedByTaxAlone": n(&|x| x.reserve > 1.0 && x.reserve - x.tax <= 1.0),
            "worth": m(&|x| x.worth), "readM": m(&|x| x.lots as f64 / 10.0), "worthButShort": n(&|x| x.short), "noBid": n(&|x| x.bids == 0), "topClears": n(&|x| x.top >= x.reserve), "topClearsNotListed": n(&|x| x.top >= x.reserve && x.reserve > 1.0) }));
    }
    let _ = T::OWN_REVIEW_M;
    Value::Object(by)
}
/// The held state, read by `f` with the town's lots.
pub fn on_held<R>(f: impl FnOnce(&GameState, &JsMap<ParcelRecord>) -> R) -> R {
    super::with_held(|s| super::lots::with_parcels(|p| Ok(f(s, p)))).expect("a held state")
}
