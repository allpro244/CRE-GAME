// EVERY LOAN YOU CAN TAKE, THE QUOTE AGAINST THE CLOSING: a game played by a borrower that buys at its lenders' limits, and
// each month looked at every loan on offer is signed on a copy of the state through the page's own calls.
//   loans-as-quoted parcels.json adjacency.json size seed [months] [every] [cash]
// One tab-separated row a loan: kind, month, credit index, product, share of the most, quoted loan, rate and cash, then what
// closed, or the refusal. Contracts are quoted when signed and closed 0, 1 and 2 months on.
use engine_rs::actions::{act_held, call_held};
use engine_rs::month::{heldviews, with_held};
use engine_rs::state::{types::*, JsNum};
use serde_json::{json, Value};

fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn copy() -> GameState { look(|s| s.clone()) }
fn back(s: &GameState) { look(|x| *x = s.clone()); heldviews::new_hold(); engine_rs::actions::drop_copy(); }
fn ask(name: &str, a: Value) -> Value {
    let t = call_held(name, &a.to_string(), true).unwrap_or_else(|e| panic!("{name}: {e}"));
    serde_json::from_str(t.split('\u{1}').nth(1).unwrap()).unwrap()
}
fn act(name: &str, a: Value) -> Result<(), String> {
    let t = act_held(name, &a.to_string()).unwrap_or_else(|e| panic!("{name}: {e}"));
    let h: Value = serde_json::from_str(t.split('\u{1}').next().unwrap()).unwrap();
    h["err"].as_str().map_or(Ok(()), |e| Err(e.to_string()))
}
fn month() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(300)]); engine_rs::actions::drop_copy(); }
fn f(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap_or(0.0) }
/// cash less what is drawn on the line, the fund's money in
fn purse() -> f64 { look(|s| s.cash.0 - s.loc.balance.0 + s.fund.as_ref().and_then(|f| f.val()).map_or(0.0, |f| f.cash.0 + f.uncalled.0)) }
/// what you could pay today with the line
fn can() -> f64 { f(&ask("spendable", json!([])), "total") }
/// What the page says of the button before it is pressed (closingcheck.rs): the refusal, or the rate it signs.
fn said(name: &str, a: &Value) -> (Option<String>, Option<f64>) {
    let c = ask("closingCheck", json!([name, a.to_string()]));
    (c["err"].as_str().map(|e| format!("SAID {e}")), c["ratePct"].as_f64())
}
/// The press: what the page says first counts as said, and nothing is pressed.
fn press(name: &str, a: Value) -> Result<(), String> { match said(name, &a).0 { Some(e) => Err(e), None => act(name, a) } }
struct Said { p: f64, r: f64, cash: f64 }
fn row(kind: &str, m: f64, cr: f64, prod: &str, lev: f64, q: Said, got: Result<Said, String>, note: &str) {
    let (p, r, c, e) = match got { Ok(x) => (x.p, x.r, x.cash, String::new()), Err(e) => (0.0, 0.0, 0.0, e) };
    println!("{kind}\t{m}\t{cr:.3}\t{prod}\t{lev}\t{:.0}\t{:.2}\t{:.0}\t{p:.0}\t{r:.2}\t{c:.0}\t{e}\t{note}", q.p, q.r, q.cash);
}
fn loan_on(b: &str) -> (f64, f64) { look(|s| s.holdings.get(b).and_then(|h| h.loan.val()).map_or((0.0, 0.0), |l| (l.balance.0, l.ratePct.0))) }
const DESKS: [&str; 14] = ["harbor", "savings", "savings25", "pelican", "conduit", "harborFloat", "savingsFloat", "agencyArm", "agencyFixed", "ashford", "bowline", "cordage", "land", "tideLand"];

/// bare ground, as the page asks which lenders to list (a land lender on a lot, the rest on a building)
fn land(b: &str) -> bool { look(|s| engine_rs::month::lots::with_parcels(|p| engine_rs::month::lots::resolve_rec_only(p, s, b)).is_none_or(|r| r.class == AssetClass::Land || !(r.bldgArea.0 > 0.0))) }
fn listed(b: &str, id: &str) -> bool { engine_rs::month::quote::product_by_id(id).is_some_and(|p| engine_rs::month::quote::on_income(&p) != land(b)) }

fn buying(kind: &str, b: &str, px: f64, levs: &[f64], prods: &[&str]) {
    let s0 = copy();
    for id in prods.iter().filter(|id| listed(b, id)) { for &lev in levs {
        let q = ask("buyQuote", json!([b, px, id, lev]));
        if !(f(&q, "principal") > 0.0) || f(&q, "equity") > can() { continue; }
        let was = purse();
        let r = press("executePurchase", json!([b, px, id, false, lev]));
        row(kind, s0.month.0, s0.econ.creditIdx.0, id, lev, Said { p: f(&q, "principal"), r: f(&q, "ratePct"), cash: f(&q, "equity") },
            r.map(|_| { let l = loan_on(b); Said { p: l.0, r: l.1, cash: was - purse() } }), b);
        back(&s0);
    } }
}
fn contract(b: &str, px: f64, all: &[&str]) {
    let prods: Vec<&str> = all.iter().filter(|id| listed(b, id)).copied().collect();
    let s0 = copy();
    let (m, cr) = (s0.month.0, s0.econ.creditIdx.0);
    let before: Vec<Value> = prods.iter().map(|id| ask("buyQuote", json!([b, px, id, 1]))).collect();
    if act("negotiate", json!([b, px, false])).is_err() || look(|s| s.talks.as_ref().and_then(|t| t.get(b)).is_none_or(|t| t.agreed != Some(true))) { back(&s0); return; }
    let signed: Vec<Value> = prods.iter().map(|id| ask("buyQuote", json!([b, px, id, 1]))).collect();
    for wait in 0..3 {
        if wait > 0 { month(); }
        if look(|s| s.talks.as_ref().and_then(|t| t.get(b)).is_none()) { println!("lapsed\t{m}\t{cr:.3}\t\t{wait}\t0\t0\t0\t0\t0\t0\tcontract gone\t{b}"); break; }
        let s1 = copy();
        for (i, id) in prods.iter().enumerate() {
            let q = ask("buyQuote", json!([b, px, id, 1]));
            let dep = look(|s| s.talks.as_ref().unwrap().get(b).unwrap().deposit.map_or(0.0, |d| d.0));
            let put = |k: &str, q: &Value, got: Result<Said, String>| if f(q, "principal") > 0.0 {
                row(k, m, cr, id, wait as f64, Said { p: f(q, "principal"), r: f(q, "ratePct"), cash: f(q, "equity") - dep }, got, b) };
            if f(&q, "principal") > 0.0 && f(&q, "equity") - dep > can() { continue; }
            let was = purse();
            let close = || -> Result<Said, String> {
                if !(f(&q, "principal") > 0.0) { return Err(format!("no loan: {}", q["bind"].as_str().unwrap_or(""))); }
                press("closeDeal", json!([b, id, 1])).map(|_| { let l = loan_on(b); Said { p: l.0, r: l.1, cash: was - purse() } }) };
            let got = close();
            let again = |g: &Result<Said, String>| match g { Ok(x) => Ok(Said { p: x.p, r: x.r, cash: x.cash }), Err(e) => Err(e.clone()) };
            put("contract, quote at closing", &q, again(&got));
            put("contract, quote at signing", &signed[i], again(&got));
            if wait == 0 { put("contract, quote before signing", &before[i], got); }
            back(&s1);
        }
    }
    back(&s0);
}
fn refinancing(b: &str) {
    let s0 = copy();
    let (m, cr) = (s0.month.0, s0.econ.creditIdx.0);
    let rq = ask("refiQuotes", json!([b]));
    for q in rq["quotes"].as_array().unwrap() {
        if q["available"] != json!(true) { continue; }
        for lev in [1.0, 0.6] {
            let id = q["id"].as_str().unwrap();
            // the page's figure at a smaller loan: today, the rate of the largest
            let p = (f(q, "maxProceeds") * lev).round();
            let pr = engine_rs::month::quote::product_by_id(id).unwrap();
            let h = s0.holdings.get(b).unwrap();
            let need = f(&rq, "payoff") + engine_rs::month::refi::refi_cost(&s0, h, &pr, p).0 - p;
            if need > can() || p < 100_000.0 { continue; }
            let was = purse();
            let (no, rate) = said("refinance", &json!([b, id, lev]));
            let r = no.map_or_else(|| act("refinance", json!([b, id, lev])), Err);
            row("refinancing", m, cr, id, lev, Said { p, r: rate.unwrap_or(f(q, "ratePct")), cash: need }, r.map(|_| { let l = loan_on(b); Said { p: l.0, r: l.1, cash: was - purse() } }), b);
            back(&s0);
        }
    }
    let q = ask("mezzQuote", json!([b]));
    if q["available"] == json!(true) {
        let was = purse();
        let r = press("placeMezz", json!([b]));
        let (p, pts) = (f(&q, "principal"), (f(&q, "principal") * f(&q, "points")).round());
        row("mezzanine", m, cr, "mezz", 1.0, Said { p, r: f(&q, "ratePct"), cash: pts - p }, r.map(|_| { let l = look(|s| s.holdings.get(b).unwrap().mezz.as_ref().unwrap().val().map(|l| (l.balance.0, l.ratePct.0)).unwrap()); Said { p: l.0, r: l.1, cash: was - purse() } }), b);
        back(&s0);
    }
}
fn building(b: &str) {
    let s0 = copy();
    let (m, cr) = (s0.month.0, s0.econ.creditIdx.0);
    for use_ in ["office", "multifamily", "retail"] { for floors in [2, 5] {
        let a = json!([b, use_, floors, 0.6, "gmp", null, {}, null, 0.5]);
        let q = ask("planDevelopment", a.clone());
        if !(f(&q, "commitment") > 0.0) { continue; }
        let hedge = ask("takeoutHedgeCost", json!([q, "cap"])).as_f64().unwrap_or(0.0);
        let need = f(&q, "equityAtClose") + f(&q, "pointsCost") + if f(&q, "ltc") > 0.6 + 1e-9 { hedge } else { 0.0 } + f(&ask("siteDebtAtGroundbreak", json!([b])), "due");
        let whole = f(&q, "equity") + f(&q, "pointsCost") + (f(&q, "costTotal") * 0.06).round() + hedge + f(&ask("siteDebtAtGroundbreak", json!([b])), "due");
        if f(&ask("groundbreakPurse", json!([b])), "total") < whole { continue; }
        let was = purse();
        let r = press("startDevelopment", a);
        row("construction", m, cr, use_, floors as f64, Said { p: f(&q, "commitment"), r: f(&q, "ratePct"), cash: need },
            r.map(|_| { let d = look(|s| s.developments.get(b).map(|d| (d.commitment.0, d.ratePct.0)).unwrap()); Said { p: d.0, r: d.1, cash: was - purse() } }), b);
        back(&s0);
    } }
}
fn firms() {
    let s0 = copy();
    let ids: Vec<String> = s0.rivals.iter().filter(|r| r.failedM.is_none() && !r.bbls.is_empty()).map(|r| r.id.clone()).collect();
    let mut n = 0;
    for id in ids {
        if n >= 3 { break; }
        let q = ask("takePrivateQuote", json!([id]));
        if q["available"] != json!(true) { continue; }
        let t = ask("takePrivateTerms", json!([id, f(&q, "ask"), "debt"]));
        if f(&t, "short") > 0.0 || !t["blocked"].is_null() || t["legs"].as_array().is_none_or(|l| l.is_empty()) { continue; }
        n += 1;
        let was = purse();
        let r = act("offerTakePrivate", json!([id, f(&q, "ask"), "debt"]));
        let legs = t["legs"].as_array().unwrap();
        row("whole firm", s0.month.0, s0.econ.creditIdx.0, "debt", legs.len() as f64, Said { p: f(&t, "loans"), r: 0.0, cash: f(&t, "need") },
            r.map(|_| { let p = legs.iter().map(|l| loan_on(l["bbl"].as_str().unwrap()).0).sum(); Said { p, r: 0.0, cash: was - purse() } }), &id);
        back(&s0);
    }
}
fn pool() {
    let s0 = copy();
    let v = ask("pledgeable", json!([]));
    let bs: Vec<String> = v.as_array().unwrap().iter().take(4).map(|x| x["bbl"].as_str().unwrap().to_string()).collect();
    if bs.len() < 2 || s0.facility.is_some() { return; }
    for q in ask("facilityQuotes", json!([bs])).as_array().unwrap() {
        if q["available"] != json!(true) { continue; }
        let was = purse();
        let need = -f(q, "netToYou");
        if need > can() { continue; }
        let r = press("openFacility", json!([bs, q["productId"], 1]));
        row("portfolio loan", s0.month.0, s0.econ.creditIdx.0, q["productId"].as_str().unwrap(), 1.0, Said { p: f(q, "base").floor(), r: f(q, "ratePct"), cash: need },
            r.map(|_| { let x = look(|s| s.facility.as_ref().map(|x| (x.balance.0, x.ratePct.0)).unwrap()); Said { p: x.0, r: x.1, cash: was - purse() } }), "");
        back(&s0);
    }
}
fn others() {
    let s0 = copy();
    let (m, cr) = (s0.month.0, s0.econ.creditIdx.0);
    for w in s0.workouts.iter().flat_map(|w| w.0.iter()) {
        let (b, w) = w;
        let mood = ask("workoutMood", json!([w.lender, b]));
        if mood["willExtend"] != json!(true) && mood["will_extend"] != json!(true) { continue; }
        let bal = look(|s| { let h = s.holdings.get(b).unwrap(); if w.junior == Some(true) { h.mezz.as_ref().unwrap().val().unwrap().balance.0 } else { h.loan.val().unwrap().balance.0 } });
        let (fee, down) = ((bal * f(&mood, "feePct")).round(), (bal * f(&mood, "paydownPct")).round());
        // (the page hides the button once the lender has filed or answered, and says what of the fee goes on the loan)
        let room = look(|s| engine_rs::month::lots::with_parcels(|p| { let mut dv = engine_rs::month::streetmonth::DeskViews::new(p); let mut sn = engine_rs::month::lots::TownSnap::new(s, p); engine_rs::month::credit::fundable_on(s, &mut dv, p, &mut sn, true, b) }));
        if down > room || w.stage == WorkoutStage::Foreclosure || w.asks.0 >= 1.0 { continue; }
        let now = (fee + down).min(down.max(room)).round();
        let added = fee + down - now;
        let was = purse();
        let r = act("requestForbearance", json!([b]));
        row("extending", m, cr, "", 1.0, Said { p: bal - down + added, r: 0.0, cash: now }, r.map(|_| Said { p: loan_on(b).0, r: 0.0, cash: was - purse() }), b);
        back(&s0);
    }
    for q in s0.privateBorrowQuotes.iter().flatten() {
        let was = purse();
        let r = press("acceptPrivateBorrowQuote", json!([q.id]));
        let l = loan_on(&q.bbl);
        row("another firm's loan", m, cr, "private", 1.0, Said { p: q.principal.0, r: q.ratePct.0, cash: 0.0 }, r.map(|_| Said { p: l.0, r: l.1, cash: 0.0 * was }), &q.bbl);
        back(&s0);
    }
    for l in s0.listings.iter().filter(|l| l.halfBuilt.is_some()) {
        let need = ask("takeoverEquityNeed", json!([l.bbl, l.halfBuilt])).as_f64().unwrap_or(0.0);
        for id in ["cash", "land", "tideLand", "harbor", "cordage"].into_iter().filter(|id| *id == "cash" || listed(&l.bbl, id)) {
            let q = ask("buyQuote", json!([l.bbl, l.ask.0, id, 1]));
            if id != "cash" && !(f(&q, "principal") > 0.0) { continue; }
            // the page's own sum: the closing and the finish out of what you can raise
            if f(&q, "equity") + need > can() { continue; }
            let was = purse();
            let r = press("executePurchase", json!([l.bbl, l.ask.0, id, false, 1]));
            row("half-built site", m, cr, id, 1.0, Said { p: f(&q, "principal"), r: f(&q, "ratePct"), cash: f(&q, "equity") }, r.map(|_| { let x = loan_on(&l.bbl); Said { p: x.0, r: x.1, cash: was - purse() } }), &l.bbl);
            back(&s0);
        }
    }
}
fn look_at() {
    let s = copy();
    let ls: Vec<(String, f64, bool)> = s.listings.iter().filter(|l| l.halfBuilt.is_none()).map(|l| (l.bbl.clone(), l.ask.0, l.occ.is_some() || l.roll.is_some())).collect();
    let near: Vec<&(String, f64, bool)> = ls.iter().filter(|l| l.1 * 0.25 < can()).take(8).collect();
    for l in &near { buying("buying now", &l.0, l.1, &[1.0, 0.6], &DESKS); }
    for l in near.iter().take(2) { contract(&l.0, l.1, &["harbor", "savings", "agencyArm", "cordage", "land"]); }
    let hs: Vec<String> = s.holdings.0.iter().map(|(b, _)| b.to_string()).filter(|b| s.developments.get(b).is_none()).take(6).collect();
    for b in &hs { refinancing(b); }
    if let Some(l) = ls.iter().find(|l| land(&l.0)) {
        look(|s| s.cash = JsNum(s.cash.0 + l.1 * 20.0));
        for how in ["cash", "land"] { let r = copy(); if act("executePurchase", json!([l.0, l.1, how, false, 1])).is_ok() { building(&l.0); } back(&r); }
        back(&s);
    }
    others();
    pool();
    // a whole firm and a fund take a larger purse than this borrower's
    look(|s| s.cash = JsNum(s.cash.0 + 60e6));
    firms();
    // the rest of the quarter's looks from a borrower who can sign for any size, whose lenders' own books are what is left
    for l in ls.iter().skip(near.len()).take(4) { buying("buying now", &l.0, l.1, &[1.0], &DESKS); }
    if s.fund.as_ref().and_then(|f| f.val()).is_some() { for l in ls.iter().take(6) { if ask("fundSplitOf", json!([l.0, l.1])).as_f64().unwrap_or(0.0) > 0.0 { buying("a fund's purchase", &l.0, l.1, &[1.0], &DESKS); } } }
    back(&s);
}
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let text = std::fs::read_to_string(&a[1]).unwrap();
    engine_rs::parcels_load(&text); engine_rs::adjacency_load(&std::fs::read_to_string(&a[2]).unwrap());
    let num = |i: usize, d: f64| a.get(i).map_or(d, |x| x.parse().unwrap());
    let (seed, months, every, cash) = (num(4, 1.0), num(5, 120.0) as usize, num(6, 3.0) as usize, num(7, 8e6));
    let lots = serde_json::from_str::<Value>(&text).unwrap().as_object().unwrap().len();
    let made = engine_rs::creation_json("newGame", &format!("[{seed},{cash},{{}},{{\"citySize\":\"{}\",\"cityLots\":{lots}}},true]", a[3]), "null");
    let st: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
    let st = engine_rs::creation_json("firstListings", "[]", &st);
    assert_eq!(engine_rs::state_hold(st.split_once('\u{1}').unwrap().0), "");
    for m in 1..=months {
        month();
        if look(|s| s.gameOver.val().is_some()) { look(|s| { s.gameOver = engine_rs::state::Nullable::Null; s.cash = JsNum(cash); }); }
        if m <= 3 || m % every == 0 { look_at(); }
        let _ = act("raiseFund", json!([]));
        // the borrower: one building a quarter at the most a lender writes, out of half its cash
        if m % 3 == 1 {
            let s = copy();
            'buy: for l in s.listings.iter().filter(|l| l.halfBuilt.is_none()) { for id in ["savings", "harbor", "cordage", "land"].into_iter().filter(|id| listed(&l.bbl, id)) {
                let q = ask("buyQuote", json!([l.bbl, l.ask.0, id, 1]));
                if f(&q, "principal") > 0.0 && f(&q, "equity") < s.cash.0 * 0.5 && act("executePurchase", json!([l.bbl, l.ask.0, id, false, 1])).is_ok() { break 'buy; }
            } }
        }
    }
}
