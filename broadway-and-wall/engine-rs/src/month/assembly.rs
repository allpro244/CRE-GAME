// The street assembles too (rivals.ts tickRivalAssembly): a builder holding
// two or more lots of dirt that touch folds them into one site, at the survey,
// title and counsel the player pays, when the site is worth at least what the
// lots were apart. A quarter's first month, on the city's adjacency
// (state::ADJACENCY, rivals.ts ADJ).

use crate::jsnum::round;
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::maturities::Town;
use super::{firmops, mind};

/// types.ts foldDeedLedger: a lot's ledger folded into its site's (flows by month, its purchase date where earlier).
pub fn fold_deed_ledger(map: &mut JsMap<DeedLedger>, from: &str, into: &str, from_bought_m: f64) {
    let a = map.get(from).cloned();
    if map.get(into).is_none() { map.set(into, DeedLedger { cf: Vec::new(), from: None, pooled: None, plan: None, stamp: None, ox: None }); }
    let dst = map.get_mut(into).unwrap();
    let pool = match &a { None => true, Some(a) => a.pooled.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) || a.from.is_none() || a.from.unwrap().0 > from_bought_m };
    if pool { dst.pooled = Some(JsNum(1.0)); }
    let Some(a) = a else { return };
    if let Some(af) = a.from { if dst.from.is_none_or(|d| af.0 < d.0) { dst.from = Some(af); } }
    let mut by_m: Vec<(f64, f64)> = Vec::new();
    for cf in [&dst.cf, &a.cf] {
        let mut i = 0;
        while i < cf.len() {
            let (m, v) = (cf[i].0, cf.get(i + 1).map_or(f64::NAN, |x| x.0));
            match by_m.iter_mut().find(|x| x.0 == m) { Some(x) => x.1 += v, None => by_m.push((m, v)) }
            i += 2;
        }
    }
    super::firmops::js_sort_by(&mut by_m, |x, y| x.0 - y.0);
    let mut out: Vec<JsNum> = Vec::new();
    for (m, v) in by_m { out.push(JsNum(m)); out.push(JsNum(round(v * 100.0) / 100.0)); }
    dst.cf = out;
    if a.stamp.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { dst.stamp = Some(JsNum(1.0)); }
    map.remove(from);
}

/// rivals.ts tickRivalAssembly.
pub fn tick_rival_assembly(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let Some(adj) = crate::state::ADJACENCY.with(|a| a.borrow().clone()) else { return };
    if s.month.0 % 3.0 != 1.0 { return; }
    // each site's folded lots (merged: child -> parent), in the merged table's order
    let mut kids: Vec<(String, Vec<String>)> = Vec::new();
    for (c, par) in s.merged.as_ref().map_or(Vec::new(), |m| m.0.iter().map(|(k, v)| (k.clone(), v.clone())).collect()) {
        match kids.iter_mut().find(|x| x.0 == par) { Some(x) => x.1.push(c), None => kids.push((par, vec![c])) }
    }
    let kids_of = |kids: &Vec<(String, Vec<String>)>, b: &str| kids.iter().find(|x| x.0 == b).map(|x| x.1.clone()).unwrap_or_default();
    let busy: Vec<String> = s.cityJobs.iter().flatten().map(|j| j.bbl.clone()).chain(s.cityPlans.iter().flatten().map(|pl| pl.bbl.clone())).collect();
    let listed: Vec<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
    for i in 0..s.rivals.len() {
        let r = &s.rivals[i];
        if r.failedM.is_some() { continue; }
        if mind::mind_of(s, r).build == BuildMode::None || r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { continue; }
        let dirt: Vec<String> = {
            let town = Town::new(s, p);
            r.bbls.iter().filter(|b| {
                if busy.contains(b) || listed.contains(b) || s.holdings.get(b).is_some() || s.developments.get(b).is_some()
                    || s.merged.as_ref().is_some_and(|m| m.get(b).is_some()) || s.cityLoans.as_ref().is_some_and(|m| m.get(b).is_some()) { return false; }
                town.rec(s, b).is_some_and(|rec| rec.class == AssetClass::Land && rec.lotArea.0 > 0.0)
            }).cloned().collect()
        };
        if dirt.len() < 2 { continue; }
        let mut pool: Vec<String> = dirt.clone();
        let mut seen: Vec<String> = Vec::new();
        for start in &dirt {
            if seen.contains(start) { continue; }
            let mut comp = vec![start.clone()];
            seen.push(start.clone());
            let mut k = 0;
            while k < comp.len() {
                let mut ds = vec![comp[k].clone()];
                ds.extend(kids_of(&kids, &comp[k]));
                for d in ds {
                    for n in adj.get(&d).cloned().unwrap_or_default() {
                        let root = s.merged.as_ref().and_then(|m| m.get(&n)).cloned().unwrap_or(n);
                        if pool.contains(&root) && !seen.contains(&root) { seen.push(root.clone()); comp.push(root); }
                    }
                }
                k += 1;
            }
            if comp.len() < 2 { continue; }
            let (apart, mut by_size) = {
                let town = Town::new(s, p);
                let m = super::land::market_of(&s.econ);
                let lp = super::value::LandPx::new(&s.econ, m.as_ref());
                let mut apart = 0.0;
                let mut by: Vec<(String, f64)> = Vec::new();
                for b in &comp { let rec = town.rec(s, b).unwrap(); apart += lp.value(&rec); by.push((b.clone(), rec.lotArea.0)); }
                (apart, by)
            };
            super::firmops::js_sort_by(&mut by_size, |a, b| { let d = b.1 - a.1; if d != 0.0 && !d.is_nan() { d } else if a.0 < b.0 { -1.0 } else { 1.0 } });
            let parent = by_size[0].0.clone();
            let children: Vec<String> = by_size[1..].iter().map(|x| x.0.clone()).collect();
            let deeds = comp.iter().fold(0.0, |a, b| a + 1.0 + kids_of(&kids, b).len() as f64);
            let cost = round((45_000.0 + 30_000.0 * deeds) * s.econ.costIdx.0);
            if s.rivals[i].cash.0 < cost { continue; }
            // ({ ...(s.merged ?? {}) }: an empty table where there was none)
            let before = Some(s.merged.clone().unwrap_or_else(JsMap::new));
            for c in &children {
                let m = s.merged.get_or_insert_with(JsMap::new);
                m.set(c, parent.clone());
                for k2 in kids_of(&kids, c) { m.set(&k2, parent.clone()); }
            }
            let (site, worth) = {
                let town = Town::new(s, p);
                let m = super::land::market_of(&s.econ);
                let lp = super::value::LandPx::new(&s.econ, m.as_ref());
                let site = town.rec(s, &parent).unwrap();
                let w = lp.value(&site);
                (site, w)
            };
            if worth < apart * 0.98 { s.merged = before; continue; }
            let month = s.month.0;
            {
                let r = &mut s.rivals[i];
                // (the city was asked about the lot alone; the whole site is another building)
                if let Some(a) = r.approved.as_mut() { a.remove(&parent); }
                r.cash = JsNum(r.cash.0 - cost);
                firmops::tag_rival_deed(month, r, "dev", cost, Some(&parent));
            }
            for c in &children {
                let bought = { let r = &s.rivals[i]; r.heldSince.as_ref().and_then(|h| h.get(c)).map_or(r.bornM.0, |v| v.0) };
                {
                    let r = &mut s.rivals[i];
                    let has = r.deedCf.as_ref().is_some_and(|m| m.get(c).is_some() || m.get(&parent).is_some());
                    if has { fold_deed_ledger(r.deedCf.get_or_insert_with(JsMap::new), c, &parent, bought); }
                }
                if month > 0.0 { let c0 = super::seller::drop_cost(&mut s.rivals[i], c, true); super::seller::add_cost(&mut s.rivals[i], &parent, c0, true); }
                { let mut r = s.rivals[i].clone(); firmops::forget_deed(Some(s), &mut r, c); s.rivals[i] = r; }
                let mut add = vec![c.clone()];
                add.extend(kids_of(&kids, c));
                match kids.iter_mut().find(|x| x.0 == parent) { Some(x) => x.1.extend(add), None => kids.push((parent.clone(), add)) }
                kids.retain(|x| &x.0 != c);
                pool.retain(|b| b != c);
            }
            s.rivals[i].bbls.retain(|b| !children.contains(b));
            let id = s.rivals[i].id.clone();
            let area = crate::fmt::to_locale_string(round(site.lotArea.0));
            firmops::log_firm(s, &id, FirmMove::Plan, format!("assembled {} lots at {} into one site of {area} sf", crate::fmt::number_to_string(deeds), site.address), Some(&parent), None);
            let near = { let town = Town::new(s, p); super::firmwinddown::stake_in(s, &town, &site, Some(&id)) };
            if near || deeds >= 4.0 {
                let text = format!("{} assembled {} lots at {} into one {area} sf site.", s.rivals[i].name, crate::fmt::number_to_string(deeds), site.address);
                s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
            }
        }
    }
}
