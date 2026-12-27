//! The cause ledger's upstream (economy.ts, households.ts, why.ts): what the
//! industries, the town, the households and a trade did this month, made on
//! demand and at most once a month each. They read; they decide nothing.
use crate::fmath::pow;
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{max, round};
use crate::state::types::{GameState, WhyEventA};
use crate::state::{JsMap, JsNum};
use super::tables::{self, CAT_WORD, INDUSTRY_IDS, INDUSTRY_LABELS, NAT_TREND, NAT_TREND_HALF_Y, NAT_TREND_MEAN, SPEND_BRIDGE, TRADE_TO_INDUSTRY};
use super::why::{pct, why_nation, why_once, Ev};

/// economy.ts `sgn`: `${x >= 0 ? "+" : ""}${(100 * x).toFixed(0)}%`
fn sgn(x: f64) -> String { format!("{}{}%", if x >= 0.0 { "+" } else { "" }, to_fixed(100.0 * x, 0)) }
/// economy.ts `vsYear`
fn vs_year(now: f64, yr: f64) -> f64 { if yr > 0.0 { now / yr - 1.0 } else { 0.0 } }
/// `arr?.[i] ?? d` on an optional array of numbers.
fn at(a: &Option<Vec<JsNum>>, i: usize, d: f64) -> f64 { a.as_ref().and_then(|v| v.get(i)).map_or(d, |x| x.0) }
fn mk(pairs: &[(&str, f64)]) -> JsMap<JsNum> { let mut m = JsMap::new(); for (k, v) in pairs { m.set(k, JsNum(*v)); } m }
fn month_str(s: &GameState) -> String { number_to_string(s.month.0) }

/// whyExports (economy.ts): what the nation bought of an industry this month against its past year.
pub fn why_exports(s: &mut GameState, i: usize) -> Option<f64> {
    {
        let e = s.economy.as_ref()?;
        e.last.val()?; e.ema.as_ref()?;
    }
    let id = INDUSTRY_IDS[i];
    let key = format!("exports:{id}:{}", month_str(s));
    Some(why_once(s, &key, |s| {
        let e = s.economy.as_ref().unwrap();
        let (l, m) = (e.last.val().unwrap(), e.ema.as_ref().unwrap());
        let dx = vs_year(l.buy[i][4].0, m.X[i].0);
        let d_share = at(&e.lnShare, i, 0.0) - m.share[i].0;
        let kept = pow(0.5, max(0.0, s.month.0 - e.openM.0) / 12.0 / NAT_TREND_HALF_Y);
        let tr = at(&e.natTr, i, 0.0) - (NAT_TREND[i] - NAT_TREND_MEAN) * (1.0 - kept);
        let label = INDUSTRY_LABELS[i];
        let mut ev = Ev::new("industry.exports", format!(
            "{label} · sales outside the city {} against its past year · the city's share {} · the nation's jobs in it {}%/yr ({}% of its 1990-2019 lead over the nation left, half-life {} yrs)",
            sgn(dx), sgn(d_share), to_fixed(100.0 * tr, 1), to_fixed(100.0 * kept, 0), to_fixed(NAT_TREND_HALF_Y, 0)));
        ev.a = Some(WhyEventA::Trade); ev.aid = Some(id.into()); ev.name = Some(label.into());
        ev.n = Some(mk(&[("exports", dx), ("share", d_share), ("natTrend", tr), ("leadKept", kept)]));
        ev
    }, |s| vec![Some(why_nation(s))]))
}

/// whyTown (economy.ts): the town's month — its firms' heads, its households' spending, the jobless rate.
pub fn why_town(s: &mut GameState) -> Option<f64> {
    {
        let e = s.economy.as_ref()?;
        e.last.val()?; e.ema.as_ref()?;
    }
    let key = format!("town:{}", month_str(s));
    Some(why_once(s, &key, |s| {
        let e = s.economy.as_ref().unwrap();
        let (l, m) = (e.last.val().unwrap(), e.ema.as_ref().unwrap());
        let heads = l.heads.iter().fold(0.0, |a, v| a + v.0);
        let (dj, dc) = (vs_year(heads, m.heads.0), vs_year(l.C.0, m.C.0));
        let unemp = s.econ.unemployment.map_or(0.0, |v| v.0);
        let mut ev = Ev::new("town.month", format!("City · {} jobs, {} against its past year · household spending {} · {}% unemployed",
            to_locale_string(round(heads)), sgn(dj), sgn(dc), to_fixed(100.0 * unemp, 1)));
        ev.a = Some(WhyEventA::City);
        ev.n = Some(mk(&[("jobs", heads), ("jobsYear", dj), ("spend", dc), ("unemp", unemp)]));
        ev
    }, |s| {
        let e = s.economy.as_ref().unwrap();
        let (l, m) = (e.last.val().unwrap(), e.ema.as_ref().unwrap());
        let mut moves: Vec<(usize, f64)> = (0..INDUSTRY_IDS.len()).map(|i| (i, l.buy[i][4].0 - m.X[i].0)).filter(|x| m.X[x.0].0 > 0.0).collect();
        // `.sort((a, b) => Math.abs(b.d) - Math.abs(a.d))`: stable, largest move first
        moves.sort_by(|a, b| { let d = b.1.abs() - a.1.abs(); if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
        let mut c: Vec<Option<f64>> = moves.iter().take(3).map(|x| x.0).collect::<Vec<_>>().into_iter().map(|i| why_exports(s, i)).collect();
        c.push(Some(why_nation(s)));
        c
    }))
}

/// whyHouseholdSpend (households.ts): what the town's households spent in a category against their year.
pub fn why_household_spend(s: &mut GameState, c: &str) -> Option<f64> {
    {
        let r = s.households.as_ref()?;
        r.yr.as_ref()?; r.flow.spendCat.as_ref()?;
    }
    let key = format!("hhspend:{c}:{}", month_str(s));
    let word = tables::get(CAT_WORD, c).unwrap_or("undefined");
    Some(why_once(s, &key, |s| {
        let r = s.households.as_ref().unwrap();
        let y = r.yr.as_ref().unwrap();
        let now = r.flow.spendCat.as_ref().unwrap().get(c).map_or(f64::NAN, |v| v.0);
        let ycat = y.cat.get(c).map_or(f64::NAN, |v| v.0);
        let chg = if ycat != 0.0 && !ycat.is_nan() { now / ycat - 1.0 } else { 0.0 };
        let income = r.flow.income.0 / max(1.0, y.income.0) - 1.0;
        let unemp = s.econ.unemployment.map_or(0.0, |v| v.0);
        let mut ev = Ev::new("households.month", format!("Households · {word} {}{}% on the year · income {}% · {} laid off in the year",
            if chg >= 0.0 { "+" } else { "" }, to_fixed(100.0 * chg, 1), to_fixed(100.0 * income, 1), to_locale_string(round(12.0 * y.layoffs.0))));
        ev.a = Some(WhyEventA::Household); ev.aid = Some(c.into()); ev.name = Some(word.into());
        ev.n = Some(mk(&[("spend", now), ("spendYear", chg), ("income", income), ("layoffsYear", 12.0 * y.layoffs.0), ("unemp", unemp)]));
        ev
    }, |s| {
        let mut out: Vec<Option<f64>> = s.households.as_ref().unwrap().layoffWhy.as_ref().map_or(Vec::new(), |w| w.0.iter().take(2).map(|(_, v)| Some(v.0)).collect());
        out.push(why_town(s));
        out
    }))
}

/// whyIndustry (economy.ts): an industry's month, caused by the channel that moved most.
pub fn why_industry(s: &mut GameState, i: usize) -> Option<f64> {
    let (d_x, d_local, d_h, d_f) = {
        let e = s.economy.as_ref()?;
        let (l, m) = (e.last.val()?, e.ema.as_ref()?);
        e.emp.as_ref()?;
        let b = &l.buy[i];
        (b[4].0 - m.X[i].0, (b[0].0 - m.hh[i].0) + (b[1].0 - m.firms[i].0), b[0].0 - m.hh[i].0, b[1].0 - m.firms[i].0)
    };
    let id = INDUSTRY_IDS[i];
    let key = format!("industry:{id}:{}", month_str(s));
    Some(why_once(s, &key, |s| {
        let e = s.economy.as_ref().unwrap();
        let (l, m) = (e.last.val().unwrap(), e.ema.as_ref().unwrap());
        let emp = e.emp.as_ref().unwrap()[i].0;
        let de = vs_year(emp, m.emp[i].0);
        let b = &l.buy[i];
        let served = at(&l.served, i, 1.0);
        let (ex, hh, fi) = (vs_year(b[4].0, m.X[i].0), vs_year(b[0].0, m.hh[i].0), vs_year(b[1].0, m.firms[i].0));
        let share = at(&e.lnShare, i, 0.0) - m.share[i].0;
        let label = INDUSTRY_LABELS[i];
        let short = if served < 0.995 {
            // (one of the two, or a long-named trade's line runs past one line: both are in the numbers below)
            let short = round(l.impliedHeads[i].0 - at(&l.regEarners, i, 0.0));
            if short > 0.0 { format!(" · {} staff short", to_locale_string(short)) } else { format!(" · {}% of orders filled", number_to_string(round(100.0 * served))) }
        } else { String::new() };
        let mut ev = Ev::new("industry.month", format!("{label} · {} jobs, {} on the year · households {} · firms {} · exports {}{short}",
            to_locale_string(round(emp)), sgn(de), sgn(hh), sgn(fi), sgn(ex)));
        ev.a = Some(WhyEventA::Trade); ev.aid = Some(id.into()); ev.name = Some(label.into());
        ev.n = Some(mk(&[("emp", emp), ("empYear", de), ("served", served), ("exports", ex), ("households", hh), ("firms", fi), ("share", share), ("staff", at(&l.regEarners, i, 0.0)), ("staffNeeded", l.impliedHeads[i].0)]));
        ev
    }, |s| {
        if d_x.abs() > d_local.abs() { let a = why_nation(s); return vec![Some(a), why_town(s)]; }
        let top = match s.households.as_ref().and_then(|h| h.flow.spendCat.as_ref()) {
            Some(cat) if d_h.abs() >= d_f.abs() => {
                let (mut top, mut best) = (None, 0.0);
                for (c, bridge) in SPEND_BRIDGE {
                    let v = cat.get(c).map_or(0.0, |x| x.0) * tables::get(bridge, id).unwrap_or(0.0);
                    if v > best { best = v; top = Some(*c); }
                }
                top
            }
            _ => None,
        };
        if let Some(c) = top {
            let a = why_household_spend(s, c);
            let b = why_town(s);
            return vec![a, b, Some(why_nation(s))];
        }
        let a = why_town(s);
        vec![a, Some(why_nation(s))]
    }))
}

/// whyTrade (why.ts): a trade's month, caused by its largest industry and the nation.
pub fn why_trade(s: &mut GameState, sector: &str) -> f64 {
    let key = format!("trade:{sector}:{}", month_str(s));
    why_once(s, &key, |s| {
        let mom = s.econ.industryMom.as_ref().and_then(|m| m.get(sector)).map_or(0.0, |v| v.0);
        let mut ev = Ev::new("trade.month", format!("{sector} trade · orders {} a month", pct(mom)));
        ev.a = Some(WhyEventA::Trade); ev.aid = Some(sector.into()); ev.name = Some(sector.into());
        ev.n = Some(mk(&[("mom", mom)]));
        ev
    }, |s| {
        let (mut top, mut w) = (None, 0.0);
        for fl in ["office", "retail", "industrial"] {
            let by = tables::get(TRADE_TO_INDUSTRY, fl).and_then(|t| tables::get(t, sector)).unwrap_or(&[]);
            for (k, x) in by { if *x > w { w = *x; top = Some(*k); } }
        }
        let a = top.and_then(|k| INDUSTRY_IDS.iter().position(|x| *x == k)).and_then(|i| why_industry(s, i));
        vec![a, Some(why_nation(s))]
    })
}

/// Not a step: every economy entry of the ledger asked for, in the order test/rs-step.mjs asks (whyEcon).
pub fn why_all(s: &mut GameState) {
    for k in tables::SECTORS { why_trade(s, k); }
    why_town(s);
    for i in 0..INDUSTRY_IDS.len() { why_industry(s, i); why_exports(s, i); }
    for (c, _) in SPEND_BRIDGE { why_household_spend(s, c); }
}
