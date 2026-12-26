// The comps sheet (comps.ts recordComp): a closed sale recorded once, as a
// fact, on the deed's history, the comps sheet, the cap or land tape and the
// sales tape. And the seller's concession on the street's memory (acquire.ts
// noteConcession, sellerKeyOf).

use crate::fmath::log;
use crate::fmt::to_precision;
use crate::jsnum::{fixed, max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;
use super::value::LandPx;
use super::{firmops, holding, lots, owners, tape, value};

fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn js_num(t: &str) -> f64 { t.parse::<f64>().unwrap_or(f64::NAN) }
/// `x || undefined` on a number
fn or_undef(x: f64) -> Option<JsNum> { if x != 0.0 && !x.is_nan() { Some(JsNum(x)) } else { None } }

/// comps.ts landEvidenceAdj: a forced sale's price restated by the tape's conditions-of-sale gap.
pub fn land_evidence_adj(c: &Comp2, e: &Econ) -> f64 {
    if c.forced == Some(true) && c.distress != Some(true) { e.landForced.as_ref().map_or(1.0, |f| f.adj.0) } else { 1.0 }
}
/// comps.ts landEvidenceWeight: how much a land print is worth as evidence.
pub fn land_evidence_weight(c: &Comp2, e: &Econ) -> f64 {
    if c.distress == Some(true) { return 0.0; }
    if c.forced == Some(true) { return e.landForced.as_ref().map_or(0.0, |f| f.w.0); }
    if c.offMarket != Some(true) { return 1.0; }
    let ratio = match c.mark { Some(m) if m.0 > 0.0 => c.psf.0 / m.0, _ => 1.0 };
    if ratio >= 1.0 { 0.75 } else { 0.35 }
}

/// comps.ts recordComp: a closed sale on the deed's history, the comps sheet, the tape it prints on and the
/// sales tape. `condition` is the seller's grade where it says; `plan` the buyer's plan where a firm says.
#[allow(clippy::too_many_arguments)]
pub fn record_comp(s: &mut GameState, rec: &ParcelRecord, price: f64, buyer: &str, seller: &str, distress: bool,
    condition: Option<&'static str>, off_market: bool, plan: Option<&str>) {
    record_comp_own(s, rec, price, buyer, seller, distress, condition, off_market, plan, None)
}
/// recordComp on a deed that is the player's when it prints: `own_mv` is its own mark (value.ts ownedValueParts,
/// credit.rs `owned_value`), which the tape's raw appraisal reads in place of the street's.
#[allow(clippy::too_many_arguments)]
pub fn record_comp_own(s: &mut GameState, rec: &ParcelRecord, price: f64, buyer: &str, seller: &str, distress: bool,
    condition: Option<&'static str>, off_market: bool, plan: Option<&str>, own_mv: Option<f64>) {
    if price <= 0.0 { return; }
    firmops::record_property_event(s, &rec.bbl, PropertyEvent {
        m: s.month, kind: PropertyEventKind::Trade, r#use: None, sf: None, floors: None,
        party: Some(buyer.to_string()), otherParty: Some(seller.to_string()), amount: Some(JsNum(round(price))),
        outcome: Some((if distress { "distress sale" } else if off_market { "off-market" } else { "marketed" }).to_string()),
    });
    if s.comps.is_none() { s.comps = Some(Vec::new()); }
    let built = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
    let cond = condition.unwrap_or_else(|| holding::initial_condition(rec));
    // the econ read in place, not copied (a whole econ per comp was most of this function): every read of it, and of
    // the land price on it, comes before anything here writes the state, and the one write between them (the comp,
    // onto `s.comps`) touches another field
    let e = &s.econ;
    let m = super::land::market_kept(e);
    let lp = LandPx::new(e, m.as_deref());
    let noi = if !built { 0.0 } else {
        match s.holdings.get(&rec.bbl) {
            Some(h) => {
                let d = holding::Disclosure { roll: Some(&h.tenants), occ: h.occ.map(|v| v.0), cond: Some(condition.unwrap_or(h.condition.as_str())), cond_idx: None, res_rent_psf: h.resRentPsf.map(|v| v.0) };
                holding::holding_noi_yr(rec, &e, &holding::as_if_owned(s, &rec.bbl, price, &d, rec), s.month.0)
            }
            None => match holding::disclosure_for(s, &rec.bbl) {
                Some(d) => holding::holding_noi_yr(rec, &e, &holding::as_if_owned(s, &rec.bbl, price, &d, rec), s.month.0),
                None => super::dealview::owners_noi_after_tax_yr(s, rec, cond, price),
            },
        }
    };
    let px = round(price);
    let forced = if built || distress { false } else { s.listings.iter().find(|l| l.bbl == rec.bbl).and_then(|l| l.reason).is_some_and(|r| r.as_str() != "voluntary") };
    let inc = if built { None } else { or_undef(js_num(&to_precision(tape::land_read_parts(&e, rec).map_or(f64::NAN, |x| x.0), 6))) };
    // a building whose site is worth more cleared: both its worths, for what buyers pay of the difference (apprmonth.rs site_share)
    let worths = (built && s.month.0 >= 1.0 && super::appraise::land_lease_of(s, &rec.bbl).is_none()).then(|| {
        let v = super::appraise::holding_value_parts(&lp, rec, e, &super::appraise::conveyed_vessel(s, rec, distress, condition), Some(s.month.0));
        (round(max(0.0, v.own)), round(v.site))
    }).filter(|(own, site)| site > own);
    let comp = Comp2 {
        m: s.month, bbl: rec.bbl.clone(), address: rec.address.clone(), cls: rec.class.as_str().to_string(), price: JsNum(px),
        sf: JsNum(if built { rec.bldgArea.0 } else { 0.0 }),
        psf: JsNum(if built { price / max(1.0, rec.bldgArea.0) } else { price / max(1.0, rec.lotArea.0) }),
        capRate: JsNum(if built && price > 0.0 { fixed((noi / price) * 100.0, 2) } else { 0.0 }),
        buyer: buyer.to_string(), seller: seller.to_string(),
        distress: if distress { Some(true) } else { None }, offMarket: if off_market { Some(true) } else { None },
        mark: if built { None } else { or_undef(lp.psf(rec)) },
        forced: if forced { Some(true) } else { None },
        inc,
        mv: if built { Some(JsNum(round(value::asset_value(&lp, rec, &e, cond, None)))) } else { None },
        capAt: if built { Some(JsNum(fixed(e.capRate.get(rec.class.as_str()).map_or(0.0, |v| v.0), 3))) } else { None },
        own: worths.map(|w| JsNum(w.0)), site: worths.map(|w| JsNum(w.1)),
    };
    s.comps.as_mut().unwrap().push(comp.clone());
    // the print's reads (its land price is this econ's), then, the econ let go, its writes
    let trade = if built { tape::print_trade_read(s, &lp, rec, price, cond, distress, off_market, plan, own_mv) } else { None };
    let land_at = if built { None } else { Some((price * land_evidence_adj(&comp, e), land_evidence_weight(&comp, e))) };
    drop(lp);
    if let Some(r) = trade { tape::print_trade_write(s, &r, rec, price, buyer, seller, cond, distress, off_market); }
    if let Some((px_e, w)) = land_at { tape::print_land_trade(s, rec, px_e, w); super::apprmonth::meet_own_sale(s, &comp); }
    s.compsTotal = Some(JsNum(s.compsTotal.map_or(0.0, |v| v.0) + 1.0));
    s.compsVolume = Some(JsNum(s.compsVolume.map_or(0.0, |v| v.0) + px));
    if built || rec.lotArea.0 > 0.0 {
        let month = s.month.0;
        let t = s.salesTape.get_or_insert_with(Vec::new);
        t.push(GameStateSalesTapeItem { m: s.month, k: if built { rec.class.as_str().to_string() } else { "land".into() }, price: JsNum(px),
            sf: JsNum(if built { rec.bldgArea.0 } else { rec.lotArea.0 }), d: if distress { Some(JsNum(1.0)) } else { None } });
        let cut = month - T::SALES_TAPE_M;
        let mut i = 0;
        while i < t.len() && t[i].m.0 <= cut { i += 1; }
        if i > 0 { t.drain(0..i); }
    }
    let c = s.comps.as_mut().unwrap();
    if c.len() as f64 > T::MAX_COMPS { let n = c.len() - T::MAX_COMPS as usize; c.drain(0..n); }
}

/// acquire.ts noteConcession: a deal struck under the seller's opening ask adds ln(ask0 / price) to its record.
pub fn note_concession(s: &mut GameState, seller: &str, ask0: f64, price: f64) {
    if !(ask0 > 0.0) || !(price > 0.0) { return; }
    let c = max(0.0, log(ask0 / price));
    let all = s.buyerRecord.get_or_insert_with(JsMap::new);
    if all.get(seller).is_none() { all.set(seller, GameStateBuyerRecordEntry { signed: JsNum(0.0), failed: JsNum(0.0), cN: None, cSum: None, cSq: None }); }
    let r = all.get_mut(seller).unwrap();
    r.cN = Some(JsNum(r.cN.map_or(0.0, |v| v.0) + 1.0));
    r.cSum = Some(JsNum(r.cSum.map_or(0.0, |v| v.0) + c));
    r.cSq = Some(JsNum(r.cSq.map_or(0.0, |v| v.0) + c * c));
}

/// acquire.ts sellerKeyOf: whose record a seller's concession goes on.
pub fn seller_key_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> String {
    if let Some(i) = owner_of(s, bbl) { return format!("firm:{}", s.rivals[i].id); }
    let mut snap = lots::TownSnap::new(s, p);
    match owners::holder_of(s, p, &mut snap, bbl) { Some(h) => format!("holder:{}", h.id), None => "street".into() }
}
