//! THE LOAN QUOTED IS THE LOAN SIGNED (FINDINGS_NEWCOMER.md): a purchase closes on the loan its page quoted, to the dollar and
//! the hundredth, whatever the sale does to its seller's lender; a closing that would be refused says so before it is pressed;
//! and what moves a loan between the price agreed and the closing is said, with the figures.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{heldviews, with_held};
use engine_rs::state::{types::GameState, JsNum};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn ask(name: &str, a: Value) -> Value {
    let t = actions::call_held(name, &a.to_string(), true).unwrap();
    serde_json::from_str(t.split('\u{1}').nth(1).unwrap()).unwrap()
}
fn act(name: &str, a: Value) -> Result<(), String> {
    let t = actions::act_held(name, &a.to_string()).unwrap();
    let h: Value = serde_json::from_str(t.split('\u{1}').next().unwrap()).unwrap();
    h["err"].as_str().map_or(Ok(()), |e| Err(e.to_string()))
}
fn back(s: &GameState) { look(|x| *x = s.clone()); heldviews::new_hold(); actions::drop_copy(); }
fn f(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap_or(0.0) }
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}
const DESKS: [&str; 9] = ["harbor", "savings", "savings25", "pelican", "conduit", "harborFloat", "agencyArm", "agencyFixed", "cordage"];
fn loan(b: &str) -> (f64, f64) { look(|s| s.holdings.get(b).and_then(|h| h.loan.val()).map_or((0.0, 0.0), |l| (l.balance.0, l.ratePct.0))) }

/// Buildings bought at a price that costs the bank behind the seller, on that bank's own loan, when it has little more to lend
/// than the loan it quotes: the loss at this very table left it nothing, and it refused.
#[cfg_attr(test, test)]
fn a_bank_that_loses_at_the_sale_still_lends_what_it_quoted() {
    town();
    look(|s| s.cash = JsNum(9e7));
    let s0 = look(|s| s.clone());
    let deeds: Vec<(String, f64)> = s0.cityLoans.iter().flat_map(|m| m.0.iter())
        .filter(|(b, l)| l.lender == "First Harbor Bank" && s0.rivals.iter().any(|r| r.bbls.iter().any(|x| x == b))).map(|(b, l)| (b.to_string(), (l.balance.0 * 0.6).round())).collect();
    let (mut n, mut off) = (0, Vec::new());
    for (b, px) in &deeds {
        look(|s| {
            let yours = engine_rs::month::lenders::owed_by_you(s, "First Harbor Bank");
            let l = s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == "First Harbor Bank").unwrap();
            // room for this loan and no more
            l.capital = JsNum(engine_rs::month::rivaldebt::target_capital(&l.name) * (l.book.0 + yours - l.yours.0 + px * 0.5));
        });
        heldviews::new_hold(); actions::drop_copy();
        let q = ask("buyQuote", json!([b, px, "harbor", 1]));
        if f(&q, "principal") > 0.0 {
            match act("executePurchase", json!([b, px, "harbor", true, 1])) {
                Ok(()) => { n += 1; if (loan(b).0 - f(&q, "principal")).abs() > 1.0 || (loan(b).1 - f(&q, "ratePct")).abs() > 1e-9 { off.push(format!("{b}: quoted {}, signed {:?}", f(&q, "principal"), loan(b))); } }
                Err(e) if e.contains("it quoted") => { n += 1; off.push(format!("{b}: {e}")); }
                Err(_) => {}
            }
        }
        back(&s0);
    }
    assert!(n >= 3, "{n} closings of {} buildings", deeds.len());
    assert!(off.is_empty(), "{} of {n} closings are not the loan quoted:\n{}", off.len(), off.join("\n"));
}

/// The rest of the town's buildings, listed or a firm's, on every loan quoted.
#[cfg_attr(test, test)]
fn a_purchase_closes_on_the_loan_it_was_quoted() {
    town();
    look(|s| s.cash = JsNum(9e7));
    // the lenders with little room left: a loss at this sale is what took the last of it
    let s0 = look(|s| s.clone());
    let deeds: Vec<(String, f64)> = look(|s| {
        let mut v: Vec<(String, f64)> = s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect();
        for (b, l) in s.cityLoans.iter().flat_map(|m| m.0.iter()) { if v.len() < 60 && s.rivals.iter().any(|r| r.bbls.iter().any(|x| x == b)) { v.push((b.to_string(), (l.balance.0 * 0.7).round())); } }
        v
    });
    let (mut n, mut off, mut tests, mut pens) = (0, Vec::new(), 0, 0);
    for (b, px) in &deeds { for id in DESKS {
        let q = ask("buyQuote", json!([b, px, id, 1]));
        if !(f(&q, "principal") > 0.0) { continue; }
        match act("executePurchase", json!([b, px, id, true, 1])) {
            Ok(()) => { n += 1; let l = loan(b); if (l.0 - f(&q, "principal")).abs() > 1.0 || (l.1 - f(&q, "ratePct")).abs() > 1e-9 { off.push(format!("{b} {id}: quoted {} at {}, signed {} at {}", f(&q, "principal"), f(&q, "ratePct"), l.0, l.1)); }
                // the covenant and the penalty the page prints are the note's own
                let said = (f(&q, "keepsDSCR"), q["testM"].as_f64(), f(&q, "prepayNow"));
                let note = look(|s| { let l = s.holdings.get(b).and_then(|h| h.loan.val()).unwrap().clone();
                    (l.minDSCR.0, l.testM.map(|m| m.0), engine_rs::month::facility::prepay_penalty(&l, l.balance.0, s.month.0, &s.econ)) });
                if said != note { off.push(format!("{b} {id}: covenant, test and penalty quoted {said:?}, signed {note:?}")); } tests += usize::from(note.0 > 0.0); pens += usize::from(note.2 > 0.0); }
            Err(e) if e.contains("it quoted") => off.push(format!("{b} {id}: {e}")),
            Err(_) => {}
        }
        back(&s0);
    } }
    assert!(n > 60 && tests > 20 && pens > 20, "{n} closings, {tests} with a covenant, {pens} with a penalty");
    assert!(off.is_empty(), "{} of {n} closings are not the loan quoted:\n{}", off.len(), off.join("\n"));
}

/// A refinancing under a lender's smallest loan, and one that repeats today's loan, were refused only once pressed.
#[cfg_attr(test, test)]
fn what_a_closing_would_refuse_is_said_first() {
    town();
    look(|s| s.cash = JsNum(9e7));
    for (b, px) in look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()) { let _ = act("executePurchase", json!([b, px, "cash", true, 1])); }
    look(|s| s.cash = JsNum(9e7));
    let s0 = look(|s| s.clone());
    let (mut said, mut signed) = (0, 0);
    for b in s0.holdings.0.iter().map(|(b, _)| b.to_string()) {
        for q in ask("refiQuotes", json!([b]))["quotes"].as_array().unwrap() {
            if q["available"] != json!(true) { continue; }
            for lev in [1.0, 0.7, 0.4, 0.2] {
                let a = json!([b, q["id"], lev]);
                let c = ask("closingCheck", json!(["refinance", a.to_string()]));
                assert!(look(|s| s.cash == s0.cash && s.news.len() == s0.news.len()), "asking moved the game");
                match act("refinance", a) {
                    Err(e) => { said += 1; assert_eq!(c["err"].as_str(), Some(e.as_str())); }
                    Ok(()) => { signed += 1; let l = loan(&b); assert_eq!((c["err"].as_str(), f(&c, "principal"), f(&c, "ratePct")), (None, l.0, l.1)); }
                }
                back(&s0);
            }
        }
    }
    assert!(said > 5 && signed > 20, "{said} refused, {signed} signed");
}

/// A closing that draws on the credit line also cuts its limit: the check says where the line stands afterwards, as it then does.
#[cfg_attr(test, test)]
fn where_a_closing_leaves_the_credit_line_is_said_first() {
    town();
    look(|s| s.cash = JsNum(9e7));
    for (b, px) in look(|s| s.listings.iter().take(4).map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()) { let _ = act("executePurchase", json!([b, px, "cash", true, 1])); }
    look(|s| { s.cash = JsNum(50_000.0); s.loc.balance = JsNum(0.0); });
    let s0 = look(|s| s.clone());
    let (mut drew, mut over) = (0, 0);
    for (b, px) in s0.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>() { for id in ["harbor", "conduit", "cordage"] {
        heldviews::new_hold(); actions::drop_copy();
        let a = json!([b, px, id, true, 1]);
        let c = ask("closingCheck", json!(["executePurchase", a.to_string()]));
        if act("executePurchase", a).is_ok() {
            let (drawn, limit) = (look(|s| s.loc.balance.0), ask("locLimit", json!([])).as_f64().unwrap());
            if drawn > 0.0 { drew += 1; over += usize::from(drawn > limit); assert_eq!((f(&c["line"], "drawn"), f(&c["line"], "limit")), (drawn, limit), "{b} {id}"); }
            else { assert!(c["line"].is_null()); }
        }
        back(&s0);
    } }
    assert!(drew > 5, "{drew} drew on the line, {over} over it");
}

/// A price agreed, then rates and the building's lender move: the page can say from what to what.
#[cfg_attr(test, test)]
fn what_moved_a_loan_since_the_price_was_agreed_is_said() {
    town();
    look(|s| s.cash = JsNum(9e7));
    let s0 = look(|s| s.clone());
    let mut n = 0;
    for l in s0.listings.iter() {
        let (b, px) = (&l.bbl, l.ask.0);
        if act("negotiate", json!([b, px, false])).is_err() || look(|s| s.talks.as_ref().and_then(|t| t.get(b)).is_none_or(|t| t.agreed != Some(true))) { back(&s0); continue; }
        let was: Vec<_> = look(|s| s.talks.as_ref().unwrap().get(b).unwrap().loans.clone().unwrap());
        for x in &was {
            assert_eq!(ask("loanSinceAgreed", json!([b, x.product])), Value::Null, "nothing has moved yet");
        }
        look(|s| s.econ.indexRate = JsNum(s.econ.indexRate.0 + 1.0));
        heldviews::new_hold(); actions::drop_copy();
        for x in was.iter().filter(|x| engine_rs::month::quote::product_by_id(&x.product).is_some_and(|p| !p.floating)) {
            let said = ask("loanSinceAgreed", json!([b, x.product]));
            let said = said.as_str().unwrap_or_else(|| panic!("{b} {}: a point on rates and nothing said", x.product));
            let q = ask("buyQuote", json!([b, px, x.product, 1]));
            assert!(said.contains(&format!("market rate {:.2}%, was {:.2}%", x.bench.0 + 1.0, x.bench.0)) && said.contains(&format!("{:.2}%", x.ratePct.0)), "{said}");
            assert!(said.starts_with(if f(&q, "principal") > 0.0 { "Now " } else { "No loan now" }), "{said}");
            n += 1;
        }
        back(&s0);
    }
    assert!(n >= 5, "{n} loans looked at");
}

/// A bank whose loans are at the limit its capital sets lends on no building that month, and says it is the bank: it said "The
/// building does not meet their lending terms" of all fifty for sale (seed 4242, months 5 to 7).
#[cfg_attr(test, test)]
fn a_bank_with_nothing_left_to_lend_does_not_blame_the_building() {
    town();
    look(|s| s.cash = JsNum(9e7));
    let s0 = look(|s| s.clone());
    let deeds: Vec<(String, f64)> = s0.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect();
    let buy = |b: &String, px: f64| { let r = act("executePurchase", json!([b, px, "harbor", true, 1])); back(&s0); r };
    let lent: Vec<&(String, f64)> = deeds.iter().filter(|(b, px)| f(&ask("buyQuote", json!([b, px, "harbor", 1])), "principal") > 0.0 && buy(b, *px).is_ok()).collect();
    assert!(lent.len() >= 3, "First Harbor Bank lends on {} of {} for sale: too few to ask about", lent.len(), deeds.len());
    for (b, px) in lent {
        look(|s| s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == "First Harbor Bank").unwrap().capital = JsNum(1.0));
        heldviews::new_hold(); actions::drop_copy();
        let e = buy(b, *px).unwrap_err();
        assert!(e.contains("First Harbor Bank is short of capital and has nothing left to lend.") && !e.contains("The building"), "{b}: {e}");
    }
}
