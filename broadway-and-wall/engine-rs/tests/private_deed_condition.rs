//! Lenders, private owners and a failed firm's creditors price a building at the condition on record for it, brought to
//! the year's sales, which is what the sale side pays; and a listing is judged on the paper it carries.
#![cfg(feature = "typed-state")]

use engine_rs::month::{holderfloor, land, listings, lots, mark, maturities::Town, owners, stress, streetloans, tape, value, with_held};
use engine_rs::state::{types::{GameState, Holder, Listing, ParcelRecord}, JsMap, JsNum};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

type P = JsMap<ParcelRecord>;
fn built(rec: &ParcelRecord) -> bool { rec.class.as_str() != "land" && rec.bldgArea.0 > 0.0 }
fn on_tape(s: &GameState, b: &str) -> bool { s.listings.iter().any(|l| l.bbl == b) }
fn grade(q: f64) -> &'static str { if q >= 0.78 { "good" } else if q >= 0.52 { "standard" } else if q >= 0.34 { "worn" } else { "poor" } }

/// The town's private buildings off the market: the holder, the deed, what the sale side says it is worth, and what
/// the middle of its grade is worth.
fn private_deeds(s: &GameState, p: &P) -> Vec<(Holder, String, f64, f64)> {
    let m = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, m.as_ref());
    let mut snap = lots::TownSnap::new(s, p);
    s.streetDeedValue.as_ref().unwrap().keys().filter(|b| !on_tape(s, b)).filter_map(|b| {
        let rec = lots::resolve_rec(p, s, &mut snap, b).filter(built)?;
        let h = owners::holder_of_rec(s, p, b, &rec)?;
        let q = engine_rs::month::stamps::street_cond_idx_at(s, &rec);
        Some((h, b.to_string(), tape::market_appraisal_as(s, &lp, &rec, b, None), value::asset_value(&lp, &rec, &s.econ, grade(q), None)))
    }).collect()
}

/// The private loan desk's appraisals, and each owner's own accounts.
fn lenders_and_owners(was: &GameState, p: &P, faults: &mut Vec<String>) {
    let mut s = was.clone();
    streetloans::read_holders(&mut s, p);
    let deeds = private_deeds(&s, p);
    let moved = deeds.iter().filter(|d| (d.2 / d.3 - 1.0).abs() > 0.02).count();
    assert!(deeds.len() >= 100 && moved * 4 > deeds.len(), "{moved} of {} private buildings are worth something else than the middle of their grade", deeds.len());
    let kept = |b: &str| s.streetDeedValue.as_ref().unwrap().get(b).unwrap().0;
    let wrong: Vec<_> = deeds.iter().filter(|d| (kept(&d.1) - d.2).abs() > 1.0).collect();
    if let Some(d) = wrong.first() { faults.push(format!("{} of {} private buildings: {} would sell for {:.0} and is lent on at {}", wrong.len(), deeds.len(), d.1, d.2, kept(&d.1))); }

    let m = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, m.as_ref());
    let mut books: Vec<(&Holder, Vec<String>, f64)> = Vec::new();
    for (h, b, v, _) in &deeds {
        match books.iter_mut().find(|x| x.0.id == h.id) { Some(x) => { x.1.push(b.clone()); x.2 += v; } None => books.push((h, vec![b.clone()], *v)) }
    }
    let mut snap = lots::TownSnap::new(&s, p);
    let wrong: Vec<String> = books.iter().filter_map(|(h, book, v)| {
        let a = holderfloor::holder_accounts(&s, p, &mut snap, &lp, h, book).assets;
        if (a - v).abs() > 1.0 { Some(format!("{} holds {v:.0} of buildings and counts {a}", h.id)) } else { None }
    }).collect();
    if let Some(x) = wrong.first() { faults.push(format!("{} of {} private owners: {x}", wrong.len(), books.len())); }
}

/// What each mortgage of the failed firms recovers with every building on record at `q`: a note larger than its
/// building is left at what the building's sale paid.
fn recoveries(was: &GameState, p: &P, q: f64) -> Vec<(String, f64)> {
    let mut out = Vec::new();
    for i in 0..was.rivals.len() {
        let mut s = was.clone();
        let r = &mut s.rivals[i];
        if r.failedM.is_some() || !(r.debt.0 > 0.0) { continue; }
        let (id, care) = (r.id.clone(), r.condIdx.map_or(0.72, |v| v.0));
        for (_, e) in r.cond.iter_mut().flat_map(|c| c.0.iter_mut()) { e.q = JsNum(q); e.c0 = JsNum(care); e.grade = serde_json::from_value(serde_json::json!(grade(q))).unwrap(); }
        let recorded: Vec<String> = r.cond.iter().flat_map(|c| c.keys()).map(String::from).collect();
        let jobs: Vec<String> = s.cityJobs.iter().flatten().map(|j| j.bbl.clone()).collect();
        let (mut notes, mut snap) = (Vec::new(), lots::TownSnap::new(was, p));
        for (b, x) in s.cityLoans.as_mut().unwrap().0.iter_mut() {
            if x.obligorId != id || x.heldBy.is_some() || x.klass == "land" || !recorded.contains(b) || jobs.contains(b) { continue; }
            let Some(rec) = lots::resolve_rec(p, was, &mut snap, b).filter(built) else { continue };
            let m = land::market_of(&was.econ);
            x.balance = JsNum(3.0 * value::asset_value(&value::LandPx::new(&was.econ, m.as_ref()), &rec, &was.econ, "good", None));
            notes.push(b.clone());
        }
        if notes.is_empty() { continue; }
        let town = Town::new(&s, p);
        stress::charge_sponsor_failure(&mut s, &town, i);
        for b in notes { out.push((b.clone(), s.cityLoans.as_ref().unwrap().get(&b).map_or(0.0, |x| x.balance.0))); }
    }
    out
}
fn creditors(was: &GameState, p: &P, faults: &mut Vec<String>) {
    // both of them standard: the top and the bottom of one grade
    let (kept, run_down) = (recoveries(was, p, 0.77), recoveries(was, p, 0.53));
    assert!(kept.len() >= 8 && kept.len() == run_down.len(), "{} mortgages of failed firms", kept.len());
    let same: Vec<_> = kept.iter().zip(&run_down).filter(|(a, b)| !(a.1 > b.1 * 1.02)).collect();
    if same.len() * 2 > kept.len() {
        let (a, b) = same[0];
        faults.push(format!("{} of {} mortgages of failed firms: {} recovers {} in good repair and {} run down", same.len(), kept.len(), a.0, a.1, b.1));
    }
}

/// A firm's listing on paper that says another condition than the street would, asked at `ask` of what it offers:
/// (those put up, those still up after the month's reprice).
fn listings_kept(was: &GameState, p: &P, paper: &'static str, ask: f64) -> (usize, usize) {
    let mut s = was.clone();
    let mut up: Vec<String> = Vec::new();
    let mut snap = lots::TownSnap::new(was, p);
    for i in 0..s.rivals.len() {
        if s.rivals[i].failedM.is_some() { continue; }
        for b in s.rivals[i].bbls.clone() {
            if up.len() >= 24 || on_tape(&s, &b) || s.developments.get(&b).is_some() || s.cityJobs.iter().flatten().any(|j| j.bbl == b) { continue; }
            if s.talks.as_ref().is_some_and(|t| t.get(&b).is_some()) { continue; }
            let Some(rec) = lots::resolve_rec(p, &s, &mut snap, &b).filter(built) else { continue };
            let q = engine_rs::month::stamps::street_cond_idx_at(&s, &rec);
            if (paper == "worn") != (q >= 0.52) { continue; }
            let li: Listing = serde_json::from_value(serde_json::json!({ "bbl": b, "ask": 1, "listedM": s.month.0 - 1.0, "expiresM": s.month.0 + 12.0, "sellerId": s.rivals[i].id })).unwrap();
            s.listings.push(li);
            let at = s.listings.len() - 1;
            listings::stamp_listing(&mut s, &rec, at, Some(paper));
            let m = land::market_of(&s.econ);
            let offered = tape::market_appraisal_as(&s, &value::LandPx::new(&s.econ, m.as_ref()), &rec, &b, None) / mark::market_adj(&s, &rec);
            s.listings[at].ask = JsNum(offered * ask);
            up.push(b);
        }
    }
    listings::reprice_tape(&mut s, p);
    (up.len(), up.iter().filter(|b| on_tape(&s, b)).count())
}
fn the_tape(was: &GameState, p: &P, faults: &mut Vec<String>) {
    for paper in ["worn", "good"] {
        let ((n, fair), (_, low)) = (listings_kept(was, p, paper, 0.90), listings_kept(was, p, paper, 0.80));
        assert!(n >= 5, "{n} firms' buildings to list as {paper}");
        if fair != n || low != 0 { faults.push(format!("{n} listings offered as {paper}: {fair} stay up asking nine tenths of what they offer, {low} asking eight tenths")); }
    }
}

#[cfg_attr(test, test)]
fn a_building_is_priced_at_the_condition_on_record() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        let was = s.clone();
        lots::with_parcels(|p| {
            let mut faults = Vec::new();
            lenders_and_owners(&was, p, &mut faults);
            creditors(&was, p, &mut faults);
            the_tape(&was, p, &mut faults);
            assert!(faults.is_empty(), "priced at another condition:\n  {}", faults.join("\n  "));
        });
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_building_is_priced_at_the_condition_on_record();
}
