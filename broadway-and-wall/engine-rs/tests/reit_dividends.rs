//! A listed REIT goes on paying its dividend while it builds, out of the cash its jobs and contracts do not need
//! (month/payout.rs), and a firm's income tax goes by whose money it is (month/firmbills.rs income_tax).
#![cfg(feature = "typed-state")]

use engine_rs::month::{claimjob, firmbills, firmend::{self, Month, StreetMemo}, maturities::Town, payout, tables as T, with_held};
use engine_rs::state::{JsMap, JsNum, types::{CapitalSource, GameState, ParcelRecord}};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}
fn hold() -> JsMap<ParcelRecord> {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    serde_json::from_str(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).unwrap()
}
fn firm_of(s: &GameState, c: CapitalSource) -> usize {
    s.rivals.iter().position(|r| r.failedM.is_none() && !r.bbls.is_empty() && r.mind.as_ref().is_some_and(|m| m.capital == c)).unwrap()
}
fn out_of(s: &GameState, i: usize) -> f64 { s.rivals[i].distributed.map_or(0.0, |v| v.0) }

#[cfg_attr(test, test)]
fn a_reit_pays_its_dividend_while_it_builds() {
    let parcels = hold();
    with_held(|s| {
        let i = firm_of(s, CapitalSource::ReitListed);
        let id = s.rivals[i].id.clone();
        let aum = s.rivals[i].aum.unwrap().0;
        let cash = s.rivals[i].cash.0;
        s.rivals[i].stressMs = None;
        let job = s.cityJobs.as_ref().unwrap().iter().position(|j| j.firmId.as_deref() == Some(id.as_str()) && j.orphaned != Some(true)).expect("a REIT with a job on site");
        // March: the job still needs all but $50,000 of the account. June, September, December 2010: it is paid for.
        let mut year = Vec::new();
        for (m, spare) in [(122.0, Some(50_000.0)), (125.0, None), (128.0, None), (131.0, None)] {
            s.month = JsNum(m);
            s.rivals[i].cash = JsNum(cash);
            s.cityJobs.as_mut().unwrap()[job].equityLeft = Some(JsNum(spare.map_or(0.0, |x| cash - x)));
            let town = Town::new(&s.clone(), &parcels);
            let free = claimjob::free_cash(s, &town, &s.rivals[i]);
            let taxable = town.read(s, |lp, recs, _| firmbills::bills_of(s, lp, recs, &s.rivals[i])).taxable;
            let (before, debt) = (out_of(s, i), s.rivals[i].debt.0);
            payout::rival_payout_month(s, &town, i, aum);
            let paid = out_of(s, i) - before;
            assert_eq!(s.rivals[i].cash.0, cash - paid - (debt - s.rivals[i].debt.0), "month {m}: cash moved with no entry");
            assert!(paid <= free.max(0.0), "month {m}: paid {paid} out of {free} free of its commitments");
            year.push((m, taxable, paid));
        }
        let owed: f64 = 0.90 * year[3].1;
        assert!(owed > 1.0e6, "a REIT with no income to pay out tests nothing");
        assert_eq!(year[0].2, 50_000.0, "March pays what the job leaves: {year:?}");
        assert!((year[1].2 + 50_000.0 - 0.45 * year[1].1).abs() <= 1.0, "June makes March's short quarter up: {year:?}");
        let paid: f64 = year.iter().map(|x| x.2).sum();
        assert!((paid - owed).abs() <= 2.0, "2010 paid {paid} of the {owed} the law asks for");
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn income_tax_goes_by_whose_money_it_is() {
    let parcels = hold();
    with_held(|s| {
        let start = s.clone();
        let town = Town::new(&start, &parcels);
        // the same January for one firm under each kind of money: 2010's dividends, if it is a REIT, were $500,000
        let i = firm_of(s, CapitalSource::ReitListed);
        let mut tax = |c: CapitalSource| {
            *s = start.clone();
            s.month = JsNum(131.0);
            let mut r = s.rivals[i].clone();
            r.mind.as_mut().unwrap().capital = c;
            engine_rs::month::workout::note_flow(s, &mut r, -500_000.0, false);
            s.rivals[i] = r;
            s.month = JsNum(132.0);
            let aum = s.rivals[i].aum.unwrap().0;
            let mo = Month { aum, noi: 4.0e6, interest: 0.0, on_deposit: 0.0, by_row: Vec::new(), by: Vec::new() };
            let ga = (firmbills::firm_overhead_annual(s.econ.costIdx.0, aum) / 12.0).round()
                + firmbills::dev_team_cost_monthly(s, s.rivals[i].devTeam.as_ref().map_or(0.0, |d| d.P.0));
            let taxable = firmbills::rival_taxable(&s.rivals[i], aum, mo.noi, 0.0, 0.0, ga);
            let bills = town.read(s, |lp, recs, _| firmbills::bills_of(s, lp, recs, &s.rivals[i]));
            let was = s.rivals[i].taxPaid.map_or(0.0, |v| v.0);
            firmend::office_and_tax(s, i, &mo, &mut StreetMemo::new());
            (taxable, s.rivals[i].taxPaid.map_or(0.0, |v| v.0) - was, bills.taxable, bills.uses12)
        };
        let (taxable, full, next, uses) = tax(CapitalSource::PrivateOperator);
        assert!(taxable > 1.0e6 && next > 1.0e6, "a firm with no income to tax tests nothing");
        assert_eq!(full, (taxable * T::INCOME_TAX_RATE).round(), "a private operator's tax");
        // what January takes, and the part of next year's income the reserve taxes
        for (c, due, held) in [(CapitalSource::PensionSma, 0.0, 0.0), (CapitalSource::CoreOpenEnd, 0.0, 0.0),
            (CapitalSource::ReitListed, taxable - 500_000.0, 0.10 * next), (CapitalSource::ReitNontraded, taxable - 500_000.0, 0.10 * next)] {
            let (_, paid, _, held12) = tax(c);
            assert_eq!(paid, (due * T::INCOME_TAX_RATE).round(), "{}: January's tax", c.as_str());
            let less = uses - held12;
            assert!((less - (next - held) * T::INCOME_TAX_RATE).abs() <= 1.0, "{}: the reserve holds {less} less than a private operator's", c.as_str());
        }
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_reit_pays_its_dividend_while_it_builds();
    income_tax_goes_by_whose_money_it_is();
}
