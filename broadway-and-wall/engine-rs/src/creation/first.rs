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
            let snap = crate::month::lots::TownSnap::new(st, p);
            let m = crate::month::land::market_of(&st.econ);
            let lp = crate::month::value::LandPx::new(&st.econ, m.as_ref());
            let recs = |b: &str| crate::month::lots::resolve_rec_shared(p, st, &snap, b).map(std::sync::Arc::unwrap_or_clone);
            crate::month::mark::mark_rival(st, &lp, &recs, &st.rivals[i])
        };
        let r = &mut s.rivals[i];
        r.aum = Some(JsNum(round(mk.aum))); r.markNoi = Some(JsNum(mk.noi)); r.markLand = Some(JsNum(mk.land_v)); r.run = (!mk.run.is_empty()).then_some(mk.run); r.bldgs = (mk.bldgs > 0.0).then_some(JsNum(mk.bldgs));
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
    // (rent these two years collect on a building you inherit was the family's: the deeds come to you as the game opens)
    let yours = (s.cash, s.books.clone(), s.deedCf.clone(), s.pnl.clone(), s.nwMark.clone());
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
        crate::creation::dealt::months(i as i32, OPENING_FLAT_M as i32);
    }
    (s.cash, s.books, s.deedCf, s.pnl, s.nwMark) = yours;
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

/// THE TOWN'S INSTRUMENTS ON THE DAY IT OPENS. The first month reads rents and empty space by quality and by place, the space
/// firms offer for sublet and what a building costs to run. The opening had none of these, so builders and land funds bid
/// for a town they could not see, and month 1 priced every lot again. Each is read here by the month's own code, off the
/// street and the households the opening has just grown.
pub fn opening_readings(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    crate::month::stamps::stamp_stock_vintage(s, p);
    crate::month::stamps::stamp_bands(s, p);
    crate::month::econ::read_opening_space(&mut s.econ, s.month.0 - 1.0);
    s.econ.streetSpace = None;
    crate::month::inputs::tick_opex_inputs(s);
}
/// ...and once the frames stand and the plans are filed: the crews they keep busy, the contractors' book and the bid a job would
/// draw from it, and the lots that would build before this one.
pub fn opening_building_market(s: &mut GameState, lots: usize) {
    crate::month::econ::count_opening_owed(s);
    crate::month::citygrowth::tick_crews(s, lots); // (the first count of the crews opens the contractors' book)
    crate::month::tenders::strike_expected_tenders(s);
    crate::month::devfeas::refresh_land_queue(s);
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

/// rivals.ts openingFirmReviews: the firms' own-book reviews that fell before the opening, on the tape. Each firm's
/// built deeds in the order the monthly review takes them (oldest look first, ties by deed), `OWN_REVIEW_M` turns a
/// year; a deed whose turn fell some months back was reviewed then, and listed then if the firm would sell (a quiet
/// seller's buyer in the room took it off the tape instead). Returns the deeds listed.
pub fn opening_firm_reviews(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    use crate::month as M;
    let mut listed = 0.0;
    let mut on_tape: std::collections::HashSet<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
    let jobs: std::collections::HashSet<String> = s.cityJobs.iter().flatten().map(|j| j.bbl.clone()).collect();
    // each firm's room, ticket and reserve read once: the reviews date a look and list a deed, and write no book
    let _memo = M::room::room_memo_scope();
    for i in 0..s.rivals.len() {
        {
            let r = &s.rivals[i];
            if r.failedM.is_some() || r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) || r.bbls.is_empty() { continue; }
        }
        let town = M::maturities::Town::new(s, p);
        let mut book: Vec<(String, f64, ParcelRecord)> = Vec::new();
        for b in s.rivals[i].bbls.clone() {
            if s.holdings.get(&b).is_some() || on_tape.contains(&b) || s.developments.get(&b).is_some() || jobs.contains(&b) || s.rivals[i].works.as_ref().is_some_and(|w| w.get(&b).is_some()) { continue; }
            let Some(rec) = town.rec(s, &b) else { continue };
            if rec.class == crate::state::types::AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { continue; }
            let last = M::rivalsmonth::review_since(s, &s.rivals[i], &b);
            book.push((b, last, rec));
        }
        if book.is_empty() { continue; }
        M::firmops::js_sort_by(&mut book, |x, y| { let d = x.1 - y.1; if d != 0.0 && !d.is_nan() { d } else if x.0 < y.0 { -1.0 } else if x.0 > y.0 { 1.0 } else { 0.0 } });
        let per = (book.len() as f64 / T::OWN_REVIEW_M).ceil();
        let quiet = M::rivalsmonth::quiet_capital(M::mind::mind_of(s, &s.rivals[i]).capital);
        for (k, (b, _, rec)) in book.iter().enumerate() {
            let age = T::LISTING_TERM_M - 1.0 - (k as f64 / per).floor();
            if age < 1.0 { continue; }
            let month = s.month.0;
            s.rivals[i].lastReviewM.get_or_insert_with(JsMap::new).set(b, JsNum(month - age));
            let town = M::maturities::Town::new(s, p);
            let r = &s.rivals[i];
            let grade = M::mark::asset_grade(s, r, rec);
            let (v, terms) = town.read(s, |lp, recs, lot_for| {
                let v = M::appraise::conveyed_value(s, lp, rec, false, Some(grade));
                if !(v > 0.0) { return (v, None); }
                let lot = lot_for(rec);
                let keep = M::seller::seller_terms(s, lp, recs, r, rec, b, v, M::seller::SaleWhy::Voluntary, Some(grade), lot.as_ref());
                if !(keep.read > 0.0 && keep.reserve <= keep.read) { return (v, None); }
                let (reserve, ask) = M::seller::voluntary_of(&keep, v);
                if !M::bidround::broker_takes(s, lp, recs, rec, ask, reserve, lot.as_ref()) { return (v, None); }
                (v, Some((reserve, ask)))
            });
            let Some((reserve, ask)) = terms else { continue };
            if quiet {
                let li = M::bidround::RoundListing { bbl: b.clone(), ask: max(1.0, v), reserve: Some(reserve), ..Default::default() };
                let (bids, _, _) = town.read(s, |lp, recs, lot_for| { let lot = lot_for(rec); M::bidround::bid_round(s, lp, recs, rec, &li, lot.as_ref(), None) });
                let mut ranked: Vec<&M::bidround::Bid> = bids.iter().collect();
                M::firmops::js_sort_by(&mut ranked, |x, y| { let d = y.max - x.max; if d != 0.0 && !d.is_nan() { d } else if s.rivals[x.r].id < s.rivals[y.r].id { -1.0 } else { 1.0 } });
                let (top, second) = (ranked.first().copied(), ranked.get(1).copied());
                let f = max(reserve, second.map_or(0.0, |x| x.max));
                let split = match top { Some(t) if t.max >= reserve => round((reserve + t.max) / 2.0 / 1000.0) * 1000.0, _ => 0.0 };
                if top.is_some() && split > 0.0 && split >= f { continue; }
            }
            M::quiet::list_voluntary(s, i, b, reserve, ask, None);
            let li = s.listings.last_mut().unwrap();
            li.listedM = JsNum(li.listedM.0 - age);
            if li.clock.is_none() { li.expiresM = JsNum(li.expiresM.0 - age); }
            if M::tapetalk::sells_on_plan(li, true) { M::tapetalk::ask_on_plan(li, month, ask, ask); }
            on_tape.insert(b.clone());
            listed += 1.0;
        }
    }
    listed
}
