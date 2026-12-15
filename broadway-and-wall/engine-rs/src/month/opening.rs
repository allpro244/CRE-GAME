//! The month's own lines between its steps (sim.ts tickMonthSteps): the player's space counted for the city
//! (sim.ts playerSpace → econ.playerNow) and a quarter's foreclosure wave said once (sim.ts distressWaveNews,
//! with history.ts distressTally).
use crate::fmt::number_to_string;
use crate::jsnum::{max, min};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{resolve_rec, use_rentable_sf, TownSnap};
use super::tables as T;

const CLASSES: [&str; 4] = ["office", "retail", "multifamily", "industrial"];
fn ci(k: &str) -> Option<usize> { CLASSES.iter().position(|c| *c == k) }

/// sim.ts playerSpace: the player's let and lettable space by class and by quality band.
pub fn player_space(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let nb = T::N_BANDS as usize;
    let mut occ = [0.0f64; 4];
    let mut sf = [0.0f64; 4];
    let mut bsf = vec![vec![0.0f64; nb]; 4];
    let mut bocc = vec![vec![0.0f64; nb]; 4];
    let mut snap = TownSnap::new(s, p);
    let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
    for b in &keys {
        if s.developments.get(b).is_some() { continue; }
        let Some(rec) = resolve_rec(p, s, &mut snap, b) else { continue };
        if !(rec.bldgArea.0 > 0.0) { continue; }
        let h = s.holdings.get(b).unwrap();
        let cond = h.condIdx.map(|v| v.0);
        let b_of = |k: &str| min(T::N_BANDS - 1.0, (super::rent::overall_score(&rec, &s.econ, Some(k), cond) / 10.0).floor()) as usize;
        for (i, k) in CLASSES.iter().enumerate() {
            let r = use_rentable_sf(&rec, k);
            if !(r > 0.0) { continue; }
            let bi = b_of(k);
            sf[i] += r; bsf[i][bi] += r;
            if *k == "multifamily" {
                let o = r * max(0.0, min(1.0, h.occ.map_or(0.0, |v| v.0)));
                occ[i] += o; bocc[i][bi] += o;
            }
        }
        for t in &h.tenants {
            let k = t.r#use.map_or(rec.class.as_str(), |u| u.as_str());
            let Some(i) = ci(k) else { continue };
            if k == "multifamily" { continue; }
            let v = max(0.0, t.sf.0);
            occ[i] += v; bocc[i][b_of(k)] += v;
        }
    }
    let mut o = JsMap::new(); let mut f = JsMap::new(); let mut band = JsMap::new();
    for (i, k) in CLASSES.iter().enumerate() {
        o.set(k, JsNum(occ[i]));
        f.set(k, JsNum(sf[i]));
        band.set(k, EconPlayerNowBandEntry { sf: bsf[i].iter().map(|v| JsNum(*v)).collect(), occ: bocc[i].iter().map(|v| JsNum(*v)).collect() });
    }
    s.econ.playerNow = Some(EconPlayerNow { occ: o, sf: f, band: Some(band) });
}

/// history.ts distressTally: buildings back to their lenders, firms failed, banks closed, in the last `months`.
pub(crate) fn distress_tally(s: &GameState, months: f64) -> (f64, f64, f64) {
    let since = s.month.0 - months;
    let mut defaults = 0.0;
    for (_, log) in s.propertyLog.iter().flat_map(|m| m.0.iter()) {
        for e in log { if e.kind == PropertyEventKind::Default && e.m.0 > since { defaults += 1.0; } }
    }
    let firms = s.rivals.iter().filter(|r| r.failedM.is_some_and(|m| m.0 > since) && r.endReason == Some(RivalEndReason::Failed)).count() as f64;
    let banks = s.bankFails.iter().flatten().filter(|b| b.m.0 > since).count() as f64;
    (defaults, firms, banks)
}

/// sim.ts distressWaveNews.
pub fn distress_wave_news(s: &mut GameState) {
    if s.month.0 % 3.0 != 0.0 { return; }
    let (defaults, firms, banks) = distress_tally(s, 3.0);
    let quiet = s.month.0 - s.distressWaveM.map_or(-999.0, |v| v.0) >= 12.0;
    if !(defaults >= 5.0 && quiet) { return; }
    s.distressWaveM = Some(s.month);
    let pl = |n: f64| if n == 1.0 { "" } else { "s" };
    let text = format!("A foreclosure wave: {} buildings went back to their lenders this quarter{}{}. Receiver sales ahead; see the distress board.",
        number_to_string(defaults),
        if firms != 0.0 { format!(", {} firm{} went under", number_to_string(firms), pl(firms)) } else { String::new() },
        if banks != 0.0 { format!(" and {} bank{} closed", number_to_string(banks), pl(banks)) } else { String::new() });
    super::fund::news(s, NewsItemKind::Warn, text);
}
