//! THE HEIRS TAKE THE BOOK AS A FIRM (holderEvents.ts `seatHeirFirm`), when the street has a seat for one
//! (rivals.ts `investorSeats`, `firmCeiling`, `firmSeats`; composition.ts `cbpFirms`): the deeds in kind, the
//! notes assumed and the estate's account its cash (streetLoans.ts `assumeStreetNotes`), a family office where it
//! can carry the book as one, else a partnership with a value-add fund. Each is the TypeScript function of the
//! same name, line for line, its operations in the same order. Calls the firms' own `found_mind`, `position_of`
//! and `open_record`.
use crate::fmath::log;
use crate::jsnum::{max, min, round};
use crate::state::types::{GameState, Holder, ParcelRecord};
use crate::state::{JsMap, JsNum};
use super::tables as T;
use super::{lots, mind};
use super::playerquote::firm_most;

/// composition.ts tierRead on the apartment and nonresidential lessors' columns (cbpRate).
fn cbp_rate(pop: f64) -> f64 {
    let t = T::CBP_TIERS_ROWS;
    let mean = |i: usize| t[i][0] * 1e6 / t[i][1];
    let col = |i: usize| t[i][2] + t[i][3];
    if pop <= mean(0) { return col(0); }
    for i in 1..t.len() {
        if pop > mean(i) { continue; }
        let u = log(pop / mean(i - 1)) / log(mean(i) / mean(i - 1));
        return col(i - 1) + u * (col(i) - col(i - 1));
    }
    col(t.len() - 1)
}
/// composition.ts cbpFirms: the investor firms Census CBP counts for the town's people, under the street's most (`firm_most`).
fn cbp_firms(pop: f64, builders0: f64, most: f64) -> f64 { min(round(cbp_rate(pop) * pop / 1e5), most - builders0) }

/// rivals.ts firmCeiling: the street's room for firms, grown with the built stock (notes the opening's stock once).
pub fn firm_ceiling(s: &mut GameState) -> f64 {
    let st = &s.econ.stock;
    let mut now = 0.0;
    for k in ["office", "retail", "multifamily", "industrial"] { now += max(0.0, st.get(k).map_or(0.0, |v| v.0)); }
    let s0 = s.firmStock0.map_or(f64::NAN, |v| v.0);
    if !(s0 > 0.0) && now > 0.0 { s.firmStock0 = Some(JsNum(now)); }
    let s0 = s.firmStock0.map_or(f64::NAN, |v| v.0);
    let grow = if s0 > 0.0 { now / s0 } else { 1.0 };
    let most = firm_most(s);
    let base = max(T::FIRM_CEILING_MIN, min(most, s.firmLive0.map_or(T::FIRM_CEILING_MIN, |v| v.0)));
    max(T::FIRM_CEILING_MIN, min(most, round(base * grow)))
}
fn living(s: &GameState) -> f64 { s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none()).count() as f64 }
/// rivals.ts firmSeats: seats open on the street for a new firm (firmCeiling less the firms living).
pub fn firm_seats(s: &mut GameState) -> f64 { firm_ceiling(s) - living(s) }
/// rivals.ts investorSeats: seats open for an investor firm (the CBP count, the ceiling, the street's seats).
pub fn investor_seats(s: &mut GameState) -> f64 {
    let (mut builders, mut investors) = (0.0, 0.0);
    for r in &s.rivals {
        if r.failedM.is_some() || r.retiredM.is_some() { continue; }
        if r.builderProf.is_some() { builders += 1.0; }
        else if r.wave != Some(true) && mind::source_of(r) != "land_fund" { investors += 1.0; }
    }
    let pop = s.econ.population.map_or(0.0, |v| v.0);
    let cap = min(cbp_firms(pop, builders, firm_most(s)), firm_ceiling(s) - builders);
    min(cap - investors, firm_seats(s))
}

/// streetLoans.ts assumeStreetNotes: the firm assumes the holder's notes on these deeds; the register forgets them;
/// the estate's account goes in as the firm's cash. Returns what was assumed.
pub fn assume_street_notes(s: &mut GameState, holder_id: &str, fi: usize, bbls: &[String]) -> f64 {
    let firm_id = s.rivals[fi].id.clone();
    let mut assumed = 0.0;
    for bbl in bbls {
        let x = s.streetLoans.as_ref().and_then(|l| l.get(bbl)).cloned();
        if let Some(x) = x.filter(|x| x.holderId == holder_id && x.balance.0 > 0.0) {
            let status = if x.status.as_str() == "default" { "workout" } else { x.status.as_str() };
            let mut row: crate::state::types::CityLoan = serde_json::from_value(serde_json::json!({
                "bbl": bbl, "lender": x.lender, "obligorId": firm_id, "balance": 0, "ratePct": 0, "originM": 0, "maturityM": 0, "origValue": 0,
                "klass": x.klass, "status": status, "product": x.product,
            })).expect("city loan");
            row.balance = x.balance; row.ratePct = x.ratePct; row.originM = x.originM; row.maturityM = x.maturityM;
            row.origValue = JsNum(max(1.0, x.value.0));
            if x.arrearsMs.0 != 0.0 && !x.arrearsMs.0.is_nan() { row.arrearsMs = Some(x.arrearsMs); }
            row.spread = x.spread; row.share = x.share;
            s.cityLoans.get_or_insert_with(JsMap::new).set(bbl, row);
            assumed += x.balance.0;
            s.streetLoans.as_mut().unwrap().remove(bbl);
        }
        if let Some(d) = s.streetDeedHolder.as_mut() { d.remove(bbl); }
        if let Some(d) = s.registerBuys.as_mut() { d.remove(bbl); }
    }
    super::rivaldebt::sync_debt(s, fi);
    let put_by = super::privatebuyers::take_all(s, holder_id);
    let cash = max(0.0, round(s.holderCash.as_ref().and_then(|c| c.get(holder_id)).map_or(0.0, |v| v.0))) + put_by;
    if cash > 0.0 {
        s.rivals[fi].cash = JsNum(s.rivals[fi].cash.0 + cash);
        s.holderCash.get_or_insert_with(JsMap::new).set(holder_id, JsNum(0.0));
    }
    assumed
}

/// The estate's name with " Estate", " Trust" or " Family Trust" off its end (the earliest match of the three).
fn base_name(name: &str) -> &str {
    for suf in [" Family Trust", " Estate", " Trust"] { if let Some(b) = name.strip_suffix(suf) { return b; } }
    name
}

/// holderEvents.ts seatHeirFirm: the heirs take the kept deeds as a new firm, where the street has a seat. Its name.
pub fn seat_heir_firm(s: &mut GameState, p: &JsMap<ParcelRecord>, h: &Holder, kept: &[String]) -> Option<String> {
    if kept.is_empty() || investor_seats(s) <= 0.0 { return None; }
    let month = s.month.0;
    let id = format!("h:{}:{}", h.id, crate::fmt::number_to_string(month));
    let mut basis = 0.0;
    { let mut sn = lots::TownSnap::new(s, p); for b in kept { if let Some(rec) = lots::resolve_rec(p, s, &mut sn, b) { basis += super::holderevents::deed_value_now(s, &rec, b); } } }
    let fo = T::get(T::CAPITAL_LTV, "family_office").unwrap();
    let held: serde_json::Map<String, serde_json::Value> = kept.iter().map(|b| (b.clone(), serde_json::json!(month))).collect();
    let mut firm: crate::state::types::Rival = serde_json::from_value(serde_json::json!({
        "id": id, "name": format!("{} & Heirs", base_name(&h.name)), "cash": 0, "debt": 0, "bbls": kept, "targetLtv": fo[1],
        "bornM": month, "basis": 0, "aum": 0, "heldSince": held, "deals": [], "capital": "family_office", "quirks": [],
    })).expect("heirs' firm");
    firm.basis = Some(JsNum(round(basis))); firm.aum = Some(JsNum(round(basis)));
    s.rivals.push(firm);
    let fi = s.rivals.len() - 1;
    let m = mind::found_mind(s, &s.rivals[fi]);
    s.rivals[fi].mind = Some(m);
    assume_street_notes(s, &h.id, fi, kept);
    // (the rent of what the firm keeps is the firm's from today)
    super::streetloans::read_again(s, p, &h.id);
    let debt = s.rivals[fi].debt.0;
    let ltv = if basis > 0.0 { debt / basis } else if debt > 0.0 { f64::INFINITY } else { 0.0 };
    let keeps = {
        let town = super::maturities::Town::new(s, p);
        let pos = super::position::position_of(s, Some(&town), &s.rivals[fi]);
        s.rivals[fi].cash.0 >= pos.reserve && ltv <= fo[2]
    };
    if !keeps {
        let va = T::get(T::CAPITAL_LTV, "value_add_fund").unwrap();
        let f = &mut s.rivals[fi];
        f.capital = Some(serde_json::from_value(serde_json::json!("value_add_fund")).unwrap());
        f.targetLtv = JsNum(min(va[2], max(va[1], ltv)));
        f.name = format!("{} Heirs Partners", base_name(&h.name));
        let m = mind::found_mind(s, &s.rivals[fi]);
        s.rivals[fi].mind = Some(m);
    }
    let nav = round(basis) - s.rivals[fi].debt.0 + s.rivals[fi].cash.0;
    let mut f = std::mem::replace(&mut s.rivals[fi], serde_json::from_value(serde_json::json!({ "id": "", "name": "", "cash": 0, "debt": 0, "bbls": [], "targetLtv": 0, "bornM": 0, "quirks": [] })).unwrap());
    super::rivalbook::open_record(s, &mut f, nav, false);
    let name = f.name.clone();
    s.rivals[fi] = f;
    let st = s.holderLife.get_or_insert_with(JsMap::new);
    if let Some(x) = st.get_mut(&h.id) { x.firmId = Some(id); }
    Some(name)
}
