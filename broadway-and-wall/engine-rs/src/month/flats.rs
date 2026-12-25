//! streetRolls.ts `tickStreetFlats`: the street's flats for a month. Each
//! block's book (`e.flatRolls`) re-prices its ask on its own lettings
//! (`readFlats`), renews or loses its due leases, and lets to the town's
//! renters in proportion to its pull; or, once the household register runs,
//! only posts its pull and ask for the households to choose. With its
//! helpers: market.ts `recordDeal` and `priceLevel12`, absorption.ts
//! `staleDiscount`, citygov.ts `renewalAsk`, rivals.ts `gradeOf`, letRecord.ts
//! `noteLet`, and the bands the flats are read in (`measureFlatBands`).
//!
//! streetRolls.ts's `growing` (the opening's fill) is streetmonth.rs's
//! `opening()`: set only while the opening street is grown (creation/
//! street_open.rs). Its guard for one book under two keys cannot arise in a
//! state read from JSON.
use crate::fmath;
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{fixed, max, min, round, to_uint32};
use crate::state::types::{EconDealsEntryItem, EconFlatBands, EconRentPathEntry, FlatRollLItem, GameState, LetRecord, ParcelRecord, WhyEventA};
use crate::state::{JsMap, JsNum};
use super::econ::turnover_yr;
use super::{heldviews, land, lanes, lots, value};
use super::nation::draw;
use super::rent;
use super::stamps::street_cond_idx_at;
use super::tables as T;
use super::why::{why, Ev};

const MF_LEASEUP: f64 = 0.08;
const NB: usize = 10;
fn nz(x: f64) -> f64 { if x.is_nan() { 0.0 } else { x } }
fn or(x: Option<JsNum>, d: f64) -> f64 { match x { Some(v) if !v.0.is_nan() => v.0, _ => d } }
fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }

/// hashU (streetRolls.ts): a uniform from a key.
fn hash_u(seed: f64, key: &str) -> f64 {
    let mut h: u32 = 2166136261u32 ^ to_uint32(seed);
    for c in key.encode_utf16() { h ^= c as u32; h = h.wrapping_mul(16777619); }
    h ^= h >> 15; h = h.wrapping_mul(0x2c1b3c6d); h ^= h >> 12;
    h as f64 / 4294967296.0
}
/// privately: runs `f` on a "leasing" stream seeded from the key; the world's streams come back after.
pub(super) fn privately(s: &mut GameState, key: &str, f: impl FnOnce(&mut GameState)) {
    let saved = s.rng;
    let saved_streams = s.streams.clone();
    let seed = max(1.0, (hash_u(s.seed.0, key) * 4294967295.0).floor());
    s.rng = JsNum(seed);
    if let Some(st) = s.streams.as_mut() { st.set("leasing", JsNum(seed)); }
    f(s);
    s.rng = saved;
    if saved_streams.is_some() { s.streams = saved_streams; }
}

/// absorption.ts staleDiscount: the markdown on space dark more than a year.
pub fn stale_discount(dark_ms: f64) -> f64 {
    let yrs = nz(dark_ms) / 12.0;
    if yrs < 1.0 { return 1.0; }
    1.0 - 0.25 * (1.0 - super::pows::pow(0.5, (yrs - 1.0) / 2.0))
}
/// market.ts priceLevel12: the price level's change over the last year.
pub fn price_level12(s: &GameState) -> f64 {
    let e = &s.econ;
    let h = if e.history.len() >= 12 { e.history.get(e.history.len() - 12) } else { None };
    if let Some(h) = h {
        if truthy(h.cpiXS) { return or(e.cpiXS, 1.0) / h.cpiXS.unwrap().0 - 1.0; }
        if truthy(h.cpi) { return or(e.cpi, 1.0) / h.cpi.unwrap().0 - 1.0; }
    }
    or(e.inflExp, 0.02)
}
/// What the going rent of flats moves by in a month to keep up with prices (`read_flats`), in logs. Nothing in the two years
/// a town lives before its game opens: prices and pay stand still through them (creation/first.rs), so rents have none to keep
/// up with.
pub(super) fn price_drift(s: &GameState) -> f64 { if s.month.0 < 0.0 { 0.0 } else { fmath::log(max(0.01, 1.0 + price_level12(s) / 12.0)) } }
/// citygov.ts stabilisedCap / renewalAsk: a stabilised block's renewal, held to the cap.
fn stabilised_cap(s: &GameState, year_built: f64) -> Option<f64> {
    let rc = match &s.econ.gov.as_ref()?.policy.rentCap { crate::state::Nullable::Val(r) => r, _ => return None };
    if nz(year_built) > rc.sinceYr.0 { return None; }
    Some(max(0.0, rc.share.0 * s.econ.nat.as_ref().map_or(0.02, |n| if n.infl.0.is_nan() { 0.02 } else { n.infl.0 })))
}
fn renewal_ask(s: &GameState, year_built: f64, ask: f64, rent: f64) -> f64 {
    match stabilised_cap(s, year_built) { None => ask, Some(cap) => min(ask, rent * (1.0 + cap)) }
}
/// market.ts recordDeal (flats only): a letting on the six-month tape, merged with this month's like row.
pub fn record_deal(s: &mut GameState, m: f64, rel: f64, sf: f64, renewal: bool) {
    if !(rel > 0.0) || !(sf > 0.0) { return; }
    let e = &mut s.econ;
    let ri = e.rentIdx.get("multifamily").map_or(f64::NAN, |v| v.0);
    let idx = if ri > 0.0 { ri } else { 1.0 };
    let x = fmath::log(rel) + fmath::log(idx);
    let deals = e.deals.get_or_insert_with(JsMap::new);
    if deals.get("multifamily").is_none() { deals.set("multifamily", Vec::new()); }
    let list = deals.get_mut("multifamily").unwrap();
    let same_r = |r: &Option<JsNum>| if renewal { r.is_some_and(|v| v.0 == 1.0) } else { r.is_none() };
    let mut row = None;
    let mut j = list.len();
    while j > 0 && list[j - 1].m.0 == m {
        j -= 1;
        if same_r(&list[j].r) && list[j].i.is_some_and(|v| v.0 == 1.0) { row = Some(j); break; }
    }
    match row {
        Some(j) => {
            let d = &mut list[j];
            let sf1 = d.sf.0 + sf;
            d.c = JsNum(fixed((d.c.0 * d.sf.0 + x * sf) / sf1, 6));
            d.sf = JsNum(sf1);
            d.n = Some(JsNum(or(d.n, 1.0) + 1.0));
        }
        None => list.push(EconDealsEntryItem { m: JsNum(m), c: JsNum(fixed(x, 6)), sf: JsNum(sf), n: Some(JsNum(1.0)), i: Some(JsNum(1.0)), r: if renewal { Some(JsNum(1.0)) } else { None } }),
    }
    while !list.is_empty() && list[0].m.0 < m - 6.0 { list.remove(0); }
}
/// letRecord.ts noteLet (the flats' measure): one letting outcome on a firm's record.
fn note_let_fl(s: &mut GameState, ri: usize, x: f64) {
    if !x.is_finite() || x < 0.0 { return; }
    let month = s.month.0;
    let rec = s.rivals[ri].letRec.get_or_insert_with(|| LetRecord { m: JsNum(month), ms: None, rent: None, fl: None });
    let rm = nz(rec.m.0);
    if month > rm {
        let f = super::pows::pow(1.0 - T::BELIEF_ALPHA, (month - rm) / 3.0);
        for t in [&mut rec.ms, &mut rec.rent, &mut rec.fl].into_iter().flatten() { t.0 = JsNum(t.0 .0 * f); t.1 = JsNum(t.1 .0 * f); t.2 = JsNum(t.2 .0 * f); }
        rec.m = JsNum(month);
    }
    let t = rec.fl.get_or_insert((JsNum(0.0), JsNum(0.0), JsNum(0.0)));
    t.0 = JsNum(t.0 .0 + 1.0); t.1 = JsNum(t.1 .0 + x); t.2 = JsNum(t.2 .0 + x * x);
}

fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}
/// rivals.ts ownerOf: the first firm whose book holds the deed.
fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
/// rivals.ts gradeOf: a live firm's grade of its building (its work, else the age's grade notched by its care), else the street's.
pub fn grade_of(s: &GameState, rec: &ParcelRecord) -> &'static str { grade_with(s, rec, owner_of(s, &rec.bbl)) }
/// Each deed the firms list, with the first firm listing it (owner_of) and the last. Read by key only.
pub(super) fn listed_by(rivals: &[crate::state::types::Rival]) -> crate::fxhash::FxMap<&str, (usize, usize)> {
    let mut out = crate::fxhash::FxMap::default();
    out.reserve(rivals.iter().map(|r| r.bbls.len()).sum());
    for (ri, r) in rivals.iter().enumerate() { for b in r.bbls.iter() { out.entry(b.as_str()).or_insert((ri, ri)).1 = ri; } }
    out
}
/// grade_of with the deed's first owning firm already found (owner_of).
pub(super) fn grade_with(s: &GameState, rec: &ParcelRecord, owner: Option<usize>) -> &'static str {
    if let Some(ri) = owner {
        let r = &s.rivals[ri];
        if r.failedM.is_none() {
            if let Some(own) = r.cond.as_ref().and_then(|c| c.get(&rec.bbl)) { return own.grade.as_str(); }
            let base = cond_grade(rent::unrecorded_cond_idx(rec, rec.siteAt.as_ref().map_or(0.0, |a| nz(a.m.0))));
            let c = or(r.condIdx, 0.8);
            let notch = if c > 0.88 { 1 } else if c > 0.70 { 0 } else { -1 };
            const GRADES: [&str; 3] = ["worn", "standard", "good"];
            let at = GRADES.iter().position(|g| *g == base).map_or(-1, |i| i as i32);
            return GRADES[(at + notch).clamp(0, 2) as usize];
        }
    }
    cond_grade(street_cond_idx_at(s, rec))
}
/// flatUnitSf: a flat's size here (the record's units, or one per 850 sf).
pub fn flat_unit_sf(rec: &ParcelRecord, cap: f64) -> f64 {
    let u = if rec.unitsRes.0 != 0.0 && !rec.unitsRes.0.is_nan() { rec.unitsRes.0 } else { round(cap / 850.0) };
    cap / max(1.0, u)
}

/// One block on the street this month.
struct F { at: usize, cap: f64, w: f64, unit: f64, intake: f64, lim: f64, mkt: f64, sc: f64, ls: f64, owner: Option<usize> }

/// a block's book, by its place on the flats' rolls (none joins or leaves while they are read)
fn roll(s: &mut GameState, at: usize) -> &mut crate::state::types::FlatRoll { &mut s.econ.flatRolls.as_mut().unwrap().0[at].1 }

/// readFlats: the street's ask re-marked on the blocks' own lettings, and the six-month tape read.
fn read_flats(s: &mut GameState, fs: &mut [F], esc: f64) {
    let (mut w, mut x) = (0.0, 0.0);
    for f in fs.iter() { let px = or(roll(s, f.at).px, 0.0); w += f.cap; x += f.cap * px; }
    let before = s.econ.rentIdx.get("multifamily").map_or(f64::NAN, |v| v.0);
    if !(w > 0.0) || !(before > 0.0) { return; }
    let mu = x / w;
    // THE GOING RENT KEEPS UP WITH PRICES (`price_drift`, a month of last year's inflation), and what flats waited for a tenant moves
    // it from there. The landlords' step on the clock is what they learned, and holds a rent they are content with in
    // dollars of the day: with none for the year's inflation, one point of it a month was more than the largest step.
    let drift = price_drift(s);
    let g = fmath::exp(mu + drift);
    s.econ.rentIdx.set("multifamily", JsNum(fixed(before * g, 4)));
    for f in fs.iter_mut() {
        let r = roll(s, f.at);
        r.px = Some(JsNum(fixed(or(r.px, 0.0) - mu, 5)));
        f.mkt *= g;
        r.mkt = Some(JsNum(fixed(f.mkt, 2)));
    }
    let month = s.month.0;
    let e = &mut s.econ;
    let mut tmp = Vec::new();
    let list = match e.deals.as_mut().and_then(|d| d.get_mut("multifamily")) { Some(l) => l, None => &mut tmp };
    while !list.is_empty() && list[0].m.0 < month - 6.0 { list.remove(0); }
    let mut n_new = 0.0;
    for d in list.iter() { if !truthy(d.r) { n_new += or(d.n, 1.0); } }
    let face = e.rentIdx.get("multifamily").unwrap().0;
    let (mut sf, mut c) = (0.0, 0.0);
    for d in list.iter() {
        if n_new >= 3.0 && truthy(d.r) { continue; }
        sf += d.sf.0;
        c += (d.c.0 + if truthy(d.i) && face > 0.0 { fmath::log(d.i.unwrap().0 / face) } else { 0.0 }) * d.sf.0;
    }
    let n_list = list.len() as f64;
    let eff = if sf > 0.0 { face * fmath::exp(c / sf) } else { face };
    let mut er = e.effRentIdx.clone().unwrap_or_else(|| e.rentIdx.clone());
    er.set("multifamily", JsNum(fixed(eff, 4)));
    e.effRentIdx = Some(er);
    let ci = e.concIdx.get_or_insert_with(|| { let mut m = JsMap::new(); for k in ["office", "retail", "multifamily", "industrial"] { m.set(k, JsNum(0.0)); } m });
    ci.set("multifamily", JsNum(fixed(max(0.0, min(1.0, (1.0 - eff / face) / T::CONC_DEPTH)), 4)));
    let nom_ch = face / before - 1.0;
    e.rentPath.get_or_insert_with(JsMap::new).set("multifamily", EconRentPathEntry { escalation: JsNum(esc), drift: JsNum(mu), nomCh: JsNum(nom_ch) });
    if nom_ch.abs() >= 0.006 {
        let label = T::get(T::SECTOR_LABEL, "multifamily").unwrap();
        let line = format!("{label} asking rents {} {}% this month. {} buildings repriced on their own leasing. Average signed rent ${}/sf over the last six months.",
            if nom_ch < 0.0 { "fell" } else { "rose" }, to_fixed((nom_ch * 100.0).abs(), 1), fs.len(), to_fixed(eff, 2));
        e.rentWhy.get_or_insert_with(JsMap::new).set("multifamily", line);
        let mut n = JsMap::new();
        n.set("rent", JsNum(face)); n.set("eff", JsNum(eff)); n.set("ch", JsNum(nom_ch)); n.set("leases", JsNum(n_list)); n.set("sf", JsNum(sf));
        let t = format!("{label} asking rent ${}/sf, {}{}% this month · {} buildings repriced · ${}/sf signed over six months",
            to_fixed(face, 2), if nom_ch >= 0.0 { "+" } else { "−" }, to_fixed((nom_ch * 100.0).abs(), 1), fs.len(), to_fixed(eff, 2));
        let mut ev = Ev::new("market.rent", t);
        ev.a = Some(WhyEventA::Trade); ev.aid = Some("multifamily".into()); ev.name = Some(label.into()); ev.n = Some(n);
        why(s, ev, &[]);
    }
}

/// measureFlatBands: the street's flats by quality band, their ask, and the location's lean.
fn measure_flat_bands(s: &mut GameState, fs: &[F]) {
    let (mut stock, mut occ, mut px_w) = ([0.0; NB], [0.0; NB], [0.0; NB]);
    let band = |x: f64| max(0.0, min(NB as f64 - 1.0, (x / 10.0).floor())) as usize;
    for f in fs {
        let r = roll(s, f.at);
        let b = band(f.sc);
        stock[b] += f.cap; occ[b] += min(f.cap, r.occ.0); px_w[b] += f.cap * or(r.px, 0.0);
    }
    let px: Vec<f64> = (0..NB).map(|b| if stock[b] > 0.0 { fixed(px_w[b] / stock[b], 5) } else { 0.0 }).collect();
    let (mut wl, mut xl) = ([0.0; NB], [0.0; NB]);
    for f in fs {
        let r = roll(s, f.at);
        let (b, lb) = (band(f.sc), band(f.ls));
        wl[lb] += f.cap; xl[lb] += f.cap * (or(r.px, 0.0) - px[b]);
    }
    let v = |a: &[f64]| a.iter().map(|x| JsNum(*x)).collect::<Vec<_>>();
    s.econ.flatBands = Some(EconFlatBands {
        stock: v(&stock), occ: v(&occ), px: Some(v(&px)),
        pxL: Some((0..NB).map(|b| JsNum(if wl[b] > 0.0 { fixed(xl[b] / wl[b], 5) } else { 0.0 })).collect()),
        wL: Some(wl.iter().map(|w| JsNum(round(*w))).collect()),
    });
}

/// tickStreetFlats.
pub fn tick_street_flats(s: &mut GameState, parcels: &JsMap<ParcelRecord>, housed: Option<f64>) {
    if s.econ.flatRolls.is_none() { return; }
    let key = format!("streetflats|{}", number_to_string(s.month.0));
    privately(s, &key, |s| street_flats(s, parcels, housed));
}

fn street_flats(s: &mut GameState, parcels: &JsMap<ParcelRecord>, housed: Option<f64>) {
    let m = s.month.0;
    let growing = super::streetmonth::opening();
    let by_households = !growing && s.households.as_ref().is_some_and(|h| h.locMu.is_some());
    let esc = price_level12(s) / 12.0;
    {
        let e = &mut s.econ;
        let prev = or(e.jobsPrevYr, or(e.jobs, 1.0));
        let jobs = or(e.jobs, 1.0);
        e.jobsPrevYr = Some(JsNum(prev + (jobs - prev) / 12.0));
    }
    let snap = lots::TownSnap::new(s, parcels);
    let keys: Vec<String> = s.econ.flatRolls.as_ref().unwrap().keys().map(String::from).collect();
    // each block as the market reads it, before the first book moves: the loop writes the flats' rolls, the deals and the
    // draws, and neither the grade, the market's rent nor the score reads any of them
    // (`owner`: the last firm listing the deed; the loop never changes a firm's deeds)
    struct Block { cap: f64, unit: f64, year_built: f64, mkt: f64, sc: f64, ls: f64, owner: Option<usize> }
    let blocks: Vec<Option<Block>> = {
        let st: &GameState = s;
        let (mk, owners) = (land::market_of(&st.econ), listed_by(&st.rivals));
        let (lp, sn) = (value::LandPx::new(&st.econ, mk.as_ref()), std::cell::RefCell::new(snap.clone()));
        lanes::read(st, &lp, &|b: &str| lots::resolve_rec(parcels, st, &mut sn.borrow_mut(), b), keys.len(), 24, |_, recs, i| {
            let rec = heldviews::standing_rec(st, &keys[i], || recs(&keys[i]))?;
            let cap = lots::use_rentable_sf(&rec, "multifamily");
            if !(cap > 0.0) { return None; }
            let grade = grade_with(st, &rec, owners.get(rec.bbl.as_str()).map(|o| o.0));
            let mkt = rent::use_rent_psf_yr(&rec, &st.econ, grade, "multifamily", None);
            let sc = rent::overall_score(&rec, &st.econ, Some("multifamily"), None);
            Some(Block { cap, unit: max(300.0, flat_unit_sf(&rec, cap)), year_built: rec.yearBuilt.0, mkt, sc, ls: rent::loc_score_of(&rec, "multifamily"), owner: owners.get(keys[i].as_str()).map(|o| o.1) })
        })
    };
    let mut fs: Vec<F> = Vec::new();
    let (mut after, mut flat_out) = (0.0, 0.0);
    for (at, (bbl, block)) in keys.iter().zip(blocks).enumerate() {
        let Some(Block { cap, unit, year_built, mkt, sc, ls, owner }) = block else { continue };
        debug_assert_eq!(Some(mkt.to_bits()), lots::resolve_rec_shared(parcels, s, &snap, bbl).map(|r| rent::use_rent_psf_yr(&r, &s.econ, grade_of(s, &r), "multifamily", None).to_bits()));
        let care = owner.map_or(1.0, |ri| or(s.rivals[ri].leaseW, 1.0));
        let r = roll(s, at);
        r.occ = JsNum(min(cap, nz(r.occ.0)));
        r.mkt = Some(JsNum(fixed(mkt, 2)));
        let own = fmath::exp(or(r.px, 0.0));
        if r.l.is_none() {
            let occ = r.occ.0;
            let mut l = Vec::new();
            for i in 1..=12 {
                if occ > 0.0 {
                    let u = 0.93 + (1.01 - 0.93) * draw(s, "leasing");
                    l.push(FlatRollLItem { sf: JsNum(occ / 12.0), rent: JsNum(fixed(mkt * u, 2)), endM: JsNum(m + i as f64) });
                }
            }
            roll(s, at).l = Some(l);
        }
        let vac_at = roll(s, at).vac;
        let stale = stale_discount(match vac_at { None => 0.0, Some(v) => m - nz(v.0) });
        let w = fmath::exp((sc - 55.0) / 25.0) * super::pows::pow(1.0 / stale, 2.0) * care;
        if by_households {
            // (no score term since 2026-12-14: households value the block themselves, households.ts `flatValue`)
            let w = super::pows::pow(1.0 / stale, 2.0) * care;
            let r = roll(s, at);
            r.w = Some(JsNum(fixed(w, 4)));
            r.ask = Some(JsNum(fixed(mkt * own, 2)));
            r.lim = Some(JsNum(round(cap)));
            fs.push(F { at, cap, w: fixed(w, 4), unit, intake: 0.0, lim: round(cap), mkt, sc, ls, owner: None });
            continue;
        }
        let move_out = min(0.85, s.econ.eco.as_ref().and_then(|e| e.flatLeaseMove).filter(|v| !v.0.is_nan()).map_or_else(|| turnover_yr(&s.econ, "multifamily"), |v| v.0));
        let lines = roll(s, at).l.take().unwrap();
        let mut keep = Vec::new();
        for x in lines {
            if x.endM.0 > m { keep.push(x); continue; }
            let ask = renewal_ask(s, year_built, mkt * own * 0.97, x.rent.0);
            let p_renew = max(0.1, min(0.9, 1.0 - move_out));
            let stay = x.sf.0 * p_renew * (0.85 + (1.15 - 0.85) * draw(s, "leasing"));
            flat_out += max(0.0, x.sf.0 - max(0.0, stay));
            if stay > 1.0 {
                let rent = fixed(max(x.rent.0 * 0.97, ask), 2);
                keep.push(FlatRollLItem { sf: JsNum(stay), rent: JsNum(rent), endM: JsNum(m + 12.0) });
                record_deal(s, m, rent / max(0.01, mkt), stay, true);
            }
        }
        let occ = keep.iter().fold(0.0, |a, x| a + x.sf.0);
        let r = roll(s, at);
        r.l = Some(keep);
        r.occ = JsNum(occ);
        fs.push(F { at, cap, w, unit, intake: 0.0, lim: max(cap * MF_LEASEUP, unit * 2.0), mkt, sc, ls, owner });
        after += occ;
    }
    if fs.is_empty() { return; }
    if !growing { read_flats(s, &mut fs, esc); }
    if by_households { measure_flat_bands(s, &fs); return; }
    if !growing && after + flat_out > 0.0 {
        let r = 12.0 * flat_out / (after + flat_out);
        let was = turnover_yr(&s.econ, "multifamily");
        let was = s.econ.turnMeas.as_ref().and_then(|t| t.get("multifamily")).map_or(was, |v| if v.0.is_nan() { was } else { v.0 });
        s.econ.turnMeas.get_or_insert_with(JsMap::new).set("multifamily", JsNum(was + (r - was) / 24.0));
    }
    let target = housed.unwrap_or_else(|| max(0.0, or(s.econ.occupied.get("multifamily").copied(), 0.0) - s.econ.playerNow.as_ref().and_then(|p| p.occ.get("multifamily")).map_or(0.0, |v| if v.0.is_nan() { 0.0 } else { v.0 })));
    let mut gap = target - after;
    if gap < 0.0 {
        let tot = fs.iter().fold(0.0, |a, f| a + roll(s, f.at).occ.0 / f.w);
        if tot > 0.0 {
            for f in &fs {
                let r = roll(s, f.at);
                let occ = max(0.0, r.occ.0 + gap * (r.occ.0 / f.w) / tot);
                let k = if r.occ.0 > 0.0 { occ / r.occ.0 } else { 0.0 };
                for x in r.l.iter_mut().flatten() { x.sf = JsNum(x.sf.0 * k); }
                r.occ = JsNum(occ);
            }
        }
        gap = 0.0;
    }
    let n = fs.len();
    let (mut in_tot, mut in_pick, mut term) = (vec![false; n], vec![false; n], vec![0.0; n]);
    let set_term = |s: &mut GameState, fs: &[F], i: usize, in_tot: &mut [bool], in_pick: &mut [bool], term: &mut [f64]| {
        let f = &fs[i];
        let v = min(f.cap - roll(s, f.at).occ.0, f.lim - f.intake);
        let half = f.unit * 0.5;
        in_tot[i] = v > half;
        in_pick[i] = !(v <= half);
        term[i] = v * f.w;
    };
    for i in 0..n { set_term(s, &fs, i, &mut in_tot, &mut in_pick, &mut term); }
    let mut guard = 0;
    while guard < 2000 && gap > 1.0 {
        guard += 1;
        let mut tot = 0.0;
        for i in 0..n { if in_tot[i] { tot += term[i]; } }
        if !(tot > 0.0) { break; }
        let mut u = draw(s, "leasing") * tot;
        let mut pi = 0;
        for i in 0..n { if !in_pick[i] { continue; } u -= term[i]; if u <= 0.0 { pi = i; break; } }
        let p = &fs[pi];
        let occ = roll(s, p.at).occ.0;
        let take = min(min(min(gap, p.cap - occ), p.unit * 4.0), p.lim - p.intake);
        if !(take > 0.0) { break; }
        let (mkt, at) = (p.mkt, p.at);
        let r = roll(s, at);
        r.occ = JsNum(r.occ.0 + take);
        fs[pi].intake += take;
        gap -= take;
        set_term(s, &fs, pi, &mut in_tot, &mut in_pick, &mut term);
        let r = roll(s, at);
        let rent = fixed(mkt * fmath::exp(or(r.px, 0.0)) * stale_discount(match r.vac { None => 0.0, Some(v) => m - nz(v.0) }), 2);
        r.l.get_or_insert_with(Vec::new).push(FlatRollLItem { sf: JsNum(take), rent: JsNum(rent), endM: JsNum(m + 12.0) });
        record_deal(s, m, rent / max(0.01, mkt), take, false);
    }
    if !growing {
        let (mut in_c, mut vac_c) = (0.0, 0.0);
        let mut by_firm: Vec<(usize, f64, f64)> = Vec::new();
        for f in &fs {
            let vac0 = max(0.0, f.cap - (roll(s, f.at).occ.0 - f.intake));
            if !(vac0 > f.unit) { continue; }
            in_c += f.intake; vac_c += vac0;
            let Some(o) = f.owner else { continue };
            match by_firm.iter_mut().find(|t| t.0 == o) { Some(t) => { t.1 += f.intake; t.2 += vac0; } None => by_firm.push((o, f.intake, vac0)) }
        }
        let rate = if vac_c > 0.0 { in_c / vac_c } else { 0.0 };
        if rate > 0.0 { for (o, i, v) in by_firm { note_let_fl(s, o, i / v / rate); } }
    }
    for f in &fs {
        let r = roll(s, f.at);
        if let Some(lines) = r.l.take() {
            let mut out: Vec<FlatRollLItem> = Vec::new();
            let mut by_end: Vec<(f64, Vec<usize>)> = Vec::new();
            for x in lines {
                if !(x.sf.0 > 0.5) { continue; }
                let e = x.endM.0;
                let slot = by_end.iter().position(|(k, _)| *k == e || (k.is_nan() && e.is_nan()));
                let hit = slot.and_then(|si| by_end[si].1.iter().copied().find(|&yi| { let r0 = out[yi].rent.0; r0 == x.rent.0 || (r0.is_nan() && x.rent.0.is_nan()) }));
                if let Some(yi) = hit { out[yi].sf = JsNum(out[yi].sf.0 + x.sf.0); continue; }
                out.push(x);
                let yi = out.len() - 1;
                match slot { Some(si) => by_end[si].1.push(yi), None => by_end.push((e, vec![yi])) }
            }
            let mut occ = 0.0;
            for y in out.iter_mut() { y.sf = JsNum(round(y.sf.0)); occ += y.sf.0; }
            r.l = Some(out);
            r.occ = JsNum(occ);
        }
        r.occ = JsNum(round(r.occ.0));
        let vacant = f.cap - r.occ.0 > f.unit;
        if vacant && r.vac.is_none() { r.vac = Some(JsNum(m)); } else if !vacant { r.vac = None; }
    }
    measure_flat_bands(s, &fs);
}
