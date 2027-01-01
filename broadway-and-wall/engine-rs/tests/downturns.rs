//! What buyers make of a bad year (month/dealview.rs): they ask more for risk as company bonds do, and write next year's
//! rents down when jobs go. And what a lender makes of what they bid (month/listings.rs come_down).
#![cfg(feature = "typed-state")]

use engine_rs::month::{dealview, pricing, with_held};
use engine_rs::state::{types::GameState, JsNum};
use std::io::Read;

fn town() -> GameState {
    let inflate = |bytes: &[u8]| { let mut t = String::new(); flate2::read::GzDecoder::new(bytes).read_to_string(&mut t).unwrap(); t };
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| Ok(s.clone())).unwrap()
}

#[test]
fn the_price_of_risk_follows_bonds_and_comes_back() {
    let mut e = town().econ;
    let calm = e.nat.as_ref().unwrap().unemp;
    (e.riskAsk, e.bondsUsual) = (None, Some(JsNum(pricing::corp_spread_new(&e))));
    dealview::tick_risk_ask(&mut e);
    assert!(dealview::risk_ask(&e).abs() < 1e-9, "bonds where they usually are ask nothing more of a building");
    // four points more unemployment: the bond spread's own rise, and 1.06 times it on buildings
    e.nat.as_mut().unwrap().unemp = JsNum(calm.0 + 0.04);
    let (usual, base) = (e.bondsUsual, dealview::equity_base(&e));
    let to = 1.06 * (pricing::corp_spread_new(&e) - usual.unwrap().0);
    assert!(to > 0.9 && to < 1.1, "{to}");
    for _ in 0..3 { e.bondsUsual = usual; dealview::tick_risk_ask(&mut e); }
    let after = dealview::risk_ask(&e);
    assert!((after / to - 0.41).abs() < 1e-9, "41% of the gap in a quarter: {after} of {to}");
    assert!((dealview::equity_base(&e) - base - after).abs() < 1e-9, "a buyer's return moves by as much");
    e.nat.as_mut().unwrap().unemp = calm;
    for _ in 0..36 { dealview::tick_risk_ask(&mut e); }
    assert!(dealview::risk_ask(&e).abs() < 0.05, "back within three years: {}", dealview::risk_ask(&e));
}

#[test]
fn a_town_where_bonds_are_always_dear_gets_used_to_it() {
    let mut e = town().econ;
    e.nat.as_mut().unwrap().unemp = JsNum(0.12);
    let mut most: f64 = 0.0;
    for _ in 0..600 { dealview::tick_risk_ask(&mut e); most = most.max(dealview::risk_ask(&e)); }
    assert!(most > 0.8 && dealview::risk_ask(&e).abs() < 0.02 * most, "{most} at the worst, {} fifty years on", dealview::risk_ask(&e));
}

#[test]
fn rents_are_written_down_when_jobs_go() {
    let mut e = town().econ;
    let was = dealview::jobs_outlook(&e);
    e.jobs = Some(JsNum(e.jobs.unwrap().0 * 0.97));
    let fall = dealview::jobs_outlook(&e) - was;
    // 3% of the town's jobs: 0.70 of it off next year's rent growth, less what ten years of it adds to the usual pace
    assert!((-0.0215..=-0.0185).contains(&fall), "{fall}");
    let k = "office";
    let g = e.growthExp.as_ref().unwrap().get(k).unwrap().0;
    assert_eq!(dealview::class_growth(&e, k), g + dealview::jobs_outlook(&e));
    e.history.clear();
    assert_eq!(dealview::jobs_outlook(&e), 0.0, "a town with no record has no outlook");
}

#[test]
fn a_borrower_feels_the_price_of_risk_as_much_as_one_who_pays_cash() {
    use engine_rs::month::{firmplans, mind};
    let mut s = town();
    let ask = |s: &GameState| -> Vec<(bool, f64)> { s.rivals.iter().filter(|r| r.failedM.is_none())
        .map(|r| (mind::mind_of(s, r).basis.as_str() == "levered_irr", firmplans::firm_asset_rate(s, r))).collect() };
    s.econ.riskAsk = Some(JsNum(0.0));
    let calm = ask(&s);
    s.econ.riskAsk = Some(JsNum(1.0));
    let dear = ask(&s);
    assert!(calm.iter().any(|x| x.0) && calm.iter().any(|x| !x.0), "both kinds in town");
    // (a borrower whose own money costs a point more may take a loan it pays down less of, at a slightly higher rate)
    for (a, b) in calm.iter().zip(&dear) { assert!((b.1 - a.1 - 0.01).abs() < if a.0 { 2e-4 } else { 1e-9 }, "a point on the building, whoever lends on it: {a:?} {b:?}"); }
}

#[test]
fn a_lender_lends_on_the_value_it_expects_to_last() {
    use engine_rs::month::quote as qt;
    let mut s = town();
    let kept = |s: &GameState| -> Vec<(f64, f64)> { qt::products().map(|p| (p.term_m, qt::value_kept(s, &p))).collect() };
    s.econ.jobs = Some(JsNum(s.econ.jobs.unwrap().0 * 1.10));
    assert!(kept(&s).iter().all(|k| k.1 == 1.0), "no lender lends on a rise");
    let most = |s: &GameState| qt::street_quote(s, &qt::product_by_id("cordage").unwrap(), 1e7, 9e5, Some("office"), None, None).0;
    let was = most(&s);
    s.econ.jobs = Some(JsNum(s.econ.jobs.unwrap().0 / 1.10 * 0.90));
    let mut k = kept(&s);
    k.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
    assert!(k.iter().all(|k| k.1 < 0.95 && k.1 > 0.80), "{k:?}");
    assert!(k.windows(2).all(|w| w[1].1 <= w[0].1), "the longer the loan, the more of the fall it lives through: {k:?}");
    assert!(most(&s) < 0.95 * was, "{} to {}", was, most(&s));
}

/// A lender asks what a buyer in town will pay once its building has stood a month, and no more; an owner in no
/// trouble doesn't.
#[test]
fn a_lender_comes_down_to_what_a_buyer_will_pay() {
    use engine_rs::month::{appraise, bidround, firmplans, land, listings, lots, room};
    let gz = |name: &str| -> String {
        let f = std::fs::File::open(std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name)).unwrap();
        let mut t = String::new();
        flate2::read::GzDecoder::new(f).read_to_string(&mut t).unwrap();
        t
    };
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    let s = town();
    let month = s.month.0;
    lots::with_parcels(|p| {
        let (mut seen, mut lower) = (0, 0);
        let own: Vec<usize> = (0..s.listings.len()).filter(|&i| { let l = &s.listings[i]; l.receiverFor.is_none() && l.sellerId.is_none() && l.halfBuilt.is_none() && l.distress != Some(true) }).take(8).collect();
        // each is taken back by a lender that asked double the appraisal last month
        for i in own {
            let mut t = s.clone();
            let l = &mut t.listings[i];
            (l.distress, l.receiverFor, l.listedM, l.read, l.holder, l.askFactor) = (Some(true), Some("cordage".into()), JsNum(month - 1.0), None, None, None);
            let bbl = l.bbl.clone();
            let hear = |t: &GameState| -> Option<(f64, f64)> {
                let mk = land::market_of(&t.econ).unwrap();
                let snap = std::cell::RefCell::new(lots::TownSnap::new(t, p));
                let lp = engine_rs::month::value::LandPx::new(&t.econ, Some(&mk));
                let recs = |b: &str| lots::resolve_rec(p, t, &mut snap.borrow_mut(), b);
                let Some(rec) = recs(&bbl) else { return None };
                let mark = appraise::conveyed_value(t, &lp, &rec, true, None);
                let _books = room::room_memo_scope();
                Some((mark, bidround::forced_sale_ask(t, &lp, &recs, &rec, &bbl, mark, firmplans::lot_of(t, &rec, &mk).as_ref())))
            };
            let Some((mark, first)) = hear(&t) else { continue };
            if !(first > 0.0) { continue; }
            let l = &mut t.listings[i];
            (l.ask, l.reserve) = (JsNum(2.0 * mark), Some(JsNum(1.9 * mark)));
            listings::reprice_tape(&mut t, p);
            // (the month brings the list of who rents there up to date first)
            let (mark, heard) = hear(&t).unwrap();
            let l = t.listings.iter().find(|l| l.bbl == bbl).expect("still for sale");
            assert!(l.ask.0 <= heard + 1000.0, "{bbl}: asks {} where a buyer pays {heard}", l.ask.0);
            seen += 1;
            if l.ask.0 < 0.70 * mark { lower += 1; }
        }
        println!("{seen} buildings, {lower} of them under 70% of the appraisal");
        assert!(seen >= 3, "only {seen} with a buyer");
    });
}

/// Once a class's best site pays a builder, buyers count on its rents falling back; while none does, on room to rise. Dearer
/// building therefore supports what stands.
#[test]
fn rents_are_held_to_what_pays_for_a_new_building() {
    use engine_rs::month::mind;
    use engine_rs::state::JsMap;
    let mut s = town();
    let mut usual = JsMap::new();
    for k in ["office", "retail", "industrial", "multifamily"] { usual.set(k, JsNum(engine_rs::fmath::log(1.2))); }
    let with = |s: &mut GameState, h: f64| -> Vec<f64> {
        let mut m = JsMap::new();
        for k in ["office", "retail", "industrial", "multifamily"] { m.set(k, JsNum(h)); }
        s.econ.siteHurdle = Some(m);
        s.econ.siteUsual = Some(usual.clone());
        s.rivals.iter().filter(|r| r.failedM.is_none()).map(|r| engine_rs::month::workout::growth_belief(s, r, &mind::mind_of(s, r), "retail", 0.0)).collect()
    };
    let (none, even, pays, floods) = (with(&mut s, 0.5), with(&mut s, 1.0), with(&mut s, 1.8), with(&mut s, 1e9));
    assert_eq!(even, with(&mut s, 1.2), "a best site that pays what it always has takes nothing off rents");
    assert!(even.iter().all(|g| *g <= 0.0), "nobody counts on a rise a new building would take away");
    assert!(pays.iter().all(|g| *g < -0.1), "a site that pays half as much again as usual brings rents down: {pays:?}");
    assert!(floods.iter().all(|g| *g > -0.6), "rents cannot lose more than all of themselves: {floods:?}");
    assert!(none.iter().zip(&even).all(|(a, b)| a >= b) && even.iter().zip(&pays).all(|(a, b)| a > b));
}

/// A private owner that owes money keeps nine monthly payments by it, however well its rents cover them; one that owes nothing
/// keeps what its buildings will not pay.
#[test]
fn an_owner_that_owes_keeps_cash_for_its_loan() {
    use engine_rs::month::holderbooks::{holder_cfads, CfadsDeed};
    let s = town();
    let good = [CfadsDeed { v: 5e6, noi: 5e5, dirt: false, up: None }];
    let (_, _, owes) = holder_cfads(&s, &good, 2.4e5, 0.0);
    assert_eq!(owes, 1.8e5, "nine months of $240,000 a year");
    assert_eq!(holder_cfads(&s, &good, 0.0, 0.0).2, 0.0);
    assert!(holder_cfads(&s, &good, 2.4e5, 5e4).2 >= 2.3e5, "and the bills it knows are coming");
    let bare = [CfadsDeed { v: 5e5, noi: -1e4, dirt: true, up: None }];
    assert!(holder_cfads(&s, &bare, 3e4, 0.0).2 > 3e4, "a bare lot: the year's interest and its taxes");
}

/// Owners who need not sell go by the market of a year ago, on the way down and on the way up.
#[test]
fn owners_go_by_last_years_market() {
    for k in [1.25, 0.8] {
        let mut e = town().econ;
        for _ in 0..120 { dealview::tick_owners(&mut e); }
        let calm = dealview::owners_late(&e, "retail");
        assert!((calm - 1.0).abs() < 0.05, "in a year like the last they ask what the market pays: {calm}");
        let cap = e.capRate.get("retail").unwrap().0;
        e.capRate.set("retail", JsNum(cap * k));
        let first = dealview::owners_late(&e, "retail") / calm;
        assert!((first - k).abs() < 1e-9, "the month prices move, theirs do not: {first}");
        for _ in 0..12 { dealview::tick_owners(&mut e); }
        let year = (dealview::owners_late(&e, "retail") / calm).ln() / k.ln();
        for _ in 0..36 { dealview::tick_owners(&mut e); }
        let four = (dealview::owners_late(&e, "retail") / calm).ln() / k.ln();
        assert!((0.3..0.4).contains(&year) && four < 0.05, "{year:.2} of it left after a year, {four:.2} after four");
    }
}

/// An owner counts on time from its own lender where that lender would give it on the day, and only there.
#[test]
fn an_owner_counts_on_its_lenders_time() {
    use engine_rs::month::workout::{counts_on_time, ext_due};
    let s = town();
    let bank = s.lenders.as_ref().unwrap().iter().find(|l| l.kind.as_str() == "bank" && l.failedM.is_none()).unwrap().name.clone();
    let down = ext_due(&s, &bank, 1e6).2;
    let ask = |noi: f64, n: f64, money: f64| counts_on_time(&s, &bank, noi, 1e6, 7.0, Some(JsNum(n)), money);
    assert!(ask(70_000.0, 0.0, down) && ask(90_000.0, 1.0, down + 1.0));
    assert!(!ask(69_000.0, 0.0, down), "the building does not cover its interest");
    assert!(!ask(90_000.0, 2.0, 1e6), "it has had all the time a lender gives");
    assert!(down == 0.0 || !ask(90_000.0, 0.0, down - 1.0), "it has not the money to pay the loan down");
}
