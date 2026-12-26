//! What a tenant comes back with when the player counters (month/respond.rs `counter_back`): the part that costs it most to find itself. One whose
//! money costs more than the landlord's asks for the fit-out and pays rent for it; one whose money is cheap takes less and pays less rent.
#![cfg(feature = "typed-state")]

use engine_rs::month::{holding, leasedesk, lots, respond, tenantmkt as tm, with_held};
use engine_rs::state::types::*;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn a_tenant_asks_for_what_costs_it_most_to_find() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    let month = || { let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]); };
    // (an older save's firms have no books of their own until its first months are played)
    for _ in 0..3 { month(); }
    // one office or shop building in five in the player's hands, with a third of its tenants gone
    with_held(|s| lots::with_parcels(|p| {
        let m = s.month.0;
        s.cash = JsNum(1e9);
        let all: Vec<String> = s.econ.streetRolls.as_ref().unwrap().0.iter().filter(|(b, r)| r.t.len() > 2 && s.holdings.get(b).is_none()
            && r.t.iter().all(|t| matches!(t.r#use.map(|u| u.as_str()), Some("office") | Some("retail")))).map(|(b, _)| b.clone()).collect();
        for b in all.iter().step_by(5) {
            let rec = { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, b).unwrap() };
            let roll = s.econ.streetRolls.as_mut().unwrap().remove(b).unwrap();
            for r in s.rivals.iter_mut() { r.bbls.retain(|x| x != b); }
            s.listings.retain(|l| l.bbl != *b);
            let grade = holding::initial_condition(&rec);
            let idx = holding::cond_idx_for_grade(s, &rec, Some(grade));
            let h: Holding = serde_json::from_value(serde_json::json!({ "bbl": b, "boughtM": m, "costBasis": 1e6, "loan": null, "condition": grade,
                "condIdx": idx, "tenants": [], "service": 0, "svcIdx": 0.55, "stance": 0, "plan": 1, "cfHistory": [] })).unwrap();
            s.holdings.set(b, h);
            s.holdings.get_mut(b).unwrap().tenants = roll.t.into_iter().enumerate().filter(|(i, _)| i % 3 != 0).map(|(_, t)| t).collect();
        }
        Ok(())
    })).unwrap();

    // every new letter is asked for a tenth more rent and half the fit-out
    let (mut dear, mut cheap) = (Vec::new(), Vec::new());
    let mut seen = std::collections::HashSet::new();
    let mut took = 0;
    let letters = |v: &[(f64, f64)]| v.iter().map(|x| x.0.to_bits()).collect::<std::collections::HashSet<_>>().len();
    for n in 0..120 {
        // four years, and on until there are three letters of each kind to judge
        if n >= 48 && letters(&dear) >= 3 && letters(&cheap) >= 3 { break; }
        month();
        with_held(|s| lots::with_parcels(|p| {
            let ids: Vec<f64> = s.lois.iter().filter(|l| l.kind == LOIKind::New && l.stage.is_none() && l.moneyPct.is_some()).map(|l| l.id.0).collect();
            for id in ids {
                let Some(l) = s.lois.iter().find(|l| l.id.0 == id).cloned() else { continue };
                let c = respond::Counter { rent_psf: Some((l.rentPsf.0 * 110.0).round() / 100.0), ti_psf: Some((l.tiPsf.0 / 2.0).floor()), free_m: Some(l.freeM.0), bump_pct: l.bumpPct.map(|b| b.0), term_m: None, best_final: false, due: false };
                let mut sn = lots::TownSnap::new(s, p);
                // a counter taken is answered in the card's own figure: what you keep after free rent and the fit-out
                let net = leasedesk::owner_effective_psf(&l, c.rent_psf.unwrap(), c.ti_psf.unwrap(), c.free_m, c.bump_pct);
                if let Ok(said) = respond::respond_loi(s, p, &mut sn, id, respond::Action::Counter, Some(c)) {
                    if said.contains("accepted your counter") { took += 1; assert!(said.contains(&format!("net effective ${net:.2}/sf")), "the card said ${net:.2}: {said}"); }
                }
            }
            Ok(())
        })).unwrap();
        with_held(|s| { for l in s.lois.iter().filter(|l| l.stage == Some(LOIStage::Countered) && l.kind == LOIKind::New) {
            let (Some(r), Some(ti), Some(asked)) = (l.moneyPct, l.counterTiPsf, l.askedTiPsf) else { continue };
            let owner = tm::landlord_rate(&s.econ, l.r#use.map_or("office", |u| u.as_str()));
            println!("LETTER {} | {} | {:?} | {} sf | money {:.1}% (landlord {:.1}%) | letter ${:.2} TI ${} | asked ${:.2} TI ${} | final ${:.2} TI ${} | {}", l.id.0, l.name, l.ind.map(|i| engine_rs::month::tables::INDUSTRY_IDS[i.0 as usize]), l.sf.0, r.0, owner * 100.0,
                l.openRentPsf.unwrap().0, l.openTiPsf.unwrap().0, l.askedRentPsf.unwrap().0, asked.0, l.rentPsf.0, ti.0, l.counterWhy.as_deref().unwrap_or("-"));
            // (judged once, the month it answers: the landlord's rate moves on while the letter waits)
            if !seen.insert(l.id.0.to_bits()) { continue; }
            if r.0 / 100.0 > owner { dear.push((l.id.0, ti.0 - asked.0)); } else { cheap.push((l.id.0, ti.0 - asked.0)); }
        } Ok(()) }).unwrap();
    }
    for v in [&mut dear, &mut cheap] { v.sort_by(|a, b| a.0.total_cmp(&b.0)); v.dedup_by_key(|x| x.0); }
    println!("{} whose money costs more than the landlord's, {} whose money costs less", dear.len(), cheap.len());
    assert!(dear.len() >= 3 && cheap.len() >= 3, "too few of each to judge");
    assert!(took > 0, "no counter taken");
    assert!(dear.iter().filter(|x| x.1 > 0.0).count() * 2 > dear.len(), "those short of money do not ask for the fit-out");
    assert!(cheap.iter().all(|x| x.1 <= 0.0), "one with cheap money asked for more fit-out");
}

#[cfg(not(test))]
fn main() { a_tenant_asks_for_what_costs_it_most_to_find(); }
