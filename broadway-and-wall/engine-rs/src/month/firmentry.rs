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

use super::heirfirm::firm_seats;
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
/// A why event's numbers, in the order TypeScript wrote them.
fn nmap(xs: &[(&str, f64)]) -> JsMap<JsNum> { JsMap::of(xs.iter().map(|(k, v)| (k.to_string(), JsNum(*v))).collect()) }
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
        n: Some(nmap(&[("equity", equity), ("waveMoney", wmoney), ("raised", raised)])),
        ..why::Ev::new("firm.founded", format!("{name} raised {} abroad to buy here · {} of the wave's {} now in the city", money(equity), money(raised), money(wmoney))) };
    why::why(s, ev, &[]);
    news(s, format!("{name} has raised {} abroad to buy in the city. New buyer in the market.", money(equity)));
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
    lp.psf(rec) * belief * crate::fmath::exp(T::OWNER_ERR_SIGMA * super::tenant::hash_normal(&rec.bbl))
}

/// rivals.ts maybeLandFund: every RAISE_M months, a land fund raises when listed dirt (and dirt its owners would
/// sell) is worth more to a holder than it asks, by more than the land funds in town have dry.
pub fn maybe_land_fund(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if firm_seats(s) <= 0.0 { return; }
    if s.month.0 % T::RAISE_M != T::RAISE_M - 1.0 { return; }
    let (pipeline, lots_n, dry) = {
        let s: &GameState = s;
        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
        let mk = super::land::market_of(&s.econ);
        let lp = super::value::LandPx::new(&s.econ, mk.as_ref());
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        let hold = |rec: &ParcelRecord| match mk.as_ref().and_then(|m| firmplans::lot_of(s, rec, m)) {
            Some(l) => firmplans::hold_value_for(s, &entrant_banker_view(), rec, &l, false),
            None => if rec.lotArea.0 > 0.0 { f64::NAN } else { 0.0 },
        };
        let (mut pipeline, mut n) = (0.0, 0usize);
        for li in &s.listings {
            if li.distress == Some(true) || li.halfBuilt.is_some() || li.reason.as_ref().is_some_and(|r| r.as_str() != "voluntary") || s.holdings.get(&li.bbl).is_some() { continue; }
            let Some(rec) = recs(&li.bbl) else { continue };
            if rec.class.as_str() != "land" && rec.bldgArea.0 > 0.0 { continue; }
            let floor = li.reserve.map_or(0.0, |v| v.0);
            if !(floor > 0.0) { continue; }
            if hold(&rec) >= super::closingcost::all_in(s, floor) { pipeline += floor; n += 1; }
        }
        let busy: crate::fxhash::FxMap<&str, ()> = s.listings.iter().map(|l| &l.bbl).chain(s.cityJobs.iter().flatten().map(|j| &j.bbl)).map(|b| (b.as_str(), ())).collect();
        // (each lot nobody has listed, and what its owner would sell it for where a holder would pay that: shared out)
        let sells = super::lanes::read(s, &lp, &recs, p.len(), 64, |lp, recs, k| {
            let bbl = &p.0[k].0;
            if busy.contains_key(bbl.as_str()) || s.holdings.get(bbl).is_some()
                || crate::state::firm_of(&s.rivals, bbl).is_some() || s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some())
                || s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { return None; }
            let rec = recs(bbl)?;
            if rec.class.as_str() != "land" || !(rec.lotArea.0 > 0.0) { return None; }
            let reservation = max(lp.value(&rec), owner_ask_psf(s, lp, &rec) * rec.lotArea.0);
            if !(reservation > 0.0) { return None; }
            (hold(&rec) >= super::closingcost::all_in(s, reservation)).then_some(reservation)
        });
        for x in sells.into_iter().flatten() { pipeline += x; n += 1; }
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
        "bbls": [], "targetLtv": ltv, "bornM": month, "uncalled": uncalled, "fundSize": equity, "fundDeployed": 0 }));
    // (a fund with an end like any other: its limits, and its investors' yearly look at what it has put to work)
    super::fundlimits::bind_firm(&mut s.rivals[i], "land_fund");
    open_and_milestone(s, i, format!("Founded as a land fund, with {} raised", money(equity)));
    let from_savers = if savers >= 1.0 { format!(" ({} of it from {} local savers)", money(local), crate::fmt::to_locale_string(round(savers))) } else { String::new() };
    let ev = why::Ev { a: Some(WhyEventA::Rival), aid: Some(id.clone()), name: Some(name.clone()),
        n: Some(nmap(&[("equity", equity), ("lots", lots_n as f64), ("pipeline", round(pipeline)), ("dry", round(dry)), ("local", round(local)), ("savers", round(savers))])),
        ..why::Ev::new("firm.founded", format!("{name} raised {}{from_savers} to buy land and hold it: {lots_n} lots listed under what a holder would pay, more than the city's land funds could buy", money(equity))) };
    why::why(s, ev, &[]);
    news(s, format!("{name} has raised {} to buy land and hold it for builders. New buyer of vacant land.", money(equity)));
}

// ---------------------------------------------------------------- successor funds

fn own_pools(c: &str) -> &'static [&'static str] { T::get(T::OWN_POOLS, c).unwrap_or(&[]) }
fn capital_of(s: &GameState, r: &Rival) -> String { mind::mind_of(s, r).capital.as_str().to_string() }
/// investors.ts: the investor types a band opens, in their order.
fn band_ids(band: &str) -> Vec<&'static str> {
    investors::INVESTOR_TYPES.iter().filter(|t| investors::band_idx(band) >= investors::band_idx(t.2)).map(|t| t.0).collect()
}
fn pool_left(s: &mut GameState, id: &str) -> f64 { let p = investors::investor_pool(s); investors::pool_left(p, id) }

/// fundSize.ts windowStart: the record's window opens at the last close, at most RECORD_WINDOW_M back.
fn window_start(s: &GameState, r: &Rival) -> f64 {
    max(r.record.as_ref().and_then(|x| x.fund.as_ref()).map_or(f64::NEG_INFINITY, |f| f.m.0), s.month.0 - T::RECORD_WINDOW_M)
}
/// fundSize.ts recordAndStreet.
fn record_and_street(s: &GameState, r: &Rival) -> (Option<f64>, Option<f64>) {
    let a = window_start(s, r);
    match firmend::record_return(r, a) {
        None => (None, None),
        Some(own) => { let mut memo = firmend::StreetMemo::new(); (Some(own), firmend::street_return(s, a, &mut memo)) }
    }
}
/// fundSize.ts firstCloseMultiple.
pub fn first_close_multiple(own: Option<f64>, street: Option<f64>) -> f64 { max(0.0, 1.0 + super::corporate::chung_slope(1.0) * super::corporate::excess_of(own, street)) }
/// fundSize.ts successorMultiple.
fn successor_multiple(s: &mut GameState, i: usize) -> f64 {
    let r = &s.rivals[i];
    let n = r.record.as_ref().and_then(|x| x.fund.as_ref()).map(|f| f.n.0).or(r.funds.map(|v| v.0)).unwrap_or(1.0);
    let (own, street) = record_and_street(s, r);
    max(0.0, super::corporate::pool_growth(s, i) + super::corporate::chung_slope(n) * super::corporate::excess_of(own, street))
}
/// fundSize.ts proRataFill: funds closing the same month share the pools pro rata, pool by pool in order.
fn pro_rata_fill(wants: &[f64], ids_of: &[Vec<&'static str>], left: &[(&'static str, f64)], order: &[&'static str]) -> Vec<Vec<(&'static str, f64)>> {
    let mut unmet: Vec<f64> = wants.iter().map(|w| max(0.0, round(*w))).collect();
    let mut out: Vec<Vec<(&'static str, f64)>> = wants.iter().map(|_| Vec::new()).collect();
    for id in order {
        let l = max(0.0, left.iter().find(|x| x.0 == *id).map_or(0.0, |x| x.1).floor());
        if !(l > 0.0) { continue; }
        let mut tot = 0.0;
        for i in 0..unmet.len() { if unmet[i] > 0.0 && ids_of[i].contains(id) { tot += unmet[i]; } }
        if !(tot > 0.0) { continue; }
        let f = if l >= tot { 1.0 } else { l / tot };
        for i in 0..unmet.len() {
            if !(unmet[i] > 0.0) || !ids_of[i].contains(id) { continue; }
            let x = if f >= 1.0 { unmet[i] } else { (unmet[i] * f).floor() };
            if x > 0.0 { out[i].push((id, x)); unmet[i] -= x; }
        }
    }
    out
}
/// fundSize.ts downsFlow: the monthly flow a fund's rank predicts (Downs et al. 2016, Table 4 (i)).
fn downs_flow(rank: f64) -> f64 {
    let x = max(0.0, min(1.0, rank));
    let low = min(0.2, x);
    let mid = min(0.6, x - low);
    let high = x - low - mid;
    T::DOWNS_LOW * low + T::DOWNS_MID * mid + T::DOWNS_HIGH * high
}
/// fundSize.ts trailingReturn: the record's last twelve months, annualised.
fn trailing_return(r: &Rival) -> Option<f64> {
    let rec = r.record.as_ref()?;
    if rec.end.is_some() { return None; }
    let cm = rec.cm?.0;
    if !(rec.idx.0 > 0.0) { return None; }
    let yr = &rec.yr;
    let mut k: Option<usize> = None;
    let mut i = 0;
    while i < yr.len() { if yr[i].0 <= cm - 12.0 { k = Some(i); } i += 3; }
    let k = k?;
    if !(yr[k + 2].0 > 0.0) { return None; }
    let v = crate::fmath::pow(rec.idx.0 / yr[k + 2].0, 12.0 / (cm - yr[k].0)) - 1.0;
    if v.is_finite() { Some(v) } else { None }
}
/// fundSize.ts coreFlowFactors: each open-end fund's share of its pools, tilted by its rank on trailing return.
fn core_flow_factors(funds: &[(usize, f64)], s: &GameState) -> Vec<(usize, f64)> {
    let mut ranked: Vec<(usize, f64)> = funds.iter().filter_map(|&(i, _)| trailing_return(&s.rivals[i]).map(|r| (i, r))).collect();
    let mut beta: Vec<(usize, f64)> = Vec::new();
    if ranked.len() >= 2 {
        super::firmops::js_sort_by(&mut ranked, |a, b| a.1 - b.1);
        let n = ranked.len();
        let mut i = 0;
        while i < n {
            let mut j = i;
            while j + 1 < n && ranked[j + 1].1 == ranked[i].1 { j += 1; }
            let rank = ((i + j) as f64 / 2.0) / (n - 1) as f64;
            for k in i..=j { let r = ranked[k].0; match beta.iter_mut().find(|x| x.0 == r) { Some(e) => e.1 = downs_flow(rank), None => beta.push((r, downs_flow(rank))) } }
            i = j + 1;
        }
    }
    let bbar = if beta.is_empty() { 0.0 } else { beta.iter().fold(0.0, |a, x| a + x.1) / beta.len() as f64 };
    let (mut sum_b, mut sum_w) = (0.0, 0.0);
    let mut out: Vec<(usize, f64)> = Vec::new();
    for &(i, built) in funds {
        let b = beta.iter().find(|x| x.0 == i).map(|x| x.1);
        let w = max(0.0, T::DOWNS_LEVEL + 12.0 * (b.unwrap_or(bbar) - bbar));
        match out.iter_mut().find(|x| x.0 == i) { Some(e) => e.1 = w, None => out.push((i, w)) }
        sum_b += max(0.0, built);
        sum_w += max(0.0, built) * w;
    }
    let norm = if sum_w > 0.0 { sum_b / sum_w } else { 1.0 };
    for e in out.iter_mut() { e.1 = if sum_w > 0.0 { e.1 * norm } else { 1.0 }; }
    out
}
/// rivals.ts poolStock: the town's built stock at its conveyed value, struck once a year on the pool.
fn pool_stock(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    if let Some(v) = s.investorPool.as_ref().and_then(|x| x.stock) { return v.0; }
    let v = {
        let s: &GameState = s;
        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
        let mk = super::land::market_kept(&s.econ);
        let lp = super::value::LandPx::new(&s.econ, mk.as_deref());
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        // the whole town on one state: shared out, and added up in the table's order
        let worth = super::lanes::read(s, &lp, &recs, p.0.len(), 16, |lp, recs, i| {
            let rec = recs(&p.0[i].0)?;
            if rec.class.as_str() == "land" || !(rec.bldgArea.0 > 0.0) { return None; }
            Some(max(0.0, super::appraise::conveyed_value(s, lp, &rec, false, None)))
        });
        let mut v = 0.0;
        for x in worth.into_iter().flatten() { v += x; }
        v
    };
    let st = round(v);
    investors::investor_pool(s).stock = Some(JsNum(st));
    st
}
/// firmMind.ts refreshHorizon: the mind's horizon re-read at a new fund's clock.
fn refresh_horizon(s: &mut GameState, i: usize) {
    let Some(m) = s.rivals[i].mind.as_ref() else { return };
    let h = mind::horizon_of(s, &s.rivals[i], m.capital.as_str());
    let o = &m.horizon;
    let k = |v: &serde_json::Value, f: &str| v.get(f).cloned();
    let differ = k(&h, "kind") != k(o, "kind") || (k(&h, "kind").as_ref().and_then(|x| x.as_str()) == Some("closed_end") && k(o, "kind").as_ref().and_then(|x| x.as_str()) == Some("closed_end")
        && (k(&h, "vintageM") != k(o, "vintageM") || k(&h, "investEndM") != k(o, "investEndM") || k(&h, "endM") != k(o, "endM")));
    if differ { s.rivals[i].mind.as_mut().unwrap().horizon = h; }
}
/// rivals.ts startFundClock: a new fund's clock; deeds already held keep the old fund's vintage.
fn start_fund_clock(s: &mut GameState, i: usize) {
    let cap = capital_of(s, &s.rivals[i]);
    if !T::get(T::CAPITAL_LIFE, &cap).unwrap().is_empty() {
        let old = super::bidder::fund_vintage_m(s, &s.rivals[i]);
        let r = &mut s.rivals[i];
        let bb = r.bbls.clone();
        let d = r.deedFundM.get_or_insert_with(JsMap::new);
        for b in bb { if d.get(&b).is_none() { d.set(&b, JsNum(old)); } }
    }
    s.rivals[i].fundM = Some(s.month);
    refresh_horizon(s, i);
}
/// rivals.ts blockedJunior: a junior who would not get the seat during this fund leaves to raise their own.
fn blocked_junior(s: &mut GameState, i: usize) {
    let id = s.rivals[i].id.clone();
    if s.founderBids.as_ref().is_some_and(|bs| bs.iter().any(|b| b.fromFirmId == id && b.readyM.0 == s.month.0)) { return; }
    let m = mind::mind_of(s, &s.rivals[i]);
    let (Some(lead), Some(junior)) = (m.people.first().cloned(), m.people.get(1).cloned()) else { return };
    if m.horizon.get("kind").and_then(|x| x.as_str()) != Some("closed_end") { return; }
    let invest_end = m.horizon.get("investEndM").and_then(|x| x.as_f64()).unwrap_or(f64::NAN);
    if (lead.born.0 + T::RETIRE_AGE - T::START_YEAR) * 12.0 <= invest_end { return; }
    if s.month.0 - firmend::tenure_start_of(&s.rivals[i], &junior) < T::MIN_TENURE_M { return; }
    if T::START_YEAR + (s.month.0 / 12.0).floor() - junior.born.0 >= T::RETIRE_AGE { return; }
    let (own, street) = record_and_street(s, &s.rivals[i]);
    let (Some(o), Some(st)) = (own, street) else { return };
    if !(o > st) { return; }
    if first_close_multiple(own, street) < 0.25 { return; }
    let m = m.clone();
    { let r = s.rivals[i].clone(); firmend::push_leaver(s, &r, &junior, FounderBidWhy::Blocked); }
    let hire = mind::successor_team(s, &s.rivals[i], m.capital.as_str())[1].clone();
    let mut people = vec![lead, hire];
    people.extend(m.people.iter().skip(2).cloned());
    s.rivals[i].mind = Some(FirmMind { people, ..m });
}
/// rivals.ts closeSponsorFund: the fund closes; the reserve held back, the clock restarted, the team re-sized.
fn close_sponsor_fund(s: &mut GameState, i: usize, equity: f64, target: f64, ids: &[&'static str], pool_cap: f64) {
    let uncalled = round(equity * T::SUCCESSOR_RESERVE);
    s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + (equity - uncalled));
    { let mut r = s.rivals[i].clone(); super::workout::note_flow(s, &mut r, equity - uncalled, false); s.rivals[i] = r; }
    let month = s.month;
    {
        let r = &mut s.rivals[i];
        r.uncalled = Some(JsNum(max(0.0, r.uncalled.map_or(0.0, |v| v.0)) + uncalled));
        r.fundSize = Some(JsNum(equity));
    }
    let kind = capital_of(s, &s.rivals[i]);
    super::fundlimits::bind_firm(&mut s.rivals[i], &kind);
    start_fund_clock(s, i);
    let funds = {
        let r = &mut s.rivals[i];
        r.fundDeployed = Some(JsNum(0.0));
        r.fundEndM = None;
        let funds = r.funds.map_or(1.0, |v| v.0) + 1.0;
        r.funds = Some(JsNum(funds));
        if let Some(rec) = r.record.as_mut() {
            let n = rec.fund.as_ref().map_or(funds - 1.0, |f| f.n.0) + 1.0;
            rec.fund = Some(serde_json::from_value(serde_json::json!({ "m": month, "idx": rec.idx, "poolCap": pool_cap, "ids": ids, "n": n })).unwrap());
        }
        funds
    };
    super::corporate::retire_and_log(s, i);
    blocked_junior(s, i);
    if s.rivals[i].builderProf.is_none() { let t = super::team::team_of(s, &s.rivals[i]); s.rivals[i].team = Some(super::position::staff_from(s, &t)); }
    let f = crate::fmt::number_to_string(funds);
    { let mut r = s.rivals[i].clone(); firmend::milestone(s, &mut r, format!("Raised {} for Fund {f}", money(equity))); s.rivals[i] = r; }
    let r = s.rivals[i].clone();
    firmend::log_firm(s, &r, FirmMove::Event, format!("Raised {} for Fund {f}, {}% of its {} target", money(equity), crate::fmt::number_to_string(round(100.0 * equity / target)), money(target)));
    news(s, format!("{} closed its Fund {f} at {}.", r.name, money(equity)));
}
/// rivals.ts closeSponsorFunds: the funds RAISE_M months on the road close together on what their pools hold,
/// pro rata; a sponsor in trouble, or one that would close under a quarter of its last fund, comes home empty.
fn close_sponsor_funds(s: &mut GameState, rs: &[usize], raising: &dyn Fn(&Rival) -> bool) -> Vec<usize> {
    if rs.is_empty() { return Vec::new(); }
    let order: Vec<&'static str> = investors::INVESTOR_TYPES.iter().map(|t| t.0).collect();
    struct C { i: usize, target: f64, ids: Vec<&'static str>, prior: f64, ok: bool, got: Vec<(&'static str, f64)>, equity: f64, ff: f64 }
    let mut cs: Vec<C> = Vec::new();
    for &i in rs {
        let target = s.rivals[i].fundRaise.as_ref().unwrap().target.0;
        s.rivals[i].fundRaise = None;
        let ids = band_ids(super::room::rival_band(s, &s.rivals[i]));
        let r = &s.rivals[i];
        cs.push(C { i, target, ids, prior: r.fundSize.map_or_else(|| max(0.0, eq_of(r)), |v| v.0), ok: raising(r), got: Vec::new(), equity: 0.0, ff: min(target, investors::firm_fund_network(s, r)) });
    }
    let left: Vec<(&'static str, f64)> = order.iter().map(|id| (*id, pool_left(s, id))).collect();
    let mut table: Vec<usize> = (0..cs.len()).filter(|&k| cs[k].ok).collect();
    while !table.is_empty() {
        let fill = pro_rata_fill(&table.iter().map(|&k| cs[k].target - cs[k].ff).collect::<Vec<_>>(), &table.iter().map(|&k| cs[k].ids.clone()).collect::<Vec<_>>(), &left, &order);
        for (n, &k) in table.iter().enumerate() { cs[k].got = fill[n].clone(); cs[k].equity = fill[n].iter().fold(cs[k].ff, |a, x| a + x.1); }
        let keep: Vec<usize> = table.iter().copied().filter(|&k| cs[k].equity > 0.0 && cs[k].equity >= 0.25 * cs[k].prior).collect();
        if keep.len() == table.len() { break; }
        for &k in &table { if !keep.contains(&k) { cs[k].got = Vec::new(); cs[k].equity = 0.0; } }
        table = keep;
    }
    let cap = investors::investor_pool(s).cap.clone();
    for c in &cs {
        if !(c.equity > 0.0) {
            let why = if c.ok { "its investors had committed elsewhere" } else { "its investors would not commit to a firm in trouble" };
            let r = s.rivals[c.i].clone();
            firmend::log_firm(s, &r, FirmMove::Event, format!("Failed to raise its Fund {}: {why}", crate::fmt::number_to_string(r.funds.map_or(1.0, |v| v.0) + 1.0)));
            news(s, format!("{} failed to raise a new fund: {why}.", r.name));
            continue;
        }
        for id in &c.ids { if let Some(&(_, g)) = c.got.iter().find(|x| x.0 == *id) { if g > 0.0 { investors::draw_rival_raise(s, g, &[id]); } } }
        let pool_cap = c.ids.iter().fold(0.0, |a, id| a + max(0.0, cap.get(id).map_or(0.0, |v| v.0)));
        close_sponsor_fund(s, c.i, c.equity, c.target, &c.ids, pool_cap);
        investors::commit_network(&mut s.rivals[c.i], c.ff, c.equity);
    }
    rs.to_vec()
}

/// rivals.ts rivalPeriodOpen: a fund raised here, not ended by its partners, still in its investment period.
pub fn rival_period_open(s: &GameState, r: &Rival) -> bool {
    if r.uncalled.is_none() || r.fundEndM.is_some() { return false; }
    let h = mind::horizon_of(s, r, &capital_of(s, r));
    let end = if h.get("kind").and_then(|x| x.as_str()) == Some("closed_end") { h.get("investEndM").and_then(|x| x.as_f64()).unwrap_or(f64::NAN) } else { super::bidder::fund_vintage_m(s, r) + T::FUND_INVEST_M };
    s.month.0 < end
}
/// rivals.ts maybeSuccessorFunds: sponsors mostly invested go on the road for their next fund (closing RAISE_M
/// months later); firms that ARE the money (REITs, open-end funds, pension accounts, families) take their share of
/// their own pools once a year; with the street shut to funds, every raise on the road is shelved.
pub fn maybe_successor_funds(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let ep = firm_entry_pitch(s);
    if !(ep.product > 0.0 && ep.pitch > 0.0) {
        for i in living(s) {
            if s.rivals[i].fundRaise.is_none() { continue; }
            s.rivals[i].fundRaise = None;
            let r = s.rivals[i].clone();
            firmend::log_firm(s, &r, FirmMove::Event, format!("Shelved its Fund {} raise: investors had stopped backing real estate funds", crate::fmt::number_to_string(r.funds.map_or(1.0, |v| v.0) + 1.0)));
            news(s, format!("{} has shelved its fund raise: investors are not backing real estate funds.", r.name));
        }
        return;
    }
    let raising = |r: &Rival| !(r.builderProf.is_some() || r.wave == Some(true) || r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) || r.failedM.is_some() || r.runOffM.is_some());
    let (pool_yr, pool_cap) = { let pl = investors::investor_pool(s); (pl.yr.0, pl.cap.clone()) };
    let month = s.month.0;
    let on_road: Vec<usize> = living(s).into_iter().filter(|&i| s.rivals[i].fundRaise.as_ref().is_some_and(|f| month - f.m.0 >= T::RAISE_M)).collect();
    let off_road = close_sponsor_funds(s, &on_road, &raising);
    let built_of = |r: &Rival| max(0.0, r.aum.map_or(0.0, |v| v.0) - r.markLand.map_or(0.0, |v| v.0));
    let mut core_factor: Option<Vec<(usize, f64)>> = None;
    for i in living(s) {
        if s.rivals[i].fundRaise.is_some() || off_road.contains(&i) { continue; }
        if !raising(&s.rivals[i]) { continue; }
        let eq = eq_of(&s.rivals[i]);
        if !(eq > 0.0) { continue; }
        // (money promised is read off records alone, never the land market)
        let dry = { let town = super::maturities::Town::with_market(s, p, None); max(0.0, super::claimjob::free_cash(s, &town, &s.rivals[i])) } + max(0.0, s.rivals[i].uncalled.map_or(0.0, |v| v.0));
        let hz = mind::horizon_of(s, &s.rivals[i], &capital_of(s, &s.rivals[i]));
        let late = hz.get("kind").and_then(|x| x.as_str()) == Some("closed_end") && month >= hz.get("investEndM").and_then(|x| x.as_f64()).unwrap_or(f64::NAN) - T::RAISE_M;
        let unc = max(0.0, s.rivals[i].uncalled.map_or(0.0, |v| v.0));
        if !late && dry >= T::SUCCESSOR_DRY_SHARE * (eq + unc) { continue; }
        let cap_s = capital_of(s, &s.rivals[i]);
        let own = own_pools(&cap_s);
        let band = super::room::rival_band(s, &s.rivals[i]);
        let ids: Vec<&'static str> = band_ids(band).into_iter().filter(|id| !own.contains(id)).collect();
        if !own.is_empty() {
            if s.rivals[i].ownYr.is_some_and(|v| v.0 == pool_yr) { continue; }
            let stock = pool_stock(s, p);
            let src = super::mind::source_of(&s.rivals[i]);
            let built = built_of(&s.rivals[i]) * if src == "core_open_end" {
                if core_factor.is_none() {
                    let funds: Vec<(usize, f64)> = living(s).into_iter().filter(|&x| { let rx = &s.rivals[x]; super::mind::source_of(rx) == "core_open_end" && raising(rx) && !own_pools(&super::mind::source_of(rx)).is_empty() }).map(|x| (x, built_of(&s.rivals[x]))).collect();
                    core_factor = Some(core_flow_factors(&funds, s));
                }
                core_factor.as_ref().unwrap().iter().find(|x| x.0 == i).map_or(1.0, |x| x.1)
            } else { 1.0 };
            let mut take = 0.0;
            for id in own.iter().copied().chain(ids.iter().copied()) {
                let left = pool_left(s, id);
                let amt = round(if stock > 0.0 { min(max(0.0, pool_cap.get(id).map_or(0.0, |v| v.0)) * built / stock, left) } else { 0.0 });
                if !(amt > 0.0) { continue; }
                investors::draw_rival_raise(s, amt, &[id]);
                take += amt;
            }
            s.rivals[i].ownYr = Some(JsNum(pool_yr));
            if !(take > 0.0) { continue; }
            s.rivals[i].ownRaisedM = Some(s.month);
            s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + take);
            { let mut r = s.rivals[i].clone(); super::workout::note_flow(s, &mut r, take, false); s.rivals[i] = r; }
            let reit = src == "reit_listed" || src == "reit_nontraded";
            let open = src == "core_open_end" || src == "pension_sma";
            let what = if reit { format!("completed a share offering of {}", money(take)) } else if open { format!("took in {} of new commitments", money(take)) } else { format!("drew {} more from the family", money(take)) };
            { let mut r = s.rivals[i].clone(); firmend::milestone(s, &mut r, format!("Raised {} ({})", money(take), if reit { "share offering" } else if open { "new commitments" } else { "the family" })); s.rivals[i] = r; }
            let name = s.rivals[i].name.clone();
            news(s, format!("{name} {what}."));
            continue;
        }
        {
            let r = &s.rivals[i];
            if !late && r.uncalled.is_some() && r.fundDeployed.is_some() && r.fundSize.map_or(0.0, |v| v.0) > 0.0
                && rival_period_open(s, r) && r.fundDeployed.unwrap().0 < (1.0 - T::SUCCESSOR_DRY_SHARE) * r.fundSize.unwrap().0 { continue; }
        }
        let ff = investors::firm_fund_network(s, &s.rivals[i]);
        if ids.is_empty() && !(ff > 0.0) { continue; }
        let band_avail = ids.iter().fold(ff, |a, id| a + pool_left(s, id));
        let prior = s.rivals[i].fundSize.map_or(eq, |v| v.0);
        if band_avail < 0.25 * prior { continue; }
        let want = round(prior * successor_multiple(s, i));
        if !(want > 0.0) || min(want, band_avail) < 0.25 * prior { continue; }
        s.rivals[i].fundRaise = Some(serde_json::from_value(serde_json::json!({ "m": s.month, "target": want })).unwrap());
        let r = &s.rivals[i];
        let text = format!("{} is raising its Fund {}, with a {} target.", r.name, crate::fmt::number_to_string(r.funds.map_or(1.0, |v| v.0) + 1.0), money(want));
        news(s, text);
    }
}

// ---------------------------------------------------------------- a new firm

/// rivals.ts spareFirmName: when the seeded names are used up, every surname with every form, then two founders.
fn spare_firm_name(used: &[String], lead: Option<&str>, houses: &[&str]) -> Option<String> {
    let pool = T::NAME_POOL;
    let heads: Vec<&str> = match lead { Some(l) => vec![l], None => pool.to_vec() };
    let has = |n: &str| used.iter().any(|u| u == n);
    for a in &heads { for h in houses { let n = format!("{a} {h}"); if !has(&n) { return Some(n); } } }
    for a in &heads {
        for b in pool {
            if a == b { continue; }
            let n = format!("{a} & {b}"); if !has(&n) { return Some(n); }
            let m = format!("{a} {b} {}", T::HOUSES[(a.encode_utf16().count() + b.encode_utf16().count()) % T::HOUSES.len()]); if !has(&m) { return Some(m); }
        }
    }
    None
}
/// rivals.ts kindNames(s, kind, 1, used)[0]: the first unused house of its kind in this town's order, else a new one.
fn kind_name(s: &GameState, kind: &str, used: &mut Vec<String>) -> String {
    let of_kind = |xs: &[(&str, &str)]| -> Vec<String> {
        let mut v: Vec<&str> = xs.iter().filter(|(n, k)| *k == kind && !used.iter().any(|u| u == n)).map(|(n, _)| *n).collect();
        super::firmops::js_sort_by(&mut v, |a, b| mind::founding(s, a, "seat") - mind::founding(s, b, "seat"));
        v.into_iter().map(String::from).collect()
    };
    let mut names = of_kind(T::ROSTER_OPENING_KINDS);
    names.extend(of_kind(T::ROSTER_SPARE_KINDS));
    if let Some(n) = names.into_iter().next() { used.push(n.clone()); return n; }
    let pool = T::NAME_POOL;
    let forms: Vec<&str> = if kind == "pension_sma" { T::PENSION_HOUSES.to_vec() } else if kind.starts_with("reit") { T::REIT_HOUSES.to_vec() } else { T::HOUSES.iter().copied().filter(|h| *h != "Development Co.").collect() };
    let lead = pool[(mind::founding(s, &format!("{kind}:0"), "lead") * pool.len() as f64).floor() as usize];
    let at = (mind::founding(s, &format!("{kind}:0"), "house") * forms.len() as f64).floor() as usize;
    let rot: Vec<&str> = forms[at..].iter().chain(forms[..at].iter()).copied().collect();
    let name = spare_firm_name(used, Some(lead), &rot).or_else(|| spare_firm_name(used, None, T::HOUSES)).unwrap_or_else(|| format!("{lead} 0"));
    used.push(name.clone());
    name
}
/// rivals.ts firmNameFromFounder: the founder's surname with the first free house; else drawn on the roster stream.
fn firm_name_from_founder(s: &mut GameState, stem: &str, used: &[String]) -> String {
    let last = stem.split_whitespace().last().unwrap_or("").to_string();
    let last = if last.is_empty() { "Spinout".to_string() } else { last };
    let has = |n: &str| used.iter().any(|u| u == n);
    for h in T::HOUSES { let n = format!("{last} {h}"); if !has(&n) { return n; } }
    for _ in 0..20 {
        let n = format!("{last} {}", T::HOUSES[(super::nation::draw(s, "roster") * T::HOUSES.len() as f64).floor() as usize]);
        if !has(&n) { return n; }
    }
    spare_firm_name(used, Some(&last), T::HOUSES).unwrap_or_else(|| format!("{last} Capital {}", crate::fmt::number_to_string(s.month.0)))
}
/// reputation.ts inheritRecord: the spinout's share of its parent's good deals, newest thirty, dated as they were.
fn inherit_record(s: &GameState, parent: &Rival, share: f64) -> Vec<RivalHeritageItem> {
    let mut ev: Vec<super::room::Ev> = super::room::rival_evidence(s, parent).into_iter().filter(|e| e.ev > 0.0 && s.month.0 - e.m <= super::reputation::DROP_M).collect();
    super::firmops::js_sort_by(&mut ev, |a, b| b.m - a.m);
    ev.into_iter().take(30).map(|e| RivalHeritageItem { m: JsNum(e.m), ev: JsNum(round(e.ev * share * 100.0) / 100.0), size: JsNum(round(e.size * share * 1000.0) / 1000.0) }).collect()
}

/// rivals.ts maybeNewFirm: a first close accrues at the street's pitch (a founder waiting to spin out takes the
/// slot first); when it reaches one, a new fund is raised from the year's first-time money, sized on its team's record. A
/// syndicator with no record waits until it has found a building, and raises what that takes (syndicators.rs).
pub fn maybe_new_firm(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if super::heirfirm::investor_seats(s) <= 0.0 { s.entryProgress = Some(JsNum(0.0)); return; }
    let ep = firm_entry_pitch(s);
    let street_open = ep.leverage > 0.0 && ep.product > 0.0 && ep.pitch > 0.0;
    let distress_open = ep.distress && ep.product > 0.0 && ep.pitch > 0.0;
    let month = s.month.0;
    let ready_idx = s.founderBids.as_ref().and_then(|bs| bs.iter().position(|b| b.readyM.0 <= month));
    const FOUNDER_WINDOW_M: f64 = 18.0;
    if let (Some(k), true) = (ready_idx, street_open) {
        let b = &mut s.founderBids.as_mut().unwrap()[k];
        b.openMs = Some(JsNum(b.openMs.map_or(0.0, |v| v.0) + 1.0));
    }
    if !street_open && !distress_open { s.entryProgress = Some(JsNum(0.0)); return; }
    let mut founder: Option<FounderBid> = if street_open { ready_idx.map(|k| s.founderBids.as_ref().unwrap()[k].clone()) } else { None };
    let pool_on = s.poolEntry == Some(true);
    let parent_early = match &founder { Some(f) if s.rivalReputation.is_some() => s.rivals.iter().position(|x| x.id == f.fromFirmId), _ => None };
    let heritage: Vec<RivalHeritageItem> = match parent_early {
        Some(pi) => {
            let share = founder.as_ref().unwrap().share.map_or_else(|| 1.0 / max(1.0, mind::mind_of(s, &s.rivals[pi]).people.len() as f64), |v| v.0);
            inherit_record(s, &s.rivals[pi], share)
        }
        None => Vec::new(),
    };
    let raise_band = if heritage.is_empty() { "Unknown" } else {
        super::reputation::record_band(heritage.iter().map(|h| super::room::Ev { m: h.m.0, ev: h.ev.0, size: h.size.0, investor: false, thin: 0.0 }).collect(), month)
    };
    let mut raise_ids: Vec<&'static str> = vec!["local", "family"];
    if investors::band_idx(raise_band) >= investors::band_idx("Institutional") { raise_ids.push("endowment"); }
    if investors::band_idx(raise_band) >= investors::band_idx("Blue-chip") { raise_ids.push("pension"); }
    let pool_avail = if pool_on { let mut a = 0.0; for id in &raise_ids { a += { let p = investors::investor_pool(s); investors::pool_left(p, id) }; } a } else { f64::INFINITY };
    let typical = first_close_of(s, &raise_ids);
    let pool_factor = if pool_on { min(1.0, pool_avail / max(1.0, typical)) } else { 1.0 };
    if pool_factor < 1.0 { s.poolBindMs = Some(JsNum(s.poolBindMs.map_or(0.0, |v| v.0) + 1.0)); }
    let progress = s.entryProgress.map_or(0.0, |v| v.0) + min(1.0, ep.pitch * max(1.0, ep.slots) / T::RAISE_M) * pool_factor;
    s.entryProgress = Some(JsNum(progress));
    if progress < 1.0 {
        if let Some(f) = &founder {
            // the bid as it stands (its pitching clock ran above)
            let open_ms = s.founderBids.as_ref().unwrap()[ready_idx.unwrap()].openMs.map_or(0.0, |v| v.0);
            if open_ms >= FOUNDER_WINDOW_M {
                let k = ready_idx.unwrap();
                s.founderBids.as_mut().unwrap().remove(k);
                s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text: format!("The team leaving {} could not raise the money to start its own firm.", f.fromFirmName), bbl: None, why: None, lease: None });
            }
        }
        return;
    }
    let id = format!("r{}", s.rivals.len());
    let found = if founder.is_none() && !ep.distress {
        let most = min(typical - super::founders::first_closed_this_year(s), pool_avail);
        let Some(f) = super::syndicators::first_building(s, p, &id, most) else { s.entryProgress = Some(JsNum(1.0)); return };
        Some(f)
    } else { None };
    s.entryProgress = Some(JsNum(progress - 1.0));
    let parent = founder.as_ref().and_then(|f| s.rivals.iter().position(|x| x.id == f.fromFirmId));
    let (rec, street) = match parent { Some(pi) => record_and_street(s, &s.rivals[pi]), None => (None, None) };
    let w = first_close_multiple(rec, street);
    let equity = match &found {
        Some(f) => f.need,
        None => {
            let low_q = street_quartile_equity(s);
            let equity = round(min(min(typical * w, if pool_on { max(pool_avail, 0.0) } else { f64::INFINITY }), low_q.unwrap_or(f64::INFINITY)));
            // (a team that has left its firm goes on pitching until its window shuts, above: it is not dropped unsaid)
            if !(equity >= 0.25 * typical) || !(equity > 0.0) { return; }
            equity
        }
    };
    let mut used: Vec<String> = s.rivals.iter().map(|r| r.name.clone()).collect();
    let mut name = String::new();
    let mut spawned_from: Option<serde_json::Value> = None;
    if let Some(f) = founder.as_mut() {
        // the bid as it stands now (openMs counted above)
        *f = s.founderBids.as_ref().unwrap()[ready_idx.unwrap()].clone();
        s.founderBids.as_mut().unwrap().remove(ready_idx.unwrap());
        let stem = f.stem.clone().or(f.name.clone()).unwrap_or_default();
        name = firm_name_from_founder(s, &stem, &used);
        spawned_from = Some(serde_json::json!({ "firmId": f.fromFirmId, "firmName": f.fromFirmName }));
    }
    let (from, savers) = investors::draw_rival_raise(s, equity, &raise_ids);
    let got = |id: &str| from.iter().find(|x| x.0 == id).map_or(0.0, |x| x.1);
    if founder.is_none() { note_first_close(s, equity); }
    let kind = if founder.is_some() { "value_add_fund" } else if ep.distress { "opportunity_fund" } else if got("endowment") > 0.0 || got("pension") > 0.0 { "value_add_fund" } else { "syndicator" };
    if founder.is_none() { name = kind_name(s, kind, &mut used); }
    let ltv = founded_ltv(s, &id, kind);
    // (money raised for one building is all called at its closing)
    let uncalled = if found.is_some() { 0.0 } else { round(equity * T::SUCCESSOR_RESERVE) };
    let mut v = serde_json::json!({ "id": id, "name": name, "capital": kind, "cash": equity - uncalled, "debt": 0, "bbls": [], "targetLtv": ltv,
        "bornM": s.month, "uncalled": uncalled, "fundSize": equity, "fundDeployed": 0 });
    if let Some(sf) = spawned_from { v["spawnedFrom"] = sf; }
    let i = push_rival(s, v);
    super::fundlimits::bind_firm(&mut s.rivals[i], kind);
    let pool_cap = { let pc = &investors::investor_pool(s).cap; raise_ids.iter().fold(0.0, |a, id| a + max(0.0, pc.get(id).map_or(0.0, |v| v.0))) };
    {
        let mut r = s.rivals[i].clone();
        let nav = rivalbook::nav_of(&r);
        rivalbook::open_record(s, &mut r, nav, false);
        r.record.as_mut().unwrap().fund = Some(serde_json::from_value(serde_json::json!({ "m": s.month, "idx": 1, "poolCap": pool_cap, "ids": raise_ids, "n": 1 })).unwrap());
        let by = match parent { Some(pi) => format!(" by partners out of {}", s.rivals[pi].name), None => String::new() };
        firmend::milestone(s, &mut r, format!("Founded{by}, with {} raised", money(equity)));
        r.home = parent.and_then(|pi| s.rivals[pi].home.clone());
        if !heritage.is_empty() { r.heritage = Some(heritage); }
        if let Some(person) = founder.as_ref().and_then(|f| f.person.clone()) {
            r.founder = Some(person.name.clone());
            let mut bm = mind::found_mind(s, &r);
            if let Some(p0) = bm.people.first_mut() { p0.name = person.name.clone(); p0.born = person.born; }
            if let Some(o) = founder.as_ref().and_then(|f| f.carry.as_ref()).and_then(|c| c.outlook.clone()) { bm.outlook = serde_json::from_value(serde_json::to_value(o).unwrap()).unwrap(); }
            r.mind = Some(bm);
        }
        if let Some(c) = founder.as_ref().and_then(|f| f.carry.as_ref()) {
            if let Some(fc) = c.fc.clone() { r.fc = Some(fc); }
            if let Some(l) = c.lenderRel.clone() { r.lenderRel = Some(l); }
            if let Some(cr) = c.creditRec.clone() { r.creditRec = Some(cr); }
        }
        r.targetLtv = JsNum(founded_ltv(s, &id, &mind::source_of(&r)));
        s.rivals[i] = r;
    }
    let local = got("local");
    let inst = equity - local;
    let sv = round(savers);
    let mut nv = vec![("equity", equity), ("local", round(local)), ("savers", sv), ("institutions", round(inst))];
    if let Some(x) = rec { nv.push(("ret5", crate::fmt::to_fixed(x, 4).parse::<f64>().unwrap())); }
    if let Some(x) = street { nv.push(("street5", crate::fmt::to_fixed(x, 4).parse::<f64>().unwrap())); }
    let from_txt = if sv > 0.0 { format!(" from {} local savers{}", crate::fmt::to_locale_string(sv), if inst > 0.0 { format!(" and {} from institutions", money(inst)) } else { String::new() }) } else { " from institutions".to_string() };
    let rec_txt = match rec {
        Some(x) => format!(": its team's record {}% a year to its partners against {}% for the city's firms", crate::fmt::number_to_string(round(x * 100.0)), crate::fmt::number_to_string(round(street.unwrap_or(0.0) * 100.0))),
        None => match &found { Some(f) => format!(" to buy {}", f.address), None => ": first fund, no track record, from the year's allocation to new managers".to_string() },
    };
    let ev = why::Ev { a: Some(WhyEventA::Rival), aid: Some(id.clone()), name: Some(name.clone()), n: Some(nmap(&nv)),
        ..why::Ev::new("firm.founded", format!("{name} raised {}{from_txt}{rec_txt}", money(equity))) };
    why::why(s, ev, &[]);
    let eqm = crate::fmt::to_fixed(equity / 1e6, if equity < 1e7 { 1 } else { 0 });
    let text = match &founder {
        Some(f) => format!("{name} has raised ${eqm}M, spinning out of {}. New buyer in the market.", f.fromFirmName),
        None => match &found { Some(f) => format!("{name} has raised ${eqm}M to buy {}. New buyer in the market.", f.address), None => format!("{name} has raised ${eqm}M to buy buildings. New buyer in the market.") },
    };
    news(s, text);
}
