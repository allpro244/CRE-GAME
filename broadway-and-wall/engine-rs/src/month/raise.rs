//! DEAL-BY-DEAL RAISES at the month's close (raise.ts `tickRaises`, `closeRaise`; investors.ts `circleMonth`,
//! `commitHazard`, `circleNoise`, `relationshipFactor`, `streetPercentile`, `committedTotal`).

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::lots;

fn committed_total(r: &Raise) -> f64 { r.committed.0.iter().fold(0.0, |a, (_, v)| a + v.0) }
/// investors.ts commitHazard: the share of the remaining need a source soft-circles this month.
fn commit_hazard(src: &str, pct: f64) -> f64 { let p = max(0.0, min(1.0, pct)); if src == "ff" { 0.30 + 0.25 * p } else { 0.12 + 0.45 * p } }
/// investors.ts relationshipFactor: a source that made money with the sponsor comes back keener; one that lost, slower.
fn relationship_factor(s: &GameState, src: &str) -> f64 {
    if src == "ff" { return 1.0; }
    let (mut best, mut lost) = (0.0, false);
    for c in s.synClosed.as_deref().unwrap_or(&[]) {
        let had = c.sources.as_ref().and_then(|x| x.get(src)).is_some_and(|v| v.0 != 0.0 && !v.0.is_nan());
        if s.month.0 - c.closedM.0 > 120.0 || !had || !(c.lpIn.0 > 0.0) { continue; }
        let m = c.lpOut.0 / c.lpIn.0;
        if m < 1.0 || c.misconduct == Some(true) { lost = true; }
        best = max(best, m);
    }
    if lost { 0.3 } else { 1.0 + min(0.5, max(0.0, best - 1.0)) }
}
/// investors.ts streetPercentile: the player's place on the street, 0 (last) to 1 (#1).
fn street_percentile(s: &GameState) -> f64 {
    let (rank, of) = super::reputation::street_place(s);
    if of <= 1.0 { 1.0 } else { max(0.0, min(1.0, (of - rank) / (of - 1.0))) }
}
/// reputation.ts scaleMult.
fn scale_mult(s: &GameState) -> f64 {
    let rep = s.reputation.as_ref();
    super::investors::scale_at(rep.and_then(|r| r.sizeRank).map(|v| v.0), rep.map_or(0.0, |r| r.of.0))
}
/// proforma.ts devMix: one use whole, or a mixed stack (the scheme's own, normalised, or the default).
fn dev_mix(use_: &str, custom: Option<&JsMap<JsNum>>) -> JsMap<JsNum> {
    let mut m = JsMap::new();
    if use_ != "mixed" { m.set(use_, JsNum(1.0)); return m; }
    match custom {
        Some(c) => super::devplan::normalize_mix(c),
        None => { for (k, v) in [("retail", 0.15), ("office", 0.45), ("multifamily", 0.40)] { m.set(k, JsNum(v)); } m }
    }
}

/// raise.ts tickRaises: each open raise collects a month of soft circles; a full one closes now, an expired one
/// closes small or fails.
pub fn tick_raises(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let Some(raises) = s.raises.as_ref() else { return };
    let keys: Vec<String> = raises.keys().map(|k| k.to_string()).collect();
    for bbl in keys {
        if s.holdings.get(&bbl).is_none() || s.developments.get(&bbl).is_some() { s.raises.as_mut().unwrap().remove(&bbl); continue; }
        if s.raises.as_ref().unwrap().get(&bbl).unwrap().filed.is_none() {
            let mut snap = lots::TownSnap::new(s, p);
            let lot = lots::resolve_rec(p, s, &mut snap, &bbl).map_or(0.0, |r| r.lotArea.0);
            let r = s.raises.as_ref().unwrap().get(&bbl).unwrap();
            let mix: Option<JsMap<JsNum>> = r.job.custom.as_ref().and_then(|c| c.get("mix")).and_then(|v| serde_json::from_value(serde_json::to_value(v).ok()?).ok());
            let filed = super::supply::programme_sf(lot * r.job.coverage.0 * r.job.floors.0, &dev_mix(&r.job.r#use, mix.as_ref()));
            s.raises.as_mut().unwrap().get_mut(&bbl).unwrap().filed = Some(filed);
        }
        let band = super::fundraise::player_band(s);
        let ff = super::fundraise::ff_available(s);
        let reach = scale_mult(s);
        let sources = super::investors::open_sources(s, band, ff, reach);
        let pct = street_percentile(s);
        // investors.ts circleMonth
        for (id, left) in sources {
            let (target, need, room, appeal) = {
                let r = s.raises.as_ref().unwrap().get(&bbl).unwrap();
                (r.target.0, r.target.0 - committed_total(r), max(0.0, left - r.committed.get(id).map_or(0.0, |v| v.0)), r.appeal.map_or(1.0, |v| v.0))
            };
            if !(need > 0.0) { break; }
            if !(room > 0.0) { continue; }
            let cap = min(need, room);
            let hz = min(0.95, commit_hazard(id, pct) * relationship_factor(s, id) * appeal * scale_mult(s));
            let noise = 0.85 + 0.3 * super::nation::draw(s, "capital");
            let c = min(cap, round(target * hz * noise));
            if c > 0.0 {
                let r = s.raises.as_mut().unwrap().get_mut(&bbl).unwrap();
                let was = r.committed.get(id).map_or(0.0, |v| v.0);
                r.committed.set(id, JsNum(was + c));
            }
        }
        let r = s.raises.as_ref().unwrap().get(&bbl).unwrap();
        let full = committed_total(r) >= r.target.0;
        if !full && s.month.0 < r.deadlineM.0 { continue; }
        close_raise(s, p, &bbl);
    }
}

/// raise.ts closeRaise: what is circled (up to the target) comes in and the job breaks ground with it, or it fails.
pub fn close_raise(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> bool {
    let r = s.raises.as_ref().unwrap().get(bbl).unwrap().clone();
    let addr = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl).map_or_else(|| bbl.to_string(), |x| x.address) };
    let have = committed_total(&r);
    let amt = min(r.target.0, have);
    let (mut closed, mut why) = (false, String::new());
    if amt >= 0.5 * r.target.0 {
        let scale = if have > 0.0 { amt / have } else { 0.0 };
        let mut src: Vec<(String, f64)> = Vec::new();
        for (k, v) in &r.committed.0 { if v.0 != 0.0 && !v.0.is_nan() { src.push((k.clone(), round(v.0 * scale))); } }
        match start_raised_job(s, p, bbl, &r.job, amt, &src) { Ok(()) => closed = true, Err(e) => why = e }
    } else {
        why = format!("investors promised only {} of {}, and it needs at least half", money(have), money(r.target.0));
    }
    s.raises.as_mut().unwrap().remove(bbl);
    let text = if closed {
        let took = s.syndications.as_ref().and_then(|x| x.get(bbl)).map_or(amt, |w| w.lpCommit.0);
        let mo = s.month.0 - r.openedM.0;
        format!("Raise complete: {addr}, {}{} in {} month{}. Building has started.", money(took), if took < r.target.0 { format!(" of {}", money(r.target.0)) } else { String::new() },
            crate::fmt::number_to_string(mo), if mo == 1.0 { "" } else { "s" })
    } else {
        format!("Raise failed at {addr}: {}. The {} legal fee is lost.", why.trim_end_matches('.'), money(r.legal.0))
    };
    let kind = if closed { NewsItemKind::Deal } else { NewsItemKind::Warn };
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
    closed
}

/// dev.ts startDevelopment(s, parcels, bbl, job…, { ...job.custom, syndicate: { outside, sources, clamp: true, pitch } }): the
/// raised job breaks ground on a copy, which the state takes over (adoptState), or the reason it cannot. The custom
/// fields and the sources cross in their written order (an action reads a mix's order from its argument text). A
/// raise's pitch is not in the state's type (investors.ts Raise.job), so it crosses as absent: conservative.
fn start_raised_job(s: &mut GameState, _p: &JsMap<ParcelRecord>, bbl: &str, job: &RaiseJob, outside: f64, src: &[(String, f64)]) -> Result<(), String> {
    let mut sources = JsMap::new();
    for (k, v) in src { sources.set(k, JsNum(*v)); }
    let mut custom: JsMap<serde_json::Value> = job.custom.clone().unwrap_or_default();
    let syn = format!("{{\"outside\":{},\"sources\":{},\"clamp\":true}}", serde_json::to_string(&JsNum(outside)).unwrap(), serde_json::to_string(&sources).unwrap());
    custom.set("syndicate", serde_json::Value::Null);
    let custom_text = serde_json::to_string(&custom).unwrap().replacen("\"syndicate\":null", &format!("\"syndicate\":{syn}"), 1);
    let text = format!("[{},{},{},{},{},{},{},{},{}]",
        serde_json::to_string(bbl).unwrap(), serde_json::to_string(&job.r#use).unwrap(), serde_json::to_string(&job.floors).unwrap(),
        serde_json::to_string(&job.coverage).unwrap(), serde_json::to_string(&job.contract).unwrap(), serde_json::to_string(&job.ltc).unwrap(),
        custom_text, serde_json::to_string(&job.lender).unwrap(), serde_json::to_string(&job.spec).unwrap());
    let mut next = s.clone();
    let o = crate::actions::with_raw_args(&text, |args| crate::actions::dev::start_development(&mut next, args));
    match o.err { Some(e) => Err(e), None => { *s = next; Ok(()) } }
}
