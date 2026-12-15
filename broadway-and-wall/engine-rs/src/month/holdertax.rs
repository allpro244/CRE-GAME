//! The private owners' tax law and basis (RUST_PORT_PLAN.md phase 3, the
//! private owners' mortgages): holderFloor.ts `realCreLevel`,
//! `capitalTaxStatus`, the gain rates, `taxOnGain`, `netOfSale`,
//! `priceForNet`, the estate tax (`estateTaxLaw`, `nyEstateTax`,
//! `estateTaxOn`), `scpaCommission`, `underpaymentRatePct`, `lastSale` and
//! `holderBasis`; history.ts `propertyTimeline`; tax.ts `depreciableBasis` and
//! `deprLifeYrs`. Each is the TypeScript function of the same name, line for
//! line, its operations in the same order.

use crate::fmath::pow;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use super::firmbills::{cpi_at, statutory_dollars};
use super::tables as T;
use super::value::LandPx;

/// yearOfMonth: the calendar year (fractional) of a game month.
pub fn year_of_month(m: f64) -> f64 { T::START_YEAR + m / 12.0 }
fn cpi_start() -> f64 { cpi_at(T::START_YEAR) }

/// realCreLevel: commercial property's real price level in a year, against the opening's.
pub fn real_cre_level(y: f64) -> f64 {
    let (ys, cs) = (T::CRE_PRICE_YEAR, T::CRE_PRICE_VAL);
    let nominal = |t: f64| -> f64 {
        if t <= ys[0] { return cs[0]; }
        for i in 1..ys.len() {
            if t <= ys[i] { return cs[i - 1] * pow(cs[i] / cs[i - 1], (t - ys[i - 1]) / (ys[i] - ys[i - 1])); }
        }
        cs[cs.len() - 1]
    };
    let at = max(ys[0], min(y, T::START_YEAR));
    (nominal(at) / cpi_at(at)) / (nominal(T::START_YEAR) / cpi_start())
}

/// capitalTaxStatus: the tax a kind of money pays on its gains.
pub fn capital_tax_status(c: &str) -> &'static str {
    match c {
        "pension_sma" => "exempt",
        "core_open_end" | "reit_listed" | "reit_nontraded" => "reit",
        "value_add_fund" | "opportunity_fund" | "land_fund" => "partnership",
        "family_office" | "syndicator" | "private_operator" | "developer_owner" => "individual",
        "merchant_builder" | "owner_user" | "cross_border" => "corporate",
        _ => unreachable!("capitalTaxStatus: no such capital source {c}"),
    }
}

pub fn cap_gains_rate(y: f64) -> f64 { if y < 2003.0 + 4.0 / 12.0 { 0.20 } else if y < 2013.0 { 0.15 } else { 0.20 } }
pub fn niit_rate(y: f64) -> f64 { if y >= 2013.0 { 0.038 } else { 0.0 } }
pub fn corp_rate(y: f64) -> f64 { if y < 2018.0 { 0.35 } else { 0.21 } }

/// GainRates: the recapture rate on depreciation taken (a1) and the rate on the rest of the gain (a2).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GainRates { pub a1: f64, pub a2: f64 }
pub fn gain_rates(status: &str, y: f64) -> GainRates {
    if status == "individual" || status == "estate" { return GainRates { a1: T::RECAPTURE_RATE + niit_rate(y), a2: cap_gains_rate(y) + niit_rate(y) }; }
    if status == "corporate" { return GainRates { a1: corp_rate(y), a2: corp_rate(y) }; }
    GainRates { a1: 0.0, a2: 0.0 }
}
pub fn tax_on_gain(g: f64, d: f64, r: GainRates) -> f64 {
    if !(g > 0.0) { return 0.0; }
    r.a1 * min(g, d) + r.a2 * max(0.0, g - d)
}
pub fn net_of_sale(p: f64, c: f64, ab: f64, d: f64, r: GainRates) -> f64 {
    let x = p * (1.0 - c);
    x - tax_on_gain(x - ab, d, r)
}
pub fn price_for_net(n: f64, c: f64, ab: f64, d: f64, r: GainRates) -> f64 {
    let x = if n <= ab { n } else if n <= ab + (1.0 - r.a1) * d { (n - r.a1 * ab) / (1.0 - r.a1) } else { (n - r.a2 * (ab + d) + r.a1 * d) / (1.0 - r.a2) };
    x / (1.0 - c)
}

/// The row of a year-indexed law: the year's own, else the first before the table or the last after it.
fn law_row(years: &[f64], yr: f64) -> usize {
    years.iter().position(|y| *y == yr).unwrap_or(if yr < years[0] { 0 } else { years.len() - 1 })
}
/// estateTaxLaw: the federal exclusion (in the game's dollars) and the top rate in a year.
pub fn estate_tax_law(y: f64, s: &GameState) -> (f64, f64) {
    let i = law_row(T::ESTATE_TAX_YEAR, y.floor());
    (statutory_dollars(T::ESTATE_TAX_EXCL[i], T::ESTATE_TAX_YEAR[i], s), T::ESTATE_TAX_RATE[i])
}
fn ny_table(x: f64) -> f64 {
    let mut row = 0;
    for (i, at) in T::NY_RATES_AT.iter().enumerate() { if x > *at { row = i; } }
    T::NY_RATES_BASE[row] + T::NY_RATES_RATE[row] * (x - T::NY_RATES_AT[row])
}
/// nyEstateTax: New York's estate tax on a gross estate, with its cliff.
pub fn ny_estate_tax(ge: f64, y: f64, s: &GameState) -> f64 {
    let yr = y.floor();
    let i = law_row(T::NY_BEA_YEAR, yr);
    let k = statutory_dollars(1.0, T::NY_BEA_YEAR[i], s);
    let x = max(0.0, ge) / max(1e-9, k);
    let bea = T::NY_BEA_VAL[i];
    if x <= bea { return 0.0; }
    let tax = ny_table(x);
    if yr < 2014.0 || x >= 1.05 * bea { return tax * k; }
    let credit = ny_table(bea) * (1.0 - (x - bea) / (0.05 * bea));
    max(0.0, tax - credit) * k
}
/// estateTaxOn's result.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EstateTax { pub ny: f64, pub federal: f64, pub total: f64, pub rate: f64, pub exclusion: f64 }
/// estateTaxOn: the estate's tax, New York's and the federal (net of New York's, the deduction and any unused exclusion).
pub fn estate_tax_on(ge: f64, died_m: f64, s: &GameState, dsue: f64, deduct: f64) -> EstateTax {
    let y = year_of_month(died_m);
    let base = max(0.0, ge - deduct);
    let ny = ny_estate_tax(base, y, s);
    let (exclusion, rate) = estate_tax_law(y, s);
    let federal = rate * max(0.0, base - ny - exclusion - max(0.0, dsue));
    EstateTax { ny: round(ny), federal: round(federal), total: round(ny + federal), rate, exclusion }
}
/// scpaCommission: an executor's commission (SCPA §2307), in the game's dollars.
pub fn scpa_commission(base: f64, died_m: f64, s: &GameState) -> f64 {
    let k = statutory_dollars(1.0, min(year_of_month(died_m).floor(), 2026.0), s);
    let mut x = max(0.0, base) / max(1e-9, k);
    let mut out = 0.0;
    for (w, r) in T::SCPA_2307_W.iter().zip(T::SCPA_2307_R) {
        let b = min(x, *w);
        out += b * r; x -= b;
        if x <= 0.0 { break; }
    }
    round(out * k)
}
/// underpaymentRatePct: the federal short rate plus three points (IRC §6621).
pub fn underpayment_rate_pct(s: &GameState) -> f64 { super::pricing::short_index_of(&s.econ) + 3.0 }

/// One event of propertyTimeline, as far as the readers here need it.
#[derive(Clone, Debug, PartialEq)]
pub struct TimelineEvent { pub m: f64, pub trade: bool, pub amount: Option<f64> }
/// A row of propertyTimeline: an event of the deed's log, or a sale off the comps tape folded in.
enum TlRow<'a> { Log(&'a PropertyEvent), Comp(&'a Comp2) }
impl TlRow<'_> {
    fn m(&self) -> f64 { match self { TlRow::Log(e) => e.m.0, TlRow::Comp(c) => c.m.0 } }
    fn trade(&self) -> bool { match self { TlRow::Log(e) => e.kind == PropertyEventKind::Trade, TlRow::Comp(_) => true } }
    fn amount(&self) -> Option<f64> { match self { TlRow::Log(e) => e.amount.map(|a| a.0), TlRow::Comp(c) => Some(c.price.0) } }
}
/// history.ts propertyTimeline: the deed's log, the comps tape folded in for older saves, newest first.
fn timeline_rows<'a>(s: &'a GameState, bbl: &str) -> Vec<TlRow<'a>> {
    let mut out: Vec<TlRow> = s.propertyLog.as_ref().and_then(|l| l.get(bbl)).map_or_else(Vec::new, |v| v.iter().map(TlRow::Log).collect());
    for c in s.comps.iter().flatten() {
        if c.bbl != bbl { continue; }
        if out.iter().any(|e| e.trade() && e.m() == c.m.0 && e.amount() == Some(c.price.0)) { continue; }
        out.push(TlRow::Comp(c));
    }
    // `out.sort((a, b) => b.m - a.m)`: V8's sort (stable; a NaN difference a tie)
    super::firmops::js_sort_by(&mut out, |a, b| b.m() - a.m());
    out
}
/// propertyTimeline as the readers here need it (the month, a trade or not, the amount).
pub fn property_timeline(s: &GameState, bbl: &str) -> Vec<TimelineEvent> {
    timeline_rows(s, bbl).iter().map(|e| TimelineEvent { m: e.m(), trade: e.trade(), amount: e.amount() }).collect()
}
/// propertyTimeline whole, as the deed's History tab reads it: a comp folds in as a trade, buyer and seller its
/// parties, its price the amount, its outcome how it sold.
pub fn property_events(s: &GameState, bbl: &str) -> Vec<PropertyEvent> {
    timeline_rows(s, bbl).into_iter().map(|e| match e {
        TlRow::Log(e) => e.clone(),
        TlRow::Comp(c) => PropertyEvent {
            m: c.m, kind: PropertyEventKind::Trade, r#use: None, sf: None, floors: None,
            party: Some(c.buyer.clone()), otherParty: Some(c.seller.clone()), amount: Some(c.price),
            outcome: Some((if c.distress == Some(true) { "distress sale" } else if c.offMarket == Some(true) { "off-market" } else { "marketed" }).into()),
        },
    }).collect()
}
/// lastSale: the deed's last recorded sale, (price, month).
pub fn last_sale(s: &GameState, bbl: &str) -> Option<(f64, f64)> {
    for ev in property_timeline(s, bbl) { if ev.trade && ev.amount.unwrap_or(0.0) > 0.0 { return Some((ev.amount.unwrap(), ev.m)); } }
    None
}

/// tax.ts depreciableBasis: the building's share of a cost basis, by the lot's share of the value.
pub fn depreciable_basis(rec: &ParcelRecord, lp: &LandPx, cost_basis: f64, market_value: f64) -> f64 {
    if rec.class == AssetClass::Land || !(cost_basis > 0.0) { return 0.0; }
    let total = if market_value > 0.0 { market_value } else { cost_basis };
    let land = lp.value(rec);
    if !(land > 0.0) || !(total > 0.0) { return cost_basis * (1.0 - T::LAND_SHARE_TYPICAL); }
    cost_basis * (1.0 - max(T::LAND_SHARE_MIN, min(T::LAND_SHARE_MAX, land / total)))
}
/// tax.ts deprLifeYrs: residential rental 27.5 years, everything else 39.
pub fn depr_life_yrs(cls: &str) -> f64 { if cls == "multifamily" { 27.5 } else { 39.0 } }

/// holderBasis's result: the cost basis, the depreciation taken, the adjusted basis, the month bought on the record, the year in service, the years held.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Basis { pub b: f64, pub d: f64, pub ab: f64, pub bought_m: Option<f64>, pub in_service_y: f64, pub years_held: f64 }

/// The town's inflation since the opening (econ.cpi).
pub fn town_inflation(s: &GameState) -> f64 { max(1e-9, s.econ.cpi.map_or(1.0, |v| v.0)) }

/// holderBasis: what the holder paid and has written off.
pub fn holder_basis(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, since: f64, id: Option<&str>, value: f64) -> Basis {
    let y = year_of_month(s.month.0);
    let sale = last_sale(s, bbl);
    let building = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
    let st = id.and_then(|id| s.holderLife.as_ref()?.get(id)?.stepped.as_ref()?.get(bbl));
    if let Some(st) = st {
        if sale.map_or(true, |(_, m)| m <= st.m.0) {
            let since_y = year_of_month(st.m.0);
            let years = max(0.0, y - since_y);
            let dep = if !building { 0.0 } else { depreciable_basis(rec, lp, st.B.0, value) };
            let d = st.Dc.0 + dep * min(1.0, years / depr_life_yrs(rec.class.as_str()));
            return Basis { b: st.B.0, d, ab: st.B.0 - d, bought_m: sale.map(|x| x.1), in_service_y: since_y, years_held: years };
        }
    }
    let (b, in_service_y) = match sale {
        Some((price, m)) => (price, year_of_month(m)),
        None => {
            let isy = min(y, max(if since != 0.0 && !since.is_nan() { since } else { 0.0 }, { let v = rec.yearBuilt.0; if v != 0.0 && !v.is_nan() { v } else { 0.0 } }));
            (if isy >= T::START_YEAR { value } else { value / town_inflation(s) * real_cre_level(isy) * cpi_at(isy) / cpi_start() }, isy)
        }
    };
    let years_held = max(0.0, y - in_service_y);
    let dep = if !building { 0.0 } else { depreciable_basis(rec, lp, b, value) };
    let d = dep * min(1.0, years_held / depr_life_yrs(rec.class.as_str()));
    Basis { b, d, ab: b - d, bought_m: sale.map(|x| x.1), in_service_y, years_held }
}
