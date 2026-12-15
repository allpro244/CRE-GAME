//! THE STREET AND THE RECORD, READ: the player's standing, the investors' read of it and the views the Investors and
//! street pages show, answered as TypeScript answers them and nothing moved (investors.ts cityAttractiveness;
//! reputation.ts scaleMult, bandIdx, playerTerms, termsLine, rankStreet, nextBandNeeds, reputationNow; syndicate.ts ffAvailable,
//! syndicateView; standing.ts ordinal, rivalEquity, streetStanding, positiveLeverage). A rival TypeScript takes as an
//! object is asked here by its id.

use serde_json::{json, Value};
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::round;
use crate::month::{fundraise, investors, lots, reputation, tables as T};
use crate::month::maturities::Town;
use crate::state::types::GameState;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> f64 { a.get(i).and_then(Value::as_f64).unwrap_or(f64::NAN) }
fn nums(v: Option<&Value>) -> Vec<f64> { v.and_then(Value::as_array).map_or_else(Vec::new, |x| x.iter().map(|n| n.as_f64().unwrap_or(f64::NAN)).collect()) }

/// reputation.ts scaleMult: the player's reach by its place on the street by equity.
fn scale_mult(s: &GameState) -> f64 {
    let rep = s.reputation.as_ref();
    investors::scale_at(rep.and_then(|r| r.sizeRank).map(|v| v.0), rep.map_or(0.0, |r| r.of.0))
}

/// `+(x).toFixed(d)`: the rounded figure read back as a number.
fn fixed(x: f64, d: u32) -> f64 { to_fixed(x, d).parse::<f64>().unwrap_or(f64::NAN) }

/// reputation.ts termsLine: "9% pref · 20% to you above 12% · 30% above 18%".
fn terms_line(hurdles: &[f64], promotes: &[f64]) -> String {
    let pc = |x: f64| format!("{}%", number_to_string(fixed(x * 100.0, 1)));
    let mut parts = vec![format!("{} pref", hurdles.first().map_or("NaN%".into(), |h| pc(*h)))];
    let mut first = true;
    for k in 0..hurdles.len() {
        if !(promotes.get(k).copied().unwrap_or(f64::NAN) > 0.0) { continue; }
        parts.push(format!("{} {}above {}", pc(promotes[k]), if first { "to you " } else { "" }, if k == 0 { "the pref".to_string() } else { format!("a {} IRR", pc(hurdles[k])) }));
        first = false;
    }
    if first { parts.push("no promote".into()); }
    parts.join(" \u{b7} ")
}

/// standing.ts ordinal: 1st, 2nd, 3rd, 11th.
fn ordinal(n: f64) -> String {
    let v = n % 100.0;
    if (11.0..=13.0).contains(&v) { return format!("{}th", number_to_string(n)); }
    let d = n % 10.0;
    let suf = if d == 1.0 { "st" } else if d == 2.0 { "nd" } else if d == 3.0 { "rd" } else { "th" };
    format!("{}{suf}", number_to_string(n))
}

/// standing.ts positiveLeverage: the listings whose going-in yield beats the cheapest income desk that will lend on them.
fn positive_leverage(s: &mut GameState) -> Value {
    lots::with_parcels(|p| {
        let (mut count, mut of) = (0.0, 0.0);
        let mut best: Option<(String, f64, f64)> = None;
        let listings: Vec<(String, f64, bool)> = s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0, l.halfBuilt.is_some())).collect();
        for (bbl, ask, half) in listings {
            let mut snap = lots::TownSnap::new(s, p);
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, &bbl) else { continue };
            if rec.class == crate::state::types::AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) || half || !(ask > 0.0) { continue; }
            of += 1.0;
            let cap = (crate::month::room::in_place_noi(s, &rec, &bbl, ask) / ask) * 100.0;
            let mut coupon = f64::INFINITY;
            for prod in crate::month::quote::products() {
                if prod.mezz || !crate::month::quote::on_income(&prod) { continue; }
                let q = crate::month::buy::buy_quote(s, p, &bbl, ask, prod.id, 1.0);
                if q.principal > 0.0 && q.all_in_pct < coupon { coupon = q.all_in_pct; }
            }
            if !coupon.is_finite() || !(cap > coupon) { continue; }
            count += 1.0;
            if best.as_ref().is_none_or(|b| cap - coupon > b.1 - b.2) { best = Some((bbl, cap, coupon)); }
        }
        json!({ "count": count, "of": of, "best": best.map(|b| json!({ "bbl": b.0, "cap": b.1, "coupon": b.2 })) })
    })
}

/// syndicate.ts syndicateView: one deal's investors, what they are owed and what the equity would pay each side.
fn syndicate_view(s: &mut GameState, bbl: &str) -> Value {
    let (Some(w), Some(h)) = (s.syndications.as_ref().and_then(|x| x.get(bbl)).cloned(), s.holdings.get(bbl).cloned()) else { return Value::Null };
    let value = lots::with_parcels(|p| {
        let mut dv = crate::month::streetmonth::DeskViews::new(p);
        let mut snap = lots::TownSnap::new(s, p);
        crate::month::credit::owned_holding_value(s, &mut dv, p, &mut snap, &h)
    });
    let equity = value - h.loan.val().map_or(0.0, |l| l.balance.0) - h.mezz.as_ref().and_then(|x| x.val()).map_or(0.0, |l| l.balance.0)
        + crate::month::networth::cip_equity(s, bbl);
    let yours = crate::month::networth::sponsor_position(&w, equity, s.month.0, true);
    let last = |v: &[crate::state::JsNum]| v.last().map_or(f64::NAN, |x| x.0);
    json!({
        "investor": w.investor, "formedM": w.formedM.0, "lpCommit": w.lpCommit.0, "lpCalled": w.lpCalled.0, "lpDist": w.lpDist.0,
        "lpShare": w.lpShare.0, "capShare": crate::month::sale::lp_cap_share(&w),
        "owedAtPref": round(w.lpBal.first().map_or(f64::NAN, |x| x.0)), "owedAtHurdle": round(last(&w.lpBal)),
        "pref": w.hurdles.first().map_or(f64::NAN, |x| x.0), "hurdle": last(&w.hurdles), "promote": last(&w.promotes),
        "equity": round(equity), "yours": round(yours), "theirs": round(equity - yours), "flags": w.flags.clone().unwrap_or_default(),
    })
}

/// The views here, as an action answers: the value, nothing moved.
pub fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    Some(match name {
        "cityAttractiveness" => json!(investors::city_attractiveness(&s.econ)),
        "scaleMult" => json!(scale_mult(s)),
        "bandIdx" => json!(investors::band_idx(arg_str(a, 0))),
        "ffAvailable" => json!(fundraise::ff_available(s)),
        "ordinal" => json!(ordinal(arg_num(a, 0))),
        // termsLine(t): t as { hurdles, promotes }
        "termsLine" => { let t = a.first(); json!(terms_line(&nums(t.and_then(|t| t.get("hurdles"))), &nums(t.and_then(|t| t.get("promotes"))))) }
        "playerTerms" => {
            let band = s.reputation.as_ref().map_or("Unknown", |r| r.band.as_str());
            let per = T::get(T::BAND_PER_OWN, band).unwrap();
            json!({
                "perOwn": if per > 0.0 { fixed(per * scale_mult(s), 2) } else { 0.0 },
                "hurdles": T::get(T::BAND_HURDLES, band).unwrap(), "promotes": T::get(T::BAND_PROMOTES, band).unwrap(),
                "devFee": T::get(T::BAND_DEV_FEE, band).unwrap(), "amFee": T::get(T::BAND_AM_FEE, band).unwrap(),
                "investor": T::get(T::BAND_INVESTOR, band).unwrap(), "guarantee": T::get(T::BAND_GUARANTEE, band).unwrap(), "band": band,
            })
        }
        "rankStreet" => reputation::rank_street_view(s),
        "nextBandNeeds" => reputation::next_band_needs(s),
        "reputationNow" => reputation::reputation_now(s),
        // rivalEquity(markRival(s, parcels, r), r), the rival by id
        "rivalEquity" => {
            let id = arg_str(a, 0);
            let Some(r) = s.rivals.iter().find(|r| r.id == id).cloned() else { return Some(Value::Null) };
            let aum = lots::with_parcels(|p| { let town = Town::new(s, p); town.read(s, |lp, recs, _| crate::month::mark::mark_rival(s, lp, recs, &r).aum) });
            json!(aum - r.debt.0 + r.cash.0)
        }
        // streetStanding(s, parcels, nwKnown?)
        "streetStanding" => {
            let known = a.first().and_then(Value::as_f64);
            let st = lots::with_parcels(|p| {
                let nw = known.unwrap_or_else(|| crate::month::monthclose::portfolio_mark(s, p).0);
                let town = Town::new(s, p);
                (nw, crate::month::monthclose::street_board(s, &town, nw))
            });
            let (nw, b) = st;
            let lead = &b.board[0];
            json!({
                "rank": b.i + 1, "of": b.board.len(), "equity": nw,
                "leader": { "name": lead.0, "eq": lead.1, "me": lead.2 },
                "above": if b.i > 0 { json!({ "name": b.board[b.i - 1].0, "eq": b.board[b.i - 1].1 }) } else { Value::Null },
                "medianRival": b.median,
            })
        }
        "positiveLeverage" => positive_leverage(s),
        "syndicateView" => syndicate_view(s, arg_str(a, 0)),
        _ => return None,
    })
}
