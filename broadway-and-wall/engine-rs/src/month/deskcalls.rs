// The firms' acquisition desks off the tape (offmarket.ts deskCalls,
// publicLeads), and an owner's answer to a call (actions.ts ownerAnswersCall).
// Each firm's people call on owners who have not listed: the dirt beside its
// own lots, deeds it named or left a door open on, the public leads (a
// balloon it cannot refinance, a default, a withdrawn listing), and knocks on
// doors across the town, weighted to where it holds. A napkin screens each
// (the price, the cheque, the box, a going-in yield over its rate); the best
// it values in full, and the ones worth more than the owner's ask it calls.

use crate::fmath::{exp, log, pow};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::maturities::Town;
use super::tables as T;
use super::{dealview, firmplans, holderfloor, holding, mind, negotiation, position, room, sellerread, value};

type P = JsMap<ParcelRecord>;

/// rivals.ts ownerOf: the first firm whose book lists the deed (its index in the roster).
pub fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { s.rivals.iter().position(|r| r.bbls.iter().any(|b| b == bbl)) }
fn is_land(rec: &ParcelRecord) -> bool { rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) }
fn stressed(r: &Rival) -> bool { r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn exiting(r: &Rival) -> bool { r.homeBy.is_some() || r.sellByM.is_some() }

/// demand.ts isCivicLand.
pub fn is_civic_land(s: &GameState, bbl: &str) -> bool { s.civicLand.as_ref().is_some_and(|m| m.get(bbl).is_some()) }
/// firms.ts ownerFirm (is there a firm, or you, on the deed).
pub fn owner_firm(s: &GameState, bbl: &str) -> bool { s.holdings.get(bbl).is_some() || owner_of(s, bbl).is_some() }
/// propmarket.ts sellerBasis: what the deed last traded for.
pub fn seller_basis(s: &GameState, bbl: &str) -> Option<f64> {
    super::holdertax::property_timeline(s, bbl).into_iter().find(|e| e.trade && e.amount.unwrap_or(0.0) > 0.0).and_then(|e| e.amount)
}
/// propmarket.ts anchoredAsk: a building's owner anchors on what it paid, a share of the way.
pub fn anchored_ask(s: &GameState, rec: &ParcelRecord, value: f64) -> f64 {
    if is_land(rec) { return value; }
    match seller_basis(s, &rec.bbl) { Some(b) if b > value => value + T::LOSS_AVERSION * (b - value), _ => value }
}
/// value.ts ownerAskPsf: a lot's owner reads the land price through the market's belief and its own error.
pub fn owner_ask_psf(lp: &value::LandPx, rec: &ParcelRecord, e: &Econ) -> f64 {
    let belief = match (e.landMkt, e.landBelief) { (Some(m), Some(b)) if m.0 != 0.0 && !m.0.is_nan() && b.0 != 0.0 && !b.0.is_nan() => b.0 / m.0, _ => 1.0 };
    lp.psf(rec) * belief * exp(T::OWNER_ERR_SIGMA * super::tenant::hash_normal(&rec.bbl))
}

/// offmarket.ts publicLeads: the deeds the street knows are in play (a balloon short, a default, a withdrawn listing),
/// with the month each was first seen. Mutates the withdrawn register and the leads seen.
pub fn public_leads(s: &mut GameState) -> Vec<(String, &'static str, f64)> {
    let t = s.month.0;
    let mut out: Vec<(String, &'static str, f64)> = Vec::new();
    let set = |out: &mut Vec<(String, &'static str, f64)>, b: &str, kind: &'static str| match out.iter_mut().find(|x| x.0 == b) { Some(x) => x.1 = kind, None => out.push((b.to_string(), kind, t)) };
    // Quotes are independent. Replay defaults and refinancing shortfalls
    // together in the original book order before any firm draws a lead.
    let mut candidates = Vec::new();
    let mut requests = Vec::new();
    for (_, x) in s.streetLoans.iter().flat_map(|loans| &loans.0) {
        if matches!(x.status, StreetLoanStatus::Watch | StreetLoanStatus::Default) {
            candidates.push((x, None));
            continue;
        }
        if x.maturityM.0 - t > T::REFI_LEAD_M || x.maturityM.0 < t { continue; }
        candidates.push((x, Some(requests.len())));
        requests.push((x.value.0, x.noiYr.0, 0.95));
    }
    let proceeds = dealview::refi_batch(s, &requests);
    for (x, quote) in candidates {
        match quote {
            None => set(&mut out, &x.bbl, "default"),
            Some(i) if proceeds[i] < x.balance.0 => set(&mut out, &x.bbl, "refi"),
            _ => {}
        }
    }
    let wd: Vec<(String, f64)> = s.withdrawn.as_ref().map_or(Vec::new(), |m| m.0.iter().map(|(k, v)| (k.clone(), v.m.0)).collect());
    for (bbl, m) in wd {
        if t - m > T::WITHDRAWN_LEAD_M { s.withdrawn.as_mut().unwrap().remove(&bbl); continue; }
        if !out.iter().any(|x| x.0 == bbl) { out.push((bbl, "withdrawn", t)); }
    }
    let seen = s.leadSeen.get_or_insert_with(JsMap::new);
    let keys: Vec<String> = seen.keys().map(String::from).collect();
    for b in keys { if !out.iter().any(|x| x.0 == b) { seen.remove(&b); } }
    for l in out.iter_mut() {
        if seen.get(&l.0).is_none() { seen.set(&l.0, JsNum(t)); }
        l.2 = seen.get(&l.0).unwrap().0;
    }
    out
}

/// actions.ts assemblagePressure: the share of the lot's neighbours the caller (or you) already holds.
pub fn assemblage_pressure(s: &GameState, bbl: &str, owner: Option<usize>) -> f64 {
    let nbrs = crate::state::ADJACENCY.with(|a| a.borrow().as_ref().and_then(|t| t.get(bbl).cloned())).unwrap_or_default();
    if nbrs.is_empty() { return 0.0; }
    let held = nbrs.iter().filter(|n| match owner { Some(i) => owner_of(s, n) == Some(i), None => s.holdings.get(n).is_some() }).count();
    held as f64 / nbrs.len() as f64
}

/// actions.ts ownerAnswersCall's answer.
#[derive(Clone, Debug)]
pub struct OwnerAnswer { pub reserve: f64, pub quotes: bool, pub ask: Option<f64>, pub value: f64, pub unadvised: f64 }

/// actions.ts ownerAnswersCall: the owner's floor (a lot's ask, else the holder's own floor on its building), raised by
/// the caller's hold on the block, how long since the owner last had it valued (a draw on `ch`), and whether it names
/// a number. None where the owner will not deal (a lender, no floor).
pub fn owner_answers_call(s: &mut GameState, p: &P, rec: &ParcelRecord, held: Option<&Holder>, caller: usize, ch: &str) -> Option<OwnerAnswer> {
    let held = held?;
    if held.kind == SellerKind::Lender { return None; }
    let bbl = rec.bbl.clone();
    let m = super::land::market_of(&s.econ);
    let val = { let lp = value::LandPx::new(&s.econ, m.as_ref()); value::asset_value(&lp, rec, &s.econ, holding::initial_condition(rec), None) };
    let base = if rec.class == AssetClass::Land && !(rec.bldgArea.0 > 0.0) && owner_of(s, &bbl).is_none() && !is_civic_land(s, &bbl) {
        let lp = value::LandPx::new(&s.econ, m.as_ref());
        owner_ask_psf(&lp, rec, &s.econ) * rec.lotArea.0
    } else if !is_land(rec) && owner_of(s, &bbl).is_none() {
        let prior = s.approaches.get(&bbl).cloned();
        let own = prior.as_ref().is_some_and(|a| a.roll.is_some() || a.occ.is_some());
        if !own {
            s.approaches.set(&bbl, serde_json::from_value(serde_json::json!({ "q": s.month.0, "refused": false })).expect("an approach"));
            super::leasingmonth::stamp_approach(s, rec, &bbl);
        }
        let f = {
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            match holderfloor::holder_view(s, &lp, rec, &bbl, Some(&held.id)) {
                Some((view, v)) => { let mut snap = super::lots::TownSnap::new(s, p); holderfloor::holder_floor(s, p, &mut snap, &lp, held, rec, &bbl, &view, v, None).map(|x| x.f) }
                None => None,
            }
        };
        if !own { match prior { Some(a) => s.approaches.set(&bbl, a), None => { s.approaches.remove(&bbl); } } }
        match f { Some(f) if f > 0.0 => f, _ => return None }
    } else { return None };
    let pr = assemblage_pressure(s, &bbl, Some(caller));
    let holdout = 0.22 * pr + 0.55 * pow(pr, 3.0);
    let age_m = -T::PRIVATE_VALUATION_AGE_M * log(max(1e-9, super::nation::draw(s, ch)));
    // actions.ts ownerNumber
    let reserve = round(base * (1.0 + holdout) / 1000.0) * 1000.0;
    let unadvised = 1.0 - 1.0 / (1.0 + age_m / 24.0);
    let quotes = age_m < T::QUOTE_HALF_M;
    let ask = if quotes { Some(round(reserve * (1.0 + T::OWNER_ROOM * (1.0 + max(0.0, min(1.0, unadvised)))) / 1000.0) * 1000.0) } else { None };
    Some(OwnerAnswer { reserve, quotes, ask, value: val, unadvised })
}

/// offmarket.ts DeskCall: a firm calls an owner about a deed it values at `max` (and needs `keep` for the build).
#[derive(Clone, Debug)]
pub struct DeskCall { pub r: usize, pub rec: ParcelRecord, pub held: Holder, pub max: f64, pub keep: f64 }

struct DeedRead { rec: ParcelRecord, held: Holder, grade: &'static str, ask: f64, land: bool, view: Option<Option<super::dealview::DealView>> }

/// offmarket.ts deskCalls: the month's calls, firm by firm. Mutates the firms' doors and named asks, the leads seen,
/// and the draws on "reach".
pub fn desk_calls(s: &mut GameState, p: &P) -> Vec<DeskCall> {
    let mut out: Vec<DeskCall> = Vec::new();
    // lotIndex: the town's lots by district, the districts sorted
    let mut by_district: Vec<(&str, Vec<&str>)> = Vec::new();
    for (k, rec) in p.0.iter() {
        let d = &rec.district;
        if d.is_empty() { continue; }
        match by_district.iter_mut().find(|x| x.0 == d) { Some(x) => x.1.push(k), None => by_district.push((d, vec![k])) }
    }
    by_district.sort_by(|a, b| a.0.cmp(b.0));
    if by_district.is_empty() { return out; }
    let t = s.month.0;
    let leads = public_leads(s);
    // read only by key (CPU_USE_REPORT.md: walked lists made the desks' pass quadratic in its candidates)
    let listed: std::collections::HashSet<String, crate::fxhash::FxBuild> = s.listings.iter().map(|l| l.bbl.clone()).collect();
    let building: std::collections::HashSet<String, crate::fxhash::FxBuild> = s.cityJobs.as_deref().unwrap_or(&[]).iter().map(|j| j.bbl.clone()).collect();
    let mut reads: crate::fxhash::FxMap<String, Option<DeedRead>> = Default::default();
    let street = firmplans::street_reader("street", None);
    // This pass only gathers calls. It changes doors, named asks and the
    // reach stream, but no land prices, buildings, ownership or demand.
    let town = Town::new(s, p);
    // The funded appraisal is distinct from the owner's ask and the
    // unfinanced screen. Share it and the site only during call planning.
    // No buyer's budget, beliefs, strategy or price goes in this map.
    let mut underwriting = crate::fxhash::FxMap::default();
    // by bbl, the first lead's (as a walk of the leads finds it): read once a lead, for every firm (CPU_USE_REPORT.md)
    let lead_district: crate::fxhash::FxMap<String, Option<String>> = {
        let mut m: crate::fxhash::FxMap<String, Option<String>> = Default::default();
        for l in &leads { if !m.contains_key(&l.0) { let d = town.rec(s, &l.0).map(|r| r.district); m.insert(l.0.clone(), d); } }
        m
    };
    // WHO OWNS WHAT, once for the pass (owner_firm walked every firm's deeds for each lot it was asked about,
    // CPU_USE_REPORT.md). Nothing in the pass buys or sells (its calls are carried out after it), and the count guard
    // below falls back to the walk if the books ever change under it.
    let deeds_count = |s: &GameState| s.holdings.len() + s.rivals.iter().map(|r| r.bbls.len()).sum::<usize>();
    let owned_at = deeds_count(s);
    let owned: std::collections::HashSet<String, crate::fxhash::FxBuild> =
        s.holdings.keys().map(String::from).chain(s.rivals.iter().flat_map(|r| r.bbls.iter().cloned())).collect();
    let owned_now = |s: &GameState, bbl: &str| if deeds_count(s) == owned_at { owned.contains(bbl) } else { owner_firm(s, bbl) };
    for i in 0..s.rivals.len() {
        {
            let r = &s.rivals[i];
            if r.failedM.is_some() || stressed(r) || exiting(r) { continue; }
        }
        let mut room_left = room::deal_room(s, &s.rivals[i], None, None);
        if !(room_left > 0.0) { continue; }
        let l = max(1.0, position::staff_of(s, &s.rivals[i]).L.0.floor());
        let own: Vec<String> = s.rivals[i].bbls.clone();
        let mut present: Vec<(String, f64)> = Vec::new();
        let mut dirt = Vec::new();
        for b in &own {
            let Some(rec) = town.rec(s, b) else { continue };
            if rec.class == AssetClass::Land { dirt.push(b); }
            if !rec.district.is_empty() {
                match present.iter_mut().find(|x| x.0 == rec.district) {
                    Some(x) => x.1 += 1.0,
                    None => present.push((rec.district, 1.0)),
                }
            }
        }
        let shut = |s: &GameState, bbl: &str| s.rivals[i].doors.as_ref().and_then(|d| d.get(bbl)).map_or(0.0, |v| v.0) > t && s.rivals[i].namedAsk.as_ref().and_then(|n| n.get(bbl)).is_none();
        let own_set: std::collections::HashSet<&str, crate::fxhash::FxBuild> = own.iter().map(|x| x.as_str()).collect();
        let mut seen: std::collections::HashSet<String, crate::fxhash::FxBuild> = Default::default();
        let mut cand: Vec<String> = Vec::new();
        let add = |seen: &mut std::collections::HashSet<String, crate::fxhash::FxBuild>, cand: &mut Vec<String>, bbl: String| { if seen.contains(&bbl) || own_set.contains(bbl.as_str()) { return; } seen.insert(bbl.clone()); cand.push(bbl); };
        // Only the candidate parcel IDs escape this read. Borrowing avoids
        // copying the entire town and rebuilding its index for every firm.
        crate::state::ADJACENCY.with(|cell| {
            let adj = cell.borrow();
            let Some(adj) = adj.as_ref() else { return };
            for b in dirt {
                let Some(neighbors) = adj.get(b) else { continue };
                for n in neighbors {
                    let root = s.merged.as_ref().and_then(|m| m.get(n)).unwrap_or(n);
                    add(&mut seen, &mut cand, root.clone());
                }
            }
        });
        let mut named: Vec<String> = s.rivals[i].namedAsk.as_ref().map_or(Vec::new(), |m| m.keys().map(String::from).collect());
        named.sort();
        for b in named { add(&mut seen, &mut cand, b); }
        let mut doors: Vec<(String, f64)> = s.rivals[i].doors.as_ref().map_or(Vec::new(), |m| m.0.iter().map(|(k, v)| (k.clone(), v.0)).collect());
        doors.sort_by(|a, b| a.0.cmp(&b.0));
        for (b, until) in doors { if until <= t { add(&mut seen, &mut cand, b.clone()); s.rivals[i].doors.as_mut().unwrap().remove(&b); } }
        for (b, _, since) in &leads {
            let d = lead_district.get(b).and_then(Option::as_ref);
            if *since == t && !d.is_some_and(|d| !d.is_empty() && present.iter().any(|x| &x.0 == d)) { continue; }
            add(&mut seen, &mut cand, b.clone());
        }
        let (deployable, lev, ticket, rate) = {
            let r = &s.rivals[i];
            let dep = position::deployable(s, &town, r);
            let ticket = town.read(s, |lp, recs, _| room::ticket_of(s, lp, recs, r));
            (dep, room::deal_ltv_cap(s, r), ticket, firmplans::firm_asset_rate(s, r))
        };
        let m = mind::mind_of(s, &s.rivals[i]);
        let plans: Vec<String> = m.r#box.plans.iter().map(|x| serde_json::to_value(x).unwrap().as_str().unwrap_or("").to_string()).collect();
        let let_up = plans.iter().any(|x| x == "lease_up_hold" || x == "lease_up_sell");
        let mut napkins: Vec<(String, f64)> = Vec::new();
        let screen = |s: &mut GameState, reads: &mut crate::fxhash::FxMap<String, Option<DeedRead>>, bbl: &str| -> Option<f64> {
            if shut(s, bbl) { return None; }
            // readOf, remembered for the month's every firm
            if !reads.contains_key(bbl) {
                let mut d = None;
                let free = !owned_now(s, bbl) && !is_civic_land(s, bbl) && !listed.contains(bbl) && s.developments.get(bbl).is_none()
                    && !building.contains(bbl) && t - s.lastTradeM.as_ref().and_then(|m| m.get(bbl)).map_or(-999.0, |v| v.0) >= 24.0;
                if free {
                    if let Some(rec) = town.rec(s, bbl) {
                        let held = if rec.lotArea.0 > 0.0 { super::owners::holder_of_unowned(s, p, bbl, &rec) } else { None };
                        if let Some(held) = held {
                            let grade = holding::initial_condition(&rec);
                            let land = is_land(&rec);
                            let lp = value::LandPx::new(&s.econ, town.m.as_ref());
                            let v = if land { value::asset_value(&lp, &rec, &s.econ, grade, None) } else { sellerread::own_read_of(s, &lp, &street, &rec, bbl, 0.0, Some(grade), None, None) };
                            let ask = anchored_ask(s, &rec, v);
                            if ask > 0.0 { d = Some(DeedRead { rec, held, grade, ask, land, view: if land { Some(None) } else { None } }); }
                        }
                    }
                }
                reads.insert(bbl.to_string(), d);
            }
            let Some(d) = reads[bbl].as_ref() else { return None };
            if d.ask < ticket || d.ask * (1.0 + T::BUY_CLOSING - lev) > deployable { return None; }
            let id = negotiation::neg_id(bbl, &negotiation::party_key("firm", Some(&s.rivals[i].id)));
            if s.negs.as_ref().and_then(|n| n.get(&id)).is_some_and(|n| n.state.as_str() == "open") { return None; }
            if !d.land && d.view.is_none() {
                let lp = value::LandPx::new(&s.econ, town.m.as_ref());
                let v = dealview::deal_view(s, &lp, &d.rec, bbl, d.ask, Some(d.grade), None, false, false, true, false);
                reads.get_mut(bbl).unwrap().as_mut().unwrap().view = Some(v);
            }
            let d = reads[bbl].as_ref().unwrap();
            let o = firmplans::PlanOpts::default();
            let admits = if d.land { firmplans::box_admits(s, &s.rivals[i], &d.rec, None, &o) } else {
                match d.view.as_ref().unwrap() { Some(v) => firmplans::box_admits(s, &s.rivals[i], &d.rec, Some(v), &o), None => false }
            };
            if !admits { return None; }
            let mut nap = 1.0;
            if !d.land {
                nap = if let_up {
                    let cu = dealview::catch_up_capex(&d.rec, holding::cond_idx_for_grade(s, &d.rec, Some(d.grade)), s.econ.costIdx.0, s.econ.m.map_or(t, |v| v.0));
                    value::noi_yr(&d.rec, &s.econ, d.grade, true, None) / (d.ask + cu) - rate
                } else { value::noi_yr(&d.rec, &s.econ, d.grade, false, None) / d.ask - rate };
            }
            if nap > 0.0 { Some(nap) } else { None }
        };
        for b in cand { if let Some(n) = screen(s, &mut reads, &b) { napkins.push((b, n)); } }
        let knocks = max(0.0, l - napkins.len() as f64) as usize;
        if knocks > 0 {
            let w: Vec<f64> = by_district.iter().map(|(d, _)| present.iter().find(|x| x.0 == *d).map_or(0.0, |x| x.1) + 1.0).collect();
            let big_w: f64 = w.iter().sum();
            for _ in 0..knocks {
                let mut u = super::nation::draw(s, "reach") * big_w;
                let mut k = 0;
                while k < by_district.len() - 1 && u >= w[k] { u -= w[k]; k += 1; }
                let pool = &by_district[k].1;
                let bbl = pool[min((pool.len() - 1) as f64, ((u / w[k]) * pool.len() as f64).floor()) as usize];
                if seen.contains(bbl) || own_set.contains(bbl) { continue; }
                seen.insert(bbl.to_string());
                if let Some(n) = screen(s, &mut reads, bbl) { napkins.push((bbl.to_string(), n)); }
            }
        }
        if napkins.is_empty() { continue; }
        super::firmops::js_sort_by(&mut napkins, |a, b| { let d = b.1 - a.1; if d != 0.0 && !d.is_nan() { d } else if a.0 < b.0 { -1.0 } else { 1.0 } });
        let mut valued: Vec<(String, f64, f64, f64)> = Vec::new();
        for (bbl, _) in napkins.iter().take(l as usize) {
            let d = reads[bbl].as_ref().unwrap();
            let (rec, ask) = (&d.rec, d.ask);
            let plan = town.read(s, |lp, recs, lot_for| {
                let (lot, view) = underwriting.entry(bbl.clone()).or_insert_with(|| {
                    let lot = lot_for(rec);
                    let view = if d.land { None } else { firmplans::market_view(s, lp, rec) };
                    (lot, view)
                });
                if !d.land && view.is_none() { return None; }
                firmplans::fundable_plan(s, lp, recs, &s.rivals[i], rec, view.as_ref(), &firmplans::PlanOpts::default(), lot.as_ref())
                    .filter(|plan| plan.value > 0.0)
            });
            let max_ = plan.as_ref().map_or(0.0, |p| p.value);
            if let Some(named) = s.rivals[i].namedAsk.as_ref().and_then(|n| n.get(bbl)).map(|v| v.0) {
                if max_ < named { continue; }
                s.rivals[i].namedAsk.as_mut().unwrap().remove(bbl);
                if let Some(dd) = s.rivals[i].doors.as_mut() { dd.remove(bbl); }
            }
            if max_ > ask {
                let build = plan.as_ref().and_then(|p| p.inputs.build).unwrap_or(0.0);
                valued.push((bbl.clone(), max_, room::build_equity_of(s, &s.rivals[i], build), ask));
            }
        }
        super::firmops::js_sort_by(&mut valued, |a, b| { let d = (b.1 - b.3) - (a.1 - a.3); if d != 0.0 && !d.is_nan() { d } else if a.0 < b.0 { -1.0 } else { 1.0 } });
        let mut free = deployable;
        for (bbl, max_, keep, ask) in valued {
            if !(room_left > 0.0) { break; }
            let eq = ask * (1.0 + T::BUY_CLOSING - lev);
            if eq > free { continue; }
            let d = reads[bbl.as_str()].as_ref().unwrap();
            out.push(DeskCall { r: i, rec: d.rec.clone(), held: d.held.clone(), max: max_, keep });
            free -= eq;
            room_left -= 1.0;
        }
    }
    out
}
