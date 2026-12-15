//! THE MONTH'S TAPE (sim.ts refreshListings), piece by piece on the typed state:
//! `landSales` (the land tape: a private owner's dirt listed at its review when a
//! builder or a land fund would clear its reservation), with `deedBasisMonth`,
//! value.ts `ownerAskPsf` and rivals.ts `landFundBid`. Each is the TypeScript
//! function of the same name, line for line, its operations in the same order.
use std::cell::RefCell;
use std::collections::HashSet;
use crate::fmath::exp;
use crate::jsnum::{max, round};
use crate::land::Ctx;
use crate::state::types::{AssetClass, GameState, Listing, ParcelRecord};
use crate::state::{JsMap, JsNum};
use super::{bidder, firmplans, holderlife, land, lots, mind, owners, room, value};
use super::firmplans::BankerView;
use super::tables as T;

/// rivals.ts LISTING_TERM_M: a listing agreement's term.
const LISTING_TERM_M: f64 = super::firmops::LISTING_TERM;

fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
/// value.ts condGrade
fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}
fn mod12(x: f64) -> f64 { ((x % 12.0) + 12.0) % 12.0 }
fn owned_by_firm(s: &GameState, bbl: &str) -> bool { s.rivals.iter().any(|r| r.bbls.iter().any(|b| b == bbl)) }
/// demand.ts isCivicLand
pub fn is_civic_land(s: &GameState, bbl: &str) -> bool { s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) }

/// sim.ts deedBasisMonth: the month the deed last traded, else its holder's basis month (holderLife.ts).
pub fn deed_basis_month(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Option<f64> {
    if let Some(t) = s.lastTradeM.as_ref().and_then(|m| m.get(bbl)) { return Some(t.0); }
    let h = owners::holder_of(s, p, snap, bbl)?;
    Some(holderlife::holder_basis_month(s, &h, bbl))
}

/// value.ts ownerAskPsf: what the owner believes its dirt is worth, $/sf.
pub fn owner_ask_psf(lp: &value::LandPx, rec: &ParcelRecord, s: &GameState) -> f64 {
    let e = &s.econ;
    let belief = match (e.landMkt, e.landBelief) { (Some(m), Some(b)) if m.0 != 0.0 && !m.0.is_nan() && b.0 != 0.0 && !b.0.is_nan() => b.0 / m.0, _ => 1.0 };
    lp.psf(rec) * belief * exp(0.15 * super::tenant::hash_normal(&rec.bbl))
}

/// rivals.ts landFundBid: the best a land fund on the street would pay to hold the lot (bankerHoldValue).
pub fn land_fund_bid(s: &GameState, recs: room::Recs, mk: Option<&crate::land::market::Market>, rec: &ParcelRecord) -> f64 {
    let mut best = 0.0;
    let lot = mk.and_then(|m| firmplans::lot_of(s, rec, m));
    for r in s.rivals.iter() {
        if r.failedM.is_some() { continue; }
        let m = mind::mind_of(s, r);
        let banker = m.r#box.land.as_str() == "to_bank";
        let builds = serde_json::to_value(m.build).unwrap().as_str() != Some("none");
        if !banker || builds || truthy(r.stressMs) { continue; }
        if !(r.cash.0 - room::contracted_equity(s, recs, r, None) > 0.0) { continue; }
        let b = bidder::bidder_of(s, r);
        let bv = BankerView { id: &r.id, lean: b.lean, eq_prem: b.eq_prem, ltv_cap: b.ltv_cap, file_spread: b.file_spread, own: None };
        let v = match lot.as_ref() { Some(l) => firmplans::hold_value_for(s, &bv, rec, l, false), None => f64::NAN };
        best = max(best, v);
    }
    best
}

/// sim.ts landSales: each private owner's vacant lot, at its review, comes to market when a builder's residual
/// wins its read (ripe) or a land fund would clear its reservation. `listed` is the tape as refreshListings left it.
pub fn land_sales(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let bbls: Vec<String> = p.keys().map(|k| k.to_string()).collect();
    let mut listed: HashSet<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
    let jobs: HashSet<String> = s.cityJobs.iter().flatten().filter(|j| !j.orphaned.unwrap_or(false)).map(|j| j.bbl.clone()).collect();
    let mut vacant: Vec<String> = Vec::new();
    for bbl in &bbls {
        if listed.contains(bbl) || s.holdings.get(bbl).is_some() || s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || is_civic_land(s, bbl) { continue; }
        if jobs.contains(bbl) { continue; }
        if owned_by_firm(s, bbl) { continue; }
        if let Some(t) = s.lastTradeM.as_ref().and_then(|m| m.get(bbl)) { if s.month.0 - t.0 < 24.0 { continue; } }
        let Some(rec) = lots::resolve_rec_only(p, s, bbl) else { continue };
        if rec.class != AssetClass::Land || !(rec.lotArea.0 > 0.0) { continue; }
        vacant.push(bbl.clone());
    }
    if vacant.is_empty() { return; }
    let mk = land::market_of(&s.econ);
    let mut puts: Vec<Listing> = Vec::new();
    {
        let st: &GameState = s;
        let snap = RefCell::new(lots::TownSnap::new(st, p));
        let lp = value::LandPx::new(&st.econ, mk.as_ref());
        let recs = |b: &str| lots::resolve_rec(p, st, &mut snap.borrow_mut(), b);
        for bbl in &vacant {
            let basis = { let mut sn = snap.borrow_mut(); deed_basis_month(st, p, &mut sn, bbl) };
            let Some(basis_m) = basis else { continue };
            if mod12(st.month.0 - basis_m) != 0.0 { continue; }
            let Some(rec) = recs(bbl) else { continue };
            let ripe = match (mk.as_ref(), land::rec_of(&rec, &st.econ)) {
                // landRead's winner is "builder" only where the lot is ripe, which needs a builder's residual over 0
                (Some(m), Some(kr)) => crate::land::land_read(&kr, &Ctx::new(m)).1 == 0,
                _ => false,
            };
            if !ripe {
                let reservation = max(lp.value(&rec), owner_ask_psf(&lp, &rec, st) * rec.lotArea.0);
                if !(reservation > 0.0) || land_fund_bid(st, &recs, mk.as_ref(), &rec) < reservation * (1.0 + T::BUY_CLOSING) { continue; }
            }
            // put
            let belief = owner_ask_psf(&lp, &rec, st) * rec.lotArea.0;
            let v = max(lp.value(&rec), belief);
            if !(v > 0.0) { continue; }
            let ask = round(v / 1000.0) * 1000.0;
            let li: Listing = serde_json::from_value(serde_json::json!({
                "bbl": bbl, "ask": JsNum(ask), "listedM": st.month, "expiresM": JsNum(st.month.0 + LISTING_TERM_M),
                "reserve": JsNum(round(belief / 1000.0) * 1000.0),
            })).expect("listing");
            puts.push(li);
        }
    }
    for li in puts { listed.insert(li.bbl.clone()); s.listings.push(li); }
}

/// leasing.ts stampListing: the roll the deed will convey, written on the listing (a firm's at its grade). The listing
/// is the caller's (TypeScript stamps a new listing before it is on the tape).
pub fn stamp_li(s: &mut GameState, rec: &ParcelRecord, li: &mut Listing, grade: Option<&'static str>) {
    if rec.class == AssetClass::Land || !truthy(Some(rec.bldgArea)) || li.roll.is_some() { return; }
    let distress = li.distress.unwrap_or(false);
    let idx = max(0.30, (match grade { Some(g) => super::rent::initial_cond_idx(rec, s.month.0, Some(g)), None => super::stamps::street_cond_idx_at(s, rec) }) - if distress { 0.10 } else { 0.0 });
    let cond: &'static str = match grade { Some(g) if !distress => g, _ => cond_grade(idx) };
    let assessed = { let mk = land::market_of(&s.econ); let lp = value::LandPx::new(&s.econ, mk.as_ref()); value::asset_value(&lp, rec, &s.econ, cond, None) };
    let vessel: crate::state::types::Holding = serde_json::from_value(serde_json::json!({
        "bbl": li.bbl, "boughtM": s.month.0, "costBasis": li.ask, "assessed": JsNum(assessed), "loan": null,
        "condition": cond, "condIdx": JsNum(idx), "tenants": [], "cfHistory": [],
    })).expect("vessel");
    let roll = super::leasingmonth::gen_rent_roll_unsettled(s, rec, &vessel, distress);
    li.cond = Some(serde_json::from_value(serde_json::Value::String(cond.into())).expect("cond"));
    li.condIdx = Some(JsNum(idx));
    li.resRentPsf = roll.res_rent_psf.map(JsNum);
    li.roll = Some(roll.tenants);
    if let Some(o) = roll.occ { li.occ = Some(JsNum(o)); }
}
/// stampListing on the tape's listing `i`, in place.
pub fn stamp_listing(s: &mut GameState, rec: &ParcelRecord, i: usize, grade: Option<&'static str>) {
    let mut li = s.listings[i].clone();
    stamp_li(s, rec, &mut li, grade);
    s.listings[i] = li;
}

/// sim.ts holderFloorOn: a private holder's floor on a building it lists, as the whole-dollar reserve, and who it is.
pub fn holder_floor_on(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &value::LandPx, rec: &ParcelRecord, bbl: &str, value: f64,
    book: Option<&[String]>) -> Option<(f64, String, Option<f64>)> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) || !(value > 0.0) { return None; }
    let h = owners::holder_of(s, p, snap, bbl)?;
    if h.kind == crate::state::types::SellerKind::Lender { return None; }
    let (_, vessel) = super::appraise::conveyed_deed(s, lp, rec, false, None);
    let own = if super::holding::disclosure_for(s, bbl).is_some() { None } else { super::appraise::owner_disclosure(rec, &vessel, None) };
    let v = super::dealview::deal_view_own(s, lp, rec, bbl, value, None, None, false, false, own, true, false)?;
    let f = super::holderfloor::holder_floor(s, p, snap, lp, &h, rec, bbl, &v, value, book)?;
    Some((round(f.f / 1000.0) * 1000.0, h.id.clone(), f.estate.map(|e| e.due_m)))
}

/// refreshListings' reprice: a lot under a live job comes off the tape; each roll ages (an unstamped listing is
/// stamped); each ask is struck, cut, floored at 70% of what the deed conveys or withdrawn under 85%, and held to
/// its holder's reserve; a desk's REO that ran out is renewed; a listing that ran out lapses into a lead.
pub fn reprice_tape(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let month = s.month.0;
    let live: HashSet<String> = s.cityJobs.iter().flatten().filter(|j| !j.orphaned.unwrap_or(false)).map(|j| j.bbl.clone()).collect();
    if !live.is_empty() && s.listings.iter().any(|l| live.contains(&l.bbl) && l.halfBuilt.is_none()) {
        s.listings.retain(|l| !live.contains(&l.bbl) || l.halfBuilt.is_some());
    }
    let mut snap = lots::TownSnap::new(s, p);
    for i in 0..s.listings.len() {
        if let Some(roll) = s.listings[i].roll.as_mut() {
            if roll.iter().any(|t| t.endM.0 < month) { roll.retain(|t| t.endM.0 >= month); }
            continue;
        }
        let bbl = s.listings[i].bbl.clone();
        let Some(r) = lots::resolve_rec(p, s, &mut snap, &bbl) else { continue };
        let grade = if s.listings[i].sellerId.as_deref().is_some_and(|x| !x.is_empty()) { Some(super::flats::grade_of(s, &r)) } else { None };
        stamp_listing(s, &r, i, grade);
    }
    const ASK_FLOOR: f64 = 0.70;
    const WITHDRAW_AT: f64 = 0.85;
    // one listing at a time, each written before the next is read: a holder's floor reads the other listings' asks
    // (holderFloor.ts, an exchange into a replacement on the tape), the earlier ones already re-struck
    let mk = land::market_of(&s.econ);
    let mut pulled: HashSet<String> = HashSet::new();
    for i in 0..s.listings.len() {
        let (ask, withdraw, reserve) = {
            let st: &GameState = s;
            let lp = value::LandPx::new(&st.econ, mk.as_ref());
            let li = &st.listings[i];
            let rec = lots::resolve_rec(p, st, &mut snap, &li.bbl);
            let distress = li.distress.unwrap_or(false);
            let v = rec.as_ref().map_or(0.0, |r| super::appraise::conveyed_value(st, &lp, r, distress, None));
            let floor = v * ASK_FLOOR;
            let mut ask = li.ask.0;
            if truthy(li.askFactor) && li.listedM.0 == month && v > 0.0 { ask = round((v * li.askFactor.unwrap().0) / 1000.0) * 1000.0; }
            if month - li.listedM.0 >= 4.0 { ask = round(ask * 0.985 / 1000.0) * 1000.0; }
            let talking = st.talks.as_ref().is_some_and(|t| t.get(&li.bbl).is_some());
            if v > 0.0 && !distress && ask < v * WITHDRAW_AT && !talking { (ask, true, li.reserve) } else {
                if floor > 0.0 && ask < floor { ask = round(floor / 1000.0) * 1000.0; }
                (ask, false, li.reserve)
            }
        };
        s.listings[i].ask = JsNum(ask);
        if withdraw { pulled.insert(s.listings[i].bbl.clone()); continue; }
        let mut reserve = reserve;
        {
            let st: &GameState = s;
            let lp = value::LandPx::new(&st.econ, mk.as_ref());
            let li = &st.listings[i];
            if let Some(holder) = li.holder.as_deref() {
                if let Some(r) = lots::resolve_rec(p, st, &mut snap, &li.bbl) {
                    let v = super::appraise::conveyed_value(st, &lp, &r, li.distress.unwrap_or(false), None);
                    if v > 0.0 {
                        if let Some((res, hid, _)) = holder_floor_on(st, p, &mut snap, &lp, &r, &li.bbl, v, None) { if hid == holder { reserve = Some(JsNum(res)); } }
                    }
                }
            }
        }
        s.listings[i].reserve = reserve;
        if let Some(r) = reserve { if ask < r.0 { s.listings[i].ask = r; } }
    }
    if !pulled.is_empty() {
        let wd = s.withdrawn.get_or_insert_with(JsMap::new);
        for l in s.listings.iter() {
            if pulled.contains(&l.bbl) { wd.set(&l.bbl, crate::state::types::GameStateWithdrawnEntry { m: JsNum(month), ask: l.ask }); }
        }
        s.listings.retain(|l| !pulled.contains(&l.bbl));
    }
    for i in 0..s.listings.len() {
        let l = &s.listings[i];
        if let Some(lender) = l.receiverFor.as_deref().filter(|x| !x.is_empty()) {
            if l.expiresM.0 <= month && s.holdings.get(&l.bbl).is_none() && !is_civic_land(s, &l.bbl) {
                let t = super::firmops::reo_term(s, lender);
                s.listings[i].expiresM = JsNum(month + t);
            }
        }
    }
    let mut keep: Vec<bool> = Vec::with_capacity(s.listings.len());
    for l in s.listings.iter() {
        let held = s.holdings.get(&l.bbl).is_some();
        let talking = s.talks.as_ref().is_some_and(|t| t.get(&l.bbl).is_some());
        keep.push((l.expiresM.0 > month || talking) && !held && !is_civic_land(s, &l.bbl));
    }
    for (l, k) in s.listings.iter().zip(keep.iter()) {
        if !*k && s.holdings.get(&l.bbl).is_none() && l.expiresM.0 <= month {
            s.withdrawn.get_or_insert_with(JsMap::new).set(&l.bbl, crate::state::types::GameStateWithdrawnEntry { m: JsNum(month), ask: l.ask });
        }
    }
    let mut it = keep.into_iter();
    s.listings.retain(|_| it.next().unwrap());
}

// ---------------------------------------------------------------- the broker who calls you first (broker.ts)

/// broker.ts EARLY_FEES and EARLY_WINDOW_M.
const EARLY_FEES: f64 = 3.0;
const EARLY_WINDOW_M: f64 = 2.0;
const FADE_M: f64 = 72.0;
const FIRSTS: [&str; 8] = ["Marsh", "Calloway", "Whitfield", "Ostrander", "Vail", "Kerrigan", "Boland", "Ashe"];
const SECONDS: [&str; 8] = ["Reade", "Colton", "Fenwick", "Drummond", "Hale", "Quinn", "Marsden", "Voss"];
fn seed_str(s: &GameState) -> String { crate::fmt::number_to_string(s.seed.0) }

/// broker.ts houseBrokerName
pub fn house_broker_name(s: &GameState, i: f64) -> String {
    let i = crate::fmt::number_to_string(i);
    let a = FIRSTS[(super::demand::hash01(&format!("bk:{}:{i}:a", seed_str(s))) * 8.0).floor() as usize];
    let b = SECONDS[(super::demand::hash01(&format!("bk:{}:{i}:b", seed_str(s))) * 8.0).floor() as usize];
    if a == b { format!("{a} & Partners") } else { format!("{a} {b}") }
}
/// broker.ts brokerScore
pub fn broker_score(s: &GameState, id: &str) -> f64 {
    let Some(rel) = s.brokerRel.as_ref().and_then(|r| r.get(id)) else { return 0.0 };
    let raw = rel.fees.0 - rel.ignores.0;
    if s.month.0 - rel.lastFeeM.0 > FADE_M { raw * 0.5 } else { raw }
}
/// broker.ts relFor: the shop's record of you, opened on first use; its name.
fn rel_for(s: &mut GameState, id: &str) -> String {
    let n: f64 = id.get(1..).and_then(|x| x.parse::<f64>().ok()).filter(|v| *v != 0.0 && !v.is_nan()).unwrap_or(0.0);
    let name = house_broker_name(s, n);
    let month = s.month;
    let rels = s.brokerRel.get_or_insert_with(JsMap::new);
    if rels.get(id).is_none() { rels.set(id, crate::state::types::GameStateBrokerRelEntry { name, fees: JsNum(0.0), lastFeeM: month, ignores: JsNum(0.0) }); }
    rels.get(id).unwrap().name.clone()
}
/// broker.ts maybeEarlyLook: a known shop rings before the tape (listing `i`).
pub fn maybe_early_look(s: &mut GameState, i: usize, address: &str) {
    if s.brokersOff.unwrap_or(false) { return; }
    let bbl = s.listings[i].bbl.clone();
    let id = super::beliefs::broker_id_for(s, &bbl);
    if broker_score(s, &id) < EARLY_FEES { return; }
    let listed_m = crate::fmt::number_to_string(s.listings[i].listedM.0);
    if super::demand::hash01(&format!("look:{}:{bbl}:{listed_m}", seed_str(s))) >= 0.5 { return; }
    let name = rel_for(s, &id);
    let month = s.month.0;
    let li = &mut s.listings[i];
    li.earlyUntilM = Some(JsNum(month + EARLY_WINDOW_M));
    li.via = Some(id);
    let text = format!("{name} called before the tape: {address} coming to market at {}. {}-month exclusive look.", super::demand::money(li.ask.0), crate::fmt::number_to_string(EARLY_WINDOW_M));
    s.news.insert(0, crate::state::types::NewsItem { q: s.month, kind: crate::state::types::NewsItemKind::Deal, text, bbl: Some(bbl), why: None, lease: None });
}

// ---------------------------------------------------------------- the defaults

/// The building's address as the news prints it.
fn address(rec: &ParcelRecord) -> String { rec.address.clone() }

/// refreshListings' blocked: on the tape, yours, merged, ground-leased, the city's, or a live job's site.
fn blocked(s: &GameState, listed: &HashSet<String>, bbl: &str) -> bool {
    listed.contains(bbl) || s.holdings.get(bbl).is_some() || s.merged.as_ref().is_some_and(|m| m.get(bbl).is_some())
        || s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || is_civic_land(s, bbl)
        || s.cityJobs.iter().flatten().any(|j| j.bbl == bbl && !j.orphaned.unwrap_or(false))
}

/// sim.ts listDefaults: a firm's loan past its cure period is sold by its lender (at what clears the paper); a private
/// owner in default lists ahead of the court (at what its broker hears, not under the tape's floor or the court's).
pub fn list_defaults(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let mut listed: HashSet<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
    let mk = land::market_of(&s.econ);
    let mut snap = lots::TownSnap::new(s, p);
    // (bbl, the lender and the loan's balance and coupon where a desk sells)
    let mut todo: Vec<(String, Option<(String, f64, f64)>)> = Vec::new();
    for (bbl, cl) in s.cityLoans.iter().flat_map(|c| c.0.iter()) {
        if cl.status.as_str() != "workout" || cl.arrearsMs.map_or(0.0, |v| v.0) < T::NOTICE_M || cl.heldBy.as_deref().is_some_and(|x| !x.is_empty()) { continue; }
        todo.push((bbl.clone(), Some((cl.lender.clone(), cl.balance.0, cl.ratePct.0))));
    }
    let n_city = todo.len();
    for (bbl, x) in s.streetLoans.iter().flat_map(|c| c.0.iter()) {
        if x.status.as_str() != "default" { continue; }
        todo.push((bbl.clone(), None));
    }
    for (k, (bbl, lender)) in todo.into_iter().enumerate() {
        if blocked(s, &listed, &bbl) { continue; }
        if k >= n_city && owned_by_firm(s, &bbl) { continue; }
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &bbl) else { continue };
        let built = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
        let listing = {
            let st: &GameState = s;
            let lp = value::LandPx::new(&st.econ, mk.as_ref());
            let value = super::appraise::conveyed_value(st, &lp, &rec, true, None);
            if !(value > 0.0) { continue; }
            let month = st.month.0;
            let mut j = serde_json::json!({ "bbl": bbl, "listedM": month, "expiresM": month + LISTING_TERM_M, "distress": true });
            match &lender {
                Some((name, balance, rate)) => {
                    let ask = super::streetloans::reo_ask(value);
                    let reserve = super::holderbooks::lender_reserve(st, &lp, &rec, &bbl, *balance, Some(*rate), value, ask);
                    j["ask"] = serde_json::json!(JsNum(ask));
                    j["reason"] = serde_json::json!("receiver");
                    j["receiverFor"] = serde_json::json!(name);
                    j["loanBasis"] = serde_json::json!(JsNum(crate::jsnum::min(value, max(0.0, *balance))));
                    j["reserve"] = serde_json::json!(JsNum(reserve));
                }
                None => {
                    let sn = RefCell::new(lots::TownSnap::new(st, p));
                    let recs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
                    // the lot's own scheme: a building's buyers price its redevelopment and conversion on it too
                    let lot = mk.as_ref().and_then(|m| firmplans::lot_of(st, &rec, m));
                    let heard = super::bidround::forced_sale_ask(st, &lp, &recs, &rec, &bbl, value, lot.as_ref());
                    let mut ask = round(max(if heard > 0.0 { heard } else { value }, value * 0.70) / 1000.0) * 1000.0;
                    let reserve = match st.streetLoans.as_ref().and_then(|l| l.get(&bbl)) {
                        Some(loan) => {
                            let noi = if built { super::dealview::deal_view(st, &lp, &rec, &bbl, value, None, None, false, false, true, false).map(|v| v.noi_pre) } else { None };
                            let r = round(super::holderbooks::default_floor(st, Some(loan.ratePct.0), &rec, value, noi) / 1000.0) * 1000.0;
                            ask = max(ask, r);
                            r
                        }
                        None => 0.0,
                    };
                    j["ask"] = serde_json::json!(JsNum(ask));
                    j["reserve"] = serde_json::json!(JsNum(reserve));
                }
            }
            (serde_json::from_value::<Listing>(j).expect("listing"), value)
        };
        let (mut li, value) = listing;
        let ask = li.ask.0;
        if built { stamp_li(s, &rec, &mut li, None); }
        s.listings.push(li);
        let i = s.listings.len() - 1;
        listed.insert(bbl.clone());
        maybe_early_look(s, i, &address(&rec));
        if super::econ::news_chance(s, &format!("motivated:{bbl}"), 0.6) {
            let gap = if value > 0.0 { (ask - value) / value } else { 0.0 };
            let vs = if gap.abs() < 0.005 { "at appraisal".to_string() } else {
                format!("{}% {} appraisal ({})", crate::fmt::number_to_string(round(gap.abs() * 100.0)), if gap < 0.0 { "under" } else { "over" }, super::demand::money(value))
            };
            let text = format!("Motivated seller: {} listed at {}, {vs}.", address(&rec), super::demand::money(ask));
            s.news.insert(0, crate::state::types::NewsItem { q: s.month, kind: crate::state::types::NewsItemKind::Event, text, bbl: None, why: None, lease: None });
        }
    }
}
