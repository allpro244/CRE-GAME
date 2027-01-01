//! THE MONEY SCREENS' SMALL READS: the line, the facility's pool, the desks' pricing and condition, the sponsor's
//! record and the private book, answered as TypeScript answers them and nothing moved (credit.ts fundableNow,
//! lineCovenant, lineLender; facility.ts allocatedAmount, pledged, releaseCost; pricing.ts appetiteAdvance,
//! costFloor, lossClassOf; amortize.ts recastPayment; privateCredit.ts privateBookFace; workout.ts deskCondition;
//! sponsor.ts sponsorStanding). An object TypeScript is handed (a lender, a desk's prices, a loan) is asked here by
//! its place in the state: a lender by name, a desk's prices by its key in econ.deskPx, a loan by its deed.

use serde_json::{json, Value};
use crate::jsnum::min;
use crate::month::{credit, lots, pricing, streetmonth::DeskViews};
use crate::state::types::GameState;
use super::Outcome;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> f64 { a.get(i).and_then(Value::as_f64).unwrap_or(f64::NAN) }

/// A read with the town's views: the parcel table, the desks' views and the lots resolved.
pub(super) fn with_town<R>(s: &mut GameState, f: impl FnOnce(&mut GameState, &mut DeskViews, &crate::state::JsMap<crate::state::types::ParcelRecord>, &mut lots::TownSnap) -> R) -> R {
    lots::with_parcels(|p| {
        let mut dv = DeskViews::new(p);
        let mut snap = lots::TownSnap::new(s, p);
        f(s, &mut dv, p, &mut snap)
    })
}

fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    Some(match name {
        // fundableNow(s, parcels, { allowLoc }) — the line counts unless told not to
        "fundableNow" => { let allow = a.first().and_then(|o| o.get("allowLoc")).and_then(Value::as_bool).unwrap_or(true);
            // `bbl`: what can be paid on that deed, from the pot that pays for it
            match a.first().and_then(|o| o.get("bbl")).and_then(Value::as_str) {
                Some(b) => json!(with_town(s, |s, dv, p, snap| credit::fundable_on(s, dv, p, snap, allow, b))),
                None => json!(with_town(s, |s, dv, p, snap| credit::fundable_now(s, dv, p, snap, allow))),
            } }
        "lineCovenant" => {
            let z = with_town(s, |s, dv, p, snap| credit::line_sizing(s, dv, p, snap));
            let total = z.debt + s.loc.balance.0;
            json!({
                "gav": z.gav, "debt": z.debt, "lev": credit::LOC_LTV, "cut": z.cut, "limit": z.limit, "binding": z.binding,
                "sizes": z.sizes.map(|(room, serviceable, floor, floor_share)| json!({ "room": room, "serviceable": serviceable, "floor": floor, "floorShare": floor_share,
                    "free": z.base.free, "rate": z.rate, "equity": z.base.equity, "land": z.base.land, "appetite": z.app_fac })),
                // JSON has no Infinity: TypeScript's reads as null on the way out, as here
                "leverage": if z.gav > 0.0 { json!(total / z.gav) } else if total > 0.0 { Value::Null } else { json!(0.0) },
            })
        }
        "lineLender" => match pricing::line_lender(s) { Some(l) => serde_json::to_value(l).unwrap(), None => Value::Null },
        "allocatedAmount" => { let b = arg_str(a, 0).to_string(); json!(with_town(s, |s, dv, p, snap| crate::month::refi::allocated_amount(s, dv, p, snap, &b))) }
        "releaseCost" => { let b = arg_str(a, 0).to_string(); json!(with_town(s, |s, dv, p, snap| crate::month::refi::release_cost(s, dv, p, snap, &b).total())) }
        "pledged" => json!(s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == arg_str(a, 0)))),
        "appetiteAdvance" => json!(min(1.02, 0.55 + 0.45 * arg_num(a, 0))),
        // costFloor(px, cls, el?): the desk's prices by its key in econ.deskPx
        "costFloor" => match s.econ.deskPx.as_ref().and_then(|m| m.get(arg_str(a, 0))) {
            Some(px) => json!(pricing::cost_floor(px, arg_str(a, 1), a.get(2).and_then(Value::as_f64))),
            None => Value::Null,
        },
        // lossClassOf(p): p as { id, mezz?, bridge? }
        "lossClassOf" => {
            let p = a.first().cloned().unwrap_or(Value::Null);
            let id = p.get("id").and_then(Value::as_str).unwrap_or("");
            let truthy = |k: &str| p.get(k).is_some_and(|v| !matches!(v, Value::Null | Value::Bool(false)) && v.as_f64() != Some(0.0) && v.as_str() != Some(""));
            json!(if id == "land" || id == "tideLand" { "land" } else if truthy("mezz") || truthy("bridge") || id == "cordage" || id == "private" { "junior" } else { "income" })
        }
        // recastPayment(loan, month): the deed's loan, worked on a copy (the screens recast a what-if)
        "recastPayment" => match s.holdings.get(arg_str(a, 0)).and_then(|h| h.loan.val()).cloned() {
            Some(mut l) => json!(crate::month::signing::recast_payment(&mut l, arg_num(a, 1))),
            None => Value::Null,
        },
        // cityLoanBook is answered by actions/loanbook.rs (proven on jittered states too)
        "privateBookFace" => json!(crate::month::privatecredit::private_book_face(s)),
        // deskCondition(l): the lender by name
        "deskCondition" => match s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == arg_str(a, 0)) {
            Some(l) => { let (healthy, stretched) = crate::month::workout::desk_condition(l); json!({ "healthy": healthy, "stretched": stretched }) }
            None => Value::Null,
        },
        "sponsorStanding" => {
            let st = pricing::sponsor_standing(s);
            let m = st.mark;
            let label = if m < 0.25 { "clean" } else if m < 0.8 { "minor marks" } else if m < 1.6 { "watch-listed" } else if m < 3.0 { "impaired" } else { "severely impaired" };
            json!({ "mark": m, "spreadAdd": st.spread_add, "advanceCut": st.advance_cut, "institutional": st.institutional, "label": label })
        }
        _ => return None,
    })
}

/// The reads here, as an action answers: the value, nothing moved.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    read(name, s, a).map(|v| Outcome { ret: Some(v), ..Outcome::ok() })
}
