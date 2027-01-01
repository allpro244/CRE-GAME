//! The Lenders page's record of lending and the news of it (month/creditnews.rs), the best loan now against a year ago
//! (month/bestloan.rs), and a lender's limit for one borrower as the page reads it (actions/creditreads.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{bestloan, creditnews, lenders, lots, networth, quote as qt, refi, rivaldebt, streetmonth::DeskViews, with_held};
use engine_rs::state::{JsMap, JsNum, types::{CreditBand, GameState, ParcelRecord, SponsorEvent, SponsorEventKind}};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}
/// The town ten years on: a save from before the record.
fn town() -> JsMap<ParcelRecord> {
    let text = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    engine_rs::parcels_load(&text);
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    serde_json::from_str(&text).unwrap()
}
/// The standards set where a test wants them, by what they are read off: the credit window against its usual level
/// (0.45 of them) and the year's rise in unemployment (0.30), with the lenders' books (0.25) neither tight nor loose.
fn set_standards(s: &mut GameState, want: f64) {
    s.bankApp = Some(JsNum(0.75));
    let n = s.econ.nat.as_mut().unwrap();
    let u = n.uHist.as_mut().unwrap();
    let k = u.len() - 1;
    u[0] = u[k];
    s.econ.creditIdxMean = Some(s.econ.creditIdx);
    let base = lenders::underwriting_standards(s);
    let miss = want - base;
    let window = (miss / 0.45).clamp(-1.0, 1.0);
    s.econ.creditIdxMean = Some(JsNum(s.econ.creditIdx.0 - 0.22 * window));
    let left = want - lenders::underwriting_standards(s);
    if left.abs() > 1e-9 {
        let u = s.econ.nat.as_mut().unwrap().uHist.as_mut().unwrap();
        u[0] = JsNum(u[k].0 + if left < 0.0 { left / 0.30 * 0.01 } else { left / 0.30 * 0.02 });
    }
    assert!((lenders::underwriting_standards(s) - want).abs() < 1e-6, "standards {} and not {want}", lenders::underwriting_standards(s));
}
/// The month's news of lending as a whole.
fn told(s: &mut GameState, want: f64) -> Option<String> {
    s.month = JsNum(s.month.0 + 1.0);
    set_standards(s, want);
    let was = s.news.len();
    creditnews::month(s);
    let fresh = &s.news[..s.news.len() - was];
    let mut of: Vec<String> = fresh.iter().filter(|x| x.why.is_some()).map(|x| x.text.clone()).collect();
    assert!(of.len() <= 1, "told twice in a month: {of:?}");
    assert!(fresh.iter().all(|x| x.q.0 == s.month.0 && !x.text.contains('\u{2014}') && !x.text.contains('\u{2013}')));
    of.pop()
}

#[cfg_attr(test, test)]
fn a_crossing_is_told_the_month_it_happens_and_once() {
    town();
    with_held(|s| {
        assert!(s.creditLog.is_none(), "the fixture is a save from before the record");
        assert_eq!(told(s, 0.1), None, "a record that has just begun tells of nothing");
        assert_eq!(told(s, -0.1), None);
        let tight = told(s, -0.2).expect("tight, and no story");
        assert!(tight.starts_with("Lending is getting tight"), "{tight}");
        for x in [-0.14, -0.16, -0.05, -0.3, -0.2] { assert_eq!(told(s, x), None, "told again at {x}"); }
        let very = told(s, -0.6).expect("very tight, and no story");
        assert!(very.starts_with("Loans are now very hard to get"), "{very}");
        assert!(very.contains("Unemployment") || s.lenders.as_ref().unwrap().iter().any(|l| very.contains(&l.name)), "names no cause: {very}");
        for x in [-0.45, -0.55, -0.4] { assert_eq!(told(s, x), None, "told again at {x}"); }
        let eased = told(s, -0.3).expect("less tight, and no story");
        assert!(eased.starts_with("Loans are getting easier to get"), "{eased}");
        assert_eq!(told(s, -0.02), None, "normal before the middle of the ordinary band");
        let normal = told(s, 0.05).expect("normal again, and no story");
        assert!(normal.starts_with("Lending is back to normal"), "{normal}");
        assert_eq!(told(s, 0.4), None);
        // three months the page calls normal end a tight spell too, so the next one is told
        assert!(told(s, -0.2).is_some());
        assert_eq!((told(s, -0.1), told(s, -0.1)), (None, None));
        assert!(told(s, -0.1).expect("normal for three months, and no story").starts_with("Lending is back to normal"));
        assert!(told(s, -0.2).expect("tight again, and no story").starts_with("Lending is getting tight"));
        assert!(told(s, 0.4).is_some());
        // straight from normal to very tight is one story
        let shock = told(s, -0.7).expect("very tight at once, and no story");
        assert!(shock.starts_with("Loans are now very hard to get"), "{shock}");
        assert_eq!(s.creditLog.as_ref().unwrap().band, CreditBand::VeryTight);
        assert_eq!(s.creditLog.as_ref().unwrap().st.len(), 23, "one entry a month");
        Ok(())
    }).unwrap();
}

#[cfg_attr(test, test)]
fn only_a_measured_cause_is_named() {
    town();
    with_held(|s| {
        told(s, 0.1);
        // every lender keen and the window at its usual level: only unemployment can have done it
        for l in s.lenders.as_mut().unwrap() { l.appetite = JsNum(1.0); }
        s.month = JsNum(s.month.0 + 1.0);
        s.bankApp = Some(JsNum(0.75));
        s.econ.creditIdxMean = Some(s.econ.creditIdx);
        { let u = s.econ.nat.as_mut().unwrap().uHist.as_mut().unwrap(); let k = u.len() - 1; u[0] = JsNum(u[k].0 - 0.009); }
        creditnews::month(s);
        let t = s.news[0].text.clone();
        assert!(t.contains("Unemployment across the country is up 0.9 points"), "{t}");
        assert!(!s.lenders.as_ref().unwrap().iter().any(|l| t.contains(&l.name)), "blames a lender: {t}");
        Ok(())
    }).unwrap();
}

#[cfg_attr(test, test)]
fn a_lender_that_stops_and_starts_is_on_the_record() {
    town();
    with_held(|s| {
        for l in s.lenders.as_mut().unwrap() { l.appetite = JsNum(1.0); l.failedM = None; l.shutNoted = None; }
        told(s, 0.1);
        let name = s.lenders.as_ref().unwrap()[0].name.clone();
        let now = |s: &GameState| creditnews::standing(s).into_iter().find(|d| d.name == name).unwrap();
        assert_eq!(now(s).now, "lending");
        s.lenders.as_mut().unwrap()[0].appetite = JsNum(0.05);
        told(s, 0.1);
        let stopped = s.month.0;
        assert!(s.news.iter().any(|x| x.q.0 == stopped && x.text.starts_with(&format!("{name} has stopped making new loans"))));
        assert_eq!((now(s).now, now(s).since), ("stopped", Some(stopped)));
        s.lenders.as_mut().unwrap()[0].appetite = JsNum(0.4);
        told(s, 0.1);
        assert_eq!((now(s).now, now(s).since), ("less", Some(stopped + 1.0)));
        assert!(s.news.iter().any(|x| x.q.0 == stopped + 1.0 && x.text == format!("{name} is making new loans again.")));
        s.lenders.as_mut().unwrap()[0].appetite = JsNum(0.7);
        told(s, 0.1);
        assert_eq!(now(s).now, "less", "back at 0.75, not before");
        s.lenders.as_mut().unwrap()[0].appetite = JsNum(0.8);
        told(s, 0.1);
        assert_eq!((now(s).now, now(s).back), ("lending", Some(stopped + 3.0)));
        Ok(())
    }).unwrap();
}

/// The page's best loan is the refinance card's own quote, and what changed it adds up.
#[cfg_attr(test, test)]
fn the_best_loan_is_the_refinance_cards() {
    let p = town();
    with_held(|s| {
        let mut snap = lots::TownSnap::new(s, &p);
        let mut dv = DeskViews::new(&p);
        let bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
        let nw = networth::net_worth(s, &mut dv, &p, &mut snap);
        let mut seen = 0;
        for b in &bbls {
            let (cards, _, _) = refi::refi_quotes(s, &mut dv, &p, &mut snap, b);
            let Some(c) = bestloan::pledge_owned(s, &mut dv, &p, &mut snap, b) else { continue };
            let term: Vec<&refi::RefiQuote> = cards.iter().filter(|q| q.available && qt::product_by_id(q.id).is_some_and(|p| !p.bridge && !p.mezz)).collect();
            let most = term.iter().fold(0.0, |a: f64, q| a.max(q.max_proceeds));
            let Some(best) = bestloan::best_loan(s, &c, nw) else { assert_eq!(most, 0.0, "{b}: a loan on the card and none here"); continue };
            // the card also strikes out a loan just like the one in place: it can only be smaller
            let card = cards.iter().find(|q| q.id == best.id).unwrap();
            assert_eq!((best.amount, best.rate), (card.max_proceeds, card.rate_pct), "{b}: {}", best.id);
            assert!(best.amount >= most, "{b}: the card has {most}");
            seen += 1;
        }
        assert!(seen > 0, "no building in the fixture can carry a loan");
        Ok(())
    }).unwrap();
}
#[cfg_attr(test, test)]
fn what_changed_the_loan_adds_up() {
    let p = town();
    with_held(|s| {
        s.sponsor.events.clear();   // the saved player has an old mark, and one that ages is a change too
        s.month = JsNum((s.month.0 / 3.0).floor() * 3.0);
        told(s, 0.1);
        s.month = JsNum((s.month.0 / 3.0).ceil() * 3.0);
        bestloan::record_quarter(s, &p);
        let from = s.month.0;
        let b = s.creditLog.as_ref().unwrap().marks.keys().next().unwrap().to_string();
        // a year on: dearer money, tighter lenders, less income
        s.month = JsNum(from + 12.0);
        s.econ.indexRate = JsNum(s.econ.indexRate.0 + 1.5);
        set_standards(s, -0.6);
        let (idx, short) = (s.econ.indexRate, s.econ.shortIndex);
        let c = bestloan::compare(s, &p, &b).expect("a comparison");
        assert_eq!((s.econ.indexRate, s.econ.shortIndex), (idx, short), "the rates of the time were left in place");
        let (k, _) = c.then.as_ref().expect("a year ago");
        assert_eq!(k.m.0, from);
        let d = c.now.as_ref().map_or(0.0, |b| b.amount) - k.a.0;
        assert!((c.by.iter().sum::<f64>() - d).abs() < 0.5, "{:?} do not add up to {d}", c.by);
        assert!(c.by[0] < 0.0 && c.by[4] < 0.0, "a dearer base rate and tighter lenders cut the loan by {} and {}", c.by[0], c.by[4]);
        assert_eq!((c.by[3], c.marks), (0.0, [0, 0]), "a clean record costs nothing");
        // a default since then is the record's part, and leaves the lenders' as it was
        let m = JsNum(s.month.0 - 1.0);
        for _ in 0..2 { s.sponsor.events.push(SponsorEvent { m, kind: SponsorEventKind::Seized, address: "x".into(), amount: JsNum(1e6), lost: None }); }
        let e = bestloan::compare(s, &p, &b).unwrap();
        assert_eq!((e.marks, e.by[4]), ([2, 0], c.by[4]));
        assert!(e.by[3] < 0.0 && s.sponsor.events.len() == 2, "two buildings taken by lenders cost {}", e.by[3]);
        Ok(())
    }).unwrap();
}

#[cfg_attr(test, test)]
fn a_player_with_no_building_sees_the_towns_own() {
    let p = town();
    with_held(|s| {
        s.holdings = JsMap::new();
        told(s, 0.1);
        s.month = JsNum((s.month.0 / 3.0).ceil() * 3.0);
        bestloan::record_quarter(s, &p);
        let g = s.creditLog.as_ref().unwrap();
        let b = g.refBbl.clone().expect("a reference building");
        assert!(g.marks.get(&b).unwrap()[0].a.0 > 0.0, "nobody lends on it: {:?}", g.marks.get(&b));
        let c = bestloan::compare(s, &p, "").unwrap();
        assert!(c.reference && c.bbl == b);
        Ok(())
    }).unwrap();
}

/// The page's limit is the one your quotes are held to: a local bank's is three quarters of the law's 15% of its capital,
/// the national bank's is its biggest loan, and the five that sell their loans on or have a parent behind them have none.
#[cfg_attr(test, test)]
fn the_one_borrower_limit_is_the_engines() {
    town();
    let want: Vec<(String, f64)> = with_held(|s| Ok(s.lenders.as_ref().unwrap().iter().map(|l| (l.name.clone(), rivaldebt::name_limit(&s, l))).collect())).unwrap();
    let mut capped = 0;
    for (name, lim) in &want {
        let t = engine_rs::actions::call_held("nameLimit", &serde_json::json!([name]).to_string(), true).unwrap();
        let v: serde_json::Value = serde_json::from_str(t.rsplit('\u{1}').next().unwrap()).unwrap();
        let got = v.get("ret").cloned().unwrap_or(v);
        if lim.is_finite() { capped += 1; assert_eq!(got.as_f64(), Some(*lim), "{name}: {got}"); } else { assert!(got.is_null(), "{name}: {got}"); }
    }
    assert_eq!((want.len(), capped), (9, 4));
}

/// The line's page named two tests, whichever had set the limit.
#[cfg_attr(test, test)]
fn the_line_names_the_test_that_set_its_limit() {
    use engine_rs::month::credit::line_sizing;
    let p = town();
    with_held(|s| {
        s.bankApp = Some(JsNum(0.75));
        s.cash = JsNum(100_000_000_000.0);   // (assets enough that total debt is not what binds)
        let size = |s: &mut GameState| {
            let (mut dv, mut snap) = (DeskViews::new(&p), lots::TownSnap::new(s, &p));
            line_sizing(s, &mut dv, &p, &mut snap)
        };
        let keys: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
        assert!(!keys.is_empty());
        for b in &keys { s.holdings.get_mut(b).unwrap().loan = engine_rs::state::Nullable::Null; }
        // (and banks big enough that their limit on one borrower is not)
        for l in s.lenders.as_mut().unwrap().iter_mut() { l.capital.0 *= 1e4; }
        for (index, want) in [(1.0, "cash flow"), (40.0, "property equity")] {
            // cheap money: the income carries more than a third of the equity. Dear money: less
            (s.econ.indexRate, s.econ.shortIndex) = (JsNum(index), Some(JsNum(index)));
            let z = size(s);
            let (income, equity) = (z.base.free.max(0.0) / (1.25 * z.rate), z.base.equity / 3.0);
            assert_eq!(z.binding, want, "income carries {income}, equity {equity}, at {index}%");
            let rest = z.base.land / 3.0;
            assert!((z.limit - (income.max(equity) + rest) * z.app_fac).abs() < 1.0, "the parts do not make the limit {}", z.limit);
        }
        Ok(())
    }).unwrap();
}
