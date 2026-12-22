//! A firm's income tax leaves its account in the four instalments the law sets, on the year it has had (month/firmend.rs),
//! and a loan payment its partners' money met is not marked missed (month/stress.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{firmbills, firmend::{self, Month, StreetMemo}, maturities::Town, stress, tables as T, with_held};
use engine_rs::state::{JsMap, JsNum, types::{CapitalSource, GameState, ParcelRecord}};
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
    a_payment_the_partners_met_is_not_missed();
}
