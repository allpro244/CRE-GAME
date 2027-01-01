//! READ-ONLY QUERIES the interface asks of the engine between months (value.ts, leasing.ts, mix.ts, space.ts,
//! dev.ts, absorption.ts, pricing.ts, market.ts, history.ts, owners.ts, rivals.ts, actions.ts' sale reads, plates.ts; sim.ts, goals.ts and standing.ts's
//! summaries, month/summary.rs; batches 3 and 4, the screens' reads, month/screens.rs): each runs the Rust port of the TypeScript function on the state
//! summaries, month/summary.rs; batch 3, the screens' reads, month/screens.rs; batch 5, value.ts's ask, flats,
//! occupancy and income reads; batch 6, its disclosure, tax, income and lot reads): each runs the Rust port of the TypeScript function on the state
//! as handed, leaves it untouched, and answers the function's return value (`ret`, JSON: NaN and Infinity read
//! null, as JSON.stringify writes them).
//!
//! The arguments are the TypeScript call's, with a parcel record passed as its bbl: the arm resolves it as the
//! interface does (`resolveRec(parcels, game, bbl)`), and a holding is `game.holdings[bbl]`. A record or holding
//! that is not there answers null (the interface never asks it). Proved by test/rs-action.mjs (`read: true`).
use serde_json::Value;
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::{holding, leasereads, lots, rent, screens, signing, value};
use super::{arg, num, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
/// A value as JSON.stringify writes it (a NaN or an Infinity inside reads null).
fn json<T: serde::Serialize>(x: &T) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
/// An optional number argument: `undefined` (JSON null or absent) is None.
fn opt(args: &[Value], i: usize) -> Option<f64> { arg(args, i).as_f64() }
/// A Condition argument; None for `undefined` (or a string no grade is).
fn grade(args: &[Value], i: usize) -> Option<&'static str> { arg(args, i).as_str().and_then(Condition::from_js).map(|c| c.as_str()) }

/// `resolveRec(parcels, game, bbl)`, and `f` on it; None where the parcel is not in the table.
fn with_rec<R>(s: &GameState, bbl: &str, f: impl FnOnce(&ParcelRecord, &JsMap<ParcelRecord>) -> R) -> Option<R> {
    lots::with_parcels(|p| {
        // the held state's records are resolved once (month/heldviews.rs rec)
        let rec = crate::month::heldviews::rec(s, bbl, || { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl) })?;
        Some(f(&rec, p))
    })
}
/// `f` on the bbl's record and the player's holding of it.
fn with_held<R>(s: &GameState, bbl: &str, f: impl FnOnce(&ParcelRecord, &Holding) -> R) -> Option<R> {
    let h = s.holdings.get(bbl)?;
    with_rec(s, bbl, |rec, _| f(rec, h))
}
/// A letter passed whole (the interface holds it); None for `undefined`.
fn loi(args: &[Value], i: usize) -> Option<LOI> { let v = arg(args, i); if v.is_null() { None } else { serde_json::from_value(v.clone()).ok() } }
fn or_null(v: Option<Value>) -> Outcome { ans(v.unwrap_or(Value::Null)) }
/// An approach passed whole (acquire.ts approachLive / approachLastM take the record), or a bbl naming one.
fn approach_arg(s: &GameState, args: &[Value]) -> Option<Approach> {
    match arg(args, 0) {
        Value::String(b) => s.approaches.get(b.as_str()).cloned(),
        Value::Object(_) => serde_json::from_value(arg(args, 0).clone()).ok(),
        _ => None,
    }
}

/// The queries this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let b = text(args, 0);
    if ["marketAppraisal", "inPlace", "asIfOwned", "disclosureFor"].contains(&name) { return super::as_shown(s, &b, |s| read(name, s, args)); }
    read(name, s, args)
}
fn read(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let b = text(args, 0);
    Some(match name {
        // ---- value.ts
        "initialCondition" => or_null(with_rec(s, &b, |rec, _| Value::String(holding::initial_condition(rec).into()))),
        // (s, rec, bbl, grade, parcels): the bbl is the record's
        "marketAppraisal" => {
            let g = grade(args, 1);
            let rec = with_rec(s, &b, |rec, _| rec.clone());
            or_null(rec.map(|rec| lots::with_parcels(|p| n(crate::month::planning::market_appraisal(s, p, &rec, &b, g)))))
        }
        // (s, bbl): the property's appraisal as every page shows it, January's (month/cityappr.rs)
        "cityAppraisal" => {
            let rec = with_rec(s, &b, |rec, _| rec.clone());
            or_null(rec.map(|rec| lots::with_parcels(|p| {
                let a = crate::month::cityappr::read(s, p, &rec);
                let mut v = serde_json::json!({ "v": n(a.v), "land": n(a.land), "m": n(a.m), "landM": n(a.land_m), "cost": a.cost });
                if let Some((u, sf)) = a.scheme { v["use"] = u.into(); v["usable"] = n(sf); }
                v
            })))
        }
        "useRentableSf" => { let u = text(args, 1); or_null(with_rec(s, &b, |rec, _| n(lots::use_rentable_sf(rec, &u)))) }
        "marketRentPsfYr" => { let (c, i) = (grade(args, 1).unwrap_or(""), opt(args, 2)); or_null(with_rec(s, &b, |rec, _| n(value::market_rent_psf_yr(rec, &s.econ, c, i)))) }
        "flatsRollPsf" => or_null(with_held(s, &b, |rec, h| n(holding::flats_roll_psf(rec, &s.econ, &holding::HoldView::of(h))))),
        "useRentPsfYr" => {
            let (c, u, i) = (grade(args, 1).unwrap_or(""), text(args, 2), opt(args, 3));
            or_null(with_rec(s, &b, |rec, _| n(rent::use_rent_psf_yr(rec, &s.econ, c, &u, i))))
        }
        "operatingStatement" => {
            // Infinity is internal to contract_noi_yr. Never put it on the JSON wire.
            let contract = arg(args, 1).as_str() == Some("contract");
            let m = if contract { f64::INFINITY } else { opt(args, 1)? };
            // each line through jn: a NaN or an infinity (a building with no rentable area) crosses as the marked
            // string the switch reads back as the number, where serde would write null
            or_null(with_held(s, &b, |rec, h| {
                let view = holding::HoldView::of(h);
                let o = if contract && view.renovating_until.is_some_and(|end| s.month.0 < end) {
                    // The books charge only carry and ground rent while the building is offline.
                    let noi = holding::contract_noi_yr(rec, &s.econ, &view, s.month.0);
                    let ground = view.ground_rent_out.unwrap_or(0.0);
                    let carry = -noi - ground;
                    holding::OpStatement {
                        noi, groundRent: ground, opex: carry, leakage: if carry > 0.0 { 1.0 } else { 0.0 },
                        opexPsf: carry / lots::rentable_sf(rec).max(1.0), ..Default::default()
                    }
                } else {
                    holding::operating_statement(rec, &s.econ, &view, m)
                };
                let mut v = serde_json::Map::new();
                for (k, x) in [("baseRent", o.base_rent), ("freeRent", o.free_rent), ("recoveredOpex", o.recoveredOpex),
                    ("recoveredTax", o.recoveredTax), ("egi", o.egi), ("opex", o.opex), ("mgmt", o.mgmt), ("reserve", o.reserve),
                    ("tax", o.tax), ("noi", o.noi), ("groundRent", o.groundRent), ("leasedSf", o.leasedSf), ("vacantSf", o.vacantSf),
                    ("leakage", o.leakage), ("opexPsf", o.opexPsf), ("taxPsf", o.taxPsf)] { v.insert(k.into(), super::jn(x)); }
                Value::Object(v)
            }))
        }
        // (t): the holding's tenant at the index
        "recoveryOf" => {
            let t = s.holdings.get(&b).and_then(|h| h.tenants.get(num(args, 1) as usize));
            or_null(t.map(|t| Value::String(crate::month::leasedesk::recovery_of(t).into())))
        }
        "landValue" => or_null(with_rec(s, &b, |rec, _| {
            let mk = crate::month::land::market_of(&s.econ);
            n(value::LandPx::new(&s.econ, mk.as_ref()).value(rec))
        })),
        "physicalOcc" => or_null(with_held(s, &b, |rec, h| n(holding::physical_occ(rec, &holding::HoldView::of(h))))),
        "assetValue" => {
            let (c, i) = (grade(args, 1).unwrap_or(""), opt(args, 2));
            or_null(with_rec(s, &b, |rec, _| {
                let mk = crate::month::land::market_of(&s.econ);
                n(value::asset_value(&value::LandPx::new(&s.econ, mk.as_ref()), rec, &s.econ, c, i))
            }))
        }
        "capRateFor" => { let (c, i) = (grade(args, 1).unwrap_or(""), opt(args, 2)); or_null(with_rec(s, &b, |rec, _| n(value::cap_rate_for(rec, &s.econ, c, i)))) }
        "plateOf" => or_null(with_rec(s, &b, |rec, _| n(lots::plate_of(rec)))),
        "remainingAbatement" => { let m = num(args, 1); or_null(s.holdings.get(&b).map(|h| n(holding::remaining_abatement(&holding::HoldView::of(h), m)))) }
        // ---- leasing.ts
        "walt" => { let q = num(args, 1); or_null(s.holdings.get(&b).map(|h| n(crate::month::balloon::walt(h, q)))) }
        "useVacantSf" => { let (u, m) = (text(args, 1), opt(args, 2)); or_null(with_held(s, &b, |rec, h| n(leasereads::use_vacant_sf(rec, h, &u, m)))) }
        "minLettableSf" => { let u = text(args, 1); or_null(with_rec(s, &b, |rec, _| n(crate::month::street::min_lettable_sf(rec, &u)))) }
        // (s, parcels, t): a sitting tenant, by its building and its place in the roll; a partner's share is called in (signing.rs partner_funds)
        "moveOutCost" => or_null(with_held(s, &b, |rec, h| h.tenants.get(num(args, 1) as usize).map(|t| {
            let cost = crate::month::leasingmonth::make_ready_cost(rec, std::slice::from_ref(t), s.econ.costIdx.0);
            n(cost - crate::jsnum::round(cost * h.jv.as_ref().map_or(0.0, |j| j.share.0)))
        })).flatten()),
        // (loi, feeRate): the letter itself is the argument
        "loiSigningCost" => or_null(loi(args, 0).map(|l| n(signing::loi_signing_cost(&l, opt(args, 1))))),
        "loiSigningBill" => or_null(loi(args, 0).map(|l| json(&signing::signing_bill(s, &l)))),
        "loiSigningCash" => or_null(loi(args, 0).map(|l| n(signing::loi_signing_cash(&l)))),
        // (t): a letter or a lease, read for its bumpPct alone
        "bumpOf" => ans(n(crate::month::leasedesk::bump_of(arg(args, 0).get("bumpPct").and_then(Value::as_f64).map(JsNum)))),
        // (game.holdings[bbl], loi?)
        "exclusiveFeeRate" => { let l = loi(args, 1); ans(signing::exclusive_fee_rate(s.holdings.get(&b), l.as_ref()).map_or(Value::Null, n)) }
        "isCommercial" => or_null(with_rec(s, &b, |rec, _| Value::Bool(lots::is_commercial(rec)))),
        "vacantSf" => or_null(with_held(s, &b, |rec, h| n(leasereads::vacant_sf(rec, h)))),
        // ---- mix.ts, space.ts
        "dominantUse" => or_null(with_rec(s, &b, |rec, _| Value::String(leasereads::dominant_use(rec)))),
        "uses" => or_null(with_rec(s, &b, |rec, _| Value::from(lots::uses(rec)))),
        "useSf" => { let u = text(args, 1); or_null(with_rec(s, &b, |rec, _| n(lots::use_sf(rec, &u)))) }
        // (econ, k)
        "availability" => ans(n(crate::month::econ::availability(&s.econ, &b))),
        // ---- dev.ts, absorption.ts, pricing.ts, market.ts
        "replacementCost" => or_null(with_rec(s, &b, |rec, _| n(value::replacement_cost(rec, &s.econ)))),
        "currentAskPsfYr" => { let u = text(args, 1); or_null(with_held(s, &b, |rec, h| n(leasereads::current_ask_psf_yr(rec, &s.econ, h, &u)))) }
        // (bench, spread, { standingAdd?, rel?, dealAdd? })
        "bankRatePct" => {
            let t = arg(args, 2);
            let k = |f: &str| t.get(f).and_then(Value::as_f64).unwrap_or(0.0);
            ans(n(crate::month::pricing::bank_rate_pct(num(args, 0), num(args, 1), k("standingAdd"), k("rel"), k("dealAdd"))))
        }
        // (econ)
        "shortIndexOf" => ans(n(crate::month::pricing::short_index_of(&s.econ))),
        // ---- history.ts, owners.ts, rivals.ts, actions.ts, plates.ts
        // (s, bbl): every event, the comps tape folded in, newest first
        "propertyTimeline" => ans(json(&crate::month::holdertax::property_events(s, &b))),
        // (s, parcels, bbl)
        "holderOf" => ans(lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            crate::month::owners::holder_of(s, p, &mut snap, &b).map_or(Value::Null, |h| json(&h))
        })),
        // (s, bbl): the firm itself
        "ownerOf" => ans(crate::month::deskcalls::owner_of(s, &b).map_or(Value::Null, |i| json(&s.rivals[i]))),
        // (s, parcels, game.holdings[bbl], price)
        "saleProceedsToSeller" | "sellerCashAtClose" => {
            let price = num(args, 1);
            let Some(h) = s.holdings.get(&b).cloned() else { return Some(ans(Value::Null)) };
            ans(lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut dv = crate::month::streetmonth::DeskViews::new(p);
                if name == "sellerCashAtClose" { n(crate::month::sale::seller_cash_at_close(s, &mut dv, p, &mut snap, &h, price)) }
                else { json(&crate::month::sale::sale_proceeds_to_seller(s, &mut dv, p, &mut snap, &h, price)) }
            }))
        }
        // actions.ts saleExchangeLadder(s, parcels, h, price): what an exchange's replacement buys would leave due
        "saleExchangeLadder" => {
            use crate::jsnum::round;
            let price = num(args, 1);
            let Some(h) = s.holdings.get(&b).cloned() else { return Some(ans(Value::Null)) };
            let tax = lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut dv = crate::month::streetmonth::DeskViews::new(p);
                crate::month::sale::sale_proceeds_to_seller(s, &mut dv, p, &mut snap, &h, price).tax
            });
            if !crate::month::sale::sale_closes_into_exchange(s, &h, tax) { return Some(ans(Value::Null)) }
            let pm = crate::month::sale::exchange_min_price(s, &h, price);
            let g = 0f64.max(crate::month::sale::sale_gains(s, &h, price).0);
            if !(g > 0.0) || !(pm > 0.0) { return Some(ans(Value::Null)) }
            let due = |q: f64| round(tax * g.min(0f64.max(pm - q)) / g);
            let floor = 0f64.max(pm - g);
            let mut buys: Vec<f64> = Vec::new();
            for x in [0.0, floor, round(floor + (pm - floor) / 2.0), pm] { let x = round(x); if !buys.contains(&x) { buys.push(x); } }
            buys.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            let rows: Vec<Value> = buys.iter().map(|&q| serde_json::json!({ "buy": n(q), "due": n(due(q)), "deferred": n(tax - due(q)) })).collect();
            ans(serde_json::json!({ "minPrice": n(pm), "gain": n(g), "tax": n(tax), "byM": n(s.month.0 + crate::month::tables::EXCHANGE_WINDOW_M), "rows": rows }))
        }
        // firmDeals.ts streetView(s, bbl): the firms talking to the deed's seller, those with an offer on the table first
        "streetView" => {
            let mut firms: Vec<(bool, f64, String, Value)> = Vec::new();
            let mut offers = 0.0;
            for g in s.negs.as_ref().map(|m| m.0.iter().map(|(_, v)| v).collect::<Vec<_>>()).unwrap_or_default() {
                if g.bbl != b || g.buyer.get("k").and_then(Value::as_str) != Some("firm") || !matches!(g.via, NegotiationVia::Listing | NegotiationVia::Approach) { continue }
                let id = g.buyer.get("id").and_then(Value::as_str).unwrap_or("").to_string();
                let name = s.rivals.iter().find(|r| r.id == id).map_or("a firm".to_string(), |r| r.name.clone());
                let offer = g.state == NegotiationState::Open && g.offers.iter().any(|o| o.by == NegOfferBy::Buyer);
                if offer { offers += 1.0; }
                let mut o = serde_json::json!({ "id": id, "name": name, "offer": offer, "sinceM": n(g.openedM.0), "state": serde_json::to_value(g.state).unwrap_or(Value::Null) });
                if let Some(w) = &g.why { o["why"] = serde_json::to_value(w).unwrap_or(Value::Null); }
                firms.push((offer, g.openedM.0, id, o));
            }
            firms.sort_by(|x, y| (y.0 as i32 - x.0 as i32).cmp(&0).then(x.1.partial_cmp(&y.1).unwrap_or(std::cmp::Ordering::Equal)).then(if x.2 < y.2 { std::cmp::Ordering::Less } else { std::cmp::Ordering::Greater }));
            ans(serde_json::json!({ "firms": firms.into_iter().map(|f| f.3).collect::<Vec<_>>(), "offers": n(offers) }))
        }
        // (s, game.holdings[bbl], tax)
        "saleClosesIntoExchange" => { let t = num(args, 1); or_null(s.holdings.get(&b).map(|h| Value::Bool(crate::month::sale::sale_closes_into_exchange(s, h, t)))) }
        // ---- the screens' summary reads (month/summary.rs)
        // (s, parcels)
        "portfolioMonthlyCF" => ans(n(lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); crate::month::summary::portfolio_monthly_cf(s, p, &mut snap) }))),
        // (s, cash): what the bank and the bills pay a month on so much cash, as the month books it
        "cashInterestMonthly" => ans(n(crate::month::firmbills::cash_interest_monthly(s, num(args, 0)))),
        // (s, parcels)
        "portfolioFreeRent" => {
            let (mo, left, until) = lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); crate::month::summary::portfolio_free_rent(s, p, &mut snap) });
            ans(serde_json::json!({ "mo": n(mo), "left": n(left), "until": n(until) }))
        }
        "goalProgress" | "goalVerdict" => ans(lots::with_parcels(|p| crate::month::towngoals::today(s, p, |s| {
            let s = &*s;
            let mut snap = lots::TownSnap::new(s, p);
            if name == "goalVerdict" { crate::month::summary::goal_verdict(s, Some(p), Some(&mut snap)).map_or(Value::Null, |v| Value::String(v.into())) }
            else { crate::month::summary::goal_progress(s, Some(p), Some(&mut snap)).map_or(Value::Null, |(share, text)| {
                let left = s.goal.as_ref().map_or_else(Vec::new, |g| crate::month::towngoals::left(s, g, p));
let mut out = serde_json::json!({ "share": n(share), "text": text });
                if !left.is_empty() { out["left"] = serde_json::json!(left); }
                if let Some(a) = s.goal.as_ref().and_then(|g| crate::month::towngoals::pace(s, g, p, &mut snap)) { out["pace"] = a.text.into(); if a.out { out["out"] = true.into(); } }
                out
            }) }
        }))),
        // (s, y, milestoneList, startYear)
        "yearReview" => {
            let list: Vec<crate::month::summary::Milestone> = serde_json::from_value(arg(args, 1).clone()).unwrap_or_default();
            ans(crate::month::summary::year_review(s, num(args, 0), &list, num(args, 2)).map_or(Value::Null, |r| json(&r)))
        }
        // (s, parcels, from, to): why net worth moved between the close of one month and of another
        "nwMove" => ans(lots::with_parcels(|p| crate::month::nwwhy::read(s, p, num(args, 0), num(args, 1)))),
        // (a, b): the earlier state is the argument, the later one the state
        "periodRecap" => {
            let a = arg(args, 0);
            let f = |k: &str| a.get(k).and_then(Value::as_f64).unwrap_or(0.0);
            let nw = a.get("nwHistory").and_then(Value::as_array).and_then(|h| h.last()).and_then(Value::as_f64).unwrap_or(0.0);
            ans(json(&crate::month::summary::period_recap(f("month"), f("cash"), nw, f("delivered"), s)))
        }
        "stacksOf" => or_null(with_rec(s, &b, |rec, _| json(&lots::stacks_of(rec)))),
        // ---- batch 3 (month/screens.rs and the existing ports)
        // value.ts (rec, s, bbl, price)
        "inPlace" => { let px = num(args, 1); or_null(with_rec(s, &b, |rec, _| screens::in_place(s, rec, &b, px))) }
        // the record already carries its block's drift (lots::resolve_rec): adding it again counted the drift twice
        "demandNow" => or_null(with_rec(s, &b, |rec, _| n(rec.demandScore.0))),
        "ownedHoldingNoiYr" | "ownedContractNoiYr" => {
            let Some(h) = s.holdings.get(&b) else { return Some(ans(Value::Null)) };
            ans(n(with_rec(s, &b, |rec, _| {
                // a lot reads as it does everywhere else (a job on it has shut the car park)
                if name == "ownedContractNoiYr" && h.groundLeased != Some(true) && rec.class != AssetClass::Land { holding::contract_noi_yr(rec, &s.econ, &holding::HoldView::of(h), s.month.0) }
                else { crate::month::credit::owned_holding_noi_yr_from_rec(s, rec, h) }
            }).unwrap_or(0.0)))
        }
        // (rec, econ, use?, condIdx?)
        "scoreParts" => { let (u, i) = (arg(args, 1).as_str().map(String::from), opt(args, 2)); or_null(with_rec(s, &b, |rec, _| screens::score_parts(rec, &s.econ, u.as_deref(), i))) }
        "appraise" => { let (lo, mid, hi) = screens::appraise(&b, num(args, 1)); ans(serde_json::json!({ "lo": n(lo), "mid": n(mid), "hi": n(hi) })) }
        "isLeasedFee" => ans(Value::Bool(s.holdings.get(&b).is_some_and(|h| h.groundLeased == Some(true)))),
        // ---- leasing.ts, mix.ts
        "occupancyRead" => or_null(with_held(s, &b, |rec, h| {
            let (occ, lo, rem, full) = screens::occupancy_read(rec, h);
            serde_json::json!({ "occ": n(occ), "lettableOcc": n(lo), "remainderSf": n(rem), "fullyLet": full })
        })),
        "portfolioOccupancy" => ans(lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            screens::portfolio_occupancy(s, p, &mut snap).map_or(Value::Null, |(l, t, o)| serde_json::json!({ "leasedSf": n(l), "lettableSf": n(t), "occ": n(o) }))
        })),
        "unitStatus" => { let m = num(args, 1); or_null(with_held(s, &b, |rec, h| screens::unit_status(rec, h, m))) }
        // (econ, rec, h, use, basis)
        "marketRentFor" => {
            let (u, basis) = (text(args, 1), text(args, 2));
            or_null(with_held(s, &b, |rec, h| {
                let hv = holding::HoldView::of(h);
                n(if basis == "face" { holding::managed_rent_psf_yr(rec, &s.econ, &hv, &u) } else { rent::use_rent_psf_yr(rec, &s.econ, h.condition.as_str(), &u, h.condIdx.map(|v| v.0)) })
            }))
        }
        "avgUnitSf" => or_null(with_rec(s, &b, |rec, _| n(screens::avg_unit_sf(rec)))),
        "districtLabel" => or_null(with_rec(s, &b, |rec, _| Value::String(rec.districtName.clone().unwrap_or_else(|| rec.district.clone())))),
        "isMixedUse" => or_null(with_rec(s, &b, |rec, _| Value::Bool(rec.class != AssetClass::Land
            && lots::mix_of(rec).iter().fold(0.0, |a, (_, v)| crate::jsnum::max(a, *v)) < 0.85))),
        // ---- dev.ts, space.ts
        "maxBuildable" => or_null(with_rec(s, &b, |rec, _| screens::max_buildable(rec, &s.econ)
            .map_or(Value::Null, |(g, f, c)| serde_json::json!({ "gsf": n(g), "floors": n(f), "coverage": n(c) })))),
        // (e, month, years = 4)
        "deliverySchedule" => ans(screens::delivery_schedule(&s.econ, num(args, 0), opt(args, 1).unwrap_or(4.0))),
        // (leg): the leg itself is the argument
        "legVacancy" | "legRent" => {
            let l = arg(args, 0);
            let f = |k: &str| l.get(k).and_then(Value::as_f64).unwrap_or(f64::NAN);
            ans(n(if name == "legRent" { screens::leg_rent(f("sf"), f("rentSum")) } else { screens::leg_vacancy(f("sf"), f("occSf")) }))
        }
        // (e, k)
        "marketBalance" => {
            let (st, soft, pkg, ach, rch, note) = crate::month::econ::market_balance(&s.econ, &b);
            ans(serde_json::json!({ "state": st, "soft": soft, "pkg": n(pkg), "availCh": n(ach), "rentCh": n(rch), "note": note }))
        }
        // (s, parcels, bbls, grain)
        "submarkets" => {
            let bbls: Vec<String> = arg(args, 0).as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
            let block = text(args, 1) == "block";
            ans(lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); screens::submarkets(s, p, &mut snap, &bbls, block) }))
        }
        // ---- history.ts, standing.ts, actions.ts
        // (e): the event itself is the argument
        "describePropertyEvent" => match serde_json::from_value::<PropertyEvent>(arg(args, 0).clone()) {
            Ok(e) => ans(screens::describe_property_event(&e)),
            Err(e) => Outcome::err(format!("describePropertyEvent: the event: {e}")),
        },
        // (s, parcels): the marks read the desks' views, on a copy of the state
        "returnsToDate" | "fundReturnsToDate" => ans(lots::with_parcels(|p| {
            let rows = super::on_copy(s, |c| {
                let mut snap = lots::TownSnap::new(c, p);
                let mut dv = crate::month::streetmonth::DeskViews::new(p);
                crate::month::reputation::returns_to_date(c, p, &mut snap, &mut dv, name == "fundReturnsToDate")
            });
            Value::Array(rows.iter().map(|r| serde_json::json!({ "bbl": r.bbl, "equityIn": n(r.equity_in), "cashBack": n(r.cash_back), "equityNow": n(r.equity_now),
                "multiple": n(r.multiple), "irr": r.irr.map_or(Value::Null, n), "years": n(r.years), "monthNet": n(r.month_net) })).collect())
        })),
        // (s, parcels, bbl, price, product, lev = 1): on a copy of the state (the desks' views)
        "buyQuote" => {
            let (px, prod, lev) = (num(args, 1), text(args, 2), opt(args, 3).unwrap_or(1.0));
            ans(lots::with_parcels(|p| {
                let q = super::on_copy(s, |c| super::as_shown(c, &b, |c| crate::month::buy::buy_quote(c, p, &b, px, &prod, lev)));
                let mut o = serde_json::json!({
                    "principal": n(q.principal), "ratePct": n(q.rate_pct), "equity": n(q.equity), "deposits": n(q.deposits), "capPremium": n(q.cap_premium),
                    "pointsFee": n(q.points_fee), "bind": q.bind, "ltvCap": n(q.ltv_cap), "uwDscr": n(q.uw_dscr), "appraised": n(q.appraised), "uwBasis": n(q.uw_basis),
                    "overpay": n(q.overpay), "allInPct": n(q.all_in_pct), "over": super::quotes::over_json(s, &prod, &q.over), "uwNoi": n(q.uw_noi), "modelBound": q.model_bound, "reqDscr": n(q.req_dscr),
                    "stabValue": n(q.stab_value), "stabNoi": n(q.stab_noi), "haircut": n(q.hair),
                    "keepsDSCR": n(q.keeps_dscr), "prepayNow": n(q.prepay_now),
                });
                let m = o.as_object_mut().unwrap();
                if let Some(x) = q.sheet_pct { m.insert("sheetPct".into(), n(x)); }
                if let Some(x) = q.test_m { m.insert("testM".into(), n(x)); }
                if q.cash_short > 0.0 { m.insert("cashShort".into(), n(q.cash_short)); }
                for (k, v) in [("sheetWhy", q.sheet_why), ("advanceWhy", q.advance_why), ("guarantorWhy", q.guarantor_why), ("leasesWhy", q.hair_why)] { if let Some(v) = v { m.insert(k.into(), Value::String(v)); } }
                o
            }))
        }
        // ---- batch 4: the screens' small reads (month/screens.rs and the existing ports)
        // acquire.ts (a): the approach on the bbl (`undefined` where there is none)
        // acquire.ts takes the approach record itself (args[0], the record or undefined), not its bbl: read as a bbl,
        // no approach was ever found and every owner's number read as lapsed (the buying file showed "the window
        // closed" the moment an owner named a price; owner, 2026-12-16). A bbl still answers, for any caller that
        // passes one.
        "approachLastM" => ans(approach_arg(s, args).map_or(Value::Null, |a| n(crate::month::brokercalls::approach_last_m(&a)))),
        "approachLive" => ans(Value::Bool(crate::month::brokercalls::approach_live(approach_arg(s, args).as_ref(), num(args, 1)))),
        // (s, li): the listing on the bbl
        "lastMonthOf" => or_null(s.listings.iter().find(|l| l.bbl == b).map(|li| n(crate::month::tapetalk::last_month_of(s, li)))),
        "sellerOf" => ans(lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let (k, name, id) = crate::month::tapetalk::seller_of_full(s, p, &mut snap, &b);
            let mut o = serde_json::json!({ "kind": k.as_str(), "name": name });
            if let Some(id) = id { o.as_object_mut().unwrap().insert("holderId".into(), Value::String(id)); }
            o
        })),
        // (k)
        "sellerText" => or_null(crate::month::tables::get(crate::month::tables::SELLER_TEXT, &b).map(|t| serde_json::json!({ "label": t[0], "blurb": t[1], "holds": t[2] }))),
        // actions.ts
        // (s, parcels, game.holdings[bbl], price)
        "saleExchangeNote" => {
            let price = num(args, 1);
            let Some(h) = s.holdings.get(&b).cloned() else { return Some(ans(Value::Null)) };
            ans(lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut dv = crate::month::streetmonth::DeskViews::new(p);
                screens::sale_exchange_note(s, &mut dv, p, &mut snap, &h, price).map_or(Value::Null, Value::String)
            }))
        }
        // (ask, price)
        "counterFrom" => { let (ask, px) = (num(args, 0), num(args, 1)); ans(n(if ask > px { ask } else { px + crate::month::negotiation::PRICE_TICK })) }
        // firm.ts, firmMind.ts, storyline.ts (s, r): the firm by its id
        "labelOf" => or_null(s.rivals.iter().find(|r| r.id == b).map(|r| {
            let m = crate::month::mind::mind_of(s, r);
            let l = crate::month::tables::get(crate::month::tables::CAPITAL_LABEL, m.capital.as_str()).unwrap_or("");
            let mut c = l.chars();
            Value::String(c.next().map_or(String::new(), |f| f.to_uppercase().collect::<String>() + c.as_str()))
        })),
        // standing.ts (n)
        "ordinal" => ans(Value::String(crate::month::summary::ordinal(num(args, 0)))),
        // streetRolls.ts (s, use)
        "lookingFor" => {
            let (mut firms, mut sf) = (0.0, 0.0);
            let held = crate::month::devlease::Held::of(s);
            for k in s.econ.seekers.iter().flatten() { if k.r#use.as_str() == b && !held.signed(k.fid.0) { firms += 1.0; sf += k.want.0; } }
            ans(serde_json::json!({ "firms": n(firms), "sf": n(sf) }))
        }
        // goals.ts (id)
        "goalDef" => ans(screens::goal_def(&b)),
        // holderLife.ts (s, parcels)
        "holdersUnderPressure" => ans(lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); screens::holders_under_pressure(s, p, &mut snap) })),
        // jobTrouble.ts (g, j): the job at its index in cityJobs
        "jobTrouble" => {
            let j = s.cityJobs.as_ref().and_then(|v| v.get(num(args, 0) as usize));
            ans(j.and_then(|j| screens::job_trouble(s, j)).map_or(Value::Null, |(l, w)| serde_json::json!({ "label": l, "why": w })))
        }
        // leasing.ts
        "depositsHeld" => ans(n(screens::deposits_held(s))),
        // mix.ts, proforma.ts (mix), propmarket.ts (e, k)
        // (mix): passed as its entries, [use, share] in its key order (a JSON object argument would arrive with its keys
        // sorted); `mix[k] ?? 0`: a null share reads 0
        // dominantOf is answered by actions/dev.rs
        "capReadLine" => ans(screens::cap_read_line(&s.econ, &b).map_or(Value::Null, Value::String)),
        // sim.ts (s, parcels): on a copy of the state (the mark it may take)
        // (price)
        "gaAddedYr" => ans(n(crate::month::firmbills::ga_added_yr(num(args, 0)))),
        // (s, price, n)
        "closingCosts" => ans(n(crate::jsnum::round(crate::month::closingcost::package(s, num(args, 0), num(args, 1) as usize)))),
        "nextBuildingStaffYr" => ans(n(lots::with_parcels(|p| crate::jsnum::round(crate::month::staff::your_next(s, p).0)))),
        "nextClosingStaff" => ans(n(lots::with_parcels(|p| crate::jsnum::round(crate::month::staff::your_next(s, p).1)))),
        "jobStaffYr" => ans(n(crate::month::monthclose::job_staff_yr(s))),
        "gaSavedYr" => ans(n(lots::with_parcels(|p| crate::month::monthclose::ga_saved_yr(s, p, &b)))),
        "firmOverheadMonthly" => ans(n(lots::with_parcels(|p| super::on_copy(s, |c| crate::month::monthclose::firm_overhead_monthly(c, p))))),
        // types.ts (v?)
        "planSpec" => ans(screens::plan_spec(opt(args, 0))),
        // value.ts (s, base, block), (spec = 0.5), (rec, econ, condition, price), (s, bbl, price, d, rec), (rec, econ, h, month)
        "liveDemand" => ans(n(lots::live_demand(s, num(args, 0), &text(args, 1)))),
        "buildTier" => ans(screens::build_tier_json(opt(args, 0).unwrap_or(0.5))),
        "proFormaNOIYr" => { let (c, px) = (text(args, 1), num(args, 2)); or_null(with_rec(s, &b, |rec, _| n(value::pro_forma_noi_yr(rec, &s.econ, &c, px)))) }
        "asIfOwned" => {
            let px = num(args, 1);
            // the disclosure the screen hands (a listing's, a talk's, or one it built for a deed of its own); none: the deed's own
            let given = arg(args, 2);
            let roll: Option<Vec<Tenant>> = given.get("roll").and_then(|r| serde_json::from_value(r.clone()).ok());
            const CONDS: [&str; 4] = ["obsolete", "worn", "standard", "good"];
            or_null(with_rec(s, &b, |rec, _| {
                let d = if given.is_object() {
                    Some(holding::Disclosure { roll: roll.as_deref(), occ: given.get("occ").and_then(Value::as_f64),
                        cond: given.get("cond").and_then(Value::as_str).and_then(|c| CONDS.iter().find(|x| **x == c).copied()),
                        cond_idx: given.get("condIdx").and_then(Value::as_f64), res_rent_psf: given.get("resRentPsf").and_then(Value::as_f64) })
                } else { crate::month::holding::disclosure_for(s, &b) };
                d.map_or(Value::Null, |d| screens::as_if_owned_json(s, &b, px, &d, rec))
            }))
        }
        "contractNoiYr" => { let m = num(args, 1); or_null(with_held(s, &b, |rec, h| n(holding::contract_noi_yr(rec, &s.econ, &holding::HoldView::of(h), m)))) }
        // ---- batch 5: value.ts's ask, flats, occupancy and income reads (the existing ports; screens.rs for two)
        // (stance?) and (pct)
        "askPctOfStance" => ans(n(holding::ask_pct_of_stance(opt(args, 0)))),
        "askStanceOfPct" => ans(n(holding::ask_stance_of_pct(num(args, 0)))),
        // (game.holdings[bbl], use?)
        "stanceOf" => { let u = arg(args, 1).as_str().map(String::from); or_null(s.holdings.get(&b).map(|h| n(holding::stance_of(&holding::HoldView::of(h), u.as_deref())))) }
        "flatsAskPsf" => or_null(with_held(s, &b, |rec, h| n(holding::flats_ask_psf(rec, &s.econ, h)))),
        "flatsMarkPsf" => or_null(with_held(s, &b, |rec, h| n(holding::flats_mark_psf(rec, &s.econ, &holding::HoldView::of(h))))),
        "heldOccupancy" => or_null(with_held(s, &b, |rec, h| n(crate::month::appraise::held_occupancy(rec, &s.econ, &holding::HoldView::of(h))))),
        // (rec, econ, h, currentQ)
        "holdingNOIYr" => { let q = num(args, 1); or_null(with_held(s, &b, |rec, h| n(holding::holding_noi_yr(rec, &s.econ, &holding::HoldView::of(h), q)))) }
        // (rec, econ, h, use?): the use's own market, or the building's blend
        "managedRentPsfYr" => { let u = arg(args, 1).as_str().map(String::from); or_null(with_held(s, &b, |rec, h| n(crate::month::respond::market_rent(rec, &s.econ, h, u.as_deref())))) }
        // (econ, k, rent?)
        "netEquivalentRent" => ans(n(screens::net_equivalent_rent(&s.econ, &b, opt(args, 1)))),
        "occupancy" => or_null(with_rec(s, &b, |rec, _| n(value::occupancy(rec, &s.econ)))),
        // (rec, econ, use, stabilised = false)
        "useOccupancy" => { let (u, st) = (text(args, 1), arg(args, 2).as_bool().unwrap_or(false)); or_null(with_rec(s, &b, |rec, _| n(rent::use_occupancy(rec, &s.econ, &u, st)))) }
        // (s, parcels, game.holdings[bbl]): the deed's NOI a month (0 for a deed whose parcel is not in the table)
        "ownedMonthlyNoi" => {
            let Some(h) = s.holdings.get(&b) else { return Some(ans(Value::Null)) };
            ans(n(with_rec(s, &b, |rec, _| crate::month::credit::owned_holding_noi_yr_from_rec(s, rec, h)).unwrap_or(0.0) / 12.0))
        }
        // (rec, econ, use): undefined (no roll of the street's) reads null
        "streetLetShare" => { let u = text(args, 1); or_null(with_rec(s, &b, |rec, _| rent::street_let_share(rec, &s.econ, &u).map_or(Value::Null, n))) }
        // (s, parcels, rec, since, limit = 3)
        "newerStock" => {
            let (since, lim) = (num(args, 1), opt(args, 2).unwrap_or(3.0));
            ans(lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                match lots::resolve_rec(p, s, &mut snap, &b) { Some(rec) => screens::newer_stock(s, p, &mut snap, &rec, since, lim), None => Value::Null }
            }))
        }
        // ---- batch 6: value.ts's disclosure, tax, income and lot reads (the existing ports)
        // (s, bbl): the paper a listing or an open conversation sent over
        "disclosureFor" => ans(holding::disclosure_for(s, &b).map_or(Value::Null, |d| {
            let mut m = serde_json::Map::new();
            if let Some(r) = d.roll { m.insert("roll".into(), json(&r)); }
            if let Some(x) = d.occ { m.insert("occ".into(), n(x)); }
            if let Some(c) = d.cond { m.insert("cond".into(), Value::String(c.into())); }
            if let Some(x) = d.cond_idx { m.insert("condIdx".into(), n(x)); }
            if let Some(x) = d.res_rent_psf { m.insert("resRentPsf".into(), n(x)); }
            Value::Object(m)
        })),
        // (rec, h, econ): the holding's own, or with the roll value given ({ ...h, assessed }, the appeal's bill)
        "grossTaxYr" => {
            let a = opt(args, 1);
            or_null(with_held(s, &b, |rec, h| { let mut hv = holding::HoldView::of(h); if a.is_some() { hv.assessed = a; } n(holding::gross_tax_yr(rec, &hv, &s.econ)) }))
        }
        // (rec, econ, condition, condIdx?)
        "incomeValueAsIs" => {
            let (c, i) = (grade(args, 1).unwrap_or(""), opt(args, 2));
            or_null(with_rec(s, &b, |rec, _| n(value::income_value_as_is(rec, &s.econ, c, i))))
        }
        // (rec, econ, site = false)
        "lotStatementYr" => {
            let site = arg(args, 1).as_bool().unwrap_or(false);
            or_null(with_rec(s, &b, |rec, _| {
                let mk = crate::month::land::market_of(&s.econ);
                let (park, carry, noi) = value::lot_statement_at(&s.econ, &value::LandPx::new(&s.econ, mk.as_ref()), rec, site);
                serde_json::json!({ "park": n(park), "carry": n(carry), "noi": n(noi) })
            }))
        }
        // (rec, econ, condition, stabilised = false, condIdx?): no occOf (a function does not cross)
        "noiLines" => {
            let (c, st, i) = (grade(args, 1).unwrap_or(""), arg(args, 2).as_bool().unwrap_or(false), opt(args, 3));
            or_null(with_rec(s, &b, |rec, _| json(&value::noi_lines(rec, &s.econ, c, st, i))))
        }
        // (s, rec, game.holdings[bbl])
        "ownedHoldingNoiYrFromRec" => or_null(with_held(s, &b, |rec, h| n(crate::month::credit::owned_holding_noi_yr_from_rec(s, rec, h)))),
        // (s, bbl)
        "siteAtWork" => ans(Value::Bool(crate::month::mark::site_at_work(s, &b))),
        _ => return None,
    })
}
