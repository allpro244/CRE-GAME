//! market.ts: the space market and the city's economy (phase 3, item 1).
use crate::fmath::{log, pow};
use crate::fmt::to_fixed;
use crate::jsnum::{max, min};
use crate::state::types::{Econ, EconIndustryPhaseEntry, EconRumoredPhase, FirmBook, GameState, MarketPhase, NewsItem, NewsItemKind, Tenant};
use crate::state::{JsMap, JsNum, Nullable};
use super::appr::{js_num, BUILT_CLASSES};
use super::tables::{self, AGGLOM, CREDIT_SHUT, CYCLE_PHASE_MIN_M, CYCLE_WIN_M, INDUSTRY_LABEL, INDUSTRY_VOL, MOM_UNITS, PKG_EASE, RECESSION_DEPTH, RENT_BASE, RUMORS, SECTORS, WAGE_SHARE};
use super::why_econ::{why_town, why_trade};

/// market.ts `clamp`: Math.max(a, Math.min(b, v)).
pub fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }
/// A number's JavaScript truthiness.
pub fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }

/// natUnempRise12 (market.ts): how far national unemployment has risen over the last year.
pub fn nat_unemp_rise12(e: &Econ) -> f64 {
    if let Some(u) = e.nat.as_ref().and_then(|n| n.uHist.as_ref()) {
        if u.len() >= 2 { return u[u.len() - 1].0 - u[0].0; }
    }
    let h = &e.history;
    let then = if h.len() >= 12 { h[h.len() - 12].natUnemp } else { None };
    match (then, &e.nat) { (Some(t), Some(n)) => n.unemp.0 - t.0, _ => 0.0 }
}

/// payrollGrowth12 (market.ts): the town's payrolls over the last year.
pub fn payroll_growth12(e: &Econ) -> f64 {
    let h = &e.history;
    let then = if h.len() >= 12 { h[h.len() - 12].jobs } else { None };
    if let (Some(t), Some(j)) = (then, e.jobs) {
        if truthy(t.0) && truthy(j.0) { return j.0 / t.0 - 1.0; }
    }
    if let Some(c) = &e.cycHist {
        if c.len() >= 2 && c[0].0 > 0.0 { return pow(c[c.len() - 1].0 / c[0].0, 12.0 / (c.len() as f64 - 1.0)) - 1.0; }
    }
    0.01 - nat_unemp_rise12(e)
}


/// stepCredit (market.ts): the credit window before there are banks.
pub fn step_credit(s: &mut GameState) {
    if s.lenders.as_ref().is_some_and(|l| !l.is_empty()) { return; }
    let e = &mut s.econ;
    let g12 = payroll_growth12(e);
    let curve = match &e.nat { Some(n) => 0.04 * ((e.indexRate.0 - n.policy.0) - 1.2), None => 0.0 };
    let panic = 0.7 * e.panic.as_ref().map_or(0.0, |p| p.force.0);
    let target = max(CREDIT_SHUT, 1.0 + 6.0 * g12 - 14.0 * max(0.0, nat_unemp_rise12(e)) + curve - panic);
    let speed = if target < e.creditIdx.0 { 0.16 } else { 0.055 };
    e.creditIdx = JsNum(e.creditIdx.0 + speed * (target - e.creditIdx.0));
}


fn four_zeros() -> JsMap<JsNum> { let mut m = JsMap::new(); for k in BUILT_CLASSES { m.set(k, JsNum(0.0)); } m }

/// tickCapitulation (market.ts): how long a class's concessions have stayed at their deepest.
pub fn tick_capitulation(e: &mut Econ, k: &str) {
    let face = e.rentIdx.get(k).map_or(0.0, |v| v.0);
    let eff = e.effRentIdx.as_ref().and_then(|m| m.get(k)).map_or(face, |v| v.0);
    let pkg = if face > 0.0 { max(0.0, 1.0 - eff / face) } else { 0.0 };
    let m = e.pkgDeepM.get_or_insert_with(four_zeros);
    let deep = e.pkgDeepest.get_or_insert_with(four_zeros);
    let d0 = deep.get(k).map_or(0.0, |v| v.0);
    if pkg > 0.0 && pkg >= d0 - PKG_EASE {
        deep.set(k, JsNum(js_num(&to_fixed(max(d0, pkg), 5))));
        let m0 = m.get(k).map_or(0.0, |v| v.0);
        m.set(k, JsNum(m0 + 1.0));
    } else {
        deep.set(k, JsNum(js_num(&to_fixed(pkg, 5))));
        m.set(k, JsNum(0.0));
    }
}

/// exposureToTrade (swans.ts): the player's leased feet in a trade, as a share of all their leased feet.
pub fn exposure_to_trade(s: &GameState, k: &str) -> f64 {
    let (mut mine, mut all) = (0.0, 0.0);
    for (_, h) in &s.holdings.0 {
        for t in &h.tenants {
            all += t.sf.0;
            if t.sector.as_str() == k { mine += t.sf.0; }
        }
    }
    if all > 0.0 { mine / all } else { 0.0 }
}

/// businessRentVsNation (market.ts): offices and sheds against the nation's, geometric mean.
fn business_rent_vs_nation(e: &Econ) -> f64 {
    let nat_p = e.priceLevel.map_or(1.0, |v| v.0) * max(0.1, e.natCpi.or(e.cpi).map_or(1.0, |v| v.0));
    let rent_of = |k: &str| {
        let r = e.effRentIdx.as_ref().and_then(|m| m.get(k)).or(e.rentIdx.get(k)).map_or(f64::NAN, |v| v.0);
        max(0.05, r / (tables::get(RENT_BASE, k).unwrap() * nat_p))
    };
    (rent_of("office") * rent_of("industrial")).sqrt()
}

/// locationCost (market.ts): what this town costs an employer against the nation, in log points against its opening.
pub fn location_cost(e: &mut Econ) -> f64 {
    let wage = e.wageIdx.map_or(1.0, |v| v.0);
    let wage_ratio = wage / max(1e-6, e.natWageIdx.or(e.wageIdx).map_or(1.0, |v| v.0));
    if e.regionRent0.is_none() { e.regionRent0 = Some(JsNum(business_rent_vs_nation(e))); }
    let rent_ratio = business_rent_vs_nation(e) / max(0.05, e.regionRent0.unwrap().0);
    let jobs = e.jobs.map_or(1.0, |v| v.0);
    let scale = max(0.2, jobs / max(1.0, e.jobs0.or(e.jobs).map_or(1.0, |v| v.0)));
    WAGE_SHARE * log(wage_ratio) + (1.0 - WAGE_SHARE) * log(rent_ratio) - AGGLOM * log(scale)
}

/// `s.news.unshift(item); if (s.news.length > 120) s.news.length = 120;`
pub fn unshift_news(s: &mut GameState, item: NewsItem) {
    s.news.insert(0, item);
    s.news.truncate(120);
}

/// A save from when a trade's sales were counted by wages (month/economy.rs economy_to_engine): what each trade sells a
/// head now and what each firm sold a head when its books opened move to the count by prices, both at once, so no firm's
/// sales and no rent it can pay steps in the month the count changed.
pub fn sales_by_cpi(s: &mut GameState) {
    let Some(a) = s.econ.revAnchor.as_mut().filter(|a| a.byCpi != Some(true)) else { return };
    a.byCpi = Some(true);
    let (cpi, cpi0, w, w0) = (s.econ.cpi.map_or(1.0, |v| v.0), a.cpi.0, s.econ.wageIdx.map_or(1.0, |v| v.0), s.economy.as_ref().map_or(1.0, |x| x.w0.0));
    let k = (w / max(1e-6, w0)) * (cpi0 / max(1e-6, cpi));
    if let Some(p) = a.prod.as_mut() { p.0.iter_mut().for_each(|(_, v)| v.0 *= k); }
    if let Some(b) = s.econ.firmBooks.as_mut() { b.0.iter_mut().for_each(|(_, b)| b.sales.0 *= k); }
    if let Some(d) = s.econ.eco.as_mut().and_then(|d| d.trade.as_mut()) { d.0.iter_mut().for_each(|(_, d)| d.sales.0 *= k); }
    let turn = |t: &mut Tenant| if let Some(f) = t.fin.as_mut() { f.prod0.0 *= k; };
    if let Some(r) = s.econ.streetRolls.as_mut() { r.0.iter_mut().for_each(|(_, r)| r.t.iter_mut().for_each(turn)); }
    if let Some(h) = s.econ.heldTenants.as_mut() { h.0.iter_mut().for_each(|(_, h)| h.iter_mut().for_each(turn)); }
    s.holdings.0.iter_mut().for_each(|(_, h)| h.tenants.iter_mut().for_each(turn));
    s.econ.seekers.iter_mut().flatten().filter_map(|x| x.t.as_mut()).for_each(turn);
    s.listings.iter_mut().filter_map(|l| l.roll.as_mut()).flatten().for_each(turn);
    s.approaches.0.iter_mut().filter_map(|(_, a)| a.roll.as_mut()).flatten().for_each(turn);
}

/// tickIndustryCycle (market.ts): the trades, read off the industries.
pub fn tick_industry_cycle(s: &mut GameState) {
    {
        let e = &mut s.econ;
        let fill = |v: f64| { let mut m = JsMap::new(); for k in SECTORS { m.set(k, JsNum(v)); } m };
        if e.indIdx.is_none() { e.indIdx = Some(fill(1.0)); }
        if e.industryMom.is_none() { e.industryMom = Some(fill(0.0)); }
        if e.industryPhase.is_none() { let mut m = JsMap::new(); for k in SECTORS { m.set(k, EconIndustryPhaseEntry::Steady); } e.industryPhase = Some(m); }
        if e.regionRent0.is_none() { location_cost(e); }
    }
    if s.econ.eco.as_ref().is_some_and(|x| x.trade.is_some()) {
        if s.econ.firmBooks.is_none() { s.econ.firmBooks = Some(JsMap::new()); }
        if s.econ.indTrend.is_none() { s.econ.indTrend = Some(JsMap::new()); }
        for k in SECTORS {
            let e = &mut s.econ;
            let Some(t) = e.eco.as_ref().unwrap().trade.as_ref().unwrap().get(k).cloned() else { continue };
            let ind = e.indIdx.as_mut().unwrap();
            let before = ind.get(k).map_or(t.emp.0, |v| v.0);
            let books = e.firmBooks.as_mut().unwrap();
            if books.get(k).is_none() {
                books.set(k, FirmBook { sales: t.sales, emp: t.emp, cash: JsNum(0.0), debt: JsNum(0.0), salesRef: None, fixed: JsNum(0.0), fail: JsNum(0.0), cover: JsNum(0.0), margin: t.margin });
            }
            let b = books.get_mut(k).unwrap();
            b.sales = t.sales; b.emp = t.emp; b.margin = t.margin;
            ind.set(k, t.emp);
            let g = if before > 0.0 { t.emp.0 / before - 1.0 } else { 0.0 };
            let trend = e.indTrend.as_mut().unwrap();
            let g0 = trend.get(k).map_or(g, |v| v.0);
            trend.set(k, JsNum(g0 + (g - g0) / 60.0));
            let mom = e.industryMom.as_mut().unwrap();
            let m0 = mom.get(k).map_or(f64::NAN, |v| v.0);
            let m = clamp(m0 + (MOM_UNITS * (g - g0) - m0) / 6.0, -0.05, 0.05);
            mom.set(k, JsNum(m));
            let vol = tables::get(INDUSTRY_VOL, k).unwrap();
            let ph = e.industryPhase.as_mut().unwrap();
            let was = ph.get(k).copied();
            let now = if m > 0.008 * vol { EconIndustryPhaseEntry::Boom } else if m < -0.0075 * vol { EconIndustryPhaseEntry::Bust } else { EconIndustryPhaseEntry::Steady };
            ph.set(k, now);
            if was != Some(now) && now != EconIndustryPhaseEntry::Steady && exposure_to_trade(s, k) > 0.10 {
                let up = now == EconIndustryPhaseEntry::Boom;
                let why = why_trade(s, k);
                let label = tables::get(INDUSTRY_LABEL, k).unwrap();
                let text = if up { format!("{label} hiring strongly; good for landlords leasing to that sector.") } else { format!("{label} shedding staff; check your rent roll exposure to it.") };
                let q = s.month;
                unshift_news(s, NewsItem { q, kind: if up { NewsItemKind::Event } else { NewsItemKind::Warn }, text, bbl: None, why: Some(JsNum(why)), lease: None });
            }
        }
    }
    let e = &mut s.econ;
    let jobs0 = e.jobsFilled0.or(e.jobs0).or(e.jobs).map_or(1.0, |v| v.0);
    let comp = e.jobs.map_or(jobs0, |v| v.0) / max(1.0, jobs0);
    let prev = e.cycIdx.map_or(comp, |v| v.0);
    e.cycIdx = Some(JsNum(comp)); e.exportIdx = Some(JsNum(comp)); e.localIdx = Some(JsNum(comp));
    e.cycDrift = Some(JsNum(if prev > 0.0 { comp / prev - 1.0 } else { 0.0 }));
    derive_phase(s);
}

/// derivePhase (market.ts): the cycle dated off the town's filled payrolls (Bry & Boschan).
pub fn derive_phase(s: &mut GameState) {
    let m = s.month.0;
    let e = &mut s.econ;
    if e.history.len() <= 1 { return; }
    let t = e.jobs.or(e.jobs0).map_or(1.0, |v| v.0) / max(1.0, e.jobs0.map_or(1.0, |v| v.0));
    let hist = e.cycHist.get_or_insert_with(Vec::new);
    hist.push(JsNum(t));
    if hist.len() > 7 { hist.remove(0); }
    let prev_t = if hist.len() >= 2 { hist[hist.len() - 2].0 } else { t };
    if e.cycPeak.is_none() || e.cycPeakM.is_none() { e.cycPeak = Some(JsNum(max(e.cycPeak.map_or(t, |v| v.0), t))); e.cycPeakM = Some(JsNum(m)); }
    if e.cycOldPeak.is_none() { e.cycOldPeak = e.cycPeak; }
    let age = e.phaseAge.map_or(0.0, |v| v.0) + 1.0;
    e.phaseAge = Some(JsNum(age));
    let phase = e.phase;
    let mut next = phase;
    let mut rumor: Option<&str> = None;
    let old_peak = |e: &Econ| e.cycOldPeak.unwrap().0;
    if matches!(phase, MarketPhase::Recession | MarketPhase::Depression) {
        if e.cycLow.is_none() || e.cycLowM.is_none() || t < e.cycLow.unwrap().0 {
            e.cycLow = Some(JsNum(min(e.cycLow.map_or(t, |v| v.0), t))); e.cycLowM = Some(JsNum(m));
        }
        let dd = 1.0 - e.cycLow.unwrap().0 / max(1e-9, old_peak(e));
        if phase == MarketPhase::Recession && dd > 0.10 && age >= 18.0 { next = MarketPhase::Depression; }
        let low_m = e.cycLowM.unwrap().0;
        if m - low_m >= CYCLE_WIN_M {
            next = if t >= old_peak(e) { MarketPhase::Expansion } else { MarketPhase::Recovery };
            e.cycPeak = Some(JsNum(t)); e.cycPeakM = Some(JsNum(m)); e.cycLow = None; e.cycLowM = None;
        } else if m > low_m && t > prev_t { rumor = Some("recovery"); }
    } else {
        if t > e.cycPeak.unwrap().0 { e.cycPeak = Some(JsNum(t)); e.cycPeakM = Some(JsNum(m)); }
        let peak = e.cycPeak.unwrap().0;
        let peak_m = e.cycPeakM.unwrap().0;
        let fall = 1.0 - t / max(1e-9, peak);
        if fall >= RECESSION_DEPTH && m - peak_m >= CYCLE_PHASE_MIN_M {
            next = MarketPhase::Recession;
            e.cycOldPeak = Some(JsNum(max(old_peak(e), peak)));
            e.cycLow = Some(JsNum(t)); e.cycLowM = Some(JsNum(m));
        } else if fall >= RECESSION_DEPTH {
            rumor = Some("recession");
        } else if phase == MarketPhase::Recovery {
            if t >= old_peak(e) { next = MarketPhase::Expansion; }
            else if t >= old_peak(e) * (1.0 - RECESSION_DEPTH) { rumor = Some("expansion"); }
        } else if phase == MarketPhase::Expansion {
            if m - peak_m >= CYCLE_WIN_M { next = MarketPhase::Peak; }
            else if m > peak_m && t < prev_t { rumor = Some("peak"); }
        } else if phase == MarketPhase::Peak && m == peak_m {
            next = MarketPhase::Expansion;
        }
        if matches!(next, MarketPhase::Expansion | MarketPhase::Peak) { e.cycOldPeak = Some(JsNum(max(old_peak(e), e.cycPeak.unwrap().0))); }
    }
    if next == phase {
        if let Some(r) = rumor {
            if e.rumoredPhase.val().is_none() {
                e.rumoredPhase = Nullable::Val(EconRumoredPhase::from_js(r).unwrap());
                let lines = tables::get(RUMORS, r).unwrap();
                let text = lines[(m % lines.len() as f64) as usize].to_string();
                unshift_news(s, NewsItem { q: JsNum(m), kind: NewsItemKind::Rumor, text, bbl: None, why: None, lease: None });
            }
        }
    }
    if next != phase {
        let e = &mut s.econ;
        e.phase = next; e.phaseAge = Some(JsNum(0.0)); e.rumoredPhase = Nullable::Null;
        let text = match next {
            MarketPhase::Expansion => "Market expansion: rents rising, capital flowing in.",
            MarketPhase::Peak => "Market peak: pricing at cycle highs.",
            MarketPhase::Recession => "Market downturn: tenants retrenching, lenders pulling back.",
            MarketPhase::Recovery => "Market recovery: declines have stopped.",
            MarketPhase::Depression => "Depression: the city has lost over 10% of jobs and losses continue.",
        }.to_string();
        let why = why_town(s);
        unshift_news(s, NewsItem { q: JsNum(m), kind: NewsItemKind::Event, text, bbl: None, why: why.map(JsNum), lease: None });
    }
}

/// tickSwans (swans.ts). Swans are off (owner, 2026-10-13: `SWANS_OFF`): the
/// city's level reads neutral. The live branch is not ported while it cannot run.
pub fn tick_swans(s: &mut GameState) {
    assert!(tables::SWANS_OFF, "tickSwans: swans are on in the TypeScript and not yet ported to Rust");
    s.econ.swanJobDrift = Some(JsNum(0.0));
}
