//! What is paid for a part is part of the building's cost (devmonth.rs capitalize_part), a standing order is not held up by a
//! part over its limit (tick_auto_replace), and a loss on one sale comes off the year's tax (sale.rs net_year_sales).
//!
//!   CARGO_PROFILE_TYPED_PANIC=unwind cargo test --profile typed --features typed-state --test works_and_sales_tax
#![cfg(feature = "typed-state")]

use engine_rs::month::{lots, monthclose, parts, sale};
use engine_rs::state::types::*;
use engine_rs::state::JsNum;
use serde_json::json;
use std::io::Read;

fn gz(name: &str) -> String {
    let f = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut text = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(&f).unwrap()).read_to_string(&mut text).unwrap();
    text
}
fn hold() {
    assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&gz("conserve-550991-m120.state.json.gz")), "");
}
fn with<R>(f: impl FnOnce(&mut GameState) -> R) -> R {
    let mut out = None;
    engine_rs::month::with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}
/// Buildings of yours with no partner in them, and every part of theirs worn out.
fn worn(s: &mut GameState) -> Vec<String> {
    s.cash = JsNum(5e7);
    let plain: Vec<String> = s.holdings.0.iter().filter(|(_, h)| sale::vehicle_of(s, h).is_none() && h.groundLeased != Some(true) && h.program.is_none() && h.renovatingUntilM.is_none())
        .map(|(k, _)| k.clone()).collect();
    for (_, h) in s.holdings.0.iter_mut() {
        (h.autoLease, h.autoReplace) = (None, None);
        if let Some(p) = h.parts.as_mut() { (p.roof, p.mech, p.lobby) = (JsNum(0.05), JsNum(0.05), JsNum(0.05)); }
    }
    plain
}

#[test]
fn a_part_paid_for_is_in_the_cost() {
    hold();
    let mine = with(worn);
    let mut read = 0;
    for bbl in &mine {
        let was = with(|s| { let h = s.holdings.get_mut(bbl).unwrap(); h.assessed = None; h.clone() });
        let price = was.costBasis.0 * 3.0;
        let (gain, capex) = with(|s| (sale::sale_gains(s, &was, price).0, s.pnl.iter().flatten().last().map_or(0.0, |e| e.capex.0)));
        let r = engine_rs::iface_call("startProgram", &json!([bbl, "roof"]).to_string(), false);
        let now = with(|s| s.holdings.get(bbl).unwrap().clone());
        if now.program.is_none() { println!("{bbl}: {}", &r[..r.len().min(120)]); continue; }
        read += 1;
        let paid = now.costBasis.0 - was.costBasis.0;
        assert!(paid > 0.0, "{bbl}: cost still {}", was.costBasis.0);
        with(|s| {
            assert_eq!(sale::sale_gains(s, &now, price).0, gain - paid, "the gain is not less by the bill");
            assert_eq!(now.assessed.unwrap().0, was.costBasis.0, "the work raised the property tax before the roll");
            assert!((s.pnl.iter().flatten().last().unwrap().capex.0 - capex).abs() < 1.0, "expensed in the year as well");
            let ev = s.propertyLog.as_ref().unwrap().get(bbl).unwrap().last().unwrap();
            assert!(ev.kind == PropertyEventKind::Replaced && ev.amount.unwrap().0 == paid);
        });
    }
    assert!(read > 0, "no building had a roof to replace");
}

#[test]
fn a_dear_part_does_not_hold_up_a_cheap_one() {
    hold();
    let mine = with(worn);
    let r = engine_rs::iface_call("setStanding", &json!([{ "parts": true, "partsMax": 60000 }]).to_string(), false);
    assert!(!r.starts_with("error"));
    // the parts a building has due within the limit are all done after a few turns of the order
    for _ in 0..4 {
        with(|s| {
            engine_rs::month::devmonth::tick_auto_replace(s);
            for (k, h) in s.holdings.0.iter_mut() {
                if !mine.contains(k) { continue; }
                let Some(p) = h.program.take() else { continue };
                let x = h.parts.as_mut().unwrap();
                match p.id.as_str() { "roof" => x.roof = JsNum(1.0), "facade" => x.facade = JsNum(1.0), "systems" => x.mech = JsNum(1.0), _ => x.lobby = JsNum(1.0) }
            }
        });
    }
    with(|s| {
        let done: Vec<f64> = s.standingLog.iter().flatten().map(|x| x.v.0).collect();
        assert!(!done.is_empty() && done.iter().all(|v| *v <= 60_000.0), "{done:?}");
        let mut dear = 0;
        s.standing = None;
        let left: Vec<(String, &str, f64)> = lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            mine.iter().flat_map(|b| {
                let rec = lots::resolve_rec(p, s, &mut snap, b).unwrap();
                engine_rs::month::devmonth::parts_past_due(s, &rec, s.holdings.get(b).unwrap()).into_iter().map(|x| (b.clone(), x.0, x.1)).collect::<Vec<_>>()
            }).collect()
        });
        for (b, id, cost) in &left { if *cost > 60_000.0 { dear += 1; } else { panic!("{b}: {id} at {cost} still due"); } }
        assert!(dear > 0, "no building had a part over the limit");
        let _ = parts::PART_IDS;
    });
}

/// January's bill after a year whose sales are `sales` (gain, tax at the close), with `income` of rent and nothing else: what
/// the cash moves by, and the loss carried on.
fn january(income: f64, sales: &[(f64, f64)]) -> (f64, f64) {
    hold();
    with(|s| {
        s.month = JsNum(131.0);
        for (g, t) in sales { sale::note_sale_tax(s, *g, *t); }
        s.month = JsNum(132.0);
        s.taxLossCarry = None;
        let z = JsNum(0.0);
        let rows = s.pnl.get_or_insert_with(Vec::new);
        let mut e = rows.last().unwrap().clone();
        (e.yr, e.noi, e.intInc, e.fees, e.ga, e.intExp, e.jv, e.depr, e.taxAdj) = (JsNum(10.0), JsNum(income), z, None, z, z, z, z, None);
        rows.retain(|x| x.yr.0 != 10.0);
        rows.push(e);
        let (cash, paid) = (s.cash.0, s.taxesPaid.0);
        lots::with_parcels(|p| monthclose::year_end_tax(s, p));
        assert_eq!(cash - s.cash.0, s.taxesPaid.0 - paid);
        assert!(s.salesTax.is_none());
        (cash - s.cash.0, s.taxLossCarry.map_or(0.0, |v| v.0))
    })
}

#[test]
fn a_loss_on_a_sale_comes_off_the_year() {
    assert_eq!(january(608_000.0, &[]), (152_000.0, 0.0));
    // the finding's year: $1.09M lost on sales against $608K of income
    assert_eq!(january(608_000.0, &[(-1_090_000.0, 0.0)]), (0.0, 482_000.0));
    // a winner and a loser: the tax taken on the winner comes back, at the rate it was taken, in either order
    assert_eq!(january(0.0, &[(400_000.0, 80_000.0), (-400_000.0, 0.0)]), (-80_000.0, 0.0));
    assert_eq!(january(0.0, &[(-100_000.0, 0.0), (400_000.0, 80_000.0)]), (-20_000.0, 0.0));
    // $100K of recapture at 25% and $300K at 20%: a loss of $350K takes the 20% part first
    assert_eq!(january(0.0, &[(400_000.0, 85_000.0), (-350_000.0, 0.0)]), (-72_500.0, 0.0));
    // gains alone: nothing comes back
    assert_eq!(january(0.0, &[(400_000.0, 80_000.0)]), (0.0, 0.0));
}

/// A package's 1031 that nothing was bought for: its winners' tax falls due, and its losers' loss comes off it in January.
#[test]
fn a_package_that_replaced_nothing_nets_its_losers() {
    hold();
    with(|s| {
        s.month = JsNum(120.0);
        (s.exchanges, s.exchangeBuys, s.salesTax) = (Vec::new(), None, None);
        // $1M gained on one building ($200K of tax), $500K lost on the other
        sale::open_exchange_net(s, 200_000.0, 500_000.0, 500_000.0, 4e6, "the package", &[]);
        s.month = JsNum(s.exchanges[0].deadlineM.0 + 1.0);
        let paid = s.taxesPaid.0;
        monthclose::close_exchanges(s);
        assert_eq!(s.taxesPaid.0 - paid, 200_000.0);
        assert_eq!(sale::net_year_sales(s, 11.0), (100_000.0, 0.0));
    });
}
