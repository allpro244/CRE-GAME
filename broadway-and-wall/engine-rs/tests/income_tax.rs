//! A firm's income tax leaves its account in the four instalments the law sets, on the year it has had (month/firmend.rs),
//! a year cut short is settled when the firm ends, is taken over or is sold (month/corporate.rs), and a loan payment its
//! partners' money met is not marked missed (month/stress.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{corporate, firmbills, firmend::{self, Month, StreetMemo}, investors, maturities::Town, stress, tables as T, with_held};
use engine_rs::state::{JsMap, JsNum, types::{CapitalSource, GameState, ParcelRecord, RivalTaxYr}};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

/// A private operator with buildings on the game saved in January 2001: money whose income is taxed in full.
fn taxed_firm(s: &GameState) -> usize {
    s.rivals.iter().position(|r| r.failedM.is_none() && r.bbls.len() >= 3 && r.mind.as_ref().is_some_and(|m| m.capital == CapitalSource::PrivateOperator)).unwrap()
}
fn paid(s: &GameState, i: usize) -> f64 { s.rivals[i].taxPaid.map_or(0.0, |v| v.0) }

/// The firm's office in months `from..=to` at each month's `noi` (a year's worth): the taxable income of each month at
/// its yearly rate and the tax paid in it. Every dollar off the account is the office's or the tax's.
fn run(s: &mut GameState, i: usize, from: u32, to: u32, noi: impl Fn(u32) -> f64) -> Vec<(u32, f64, f64)> {
    let aum = s.rivals[i].aum.unwrap().0;
    let mut memo = StreetMemo::new();
    let mut out = Vec::new();
    for m in from..=to {
        s.month = JsNum(m as f64);
        let mo = Month { aum, noi: noi(m), interest: 0.0, on_deposit: 0.0, by_row: Vec::new(), by: Vec::new() };
        let ga = (firmbills::firm_overhead_annual(s.econ.costIdx.0, aum) / 12.0).round()
            + firmbills::dev_team_cost_monthly(s, s.rivals[i].devTeam.as_ref().map_or(0.0, |d| d.P.0));
        let taxable = firmbills::rival_taxable(&s.rivals[i], aum, mo.noi, 0.0, 0.0, ga);
        let (cash0, paid0) = (s.rivals[i].cash.0, paid(s, i));
        assert!(firmend::office_and_tax(s, i, &mo, &mut memo));
        let tax = paid(s, i) - paid0;
        assert_eq!(cash0 - s.rivals[i].cash.0, ga + tax, "month {m}: cash moved with no entry");
        out.push((m, taxable, tax));
    }
    out
}
fn bills(ms: &[(u32, f64, f64)]) -> Vec<(u32, f64)> { ms.iter().filter(|x| x.2 != 0.0).map(|x| (x.0, x.2)).collect() }

#[cfg_attr(test, test)]
fn a_steady_year_pays_a_quarter_at_each_date() {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m012.state.json.gz"))), "");
    with_held(|s| {
        let i = taxed_firm(s);
        // the save has no count of its year: its first instalments are the test of an older save as well
        let ms = run(s, i, 13, 36, |_| 4.0e6);
        let quarter = ms[0].1 * T::INCOME_TAX_RATE / 4.0;
        assert!(quarter > 50_000.0, "a firm with no tax to pay tests nothing");
        let got = bills(&ms);
        // April, June, September and the January after, twice over
        assert_eq!(got.iter().map(|x| x.0).collect::<Vec<_>>(), [15, 17, 20, 24, 27, 29, 32, 36], "the months tax was paid in");
        for (m, tax) in got { assert!((tax - quarter).abs() <= 1.0, "month {m} paid {tax}, a quarter of the year's tax is {quarter}"); }
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn january_settles_the_year_the_firm_had() {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m012.state.json.gz"))), "");
    with_held(|s| {
        let i = taxed_firm(s);
        run(s, i, 13, 23, |_| 4.0e6);
        let start = s.clone();
        for bad in [0.0, -9.0e6] {
            *s = start.clone();
            // six good months, then a bad half year; January 2003 closes 2002 (months 24 to 35)
            let ms = run(s, i, 24, 36, |m| if m < 30 { 4.0e6 } else { bad });
            let earned: f64 = ms.iter().filter(|x| x.0 < 36).map(|x| x.1 / 12.0).sum();
            assert!(earned < ms[0].1 / 2.0, "the bad half has to eat into the good one");
            let tax: f64 = ms.iter().filter(|x| x.0 > 24).map(|x| x.2).sum();
            assert_eq!(tax, (earned.max(0.0) * T::INCOME_TAX_RATE).round(), "2002 earned {earned} and paid {tax}: {:?}", bills(&ms));
            assert!(ms[12].2 < 0.0, "January gives back what the instalments overpaid: {:?}", bills(&ms));
        }
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn a_firm_that_closes_settles_its_short_year() {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m012.state.json.gz"))), "");
    with_held(|s| {
        let i = taxed_firm(s);
        s.rivals[i].cash = JsNum(5.0e6);
        run(s, i, 13, 23, |_| 4.0e6);
        let before = paid(s, i);
        let ms = run(s, i, 24, 28, |_| 4.0e6);
        let january = ms[0].2;
        let mut r = s.rivals[i].clone();
        let (cash, out) = (r.cash.0, r.distributed.map_or(0.0, |v| v.0));
        firmend::return_capital(s, &mut r, &mut StreetMemo::new());
        let last = r.taxPaid.unwrap().0 - paid(s, i);
        let earned: f64 = ms.iter().map(|x| x.1 / 12.0).sum();
        assert_eq!(r.taxPaid.unwrap().0 - before - january, (earned * T::INCOME_TAX_RATE).round(), "the tax on the five months it was open in 2002");
        assert!(last > 0.0 && r.cash.0 == 0.0);
        assert_eq!(r.distributed.unwrap().0 - out, cash - last, "its partners get the rest");
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn a_tax_year_ends_with_the_firm() {
    let parcels: JsMap<ParcelRecord> = serde_json::from_str(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).unwrap();
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    with_held(|s| {
        // every firm has earned $1.2M this year and paid $100,000 on it: $200,000 is still owed
        for r in s.rivals.iter_mut() { r.taxYr = Some(RivalTaxYr { income: JsNum(1.2e6), paid: JsNum(1.0e5) }); }
        let start = s.clone();
        // a family firm that closes and keeps its buildings: the tax first, the rest of its cash to the family
        let retired = (0..s.rivals.len()).find(|&i| {
            let id = s.rivals[i].id.clone();
            s.listings.retain(|l| l.sellerId.as_deref() != Some(id.as_str()));
            s.rivals[i].cash = JsNum(s.rivals[i].debt.0 + 5.0e6);
            corporate::retire_in_kind(s, i)
        });
        let i = retired.expect("a firm that can keep its buildings");
        let out = |s: &GameState| s.rivals[i].distributed.map_or(0.0, |v| v.0);
        assert_eq!((paid(s, i) - paid(&start, i), out(s) - out(&start)), (200_000.0, 4_800_000.0), "the tax it still owed, and what the family got");
        // September's mergers: the survivor pays what the other's year still owed, and its own year goes on as it was
        *s = start.clone();
        s.month = JsNum(68.0);
        corporate::tick_corporate(s, &parcels);
        let gone = s.rivals.iter().find(|r| r.takenOverBy.is_some() && r.failedM == Some(JsNum(68.0))).expect("a merger to test");
        let into = s.rivals.iter().find(|r| Some(&r.id) == gone.takenOverBy.as_ref()).unwrap();
        let was = |id: &str| start.rivals.iter().find(|r| r.id == id).unwrap();
        let (before, lost) = (was(&into.id), was(&gone.id));
        assert!(gone.taxYr.is_none());
        let tax = gone.taxPaid.map_or(0.0, |v| v.0) - lost.taxPaid.map_or(0.0, |v| v.0);
        assert_eq!((tax, into.cash.0), (200_000.0, before.cash.0 + lost.cash.0 - 200_000.0), "{} takes over {}: the tax settled, and its cash", into.name, gone.name);
        let y = into.taxYr.as_ref().unwrap();
        assert_eq!((y.income.0, y.paid.0, into.taxPaid.map(|v| v.0)), (1.2e6, 1.0e5, before.taxPaid.map(|v| v.0)), "{}'s own year", into.name);
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn the_sellers_of_a_firm_settle_their_own_year() {
    let parcels: JsMap<ParcelRecord> = serde_json::from_str(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).unwrap();
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m239.state.json.gz"))), "");
    with_held(|s| {
        // a September with credit open, the institutions' money there, and every firm old enough and grown enough to sell
        s.month = JsNum(68.0);
        s.econ.creditIdx = JsNum(1.2);
        investors::investor_pool(s).cap.set("pension", JsNum(1.0e12));
        for r in s.rivals.iter_mut() {
            r.taxYr = Some(RivalTaxYr { income: JsNum(1.2e6), paid: JsNum(1.0e5) });
            r.stressMs = None;
            r.bornM = JsNum(-200.0);
            r.eqHist = Some((0..12).map(|k| (JsNum(k as f64), JsNum(1.0e6 * (1.0 + k as f64)))).collect());
        }
        let start = s.clone();
        corporate::tick_corporate(s, &parcels);
        let merged = |id: &str| s.rivals.iter().any(|r| r.takenOverBy.as_deref() == Some(id));
        let sold: Vec<usize> = (0..start.rivals.len()).filter(|&i| s.rivals[i].soldToM == Some(JsNum(68.0)) && !merged(&s.rivals[i].id)).collect();
        assert!(!sold.is_empty(), "no firm sold itself to an institution: nothing tested");
        for i in sold {
            let (r, y) = (&s.rivals[i], s.rivals[i].taxYr.as_ref().unwrap());
            assert_eq!((paid(s, i) - paid(&start, i), start.rivals[i].cash.0 - r.cash.0), (200_000.0, 200_000.0), "{}: the tax its sellers still owed", r.name);
            assert_eq!((y.income.0, y.paid.0), (0.0, 0.0), "{}: the institution's year starts empty", r.name);
        }
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn a_payment_the_partners_met_is_not_missed() {
    let parcels: JsMap<ParcelRecord> = serde_json::from_str(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).unwrap();
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        let loans = |s: &GameState, id: &str, late: bool| firmbills::rows_of(s, id).iter().filter(|x| !late || x.arrearsMs.is_some_and(|v| v.0 > 0.0)).count();
        let i = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).max_by_key(|&i| loans(s, &s.rivals[i].id, false)).unwrap();
        let id = s.rivals[i].id.clone();
        for (_, x) in s.cityLoans.as_mut().unwrap().0.iter_mut() { if x.obligorId == id { x.arrearsMs = None; } }
        let (aum, noi) = (s.rivals[i].aum.unwrap().0, s.rivals[i].markNoi.unwrap().0);
        let mo = Month { aum, noi, interest: 0.0, on_deposit: 0.0, by_row: firmbills::monthly_service(s, &s.rivals[i]).2, by: Vec::new() };
        // overdrawn past anything its line would lend, with commitments its partners have not paid in
        s.rivals[i].cash = JsNum(-aum);
        s.rivals[i].stressMs = None;
        s.rivals[i].distRecent = None;
        let start = s.clone();
        let town = Town::new(&start, &parcels);
        for (uncalled, saved) in [(0.0, false), (4.0 * aum, true)] {
            *s = start.clone();
            s.rivals[i].uncalled = Some(JsNum(uncalled));
            stress::rival_stress_month(s, &town, i, &mo, 0.0, &mut StreetMemo::new());
            let (n, late, cash) = (loans(s, &id, false), loans(s, &id, true), s.rivals[i].cash.0);
            assert!(n >= 3, "{n} loans: too few to test anything");
            assert_eq!(cash >= 0.0, saved, "cash after the call: {cash}");
            if saved { assert_eq!(late, 0, "{late} of {n} loans marked missed with cash at {cash} after the partners paid in"); }
            else { assert_eq!(late, n, "with nobody to call, the shortfall falls on the loans"); }
            assert_eq!(s.rivals[i].stressMs.map_or(0.0, |v| v.0) > 0.0, !saved, "the arrears clock");
        }
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_steady_year_pays_a_quarter_at_each_date();
    january_settles_the_year_the_firm_had();
    a_firm_that_closes_settles_its_short_year();
    a_tax_year_ends_with_the_firm();
    the_sellers_of_a_firm_settle_their_own_year();
    a_payment_the_partners_met_is_not_missed();
}
