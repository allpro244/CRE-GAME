//! THE FIRST LISTINGS (sim.ts firstListings): what a new game does before its first month, step by step as
//! sim.ts names them (newGameStepHook).
use crate::jsnum::{max, round};
use crate::month::tables as T;
use crate::state::types::{GameState, ParcelRecord};
use crate::state::{JsMap, JsNum};

/// holderIds.ts migrateHolderIds: a new game is at the current holder ids, and the migration of an older save is
/// save.ts's (TypeScript).
pub fn migrate_holder_ids(s: &mut GameState) -> Result<(), String> {
    if s.holderIds.map(|v| v.0) == Some(T::HOLDER_IDS_V) { return Ok(()); }
    Err("migrateHolderIds: a save before holder ids v2 migrates in TypeScript (save.ts)".into())
}
/// rivals.ts noteFirmLive0: the firms living at the opening.
pub fn note_firm_live0(s: &mut GameState) {
    if s.firmLive0.is_some() { return; }
    let live = s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none()).count();
    s.firmLive0 = Some(JsNum(live as f64));
}
/// firstListings' marks: each firm's book marked (aum, income, land), and a loan above its target leverage on the
/// mark trimmed to it (or let go).
pub fn mark_opening_books(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    for i in 0..s.rivals.len() {
        if s.rivals[i].failedM.is_some() || s.rivals[i].bbls.is_empty() { continue; }
        let mk = {
            let st: &GameState = s;
            let snap = std::cell::RefCell::new(crate::month::lots::TownSnap::new(st, p));
            let m = crate::month::land::market_of(&st.econ);
            let lp = crate::month::value::LandPx::new(&st.econ, m.as_ref());
            let recs = |b: &str| crate::month::lots::resolve_rec(p, st, &mut snap.borrow_mut(), b);
            crate::month::mark::mark_rival(st, &lp, &recs, &st.rivals[i])
        };
        let r = &mut s.rivals[i];
        r.aum = Some(JsNum(round(mk.aum))); r.markNoi = Some(JsNum(mk.noi)); r.markLand = Some(JsNum(mk.land_v));
        let id = r.id.clone();
        let ltv = r.targetLtv.0;
        let bbls = r.bbls.clone();
        let mut trimmed = false;
        for bbl in &bbls {
            let Some(row) = s.cityLoans.as_ref().and_then(|l| l.get(bbl)) else { continue };
            let Some(v) = mk.by.iter().find(|x| x.0 == *bbl).map(|x| x.1) else { continue };
            if row.obligorId != id { continue; }
            let cap = max(0.0, round(v * ltv));
            if row.balance.0 <= cap { continue; }
            if cap > 0.0 {
                let row = s.cityLoans.as_mut().unwrap().get_mut(bbl).unwrap();
                row.balance = JsNum(cap);
                row.origValue = JsNum(round(v));
            } else {
                s.cityLoans.as_mut().unwrap().remove(bbl);
            }
            trimmed = true;
        }
        if trimmed { crate::month::rivaldebt::sync_debt(s, i); }
    }
}

/// sim.ts growOpeningHouseholds: the register's first two years before the game (the street's flats, the firms'
/// books, the households' month), then the flats' rents and occupancy read off what they grew to.
pub fn grow_opening_households(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    const OPENING_FLAT_M: f64 = 24.0;
    if s.econ.flatRolls.is_none() { return; }
    let (m0, em0) = (s.month, s.econ.m);
    let before = s.econ.rentIdx.get("multifamily").map_or(f64::NAN, |v| v.0);
    let mut i = 0.0;
    while i < OPENING_FLAT_M {
        s.month = JsNum(m0.0 - OPENING_FLAT_M + i);
        s.econ.m = Some(s.month);
        crate::month::flats::tick_street_flats(s, p, None);
        let month = s.month;
        match s.economy.as_mut().and_then(|e| e.cur.as_mut()) {
            None => crate::month::economy::tick_firms(s),
            Some(cur) => cur.m = month,
        }
        crate::month::households::tick_household_register(s, p);
        i += 1.0;
    }
    s.month = m0;
    s.econ.m = em0;
    s.econ.deals = None;
    if let Some(r) = s.households.as_mut() {
        r.flow = serde_json::from_str(r#"{"movedOut":0,"movedIn":0,"evictions":0,"foreclosures":0,"spend":0,"income":0}"#).expect("flows");
    }
    let e = &mut s.econ;
    let face = e.rentIdx.get("multifamily").map_or(f64::NAN, |v| v.0);
    let eff = e.effRentIdx.as_ref().and_then(|m| m.get("multifamily")).map_or(face, |v| v.0);
    for m in [e.rentAnchor.as_mut(), e.rentExp.as_mut()].into_iter().flatten() { m.set("multifamily", JsNum(face)); }
    for m in [e.effAnchor.as_mut(), e.inPlaceReal.as_mut()].into_iter().flatten() { m.set("multifamily", JsNum(eff)); }
    if let Some(r) = s.households.as_mut() { r.rent0 = JsNum(eff); }
    let e = &mut s.econ;
    if let (Some(col0), Some(pl)) = (e.col0, e.priceLevel.filter(|v| v.0 != 0.0 && !v.0.is_nan())) {
        if before > 0.0 {
            let rb = T::get(T::RENT_BASE, "multifamily").unwrap();
            e.col0 = Some(JsNum(crate::jsnum::fixed(col0.0 + 0.33 * (face - before) / (rb * pl.0), 4)));
        }
    }
    let mut occ = e.flatRolls.as_ref().unwrap().0.iter().fold(0.0, |a, (_, f)| a + f.occ.0);
    occ += e.playerNow.as_ref().and_then(|pn| pn.occ.get("multifamily")).map_or(0.0, |v| v.0);
    let stock = e.stock.get("multifamily").map_or(0.0, |v| v.0);
    if stock > 0.0 {
        let o = crate::jsnum::min(stock, occ);
        e.occupied.set("multifamily", JsNum(o));
        e.cityVac.set("multifamily", JsNum(max(0.0, 1.0 - o / stock)));
        if let Some(pool) = e.pool.as_mut() { pool.set("multifamily", JsNum(o)); }
    }
}

/// owners.ts registerMix: the register's mix of holder kinds by tier, read at the opening's economy (frozen on the
/// state at firstListings).
pub fn register_mix(s: &GameState, p: &JsMap<ParcelRecord>) -> JsMap<Vec<JsNum>> {
    use super::composition as C;
    use crate::state::types::AssetClass;
    let e = &s.econ;
    let pop = e.population.map_or(0.0, |v| v.0);
    let emp = if pop != 0.0 && !pop.is_nan() { C::emp_share(pop) } else {
        // nationalEmp: the national employer share, population-weighted over CBP's tiers
        let (mut tp, mut x) = (0.0, 0.0);
        for t in T::CBP_TIERS_ALL { tp += t[0]; x += t[0] * C::emp_share(t[0] * 1e6 / t[1]); }
        x / tp
    };
    let inh = crate::month::holderlife::inherited_share();
    let mut acc = [[0.0f64; 4]; 3];
    let mk = crate::month::land::market_of(e);
    let lp = crate::month::value::LandPx::new(e, mk.as_ref());
    let dollar = e.priceLevel.map_or(1.0, |v| v.0) * e.cpi.map_or(1.0, |v| v.0);
    for (bbl, rec) in p.0.iter() {
        let k = match rec.class { AssetClass::Office => "office", AssetClass::Retail => "retail", AssetClass::Multifamily => "multifamily", AssetClass::Industrial => "industrial", _ => continue };
        if !(rec.bldgArea.0 > 0.0) { continue; }
        let v = crate::month::value::asset_value(&lp, rec, e, crate::month::holding::initial_condition(rec), None);
        let v12 = v / dollar * T::CPI_2012_PER_2024;
        let sh = C::share_of(k, rec.bldgArea.0, v12, emp, true);
        let tier = crate::month::owners::tier_of(rec, crate::month::owners::hash01(&format!("{bbl}:t")));
        let row = &mut acc[match tier.as_str() { "major" => 0, "middle" => 1, _ => 2 }];
        // shares: [8] nonprofit, [9] occupier, [10] individual, [11] local_llc
        row[0] += sh[8];
        row[1] += sh[9] + sh[10] * (1.0 - inh);
        row[2] += sh[10] * inh;
        row[3] += sh[11];
    }
    let all: Vec<f64> = (0..4).map(|i| acc.iter().fold(0.0, |a, r| a + r[i])).collect();
    let norm = |r: &[f64]| -> Option<Vec<f64>> { let t = r.iter().fold(0.0, |a, x| a + x); if t > 0.0 { Some(r.iter().map(|x| x / t).collect()) } else { None } };
    let town = norm(&all).unwrap_or_else(|| vec![0.25; 4]);
    let mut out = JsMap::new();
    for (ti, t) in ["major", "middle", "small"].iter().enumerate() {
        let v = norm(&acc[ti]).unwrap_or_else(|| town.clone());
        out.set(t, v.into_iter().map(|x| JsNum(round(x * 1e6) / 1e6)).collect());
    }
    out
}
