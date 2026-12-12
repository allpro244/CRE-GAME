//! inputs.ts: what the city buys from outside, priced.
use crate::fmath::{exp, pow};
use crate::jsnum::max;
use crate::fmt::to_fixed;
use crate::jsnum::imul;
use crate::state::types::{EconOpexIdx, EconOpexPrev, GameState, NewsItem, NewsItemKind, WhyEventA};
use crate::state::{JsMap, JsNum};
use super::why::{why, why_nation, Ev};

// industries.ts
const OIL_PRICE_2000: f64 = 30.38;
const OIL_PER_SHOCK: f64 = 18.0;
const OIL_RISE_M: f64 = 3.0;
const OIL_HALF_LIFE_M: f64 = 36.0;

/// `x ?? y` on an optional number.
fn or(x: Option<JsNum>, y: f64) -> f64 { x.map_or(y, |v| v.0) }

/// tickOilPrice (inputs.ts): the nation's oil price, a month on.
pub fn tick_oil_price(s: &mut GameState) {
    let economy_ln_oil = s.economy.as_ref().and_then(|x| x.lnOil);
    let economy_nat_cpi0 = s.economy.as_ref().and_then(|x| x.natCpi0);
    let e = &mut s.econ;
    let sup = match &e.nat {
        Some(n) if n.shockM.0 > 0.0 && !(or(n.pressureM, 0.0) > 0.0) => n.shockSev.0,
        _ => 0.0,
    };
    let target = OIL_PER_SHOCK * sup;
    let cur = e.oilBaseLn.map(|v| v.0).or(economy_ln_oil.map(|v| v.0)).unwrap_or(0.0);
    let k = if target > cur { 1.0 / OIL_RISE_M } else { 1.0 - pow(0.5, 1.0 / OIL_HALF_LIFE_M) };
    let base = cur + (target - cur) * k;
    e.oilBaseLn = Some(JsNum(base));
    e.oilLn = Some(JsNum(base + e.natSw.as_ref().map_or(0.0, |w| w.oil.0)));
    let nat_cpi = e.natCpi.or(e.cpi).map_or(1.0, |v| v.0);
    if e.oilCpi0.is_none() { e.oilCpi0 = Some(JsNum(economy_nat_cpi0.map_or(nat_cpi, |v| v.0))); }
    let cpi0 = e.oilCpi0.unwrap().0;
    e.oil = Some(JsNum(OIL_PRICE_2000 * (nat_cpi / max(1e-6, cpi0)) * exp(e.oilLn.unwrap().0)));
}

const ENERGY_OIL: f64 = 0.2;
const INS_CAT_P: f64 = 0.25;
const INS_CAT_LO: f64 = 0.05;
const INS_CAT_HI: f64 = 0.20;
const INS_RENEW_M: f64 = 12.0;
const INS_PAYOUT_M: f64 = 36.0;
const INS_RATE_SENS: f64 = 0.03;

/// hash01 (inputs.ts): FNV-1a over the key's UTF-16 units, then a murmur finaliser, in [0, 1).
fn hash01(key: &str) -> f64 {
    let mut h: i32 = 2166136261u32 as i32;
    for c in key.encode_utf16() { h ^= c as i32; h = imul(h, 16777619); }
    h ^= ((h as u32) >> 13) as i32; h = imul(h, 0x5bd1e995); h ^= ((h as u32) >> 15) as i32;
    ((h as u32) as f64 + 0.5) / 4294967296.0
}

/// tickOpexInputs (inputs.ts): labour, energy and the insurance market, a month on.
pub fn tick_opex_inputs(s: &mut GameState) {
    let e = &mut s.econ;
    if !(e.costIdx.0 > 0.0) { return; }
    let wage = or(e.wageIdx, 1.0);
    let nat_cpi = e.natCpi.or(e.cpi).map_or(1.0, |v| v.0);
    let energy = nat_cpi * exp(ENERGY_OIL * or(e.oilLn, 0.0));
    let prev = e.opexPrev.as_ref().map(|p| (p.wage.0, p.energy.0));
    let cost = e.costIdx;
    let o = e.opexIdx.get_or_insert_with(|| EconOpexIdx { labour: cost, energy: cost, ins: JsNum(0.0), insCap: JsNum(0.0) });
    if let Some((pw, pe)) = prev {
        o.labour = JsNum(o.labour.0 * (wage / max(1e-9, pw)));
        o.energy = JsNum(o.energy.0 * (energy / max(1e-9, pe)));
    }
    if e.opexRate0.is_none() { e.opexRate0 = Some(e.indexRate); }
    let r0 = e.opexRate0.unwrap().0;
    let month = s.month.0;
    // `s.month % 12 === 9`
    if month % 12.0 == 9.0 {
        let yr = (month / 12.0).floor();
        let seed = crate::fmt::number_to_string(s.seed.0);
        let yrs = crate::fmt::number_to_string(yr);
        if hash01(&format!("{seed}|cat|{yrs}")) < INS_CAT_P {
            let hit = INS_CAT_LO + (INS_CAT_HI - INS_CAT_LO) * hash01(&format!("{seed}|catsev|{yrs}"));
            let o = s.econ.opexIdx.as_mut().unwrap();
            o.insCap = JsNum(o.insCap.0 - hit);
            let nation = why_nation(s);
            let mut n = JsMap::new();
            n.set("capitalHit", JsNum(hit));
            let mut ev = Ev::new("insurance.lossyear", format!("A heavy loss year for insurers · {}% of their capital gone", to_fixed(hit * 100.0, 0)));
            ev.a = Some(WhyEventA::Nation);
            ev.name = Some("property insurers".into());
            ev.n = Some(n);
            let id = why(s, ev, &[Some(nation)]);
            s.news.insert(0, NewsItem {
                q: s.month, kind: NewsItemKind::Warn, why: Some(JsNum(id)), bbl: None, lease: None,
                text: format!("A heavy year of storms and fires has taken about {}% of the property insurers' capital. Expect dearer cover at your next renewals.", to_fixed(hit * 100.0, 0)),
            });
        }
    }
    let e = &mut s.econ;
    let index_rate = e.indexRate.0;
    let o = e.opexIdx.as_mut().unwrap();
    let target = -o.insCap.0 + INS_RATE_SENS * (r0 - index_rate);
    o.ins = JsNum(o.ins.0 + (target - o.ins.0) / INS_RENEW_M);
    // `a += x - y + z` is a + (x - y + z)
    o.insCap = JsNum(o.insCap.0 + (o.ins.0 / 12.0 - o.insCap.0 / INS_PAYOUT_M + INS_CAT_P * (INS_CAT_LO + INS_CAT_HI) / 2.0 / 12.0));
    e.opexPrev = Some(EconOpexPrev { wage: JsNum(wage), energy: JsNum(energy) });
}
