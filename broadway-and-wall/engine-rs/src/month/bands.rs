//! bands.ts: the street's space market by quality — `tickBands`, one month of
//! the ten bands of a class's street stock (their floor, their tenants, their
//! rent swings), with the band reads it takes (tenantMarket.ts `bandReadOut`,
//! `filteredBandReadOut`) and `believe`.
//!
//! Arrays are read as JavaScript reads them: past the end is undefined (NaN in
//! arithmetic, the default after `??`), and a write past the end grows the
//! array, its holes null (NaN here). A null in the state's JSON reads as NaN
//! here and as null there: at a `??` both take the default.
use crate::fmath::{exp, log, pow};
use crate::jsnum::{max, min};
use crate::state::types::{Comp, Econ, EconBandsEntry, EconLocBandsEntry, EconRentClimbEntry, EconRentFiltEntry};
use crate::state::{JsMap, JsNum};
use super::market::truthy;
use super::tables::{self as tb, get};

const NB: usize = tb::N_BANDS as usize;

/// value.ts bandCenter.
fn band_center(b: usize) -> f64 { b as f64 * 10.0 + 5.0 }
/// `a[i]`: undefined (NaN) past the end.
fn at(a: &[f64], i: usize) -> f64 { a.get(i).copied().unwrap_or(f64::NAN) }
/// `a[i] ?? d`: past the end, or null in the JSON, is the default.
fn at_or(a: &[f64], i: usize, d: f64) -> f64 { let v = at(a, i); if v.is_nan() { d } else { v } }
/// `a[i] = v`: past the end the array grows, its holes null.
fn put(a: &mut Vec<f64>, i: usize, v: f64) { if i >= a.len() { a.resize(i + 1, f64::NAN); } a[i] = v; }
/// A number used as an array index: Some only for a canonical index (an integer, 0 to 2^32 - 2).
fn index_of(x: f64) -> Option<usize> { if x >= 0.0 && x.fract() == 0.0 && x < 4294967295.0 { Some(x as usize) } else { None } }
fn nums(v: &[JsNum]) -> Vec<f64> { v.iter().map(|x| x.0).collect() }
fn js(v: &[f64]) -> Vec<JsNum> { v.iter().map(|&x| JsNum(x)).collect() }
fn sum(v: &[f64]) -> f64 { v.iter().fold(0.0, |a, x| a + x) }
/// `x ?? d` on a number read from the state.
fn or(x: Option<&JsNum>, d: f64) -> f64 { match x { Some(v) if !v.0.is_nan() => v.0, _ => d } }

/// moveOdds (bands.ts): the odds a tenant in space of quality `s_from` takes space of quality `s_to`.
pub fn move_odds(s_from: f64, dear_from: f64, s_to: f64, dear_to: f64) -> f64 {
    let d = (s_to - s_from) / 20.0;
    let near = exp(-0.5 * d * d);
    let bargain = 1.0 / (1.0 + exp(-log(max(1e-9, dear_from) / max(1e-9, dear_to)) / 0.06));
    near * bargain
}
fn band_odds(rent: &[f64], j: usize, i: usize) -> f64 { move_odds(band_center(j), at(rent, j), band_center(i), at(rent, i)) }

/// outWeight (bands.ts): who leaves first when the class sheds tenants.
fn out_weight(b: usize) -> f64 { 1.6 - 1.0 * band_center(b) / 100.0 }

/// recentre (bands.ts): the swings with evidence, re-centred to an evidence-weighted mean of one.
fn recentre(rent: &mut Vec<f64>, w: &[f64]) {
    let (mut a, mut ws) = (0.0, 0.0);
    for b in 0..NB { if at(w, b) > 0.0 { a += at(w, b) * at(rent, b); ws += at(w, b); } }
    if ws > 0.0 && a > 0.0 {
        let mu = a / ws;
        for b in 0..NB { if at(w, b) > 0.0 { let v = at(rent, b) / mu; put(rent, b, v); } }
    }
}

/// believe (bands.ts): each swing as far as its evidence goes (Buhlmann-Straub credibility).
fn believe(rent: &[f64], p: &[f64], w: &[f64]) -> Vec<f64> {
    let x: Vec<f64> = rent.iter().map(|&r| log(max(1e-9, r))).collect();
    let (mut ww, mut mx) = (0.0, 0.0);
    for b in 0..NB { if at(w, b) > 0.0 { ww += at(w, b); mx += at(w, b) * at(&x, b); } }
    if !(ww > 0.0) { return rent.to_vec(); }
    mx /= ww;
    let (mut disp, mut noise) = (0.0, 0.0);
    for b in 0..NB {
        if at(w, b) > 0.0 { disp += at(w, b) * pow(at(&x, b) - mx, 2.0); noise += at(w, b) * at_or(p, b, 0.0); }
    }
    let vhm = (disp - noise) / ww;
    rent.iter().enumerate().map(|(b, &r)| {
        if !(at(w, b) > 0.0) { return r; }
        let z = if vhm > 0.0 { vhm / (vhm + max(0.0, at_or(p, b, 0.0))) } else { 0.0 };
        exp(mx + z * (x[b] - mx))
    }).collect()
}

/// bandReadOut (tenantMarket.ts): each quality band's rent against the class, off the comps in the window.
fn band_read_out(list: &[Comp], idx: f64) -> Vec<Option<f64>> {
    let (mut sf, mut v) = (vec![0.0; NB], vec![0.0; NB]);
    for c in list {
        // `c.b >= 0 && c.b < nBands`, then `sf[c.b]`: a fractional band is a named property, read by no one
        if c.b.0 >= 0.0 && c.b.0 < NB as f64 {
            if let Some(b) = index_of(c.b.0) { sf[b] += c.sf.0; v[b] += c.nb.0 * c.sf.0; }
        }
    }
    sf.iter().enumerate().map(|(b, &x)| if x > 0.0 && idx > 0.0 { Some(v[b] / x / idx) } else { None }).collect()
}

/// filteredBandReadOut (tenantMarket.ts): each band's swing moved toward this month's signings by
/// how much evidence they are. `lp`: the address bands' variances (`P: "lP"`), else the quality bands'.
#[allow(clippy::too_many_arguments)]
fn filtered_band_read_out(list: &[Comp], idx: f64, rent_filt: &mut Option<JsMap<EconRentFiltEntry>>, k: &str, m: f64, prev: &[f64],
    key: &dyn Fn(&Comp) -> Option<f64>, off: &dyn Fn(&Comp) -> f64, lp: bool) -> Vec<Option<f64>> {
    let mut out = vec![None; NB];
    if !(idx > 0.0) { return out; }
    let filt = rent_filt.get_or_insert_with(JsMap::new);
    if filt.get(k).is_none() { filt.set(k, EconRentFiltEntry { P: JsNum(tb::RENT_Q), bP: None, lP: None, rgF: None, rgE: None, rgP: None, rgC: None }); }
    let st = filt.get_mut(k).unwrap();
    // (a renewal's usual gap to a new lease, as the index reads it: econ.rs filtered_read_out)
    let gap = st.rgE.map_or(0.0, |x| x.0);
    let slot = if lp { &mut st.lP } else { &mut st.bP };
    let mut bp = nums(slot.get_or_insert_with(|| vec![JsNum(tb::RENT_Q); NB]));
    let mut rv = 1e-4;
    if list.len() > 1 {
        let ys: Vec<f64> = list.iter().map(|c| log(c.e.0)).collect();
        let my = sum(&ys) / ys.len() as f64;
        rv = max(1e-4, ys.iter().fold(0.0, |a, &b| a + (b - my) * (b - my)) / (ys.len() - 1) as f64);
    }
    for b in 0..NB {
        let v = at_or(&bp, b, tb::RENT_Q) + tb::RENT_Q;
        put(&mut bp, b, v);
        let hit = |c: &&Comp| key(c) == Some(b as f64) && c.m.0 == m;
        let obs: Vec<&Comp> = list.iter().filter(hit).collect();
        if obs.is_empty() || !(at(prev, b) > 0.0) { continue; }
        let n = obs.len() as f64;
        let y = obs.iter().fold(0.0, |a, c| a + log(max(1e-9, c.nb.0) / idx) - off(c) - if c.r.is_some_and(|r| truthy(r.0)) { gap } else { 0.0 }) / n;
        let kk = bp[b] / (bp[b] + rv / n);
        bp[b] = (1.0 - kk) * bp[b];
        let p0 = prev[b];
        out[b] = Some(exp(log(p0) + kk * (y - log(p0))));
    }
    *slot = Some(js(&bp));
    out
}

/// HOW FAR RENTS CLIMB WITH THE PLACE, READ OFF THE NEW LEASES. The formula charges a shop the full step for its address and its frontage: a
/// place worth twice another is quoted at twice the rent. Leases do not sign so. A firm's worth for a place rises with the log of it, and few
/// firms have the budget for the best, so over three towns and six years (573 leases) a place worth twice as much signed for 1.3 to 1.5 times
/// the rent, and the best corners stood empty for years at a "market rent" nobody paid. An appraiser reads that climb off the
/// leases signed, and so does this: the line through each new lease's rent over its quoted rent against its place's worth, moved as far as the
/// month's leases are evidence (the same filter as the bands). It turns about the average place of every lease read so
/// far, so the going rent stays where it was: one month's two or three leases are no average. `first` reads the whole window: a street that has
/// none yet, or a save from before.
pub fn read_climb(e: &mut Econ, k: &str, m: f64) {
    if !super::tenantmkt::own_budgets(k) { return; }
    let idx = e.effRentIdx.as_ref().and_then(|x| x.get(k)).map_or(0.0, |v| v.0);
    let Some(list) = e.comps.as_ref().and_then(|c| c.get(k)) else { return };
    if !(idx > 0.0) || list.len() < 2 { return; }
    let was = e.rentClimb.as_ref().and_then(|c| c.get(k)).cloned();
    let new: Vec<(f64, f64, f64)> = list.iter().filter(|c| c.m.0 > m - tb::RENT_COMP_WINDOW_M && !c.r.is_some_and(|r| truthy(r.0)) && c.e.0 > 0.0)
        .filter_map(|c| Some((c.m.0, c.g?.0, log(c.e.0 / idx)))).collect();
    if new.len() < 2 { return; }
    let ys: Vec<f64> = list.iter().map(|c| log(max(1e-9, c.e.0))).collect();
    let my = sum(&ys) / ys.len() as f64;
    let rv = max(1e-4, ys.iter().fold(0.0, |a, &y| a + (y - my) * (y - my)) / (ys.len() - 1) as f64);
    let n = new.len() as f64;
    let (mg, mr) = (new.iter().fold(0.0, |a, x| a + x.1) / n, new.iter().fold(0.0, |a, x| a + x.2) / n);
    // (before any was read the climb may be as far off as one lease stands from another)
    let first = was.is_none();
    let was = was.unwrap_or(EconRentClimbEntry { by: JsNum(1.0), at: JsNum(0.0), n: JsNum(0.0), P: JsNum(rv) });
    let p = was.P.0 + tb::RENT_Q;
    let (mut span, mut with, mut places, mut read) = (0.0, 0.0, was.at.0 * was.n.0, was.n.0);
    for x in new.iter().filter(|x| first || x.0 == m) { span += (x.1 - mg) * (x.1 - mg); with += (x.1 - mg) * (x.2 - mr); places += x.1; read += 1.0; }
    let kk = if span > 0.0 { p / (p + rv / span) } else { 0.0 };
    let by = if span > 0.0 { was.by.0 + kk * with / span } else { was.by.0 };
    e.rentClimb.get_or_insert_with(JsMap::new).set(k, EconRentClimbEntry { by: JsNum(by), at: JsNum(places / read), n: JsNum(read), P: JsNum((1.0 - kk) * p) });
}

/// locBandsFor (bands.ts): the class's location swings, opened at one.
fn loc_bands_for<'a>(loc: &'a mut Option<JsMap<EconLocBandsEntry>>, k: &str) -> &'a mut EconLocBandsEntry {
    let all = loc.get_or_insert_with(JsMap::new);
    if all.get(k).is_none() { all.set(k, EconLocBandsEntry { rent: vec![JsNum(1.0); NB], w: vec![JsNum(0.0); NB], read: None }); }
    all.get_mut(k).unwrap()
}

/// tickBands (bands.ts): one month of the street by quality for class `k`.
pub fn tick_bands(e: &mut Econ, k: &str, month: Option<f64>) {
    let pn = e.playerNow.as_ref();
    let p_sf = or(pn.and_then(|p| p.sf.get(k)), 0.0);
    let p_occ = or(pn.and_then(|p| p.occ.get(k)), 0.0);
    let street_stock = max(1.0, e.stock.get(k).map_or(f64::NAN, |v| v.0) - p_sf);
    let street_occ = max(0.0, min(street_stock, e.occupied.get(k).map_or(f64::NAN, |v| v.0) - p_occ));
    let stamp = e.bandStamp.as_ref().and_then(|s| s.get(k));
    let share: Vec<f64> = stamp.map_or_else(|| tb::DEFAULT_SHARE.to_vec(), |s| nums(&s.share));
    let stamp_prem = stamp.map(|s| nums(&s.prem));
    let bands = e.bands.get_or_insert_with(JsMap::new);
    if bands.get(k).is_none() {
        let stock: Vec<f64> = share.iter().map(|x| x * street_stock).collect();
        let f = street_occ / street_stock;
        let occ: Vec<f64> = stock.iter().map(|&v| min(v, v * f)).collect();
        let prem = stamp_prem.clone().unwrap_or_else(|| (0..share.len()).map(|b| 0.6 + 0.8 * band_center(b) / 100.0).collect());
        bands.set(k, EconBandsEntry { stock: js(&stock), occ: js(&occ), rent: vec![JsNum(1.0); NB], prem: js(&prem), m: None, read: None });
    }
    let bke = bands.get_mut(k).unwrap();
    if let Some(p) = &stamp_prem { bke.prem = js(p); }
    let mut stock = nums(&bke.stock);
    let mut occ = nums(&bke.occ);
    let mut rent = nums(&bke.rent);
    let mut bk_m = bke.m.map(|v| v.0);

    // the street's rolls say which floors are let
    let from_rolls: Option<(Vec<f64>, Vec<f64>)> = if k == "multifamily" {
        e.flatBands.as_ref().map(|f| (nums(&f.stock), nums(&f.occ)))
    } else {
        e.streetSpace.as_ref().and_then(|s| s.get(k)).and_then(|s| s.byBand.as_ref()).map(|f| (nums(&f.stock), nums(&f.occ)))
    };
    match from_rolls.filter(|(s, _)| sum(s) > 0.0) {
        Some((fs, fo)) => {
            let st = sum(&fs);
            let oc = sum(&fo);
            for b in 0..NB {
                put(&mut stock, b, at(&fs, b) * street_stock / st);
                let v = if oc > 0.0 { min(stock[b], at(&fo, b) * street_occ / oc) } else { 0.0 };
                put(&mut occ, b, v);
            }
        }
        None => {
            // 1. STOCK
            let tier_m = e.tierCtx.as_ref().map(|t| t.month.0);
            let same = match (bk_m, tier_m) { (None, None) => true, (Some(a), Some(b)) => a == b, _ => false };
            let mut target: Vec<f64>;
            if !same {
                target = share.iter().map(|x| x * street_stock).collect();
                bk_m = tier_m;
            } else {
                target = stock.clone();
                let mut d = street_stock - sum(&target);
                if d > 0.0 { let v = at(&target, 7) + d; put(&mut target, 7, v); }
                let mut b = 0;
                while b < NB && d < 0.0 {
                    let cut = min(at(&target, b), -d);
                    let v = at(&target, b) - cut; put(&mut target, b, v);
                    d += cut;
                    b += 1;
                }
            }
            let mut carry = 0.0;
            for b in (0..NB).rev() {
                let d = at(&target, b) - at(&stock, b);
                if d < 0.0 && at(&stock, b) > 0.0 {
                    let leave = at(&occ, b) * min(1.0, -d / at(&stock, b));
                    let v = at(&occ, b) - leave; put(&mut occ, b, v);
                    carry += leave;
                }
            }
            let grow: Vec<f64> = target.iter().enumerate().map(|(b, &x)| max(0.0, x - at(&stock, b))).collect();
            let grow_sum = sum(&grow);
            for b in 0..NB {
                put(&mut stock, b, at(&target, b));
                if grow_sum > 0.0 { let v = at(&occ, b) + carry * at(&grow, b) / grow_sum; put(&mut occ, b, v); }
            }
            if !(grow_sum > 0.0) && carry > 0.0 { let v = at(&occ, 0) + carry; put(&mut occ, 0, v); }

            // 2. THE CLASS'S NET ABSORPTION, distributed
            let mut delta = street_occ - sum(&occ);
            if delta > 0.0 {
                let mut pass = 0;
                while pass < 3 && delta > 1.0 {
                    let room: Vec<f64> = stock.iter().enumerate().map(|(b, &x)| max(0.0, x * 0.985 - at(&occ, b))).collect();
                    let room_sum = sum(&room);
                    if !(room_sum > 0.0) { break; }
                    let take = min(delta, room_sum);
                    for b in 0..NB { let v = at(&occ, b) + take * at(&room, b) / room_sum; put(&mut occ, b, v); }
                    delta -= take;
                    pass += 1;
                }
            } else if delta < 0.0 {
                let w: Vec<f64> = occ.iter().enumerate().map(|(b, &o)| o * out_weight(b)).collect();
                let w_sum = sum(&w);
                let mut b = 0;
                while b < NB && w_sum > 0.0 {
                    let v = max(0.0, at(&occ, b) + delta * at(&w, b) / w_sum); put(&mut occ, b, v);
                    b += 1;
                }
            }

            // 3. THE MOVES
            let turn = get(tb::GROSS_TURNOVER, k).unwrap_or(0.0) / 12.0;
            if turn > 0.0 {
                let p = e.playerNow.as_ref().and_then(|p| p.band.as_ref()).and_then(|b| b.get(k));
                let vac_s: Vec<f64> = stock.iter().enumerate().map(|(b, &x)| max(0.0, x * 0.985 - at(&occ, b))).collect();
                let vac_p: Vec<f64> = match p {
                    Some(p) => { let po = nums(&p.occ); p.sf.iter().enumerate().map(|(b, x)| max(0.0, x.0 - at(&po, b))).collect() }
                    None => vec![0.0; NB],
                };
                let (mut moved, mut arrive) = (vec![0.0; NB], vec![0.0; NB]);
                for j in 0..NB {
                    let lookers = at(&occ, j) * turn;
                    if !(lookers > 0.0) { continue; }
                    let mut w_all = 0.0;
                    let mut w = vec![0.0; NB];
                    for i in 0..NB {
                        let odds = band_odds(&rent, j, i);
                        w[i] = odds * (at(&vac_s, i) + at(&vac_p, i));
                        w_all += w[i];
                    }
                    if !(w_all > 0.0) { continue; }
                    for i in 0..NB {
                        if i == j || !(w[i] > 0.0) { continue; }
                        let go = lookers * w[i] / w_all;
                        let to_street = go * at(&vac_s, i) / max(1e-9, at(&vac_s, i) + at(&vac_p, i));
                        moved[j] += to_street; arrive[i] += to_street;
                    }
                }
                for b in 0..NB {
                    let room = max(0.0, at(&stock, b) * 0.985 - (at(&occ, b) - moved[b]));
                    let v = at(&occ, b) - moved[b] + min(room, arrive[b]); put(&mut occ, b, v);
                }
            }

            // exactness: the bands hold the street's tenants, to the foot
            let sum_occ = sum(&occ);
            if sum_occ > 0.0 {
                for b in 0..NB { let v = max(0.0, min(at(&stock, b), at(&occ, b) * street_occ / sum_occ)); put(&mut occ, b, v); }
            }
        }
    }

    // 4. RENT
    let mut fresh = vec![false; NB];
    if k != "multifamily" && e.streetRolls.is_some() {
        if let Some(m) = month { read_climb(e, k, m); }
        let mut l_rent = nums(&loc_bands_for(&mut e.locBands, k).rent);
        // (a lease's part of the climb is not its band's)
        let climb = e.rentClimb.as_ref().and_then(|c| c.get(k)).map(|c| (c.by.0 - 1.0, c.at.0));
        let up = |c: &Comp| match (climb, c.g) { (Some((by, at)), Some(g)) => by * (g.0 - at), _ => 0.0 };
        let empty: Vec<Comp> = Vec::new();
        let list: &[Comp] = e.comps.as_ref().and_then(|c| c.get(k)).map_or(&empty[..], |v| &v[..]);
        let idx = e.effRentIdx.as_ref().and_then(|m| m.get(k)).map_or(0.0, |v| v.0);
        // `e.effRentIdx?.[k] ?? 0`: a null reads as the default
        let idx = if idx.is_nan() { 0.0 } else { idx };
        let ro = band_read_out(list, idx);
        let fr = month.map(|m| {
            let l_off = |c: &Comp| match c.lb { Some(lb) => log(max(1e-9, index_of(lb.0).map_or(1.0, |i| at_or(&l_rent, i, 1.0)))), None => 0.0 } + up(c);
            filtered_band_read_out(list, idx, &mut e.rentFilt, k, m, &rent, &|c| Some(c.b.0), &l_off, false)
        });
        for b in 0..NB {
            let Some(v) = ro[b] else { continue };
            if !(v > 0.0) { continue; }
            let f = match &fr { Some(fr) => fr[b], None => Some(v) };
            if let Some(f) = f { if f > 0.0 { put(&mut rent, b, max(0.2, f)); } }
            fresh[b] = true;
        }
        if let Some(m) = month {
            let off = |c: &Comp| log(max(1e-9, index_of(c.b.0).map_or(1.0, |i| at_or(&rent, i, 1.0)))) + up(c);
            let fl = filtered_band_read_out(list, idx, &mut e.rentFilt, k, m, &l_rent, &|c| c.lb.map(|v| v.0), &off, true);
            for b in 0..NB { if let Some(v) = fl[b] { if v > 0.0 { put(&mut l_rent, b, max(0.2, v)); } } }
            // the evidence behind each address band: the feet signed there in the window
            let mut w = vec![0.0; NB];
            for c in list {
                let Some(lb) = c.lb else { continue };
                // `L.w[c.lb] += c.sf`: a fractional or negative band is a named property, read by no one
                if let Some(i) = index_of(lb.0) { let v = at(&w, i) + c.sf.0; put(&mut w, i, v); }
            }
            recentre(&mut l_rent, &w);
            let l = loc_bands_for(&mut e.locBands, k);
            l.rent = js(&l_rent);
            l.w = js(&w);
        } else {
            loc_bands_for(&mut e.locBands, k).rent = js(&l_rent);
        }
    } else {
        let px: Option<Vec<f64>> = if k == "multifamily" { e.flatBands.as_ref().and_then(|f| f.px.as_ref()).map(|v| nums(v)) } else { None };
        for b in 0..NB {
            // `px?.[b] === undefined`
            let Some(pxb) = px.as_ref().and_then(|p| p.get(b).copied()) else { continue };
            if !(at(&stock, b) > 0.0) { continue; }
            let want = max(0.2, at(&rent, b) * exp(pxb));
            let v = at(&rent, b) + (want - at(&rent, b)) / tb::BAND_RENT_TAU; put(&mut rent, b, v);
            fresh[b] = true;
        }
        let fb = if k == "multifamily" { e.flatBands.as_ref() } else { None };
        if let Some((px_l, w_l)) = fb.and_then(|f| Some((nums(f.pxL.as_ref()?), nums(f.wL.as_ref()?)))) {
            let l = loc_bands_for(&mut e.locBands, k);
            let mut l_rent = nums(&l.rent);
            for b in 0..NB {
                if !(at(&w_l, b) > 0.0) { continue; }
                let want = max(0.2, at(&l_rent, b) * exp(at(&px_l, b)));
                let v = at(&l_rent, b) + (want - at(&l_rent, b)) / tb::BAND_RENT_TAU; put(&mut l_rent, b, v);
            }
            recentre(&mut l_rent, &w_l);
            l.rent = js(&l_rent);
            l.w = js(&w_l);
        }
    }
    let fr_at = |b: usize| fresh.get(b).copied().unwrap_or(false);
    let occ_w = occ.iter().enumerate().fold(0.0, |a, (b, &v)| a + if fr_at(b) { v } else { 0.0 });
    let mean = if occ_w > 0.0 { occ.iter().enumerate().fold(0.0, |a, (b, &o)| a + if fr_at(b) { o * at(&rent, b) } else { 0.0 }) / occ_w } else { 1.0 };
    if mean > 0.0 { for b in 0..NB { if fresh[b] { let v = at(&rent, b) / mean; put(&mut rent, b, v); } } }

    // 5. WHAT THE RENTS READ
    let st = if k != "multifamily" { e.rentFilt.as_ref().and_then(|r| r.get(k)) } else { None };
    let bke = e.bands.as_mut().unwrap().get_mut(k).unwrap();
    bke.read = st.and_then(|s| s.bP.as_ref()).map(|bp| js(&believe(&rent, &nums(bp), &stock)));
    bke.stock = js(&stock);
    bke.occ = js(&occ);
    bke.rent = js(&rent);
    bke.m = bk_m.map(JsNum);
    if let Some(l) = e.locBands.as_mut().and_then(|m| m.get_mut(k)) {
        l.read = st.and_then(|s| s.lP.as_ref()).map(|lp| js(&believe(&nums(&l.rent), &nums(lp), &nums(&l.w))));
    }
}
