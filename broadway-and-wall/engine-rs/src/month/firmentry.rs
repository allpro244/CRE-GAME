//! rivals.ts firmEntryPitch: whether the street takes a new real estate fund this month, and how hard. The
//! product is the year's deals per firm against what a sponsor must deploy; the leverage is the cap rate plus
//! the underwritten growth over the coupon a firm pays; the pitch is their product, thinned by the money
//! already chasing deals. Read by the firms' entry, successor funds, land funds and foreign money, and by the
//! fund raise (month close).

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{dealview, firmdeals, firmend, firmplans, investors, lots, mind, rivalbook, tables as T, why};

/// rivals.ts firmEntryPitch's answer.
#[derive(Clone, Copy, Debug)]
pub struct EntryPitch { pub leverage: f64, pub product: f64, pub thin: f64, pub pitch: f64, pub traded: f64, pub firms: f64, pub slots: f64, pub distress: bool }

/// rivals.ts firmEntryPitch.
pub fn firm_entry_pitch(s: &GameState) -> EntryPitch {
    let c = &s.econ.capRate;
    let k = |n: &str| c.get(n).map_or(f64::NAN, |v| v.0);
    let cap = (k("office") + k("retail") + k("multifamily") + k("industrial")) / 4.0;
    let spread = cap + dealview::underwritten_growth_pct(&s.econ) - (s.econ.indexRate.0 + T::RATE_SPREAD);
    let leverage = if spread <= 0.0 { 0.0 } else { min(1.0, spread / T::SPREAD_FULL) };
    let distress = !(leverage > 0.0);
    let month = s.month.0;
    let mut traded = 0.0;
    if let Some(l) = s.lastTradeM.as_ref() { for (_, m) in l.0.iter() { if month - m.0 < 12.0 { traded += 1.0; } } }
    for j in s.cityJobs.iter().flatten() { if month - j.startM.0 < 12.0 { traded += 1.0; } }
    let firms = s.rivals.iter().filter(|r| r.failedM.is_none() && r.builderProf.is_none()).count() as f64;
    let product = min(1.0, traded / max(1.0, firms) / T::DEPLOY_YR);
    let thin = min(1.5, 1.0 / max(0.2, firmdeals::market_appetite(s)));
    let pitch = min(1.0, (if distress { T::DISTRESS_PITCH } else { leverage }) * product * thin);
    let slots = max(0.0, traded / T::DEPLOY_YR - firms);
    EntryPitch { leverage, product, thin, pitch, traded, firms, slots, distress }
}

// ---------------------------------------------------------------- who joins the street

fn living(s: &GameState) -> Vec<usize> { (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect() }
fn hash01(k: &str) -> f64 { super::demand::hash01(k) }
fn money(n: f64) -> String { super::demand::money(n) }
fn seed(s: &GameState) -> String { crate::fmt::number_to_string(s.seed.0) }

/// rivals.ts builtStockSf: the town's built stock, the four uses.
fn built_stock_sf(s: &GameState) -> f64 {
    let st = &s.econ.stock;
    ["office", "retail", "multifamily", "industrial"].iter().fold(0.0, |t, k| t + max(0.0, st.get(k).map_or(0.0, |v| v.0)))
}
/// rivals.ts firmCeiling: the street's ceiling, the opening street grown with the stock (writes the opening stock once).
pub fn firm_ceiling(s: &mut GameState) -> f64 {
    let now = built_stock_sf(s);
    if !s.firmStock0.is_some_and(|v| v.0 > 0.0) && now > 0.0 { s.firmStock0 = Some(JsNum(now)); }
    let grow = match s.firmStock0 { Some(v) if v.0 > 0.0 => now / v.0, _ => 1.0 };
    let base = max(T::FIRM_CEILING_MIN, min(T::FIRM_CEILING_MAX, s.firmLive0.map_or(T::FIRM_CEILING_MIN, |v| v.0)));
    max(T::FIRM_CEILING_MIN, min(T::FIRM_CEILING_MAX, round(base * grow)))
}
/// rivals.ts firmSeats: seats under the ceiling, against the living firms not retired.
pub fn firm_seats(s: &mut GameState) -> f64 {
    let live = s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none()).count() as f64;
    firm_ceiling(s) - live
}
/// rivals.ts foundedLtv: its kind's leverage, at its own place in the range (three places).
pub fn founded_ltv(s: &GameState, id: &str, kind: &str) -> f64 {
    let ltv = T::get(T::CAPITAL_LTV, kind).unwrap();
    crate::fmt::to_fixed(ltv[0] + (ltv[1] - ltv[0]) * mind::founding(s, id, "ltv"), 3).parse().unwrap()
}
/// rivals.ts firstCloseOf: FIRST_TIME_SHARE of the year's money in the sources named (strikes the pool).
pub fn first_close_of(s: &mut GameState, ids: &[&str]) -> f64 {
    let p = investors::investor_pool(s);
    T::FIRST_TIME_SHARE * ids.iter().fold(0.0, |a, id| a + max(0.0, p.cap.get(id).map_or(0.0, |v| v.0)))
}
/// rivals.ts noteFirstClose.
pub fn note_first_close(s: &mut GameState, amt: f64) {
    let y = (s.month.0 / 12.0).floor();
    let had = match &s.firstCloseYr { Some(f) if f.y.0 == y => f.amt.0, _ => 0.0 };
    s.firstCloseYr = Some(GameStateFirstCloseYr { y: JsNum(y), amt: JsNum(had + max(0.0, amt)) });
}
fn eq_of(r: &Rival) -> f64 { r.aum.map_or(0.0, |v| v.0) - r.debt.0 + r.cash.0 }
/// rivals.ts streetQuartileEquity: the lower quartile of the living firms' net equity.
pub fn street_quartile_equity(s: &GameState) -> Option<f64> {
    let mut xs: Vec<f64> = living(s).into_iter().map(|i| eq_of(&s.rivals[i])).filter(|x| *x > 0.0).collect();
    super::firmops::js_sort_by(&mut xs, |a, b| a - b);
    if xs.len() >= 4 { Some(xs[xs.len() / 4]) } else { None }
}

/// A new firm at the end of the street, from TypeScript's object literal (fields as given, the rest absent).
fn push_rival(s: &mut GameState, v: serde_json::Value) -> usize {
    s.rivals.push(serde_json::from_value(v).unwrap());
    s.rivals.len() - 1
}
/// firmRecord.ts openRecord(s, born) and firmMind milestone, on the firm at `i`.
fn open_and_milestone(s: &mut GameState, i: usize, text: String) {
    let mut r = s.rivals[i].clone();
    let nav = rivalbook::nav_of(&r);
    rivalbook::open_record(s, &mut r, nav, false);
    firmend::milestone(s, &mut r, text);
    s.rivals[i] = r;
}
fn news(s: &mut GameState, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, text, bbl: None, why: None, lease: None });
}

/// rivals.ts tickForeignMoney: the capital wave as funds raised abroad, one a month while it comes in or holds, each
/// the size of a first close, until the swan's share is raised; called home when the wave turns.
pub fn tick_foreign_money(s: &mut GameState) {
    let month = s.month;
    let Some(w) = s.econ.capWave.as_ref() else { return };
    if w.share.is_none() { return; }
    let phase = w.phase.as_str();
    if (phase == "out" || phase == "fade") && w.home != Some(true) {
        s.econ.capWave.as_mut().unwrap().home = Some(true);
        for i in living(s) { if s.rivals[i].wave == Some(true) { s.rivals[i].homeBy = Some(month); } }
        return;
    }
    if phase != "in" && phase != "hold" { return; }
    if w.money.is_none() {
        let aum = living(s).into_iter().fold(0.0, |a, i| a + max(0.0, s.rivals[i].aum.map_or(0.0, |v| v.0)));
        let w = s.econ.capWave.as_mut().unwrap();
        w.money = Some(JsNum(round(w.share.unwrap().0 * aum)));
        w.raised = Some(JsNum(0.0));
    }
    if firm_seats(s) <= 0.0 { return; }
    let (wmoney, wraised) = { let w = s.econ.capWave.as_ref().unwrap(); (w.money.unwrap().0, w.raised.map_or(0.0, |v| v.0)) };
    let left = wmoney - wraised;
    let close = round((4_000_000.0 + 6_000_000.0 * hash01(&format!("{}:foreign:{}", seed(s), crate::fmt::number_to_string(month.0))))
        * super::playerquote::size_area_scale(s) * s.econ.cpi.map_or(1.0, |v| v.0));
    if left < 0.25 * close { return; }
    let free: Vec<&str> = T::FOREIGN_FUNDS.iter().copied().filter(|n| !s.rivals.iter().any(|r| r.name == *n)).collect();
    if free.is_empty() { return; }
    let name = free[(hash01(&format!("{}:foreignname:{}", seed(s), crate::fmt::number_to_string(month.0))) * free.len() as f64).floor() as usize].to_string();
    let equity = min(left, close);
    let raised = wraised + equity;
    s.econ.capWave.as_mut().unwrap().raised = Some(JsNum(raised));
    let uncalled = round(equity * T::SUCCESSOR_RESERVE);
    let id = format!("r{}", s.rivals.len());
    let ltv = founded_ltv(s, &id, "cross_border");
    let i = push_rival(s, serde_json::json!({ "id": id, "name": name, "capital": "cross_border", "cash": equity - uncalled, "debt": 0,
        "bbls": [], "targetLtv": ltv, "bornM": month, "uncalled": uncalled, "wave": true }));
    open_and_milestone(s, i, format!("Raised abroad in the capital wave, with {}", money(equity)));
    let ev = why::Ev { a: Some(WhyEventA::Rival), aid: Some(id.clone()), name: Some(name.clone()),
        n: Some(serde_json::from_value(serde_json::json!({ "equity": equity, "waveMoney": wmoney, "raised": raised })).unwrap()),
        ..why::Ev::new("firm.founded", format!("{name} raised {} abroad to buy here · {} of the wave's {} now in town", money(equity), money(raised), money(wmoney))) };
    why::why(s, ev, &[]);
    news(s, format!("{name} has raised {} abroad to buy in this town. New buyer in the market.", money(equity)));
}

/// propmarket.ts entrantBankerView: a new land fund pricing the wait (the land fund's middle premium).
fn entrant_banker_view() -> firmplans::BankerView<'static> {
    let p = T::get(T::CAPITAL_PREMIUM, "land_fund").unwrap();
    firmplans::BankerView { id: "entrant", lean: 0.0, eq_prem: (p[0] + p[1]) / 2.0, ltv_cap: 0.15, file_spread: 0.0, own: None }
}
/// value.ts ownerAskPsf: the owner's own read of its dirt (the model, its belief of the market, its own misread).
fn owner_ask_psf(s: &GameState, lp: &super::value::LandPx, rec: &ParcelRecord) -> f64 {
    let e = &s.econ;
    let truthy = |x: Option<JsNum>| x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan());
    let belief = if truthy(e.landMkt) && truthy(e.landBelief) { e.landBelief.unwrap().0 / e.landMkt.unwrap().0 } else { 1.0 };
    lp.psf(rec) * belief * (T::OWNER_ERR_SIGMA * super::tenant::hash_normal(&rec.bbl)).exp()
}

/// rivals.ts maybeLandFund: every RAISE_M months, a land fund raises when listed dirt (and dirt its owners would
/// sell) is worth more to a holder than it asks, by more than the land funds in town have dry.
pub fn maybe_land_fund(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if firm_seats(s) <= 0.0 { return; }
    if s.month.0 % T::RAISE_M != T::RAISE_M - 1.0 { return; }
    let (pipeline, lots_n, dry) = {
        let s: &GameState = s;
        let bv = entrant_banker_view();
        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
        let mk = super::land::market_of(&s.econ);
        let lp = super::value::LandPx::new(&s.econ, mk.as_ref());
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        let hold = |rec: &ParcelRecord| match mk.as_ref().and_then(|m| firmplans::lot_of(s, rec, m)) {
            Some(l) => firmplans::hold_value_for(s, &bv, rec, &l, false),
            None => if rec.lotArea.0 > 0.0 { f64::NAN } else { 0.0 },
        };
        let (mut pipeline, mut n) = (0.0, 0usize);
        for li in &s.listings {
            if li.distress == Some(true) || li.halfBuilt.is_some() || li.reason.as_ref().is_some_and(|r| r.as_str() != "voluntary") || s.holdings.get(&li.bbl).is_some() { continue; }
            let Some(rec) = recs(&li.bbl) else { continue };
            if rec.class.as_str() != "land" && rec.bldgArea.0 > 0.0 { continue; }
            let floor = li.reserve.map_or(0.0, |v| v.0);
            if !(floor > 0.0) { continue; }
            if hold(&rec) >= floor * (1.0 + T::BUY_CLOSING) { pipeline += floor; n += 1; }
        }
        for (bbl, _) in p.0.iter() {
            if s.listings.iter().any(|l| &l.bbl == bbl) || s.cityJobs.as_ref().is_some_and(|js| js.iter().any(|j| &j.bbl == bbl)) || s.holdings.get(bbl).is_some()
                || s.rivals.iter().any(|r| r.bbls.iter().any(|b| b == bbl)) || s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some())
                || s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { continue; }
            let Some(rec) = recs(bbl) else { continue };
            if rec.class.as_str() != "land" || !(rec.lotArea.0 > 0.0) { continue; }
            let reservation = max(lp.value(&rec), owner_ask_psf(s, &lp, &rec) * rec.lotArea.0);
            if !(reservation > 0.0) { continue; }
            if hold(&rec) >= reservation * (1.0 + T::BUY_CLOSING) { pipeline += reservation; n += 1; }
        }
        let mut dry = 0.0;
        if n >= 2 {
            for i in living(s) {
                let r = &s.rivals[i];
                let m = mind::mind_of(s, r);
                if m.r#box.land.as_str() != "to_bank" || m.build.as_str() != "none" { continue; }
                dry += max(0.0, r.cash.0 - super::room::contracted_equity(s, &recs, r, None));
            }
        }
        (pipeline, n, dry)
    };
    if lots_n < 2 { return; }
    let unfunded = pipeline - dry;
    let ids = ["local", "family"];
    let small = first_close_of(s, &ids);
    if !(small > 0.0) || unfunded < 0.25 * small { return; }
    let pool_avail = if s.poolEntry == Some(true) { let pl = investors::investor_pool(s); ids.iter().fold(0.0, |a, id| a + investors::pool_left(pl, id)) } else { f64::INFINITY };
    let equity = round(min(min(min(unfunded, small), pool_avail), street_quartile_equity(s).unwrap_or(f64::INFINITY)));
    if !(equity >= 0.25 * small) { return; }
    let free: Vec<&str> = T::LAND_FUNDS.iter().copied().filter(|n| !s.rivals.iter().any(|r| r.name == *n)).collect();
    if free.is_empty() { return; }
    let month = s.month;
    let name = free[(hash01(&format!("{}:landfundname:{}", seed(s), crate::fmt::number_to_string(month.0))) * free.len() as f64).floor() as usize].to_string();
    let (from, savers) = investors::draw_rival_raise(s, equity, &ids);
    let local = from.iter().find(|x| x.0 == "local").map_or(0.0, |x| x.1);
    note_first_close(s, equity);
    let uncalled = round(equity * T::SUCCESSOR_RESERVE);
    let id = format!("r{}", s.rivals.len());
    let ltv = founded_ltv(s, &id, "land_fund");
    let i = push_rival(s, serde_json::json!({ "id": id, "name": name, "capital": "land_fund", "cash": equity - uncalled, "debt": 0,
        "bbls": [], "targetLtv": ltv, "bornM": month, "uncalled": uncalled }));
    open_and_milestone(s, i, format!("Founded as a land fund, with {} raised", money(equity)));
    let from_savers = if savers >= 1.0 { format!(" ({} of it from {} local savers)", money(local), crate::fmt::to_locale_string(round(savers))) } else { String::new() };
    let ev = why::Ev { a: Some(WhyEventA::Rival), aid: Some(id.clone()), name: Some(name.clone()),
        n: Some(serde_json::from_value(serde_json::json!({ "equity": equity, "lots": lots_n, "pipeline": round(pipeline), "dry": round(dry), "local": round(local), "savers": round(savers) })).unwrap()),
        ..why::Ev::new("firm.founded", format!("{name} raised {}{from_savers} to bank land: {lots_n} lots listed under what a holder would pay, more than the land funds in town could buy", money(equity))) };
    why::why(s, ev, &[]);
    news(s, format!("{name} has raised {} to buy land and hold it for the builders. New buyer of dirt.", money(equity)));
}
