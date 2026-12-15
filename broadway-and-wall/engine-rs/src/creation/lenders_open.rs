//! THE OPENING'S BANKS (lenders.ts initLenders, cityPropertyValue, publishOpeningPrices). The month's lender code
//! (month/lenders.rs, month/pricing.rs) belongs to the loans sessions: this reads their pricing and ports only what
//! a new game does once.
use super::econ::{num, obj};
use crate::jsnum::{max, round};
use crate::month::appr::BUILT_CLASSES;
use crate::month::tables::{self as T, get};
use crate::state::types::{GameState, Lender};
use crate::state::{JsMap, JsNum};
use serde_json::Value;

/// lenders.ts cityPropertyValue: the town's built stock at the opening's cap rates.
fn city_property_value(stock: &JsMap<JsNum>, price_level: f64) -> f64 {
    let mut v = 0.0;
    for k in BUILT_CLASSES {
        let sf = stock.get(k).map_or(0.0, |x| x.0);
        if sf <= 0.0 { continue; }
        let noi_psf = get(T::RENT_BASE, k).unwrap() * price_level * (1.0 - get(T::OPENING_VAC, k).unwrap()) * 0.65;
        v += (sf * noi_psf) / (get(T::CAP_BASE, k).unwrap() / 100.0);
    }
    v
}
/// lenders.ts capitalFloor: a stand-alone bank is not run below a de novo's capital.
fn capital_floor(name: &str, kind: &str, price_level: f64) -> f64 {
    if get(T::LENDER_PARENT, name).is_some() || kind != "bank" { return 0.0; }
    T::DE_NOVO_CAPITAL * T::BANK_CRE_SHARE * price_level
}

/// lenders.ts initLenders: the town's desks, each book its share of the town's property debt (stock None: the
/// reference island's). As JSON text, in the literal's key order.
pub fn init_lenders_text(stock: Option<&JsMap<JsNum>>, price_level: f64) -> String {
    const SYSTEM_LTV: f64 = 0.55;
    let total = match stock { Some(st) => city_property_value(st, price_level) * SYSTEM_LTV, None => 2_410_000_000.0 * price_level };
    let ls: Vec<String> = T::LENDER_NAMES.iter().enumerate().map(|(i, name)| {
        let (kind, ratio) = match get(T::LENDER_KIND, name) {
            Some(k) => (k, get(T::LENDER_CAPITAL_RATIO, name).unwrap()),
            None => ("bank", 0.10),
        };
        let share = get(T::BOOK_SHARE_OF, name).unwrap();
        let book = max(capital_floor(name, kind, price_level) / ratio, round(total * share));
        obj(&[("id", Value::from(format!("L{i}")).to_string()), ("name", Value::from(*name).to_string()), ("kind", Value::from(kind).to_string()),
            ("book", num(book)), ("capital", num(round(book * ratio))), ("delinquent", num(0.008)), ("chargeOffsYr", num(0.0)),
            ("chargeOffsTotal", num(0.0)), ("netIncomeYr", num(0.0)), ("appetite", num(1.0)), ("yours", num(0.0))])
    }).collect();
    format!("[{}]", ls.join(","))
}
pub fn init_lenders(stock: Option<&JsMap<JsNum>>, price_level: f64) -> Vec<Lender> {
    serde_json::from_str(&init_lenders_text(stock, price_level)).expect("lenders")
}

/// lenders.ts publishOpeningPrices: every desk's price before anybody asks it for one.
pub fn publish_opening_prices(s: &mut GameState) {
    let mut out = JsMap::new();
    for l in s.lenders.as_deref().unwrap_or(&[]) { out.set(&l.name, crate::month::pricing::desk_pricing(s, l)); }
    s.econ.deskPx = Some(out);
}
