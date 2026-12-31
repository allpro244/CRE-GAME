//! The player's land assembly (actions.ts): lots folded into one site (`assembleLots`), and what the interface reads
//! about it — the neighbours' pressure on a holder (`assemblagePressure`), the filing's cost (`mergeCost`), a site's
//! deeds and lot area (`siteDeeds`, `siteLotArea`), whether it touches another of yours (`hasOwnedSiteNeighbor`), the
//! sites it joins (`contiguousOwnedRoots`) and the loans that must go first (`assemblyPayoff`). Each as TypeScript
//! does it; the reads answer a value and leave the state as it was.
use serde_json::{json, Value};
use crate::jsnum::round;
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::{credit, firmops, lots, streetmonth};
use super::{arg, num, text, Consent, Outcome};

type P = JsMap<ParcelRecord>;
fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Outcome::default() } }
fn msg(m: impl Into<String>) -> Outcome { Outcome { msg: Some(m.into()), ..Outcome::default() } }
fn adj(bbl: &str) -> Vec<String> {
    crate::state::ADJACENCY.with(|a| a.borrow().as_ref().and_then(|t| t.get(bbl).cloned()).unwrap_or_default())
}
/// actions.ts FACILITY_MIN_ASSETS (as refi.rs).
const FACILITY_MIN_ASSETS: usize = 2;

/// actions.ts siteRoot: the deed a lot was folded into, else itself.
fn site_root(s: &GameState, bbl: &str) -> String { s.merged.as_ref().and_then(|m| m.get(bbl)).cloned().unwrap_or_else(|| bbl.to_string()) }
/// actions.ts siteDeeds: the site's root and the lots folded into it (in the order the merge map holds them).
fn site_deeds(s: &GameState, bbl: &str) -> Vec<String> {
    let root = site_root(s, bbl);
    let mut out = vec![root.clone()];
    if let Some(m) = &s.merged { for (child, parent) in m.0.iter() { if *parent == root { out.push(child.clone()); } } }
    out
}
/// actions.ts siteLotArea: the lot area of a site's deeds, read off the city's table.
fn site_lot_area(s: &GameState, p: &P, bbl: &str) -> f64 { site_deeds(s, bbl).iter().fold(0.0, |a, d| a + p.get(d).map_or(0.0, |r| r.lotArea.0)) }
/// actions.ts mergeCost: the survey, the title work and the lawyers.
fn merge_cost(s: &GameState, lots: f64) -> f64 { round((45_000.0 + 30_000.0 * lots) * s.econ.costIdx.0) }
fn held(s: &GameState, b: &str) -> bool { s.holdings.get(b).is_some() }

/// actions.ts assemblagePressure (no owner: yours): the share of a lot's neighbours you hold.
fn assemblage_pressure(s: &GameState, bbl: &str) -> f64 {
    let ns = adj(bbl);
    if ns.is_empty() { return 0.0; }
    ns.iter().filter(|n| held(s, n)).count() as f64 / ns.len() as f64
}

/// actions.ts hasOwnedSiteNeighbor: a site of yours touches another of yours.
fn has_owned_site_neighbor(s: &GameState, bbl: &str) -> bool {
    if !held(s, bbl) { return false; }
    let root = site_root(s, bbl);
    let touch = |d: &str| adj(d).iter().any(|n| held(s, n) && site_root(s, n) != root);
    if touch(&root) { return true; }
    s.merged.as_ref().is_some_and(|m| m.0.iter().any(|(child, parent)| *parent == root && touch(child)))
}

/// actions.ts siteNeighborRoots: the roots of your other sites that touch this one, in the order first met.
fn site_neighbor_roots(s: &GameState, bbl: &str) -> Vec<String> {
    let mine = site_deeds(s, bbl);
    let mut roots: Vec<String> = Vec::new();
    // (a Set over the deeds in their order: siteDeeds can name a deed twice only where the merge map is broken)
    let mut seen_d: Vec<&String> = Vec::new();
    for d in &mine {
        if seen_d.contains(&d) { continue; }
        seen_d.push(d);
        for n in adj(d) {
            if mine.contains(&n) || !held(s, &n) { continue; }
            let r = site_root(s, &n);
            if !roots.contains(&r) { roots.push(r); }
        }
    }
    roots
}

/// actions.ts contiguousOwnedRoots: every site of yours joined to this one through sites of yours, breadth first.
fn contiguous_owned_roots(s: &GameState, bbl: &str) -> Vec<String> {
    if !held(s, bbl) { return Vec::new(); }
    let start = site_root(s, bbl);
    let mut seen = vec![start.clone()];
    let mut queue = std::collections::VecDeque::from([start]);
    while let Some(cur) = queue.pop_front() {
        for n in site_neighbor_roots(s, &cur) { if !seen.contains(&n) { seen.push(n.clone()); queue.push_back(n); } }
    }
    seen
}

/// actions.ts assemblyPayoff: what retiring the loans on these sites' deeds would take, and which deeds carry them.
fn assembly_payoff(s: &GameState, bbls: &[String]) -> (f64, f64, f64, Vec<String>) {
    let (mut due, mut balance, mut penalty) = (0.0, 0.0, 0.0);
    let mut deeds: Vec<String> = Vec::new();
    let mut all: Vec<String> = Vec::new();
    for b in bbls { for d in site_deeds(s, &site_root(s, b)) { if !all.contains(&d) { all.push(d); } } }
    let month = s.month.0;
    for d in all {
        let Some(h) = s.holdings.get(&d) else { continue };
        let mut any = false;
        let parts = [h.loan.val().map(|l| super::debt::pay_off_due(l, month, &s.econ)),
            h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0).map(|m| super::debt::pay_off_due(m, month, &s.econ))];
        for (bal, pen, d_) in parts.into_iter().flatten() { if d_ > 0.0 { due += d_; balance += bal; penalty += pen; any = true; } }
        if any || h.loan.val().is_some() { deeds.push(d); }
    }
    (due, balance, penalty, deeds)
}

/// actions.ts assembleBlocker: why a site cannot be folded (as TypeScript reads it, deed by deed).
fn assemble_blocker(s: &GameState, p: &P, bbl: &str, payoff: bool) -> Option<String> {
    let root = site_root(s, bbl);
    for d in site_deeds(s, &root) {
        if !held(s, &d) && d != root && s.merged.as_ref().and_then(|m| m.get(&d)) == Some(&root) && held(s, &root) { continue; }
        if !held(s, &d) { return Some("You have to own every lot in the assemblage.".into()); }
        let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, &d) };
        if d != root { continue; }
        let Some(rec) = rec else { return Some("Unknown parcel.".into()) };
        if rec.class != AssetClass::Land || rec.bldgArea.0 > 0.0 {
            return Some(format!("{} still has a building on it. Clear the site before joining the lots.", rec.address));
        }
        if s.landmarks.as_ref().is_some_and(|m| m.get(&d).is_some()) {
            return Some(format!("{} is a historic landmark and cannot join a larger site.", rec.address));
        }
        if s.developments.get(&d).is_some() { return Some(format!("Construction is already underway at {}.", rec.address)); }
        let h = s.holdings.get(&d).unwrap();
        if let Some(why) = crate::month::sales::under_contract(s, &d) { return Some(format!("{}: {why}", rec.address)); }
        if s.groundLeases.as_ref().is_some_and(|m| m.get(&d).is_some()) { return Some(format!("{} is under a ground lease. Only its tenant can build there.", rec.address)); }
        if !payoff && (h.loan.val().is_some() || h.mezz.as_ref().and_then(|m| m.val()).is_some_and(|m| m.balance.0 > 0.0)) {
            return Some(format!("{} still has a mortgage. Pay it off before you join the lots.", rec.address));
        }
    }
    None
}

/// The same, with every building on the lots cleared and taken down first (dev.rs clear_and_demolish), in the one press.
fn clear_and_assemble(s: &mut GameState, bbls: &[String], payoff: bool) -> Outcome {
    let before = s.clone();
    let mut roots: Vec<String> = Vec::new();
    for b in bbls { let r = site_root(s, b); if !roots.contains(&r) { roots.push(r); } }
    let mut refused = None;
    for r in &roots {
        let stands = lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), r)).filter(|x| x.class != AssetClass::Land || x.bldgArea.0 > 0.0);
        let Some(rec) = stands else { continue };
        if let Some(e) = super::dev::clear_and_demolish(s, r).err { refused = Some(format!("{}: {e}", rec.address)); break; }
    }
    let o = match refused { Some(e) => Outcome::err(e), None => assemble_lots(s, bbls, payoff) };
    if o.err.is_some() { *s = before; }
    o
}

/// actions.ts assembleLots: your touching lots folded into one site, the filing paid (and, asked, their loans retired).
fn assemble_lots(s: &mut GameState, bbls: &[String], payoff: bool) -> Outcome {
    let mut roots: Vec<String> = Vec::new();
    for b in bbls { let r = site_root(s, b); if !roots.contains(&r) { roots.push(r); } }
    if roots.len() < 2 { return Outcome::err("Assemblage takes at least two lots."); }
    let blocked = lots::with_parcels(|p| {
        for r in &roots {
            let Some(h) = s.holdings.get(r) else { return Some("You have to own every lot in the assemblage.".to_string()) };
            if let Some(why) = super::consent_for(s, Some(h), Consent::Assemble) { return Some(why); }
            if h.groundRentOut.is_some() { return Some("You sold the land under this building. Buy the land back first.".into()); }
            if let Some(why) = assemble_blocker(s, p, r, payoff) { return Some(why); }
        }
        None
    });
    if let Some(e) = blocked { return Outcome::err(e); }
    let mut seen = vec![roots[0].clone()];
    let mut queue = std::collections::VecDeque::from([roots[0].clone()]);
    while let Some(cur) = queue.pop_front() {
        for n in site_neighbor_roots(s, &cur) { if roots.contains(&n) && !seen.contains(&n) { seen.push(n.clone()); queue.push_back(n); } }
    }
    if seen.len() != roots.len() { return Outcome::err("The lots are not all adjacent. An assemblage must be one contiguous site."); }

    let pooled: Vec<String> = match &s.facility {
        Some(f) => roots.iter().flat_map(|r| site_deeds(s, r)).filter(|d| f.bbls.contains(d)).collect(),
        None => Vec::new(),
    };
    if let Some(f) = &s.facility {
        if !pooled.is_empty() && f.balance.0 > 0.0 {
            let after = f.bbls.len() - pooled.len() + 1;
            if after < FACILITY_MIN_ASSETS {
                return Outcome::err(format!("Joining the lots would leave {after} {} in the portfolio facility, min {FACILITY_MIN_ASSETS}. Pledge another building or repay the balance first.", if after == 1 { "property" } else { "properties" }));
            }
        }
    }
    let all_deeds: Vec<String> = roots.iter().flat_map(|r| site_deeds(s, r)).collect();
    let cost = merge_cost(s, all_deeds.len() as f64);
    let (due, _, _, debt_deeds) = if payoff { assembly_payoff(s, &roots) } else { (0.0, 0.0, 0.0, Vec::new()) };
    let fundable = lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        credit::fundable_now(s, &mut dv, p, &mut snap, true)
    });
    let k = |x: f64| crate::fmt::to_fixed(x / 1e3, 0);
    if fundable < cost + due {
        return Outcome::err(if due > 0.0 {
            format!("Filing costs ${}K and loan payoffs on the lots are ${}K: ${}K needed. You can raise ${}K.", k(cost), k(due), k(cost + due), k(fundable))
        } else { format!("Survey, title and legal cost ${}K. You can raise ${}K.", k(cost), k(fundable)) });
    }
    for d in &debt_deeds {
        let r = super::debt::pay_off_loan(s, d);
        if let Some(e) = r.err { return Outcome::err(e); }
    }
    // TS answers on a clone, which carries no noted reserves (GameState.monthReserve)
    s.monthReserve = None;
    lots::with_parcels(|p| {
        let mut sorted = roots.clone();
        let areas: Vec<(String, f64)> = sorted.iter().map(|r| (r.clone(), site_lot_area(s, p, r))).collect();
        let area = |b: &String| areas.iter().find(|(r, _)| r == b).map_or(0.0, |x| x.1);
        firmops::js_sort_by(&mut sorted, |a, b| area(b) - area(a));
        let parent = sorted[0].clone();
        // Joining changes no appraisal: the site is carried at what its lots were until January appraises it (owner's rule:
        // appraisals change in January and at no other time). Lots all still at cost stay at cost: their bases fold together.
        let carried: Option<f64> = roots.iter().any(|r| s.holdings.get(r).is_some_and(|h| h.yrApprY.is_some())).then(|| {
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            roots.iter().map(|r| { let h = s.holdings.get(r).cloned(); h.map_or(0.0, |h| credit::owned_holding_value(s, &mut dv, p, &mut snap, &h)) }).sum()
        });
        {
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "dev", true, Some(&parent));
        }
        if s.merged.is_none() { s.merged = Some(JsMap::new()); }
        for root in &sorted[1..] {
            for d in site_deeds(s, root) {
                if d == parent { continue; }
                if s.merged.as_ref().unwrap().get(&d).is_none() {
                    let bought = s.holdings.get(&d).map_or(f64::NAN, |h| h.boughtM.0);
                    let map = s.deedCf.get_or_insert_with(JsMap::new);
                    crate::month::assembly::fold_deed_ledger(map, &d, &parent, bought);
                }
                s.merged.as_mut().unwrap().set(&d, parent.clone());
                if let Some((cb, swap)) = s.holdings.get(&d).map(|h| (h.costBasis.0, h.swapGain.map(|g| g.0))) {
                    let ph = s.holdings.get_mut(&parent).unwrap();
                    if let Some(g) = swap { ph.swapGain = Some(JsNum(ph.swapGain.map_or(0.0, |v| v.0) + g)); }
                    ph.costBasis = JsNum(ph.costBasis.0 + cb);
                    let dh = s.holdings.get_mut(&d).unwrap();
                    dh.costBasis = JsNum(0.0); dh.swapGain = None;
                }
            }
        }
        if !pooled.is_empty() {
            if let Some(f) = s.facility.as_mut() {
                let merged = s.merged.as_ref().unwrap();
                let mut nb: Vec<String> = f.bbls.iter().map(|b| if merged.get(b).is_some() { parent.clone() } else { b.clone() }).collect();
                if !nb.contains(&parent) { nb.push(parent.clone()); }
                let mut out: Vec<String> = Vec::new();
                for b in nb { if !out.contains(&b) { out.push(b); } }
                f.bbls = out;
            }
        }
        let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, &parent).expect("site") };
        let deeds = site_deeds(s, &parent);
        let year = (s.month.0 / 12.0).floor();
        if let Some(v) = carried {
            let h = s.holdings.get_mut(&parent).unwrap();
            h.yrApprV = Some(JsNum(round(v))); h.yrApprY = Some(JsNum(year)); h.yrApprM = None;
        }
        for d in &deeds {
            if *d == parent { continue; }
            if let Some(h) = s.holdings.get_mut(d) { h.yrApprV = Some(JsNum(0.0)); h.yrApprY = Some(JsNum(year)); }
        }
        let psf = { let mk = crate::month::land::market_of(&s.econ); crate::month::value::LandPx::new(&s.econ, mk.as_ref()).psf(&rec) };
        let loc = crate::fmt::to_locale_string;
        let text = format!("Assembled · {} · {} lots merged into one {} sf site, {} sf floor plate. Land ${}/sf.{}",
            rec.address, deeds.len(), loc(round(rec.lotArea.0)),
            loc(round(rec.lotArea.0 * 0.7)), crate::fmt::to_fixed(psf, 0), if pooled.is_empty() { "" } else { " The merged site stays pledged to the portfolio facility." });
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None });
        msg(format!("{} lots merged into one site at {}.", deeds.len(), rec.address))
    })
}

fn strings(v: &Value) -> Vec<String> { v.as_array().map_or_else(Vec::new, |a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()) }

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        "assemblagePressure" => ans(json!(assemblage_pressure(s, &text(a, 0)))),
        "mergeCost" => ans(json!(merge_cost(s, num(a, 0)))),
        "siteDeeds" => ans(json!(site_deeds(s, &text(a, 0)))),
        "siteLotArea" => ans(json!(lots::with_parcels(|p| site_lot_area(s, p, &text(a, 0))))),
        "hasOwnedSiteNeighbor" => ans(json!(has_owned_site_neighbor(s, &text(a, 0)))),
        "contiguousOwnedRoots" => ans(json!(contiguous_owned_roots(s, &text(a, 0)))),
        "assemblyPayoff" => { let (due, balance, penalty, deeds) = assembly_payoff(s, &strings(arg(a, 0))); ans(json!({ "due": due, "balance": balance, "penalty": penalty, "deeds": deeds })) }
        "assembleLots" => { let asked = |k: &str| arg(a, 1).get(k).and_then(Value::as_bool).unwrap_or(false);
            (if asked("clear") { clear_and_assemble } else { assemble_lots })(s, &strings(arg(a, 0)), asked("payoff")) }
        _ => return None,
    })
}
