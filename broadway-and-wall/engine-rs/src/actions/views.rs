//! THE BOOKS AND THE FUND, READ: the statement, the sheet and the vehicle's views the screens show, each answered as
//! TypeScript answers it and nothing moved (books.ts buildBalanceSheet, balanceSnapshotView, booksMonthAsYear,
//! pnlView; fund.ts splitCheques, waterfall, fundReserve, gpInterestInFund,
//! fundDeployment, fundCanBuy, lpWouldEndPeriod, fundAdvanceCap). A view TypeScript takes an object for (a year of
//! the statement, a month of the books, a December's stamp, the fund) is asked here by its place in the state. The tax
//! and the Books page's reads too (actions.ts saleTaxQuote, exchangeTaxAtRisk, exchangesTaxAtRisk,
//! exchangesStillToBuy; types.ts sweepApy; comps.ts compFlows).

use serde_json::{json, Value};
use crate::jsnum::{max, round};
use crate::month::{fund, monthclose, tables as T};
use crate::state::types::{GameState, PlayerFund};

/// The usual step of the Federal Reserve's target rate, in points (nation.rs): what a floating rate is read higher by.
const RATE_STEP: f64 = 0.25;
fn arg_num(a: &[Value], i: usize) -> f64 { a.get(i).and_then(Value::as_f64).unwrap_or(f64::NAN) }
fn the_fund(s: &GameState) -> Option<&PlayerFund> { s.fund.as_ref().and_then(|f| f.val()) }
fn at<T>(v: Option<&Vec<T>>, i: f64) -> Option<&T> { if i >= 0.0 && i.fract() == 0.0 { v.and_then(|x| x.get(i as usize)) } else { None } }

/// books.ts balanceSnapshotView: a December's stamp, labelled as one.
fn snapshot_view(mut v: Value, label: &str, historical: bool) -> Value {
    if let Value::Object(o) = &mut v { o.insert("label".into(), json!(label)); o.insert("historical".into(), json!(historical)); }
    v
}

/// books.ts pnlView: one year of the income statement, assembled.
fn pnl_view(s: &GameState, e: &crate::state::types::PnlYear) -> Value {
    let this_yr = (s.month.0 / 12.0).floor();
    let months = if e.yr.0 == this_yr { s.month.0 % 12.0 + 1.0 } else { 12.0 };
    let gains = s.exits.iter().filter(|x| (x.soldM.0 / 12.0).floor() == e.yr.0).fold(0.0, |a, x| a + x.gain.0)
        // (what a building taken from you brought later is more of its sale's price)
        + s.exits.iter().filter_map(|x| x.resold.as_ref()).filter(|r| (r.m.0 / 12.0).floor() == e.yr.0).fold(0.0, |a, r| a + r.cash.0);
    let fees = e.fees.map_or(0.0, |v| v.0);
    // (purchase deposits lost, part of the year's G&A in the books and a line of their own on the statement)
    let lost = e.deposits.map_or(0.0, |v| v.0);
    let prop_opex = e.rev.0 - e.noi.0;
    let total_rev = e.rev.0 + e.intInc.0 + fees;
    let total_opex = prop_opex + e.leasing.0 + e.capex.0 + e.ga.0;
    let ebitda = total_rev - total_opex;
    let ebit = ebitda - e.depr.0;
    let pretax = ebit - e.intExp.0 + gains - e.jv.0;
    let n = crate::fmt::number_to_string;
    json!({
        "yr": e.yr.0, "label": format!("{}{}", n(T::START_YEAR + e.yr.0), if months < 12.0 { " so far" } else { "" }), "months": months,
        "rev": e.rev.0, "intInc": e.intInc.0, "fees": fees, "totalRev": total_rev,
        "propOpex": prop_opex, "leasing": e.leasing.0, "capex": e.capex.0, "ga": e.ga.0 - lost, "deposits": lost, "totalOpex": total_opex,
        "ebitda": ebitda, "depr": e.depr.0, "deprFinal": e.deprFinal == Some(true), "ebit": ebit,
        "intExp": e.intExp.0, "gains": gains, "jv": e.jv.0, "pretax": pretax, "taxes": e.taxes.0, "net": pretax - e.taxes.0,
    })
}

fn books(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    Some(match name {
        "buildBalanceSheet" => {
            let snap = crate::month::lots::with_parcels(|p| monthclose::capture_balance_snapshot(s, p));
            snapshot_view(serde_json::to_value(snap).unwrap(), "today", false)
        }
        // asked by its place in s.balanceHistory
        "balanceSnapshotView" => match at(s.balanceHistory.as_ref(), arg_num(a, 0)) {
            Some(b) => snapshot_view(serde_json::to_value(b).unwrap(), "year-end", true), None => Value::Null },
        // asked by its place in s.booksMonthly: `{ yr, ...flows }`
        "booksMonthAsYear" => match at(s.booksMonthly.as_ref(), arg_num(a, 0)) {
            Some(b) => {
                let mut v = serde_json::to_value(b).unwrap();
                if let Value::Object(o) = &mut v { o.remove("m"); o.insert("yr".into(), json!((b.m.0 / 12.0).floor())); }
                v
            }
            None => Value::Null,
        },
        // asked by its place in s.pnl
        "pnlView" => match at(s.pnl.as_ref(), arg_num(a, 0)) { Some(e) => pnl_view(s, e), None => Value::Null },
        _ => return None,
    })
}

fn fund_views(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    let m = s.month.0;
    Some(match name {
        // splitCheques(s, equity, split, sponsorCanRaise)
        "splitCheques" => {
            use crate::month::fundlimits as L;
            let (equity, split) = (arg_num(a, 0), arg_num(a, 1));
            let mut c = crate::month::buy::split_cheques(s, equity, split, arg_num(a, 2));
            // the deal by its lot: what the fund's limits leave it, and the points keeping the deal would cost
            let rec = a.get(3).and_then(Value::as_str).and_then(|b| crate::month::lots::with_parcels(|p| { let mut snap = crate::month::lots::TownSnap::new(s, p); crate::month::lots::resolve_rec(p, s, &mut snap, b) }));
            let (limit, room) = rec.map_or((None, f64::INFINITY), |r| crate::month::lots::with_parcels(|p| (L::buy_refusal(s, p, &r, equity), L::buy_room(s, p, &r))));
            if limit.is_some() { c.entitled = 0.0; }
            let small = L::bound(s).is_some_and(|f| equity < L::SMALL * f.size.0);
            let times = if L::bound(s).is_some() { L::repeat_cost(s) } else { 1.0 };
            let kept = if small { 0.0 } else { round(10.0 * times * max(0.0, c.entitled - split)) };
            json!({ "fundPart": c.fund_part, "fromFundCash": c.from_fund_cash, "fundCall": c.fund_call, "sponsorPart": c.sponsor_part,
                "fundShort": c.fund_short, "sponsorShort": c.sponsor_short, "entitled": c.entitled, "limit": limit, "room": room.is_finite().then_some(room), "kept": kept })
        }
        "fundReserve" => json!(fund::fund_reserve(s)),
        // what the fund's fee pays you this month
        "fundFeeMonthly" => json!(fund::fee_monthly(s)),
        "fundCanBuy" => json!(the_fund(s).is_some_and(|f| f.settled != Some(true) && m <= f.investEndM.0 && f.cash.0 + f.uncalled.0 > 0.0)),
        // successorBar(f, month): the fund itself (`s.fund`), at the month asked (the state's when none is sent)
        "successorBar" => match the_fund(s) {
            Some(f) => { let at = a.get(1).and_then(Value::as_f64).unwrap_or(m);
                super::fund::successor_bar(f, at).map_or(Value::Null, Value::String) }
            None => Value::Null,
        },
        // the rest read the fund itself (`s.fund`); TypeScript's answer with no fund is not asked
        "waterfall" | "gpInterestInFund" | "fundDeployment" | "lpWouldEndPeriod" | "fundAdvanceCap" => {
            let Some(f) = the_fund(s) else { return Some(Value::Null) };
            match name {
                "waterfall" => { let w = fund::waterfall(f, arg_num(a, 0));
                    json!({ "pref": w.pref, "capital": w.capital, "split": w.split, "promote": w.promote, "toGpCoinvest": w.to_gp, "toLp": w.to_lp }) }
                "gpInterestInFund" => json!(fund::gp_interest_in_fund(f, arg_num(a, 0))),
                "fundDeployment" => {
                    let deployed = fund::deployed_of(f);
                    let elapsed = m - f.raisedM.0;
                    let next = f.raisedM.0 + T::FUND_LP_REVIEW_M * ((max(0.0, elapsed) / T::FUND_LP_REVIEW_M).floor() + 1.0);
                    json!({ "deployed": deployed, "behindM": fund::behind_m(f, deployed, m), "nextReviewM": next })
                }
                "lpWouldEndPeriod" => json!(fund::lp_would_end_period(f, m)),
                _ => json!(round(T::FUND_BORROW_CAP * f.size.0)),
            }
        }
        _ => return None,
    })
}

/// comps.ts compFlows: what each named firm (the player by its short name, and every rival) bought and sold on the
/// tape in the last `months`, busiest first.
fn comp_flows(s: &GameState, months: f64) -> Value {
    let mut named: Vec<String> = vec![s.firm.as_ref().map_or_else(|| "You".to_string(), |f| f.short.clone())];
    named.extend(s.rivals.iter().map(|r| r.name.clone()));
    let since = s.month.0 - months;
    let mut by: Vec<(String, [f64; 4])> = Vec::new();
    fn at<'a>(by: &'a mut Vec<(String, [f64; 4])>, k: &str) -> &'a mut [f64; 4] {
        let i = match by.iter().position(|x| x.0 == k) { Some(i) => i, None => { by.push((k.to_string(), [0.0; 4])); by.len() - 1 } };
        &mut by[i].1
    }
    for c in s.comps.as_deref().unwrap_or(&[]) {
        if c.m.0 < since { continue; }
        if named.contains(&c.buyer) { let e = at(&mut by, &c.buyer); e[0] += c.price.0; e[2] += 1.0; }
        if named.contains(&c.seller) { let e = at(&mut by, &c.seller); e[1] += c.price.0; e[3] += 1.0; }
    }
    crate::month::firmops::js_sort_by(&mut by, |a, b| (b.1[0] + b.1[1]) - (a.1[0] + a.1[1]));
    Value::Array(by.into_iter().map(|(name, v)| json!({ "name": name, "bought": v[0], "sold": v[1], "boughtN": v[2], "soldN": v[3], "net": v[0] - v[1] })).collect())
}

fn tax(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    use crate::month::sale::exchange_tax_at_risk;
    Some(match name {
        // saleTaxQuote(h, price, s), the holding by its bbl
        "saleTaxQuote" => match a.first().and_then(Value::as_str).and_then(|b| s.holdings.get(b)) {
            Some(h) => { let (net, gain, tax, recapture, appreciation) = crate::month::sale::sale_tax_quote(h, arg_num(a, 1), s);
                json!({ "net": net, "gain": gain, "tax": tax, "recapture": recapture, "appreciation": appreciation }) }
            None => Value::Null,
        },
        // exchangeTaxAtRisk(ex), the exchange by its place in s.exchanges
        "exchangeTaxAtRisk" => { let i = arg_num(a, 0); match at(Some(&s.exchanges), i) { Some(ex) => json!(exchange_tax_at_risk(ex)), None => Value::Null } }
        // loanTestAhead(rec, s, h, parcels): the loan's next test and the first it would fail within a year (month/loantest.rs)
        "loanTestAhead" => {
            let Some(b) = a.first().and_then(Value::as_str) else { return Some(Value::Null) };
            let Some(h) = s.holdings.get(b).cloned() else { return Some(Value::Null) };
            super::credit::with_town(s, |s, dv, p, snap| {
                let Some(rec) = crate::month::lots::resolve_rec(p, s, snap, b) else { return Value::Null };
                let t = crate::month::loantest::ahead(s, dv, &rec, &h, 12.0, 0.0);
                // a loan that floats: the same test with its rate a quarter point higher, the usual step of the Fed's
                let up = t.fails.as_ref().filter(|f| f.need > 0.0 && h.loan.val().is_some_and(crate::month::balloon::floats))
                    .and_then(|f| crate::month::loantest::ahead(s, dv, &rec, &h, 12.0, RATE_STEP).fails.filter(|u| u.need > 0.0 && u.test_m == f.test_m)).map(|f| f.need);
                let kind = |dscr: bool| if dscr { "DSCR" } else { "LTV" };
                json!({ "firstM": t.first_m, "fails": t.fails.map(|f| {
                    let mut o = json!({ "kind": kind(f.dscr), "testM": f.test_m, "need": f.need, "at": f.at, "limit": f.limit });
                    if let Some((dscr, at, limit)) = f.also { o["also"] = json!({ "kind": kind(dscr), "at": at, "limit": limit }); }
                    if let Some(n) = up { o["rateUp"] = json!(n); }
                    o
                }), "paid": h.loan.val().and_then(|l| l.curedPaid).map_or(0.0, |v| v.0) })
            })
        }
        "exchangesTaxAtRisk" => json!(s.exchanges.iter().fold(0.0, |acc, ex| acc + exchange_tax_at_risk(ex))),
        "exchangesStillToBuy" => json!(s.exchanges.iter().fold(0.0, |acc, ex| acc + max(0.0, ex.minPrice.0 - ex.replaced.map_or(0.0, |v| v.0)))),
        // types.ts sweepApy(econ): the bill yield less the money fund's fee, floored at zero; 1% before the nation exists
        "sweepApy" => json!(match s.econ.nat.as_ref().map(|n| n.policy.0).filter(|p| p.is_finite()) {
            Some(p) => max(0.0, (max(0.0, p - T::BILL_FUNDS_GAP_PCT) - T::MMF_EXPENSE_PCT) / 100.0), None => 0.01 }),
        // compFlows(s, months = 36)
        "compFlows" => comp_flows(s, a.first().and_then(Value::as_f64).unwrap_or(36.0)),
        _ => return None,
    })
}

/// The views here, as an action answers: the value, nothing moved.
pub fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    books(name, s, a).or_else(|| fund_views(name, s, a)).or_else(|| tax(name, s, a))
}
