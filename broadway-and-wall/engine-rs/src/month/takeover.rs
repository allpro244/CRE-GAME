//! A half-built job taken over with its site (dev.ts takeoverEquityNeed, takeoverDevelopment; contractors.ts
//! takeoverPrice and signContract for your job; citygov.ts abatementAtStart; dev.ts saidAt with no study), and the
//! records a purchase leaves with a holder and a firm (owners.ts credit, rivals.ts tie). executePurchase's pieces.
#![allow(non_snake_case)]
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::jsnum::{max, min, round};
use crate::fmt::to_fixed;
use super::tables as tb;

/// owners.ts credit: a clean closing with a holder goes on your record with it.
pub fn credit_holder(s: &mut GameState, id: &str) {
    let m = s.month;
    let rels = s.holderRel.get_or_insert_with(JsMap::new);
    let rel = rels.get(id).cloned().unwrap_or(HolderRel { coldUntilM: None, offences: None, deals: None, lastM: None });
    rels.set(id, HolderRel { deals: Some(JsNum(rel.deals.map_or(0.0, |v| v.0) + 1.0)), lastM: Some(m), ..rel });
}

/// rivals.ts tie: your record with a firm on the street, opened on first use and stamped this month.
pub fn tie<'a>(s: &'a mut GameState, firm_id: &str) -> &'a mut StreetTie {
    let m = s.month;
    let street = s.street.get_or_insert_with(JsMap::new);
    if street.get(firm_id).is_none() { street.set(firm_id, StreetTie { deals: JsNum(0.0), beats: JsNum(0.0), insults: JsNum(0.0), lastM: m }); }
    let t = street.get_mut(firm_id).unwrap();
    t.lastM = m;
    t
}

/// contractors.ts takeoverPrice: what finishing a stalled frame costs at today's tender, against the bid it was let
/// at (or the index). (the cost, the bid that would take it: contractor, name, markup)
pub fn takeover_price(s: &GameState, bbl: &str, sf: f64, cost_to_complete: f64, was_bid: Option<f64>) -> (f64, Option<(f64, String, f64)>) {
    let q = super::contractors::tender_quote(s, bbl, sf);
    let was = was_bid.or_else(|| s.econ.gcs.as_ref().map(|b| b.idx.0));
    let Some((gc, name, markup, _)) = q.filter(|_| was.is_some_and(|w| w.is_finite())) else { return (max(0.0, round(cost_to_complete)), None) };
    let was = was.unwrap();
    let hard_left = max(0.0, cost_to_complete) * super::contractors::hard_share();
    (max(0.0, round(cost_to_complete + hard_left * ((1.0 + markup) / (1.0 + was) - 1.0))), Some((gc, name, markup)))
}

/// citygov.ts abatementAtStart: the tax abatement a job started today is granted (pct, years).
pub fn abatement_at_start(e: &Econ) -> Option<(f64, f64)> {
    let a = e.gov.as_ref()?.policy.abate.val()?;
    Some((a.pct.0, a.years.0))
}

/// contractors.ts signContract(s, your job, bid, "player"): your job signs with the contractor at its bid, the win
/// goes on the book the index reads, and the cause ledger and the paper say so.
pub fn sign_contract_player(s: &mut GameState, bbl: &str, bid: Option<&(f64, String, f64)>) {
    let Some((gc, _, markup)) = bid else { return };
    let Some(b) = s.econ.gcs.as_ref() else { return };
    let (id, name, firm) = if *gc == tb::OUT_OF_TOWN { (tb::OUT_OF_TOWN, tb::OUT_OF_TOWN_NAME.to_string(), None) } else {
        match b.firms.iter().position(|f| f.id.0 == *gc && f.failedM.is_none()) { Some(i) => (b.firms[i].id.0, b.firms[i].name.clone(), Some(i)), None => return }
    };
    let sf = {
        let Some(d) = s.developments.get_mut(bbl) else { return };
        d.gc = Some(JsNum(id)); d.gcBid = Some(JsNum(*markup));
        d.sf.0
    };
    let b = s.econ.gcs.as_mut().unwrap();
    if let Some(i) = firm { b.firms[i].won = JsNum(b.firms[i].won.0 + 1.0); }
    b.signed.get_or_insert_with(Vec::new).push(ContractorBookSignedItem { who: "player".into(), gc: name.clone(), markup: JsNum(*markup), sf: JsNum(sf), w: JsNum(super::contractors::load_of(sf)) });
    let idx = b.idx.0;
    let trades = super::contractors::why_trades(s);
    let mut ev = super::why::Ev::new("contractor.award", format!("{name} signed your job at {}% over direct cost · the going rate is {}% · the price in your plan",
        to_fixed(markup * 100.0, 1), to_fixed(idx * 100.0, 1)));
    ev.a = Some(WhyEventA::Firm); ev.name = Some(name.clone()); ev.bbl = Some(bbl.into());
    let mut n = JsMap::new(); n.set("markup", JsNum(*markup)); n.set("index", JsNum(idx)); n.set("delta", JsNum(0.0));
    ev.n = Some(n);
    let why = super::why::why(s, ev, &[Some(trades)]);
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Info, text: format!("Contract signed · {name} is building your job at the price in your plan."),
        bbl: None, why: Some(JsNum(why)), lease: None });
}

fn takeover_plan(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, half: &ListingHalfBuilt) -> Option<(ParcelRecord, f64, super::devplan::Plan)> {
    let rec = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl)? };
    if rec.lotArea.0 == 0.0 || rec.lotArea.0.is_nan() { return None; }
    let floors = max(1.0, round(half.floors.0));
    let coverage = max(0.08, min(0.9, half.sf.0 / max(1.0, rec.lotArea.0 * floors)));
    // planDevelopment(..., "gmp", undefined, { vested: true, shell: true, player: None }): devplan.rs reads no use bar to vest past
    let ask = super::devplan::Ask { by: Some(super::devdesk::YOU.into()), use_: half.r#use.clone(), floors, coverage, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None,
        spec: 0.5, grades: None, mix: None, shell: true, player: None };
    let plan = super::devplan::plan_development(s, p, bbl, &ask)?;
    Some((rec, floors, plan))
}

/// dev.ts takeoverEquityNeed: the equity finishing a half-built job asks of you after its construction loan.
pub fn takeover_equity_need(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, half: &ListingHalfBuilt) -> f64 {
    let Some((_, _, plan)) = takeover_plan(s, p, bbl, half) else { return 0.0 };
    let cost = takeover_price(s, bbl, half.sf.0, half.costToComplete.0, half.gcBid.map(|v| v.0)).0;
    let remaining = cost + round(cost * tb::CONTINGENCY) + plan.lease_up;
    let commitment = round(remaining * max(0.35, plan.ltc - 0.12));
    max(0.0, remaining - commitment) + round(remaining * 0.06)
}

/// dev.ts takeoverDevelopment: the stalled job becomes yours, at the cost to finish it and a slow restart.
pub fn takeover_development(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, half: &ListingHalfBuilt) { take_on(s, p, bbl, half, None); }

/// A job bought with the company that is building it. Still running, its contractor, its price, its opening month and the leases
/// signed on it all stand; its construction loan was paid off at the closing, so the work left is on a new one. Stopped, it
/// starts again as one bought with its site does.
/// Returns the equity finishing it asks of you (None: no lender can size it, and nothing has changed).
pub fn assume_job(s: &mut GameState, p: &JsMap<ParcelRecord>, j: &GameStateCityJobsItem) -> Option<f64> { take_on(s, p, &j.bbl, &super::orphans::half_built_of(j), Some(j).filter(|j| j.orphaned != Some(true))) }

fn take_on(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, half: &ListingHalfBuilt, running: Option<&GameStateCityJobsItem>) -> Option<f64> {
    if s.developments.get(bbl).is_some() { return None; }
    let (rec, floors, plan) = takeover_plan(s, p, bbl, half)?;
    let m = s.month.0;
    let done = max(0.0, min(0.95, half.progress.0));
    let (cost, bid) = if running.is_some() { (round(half.costToComplete.0), None) } else { takeover_price(s, bbl, half.sf.0, half.costToComplete.0, half.gcBid.map(|v| v.0)) };
    // the work left, and a contingency on it: what is not called on comes back at delivery
    let contingency = running.and_then(|j| j.contingency).map_or_else(|| round(cost * tb::CONTINGENCY), |v| max(0.0, round(v.0)));
    let remaining = cost + contingency + plan.lease_up;
    let (built_m, months) = match running {
        Some(j) => (max(0.0, m - j.startM.0 - j.idleM.map_or(0.0, |v| v.0)), max(1.0, j.deliverM.0 - m)),
        None => super::cityjobs::resume_months(plan.months, done),
    };
    let commitment = round(remaining * max(0.35, plan.ltc - 0.12));
    let land_basis = s.holdings.get(bbl).map_or(plan.land_basis, super::credit::cost_paid);
    let mut j = serde_json::json!({
        "bbl": bbl, "use": half.r#use, "mix": plan.mix, "sf": half.sf.0, "floors": floors,
        "costTotal": remaining, "hardCost": round(remaining * 0.8), "contract": "gmp", "landBasis": land_basis,
        "contingency": contingency, "contingencyUsed": 0, "commitment": commitment, "drawn": 0, "loanBalance": 0,
        "interestReserve": round(commitment * 0.05), "reserveUsed": 0, "leaseUpReserve": plan.lease_up,
        "equityBudget": max(0.0, remaining - commitment), "equitySpent": 0, "equityPrefunded": 0,
        "ratePct": plan.rate_pct, "lender": plan.lender,
        "startM": m, "deliverM": m + months, "baseMonths": months, "builtM": built_m, "piped": true, "signed": [], "events": 0, "setbackLog": [],
        "said": { "startM": m, "cost": round(remaining), "months": months },
    });
    if let Some((pct, years)) = abatement_at_start(&s.econ) { j["taxAbate"] = serde_json::json!({ "pct": pct, "years": years }); }
    let mut d: Development = serde_json::from_value(j).expect("takeover: a development");
    // (a firm's conversion: the building it works in)
    d.shell = s.cityJobs.iter().flatten().find(|j| j.bbl == bbl).and_then(|j| j.shell.clone());
    d.design = super::devmonth::design_of(&d.shell);
    if let Some(j) = running {
        (d.gc, d.gcBid, d.net, d.spec, d.product, d.draw, d.preletAcc) = (j.gc, j.gcBid, j.net, j.spec, j.product.clone(), j.draw, j.preletAcc);
        if let Some(mix) = &j.mix { d.mix = mix.clone(); }
        d.signed = Some(j.signed.clone().unwrap_or_default());
    }
    s.developments.set(bbl, d);
    super::devdesk::sign_yours(s, bbl, plan.spread, plan.open_spread, 0.0);
    super::lenderfile::note_construction(s, plan.lender, commitment, months);
    sign_contract_player(s, bbl, bid.as_ref());
    super::cityjobs::reschedule_supply_project(s, bbl, m + months);
    let mut cj = s.cityJobs.take().unwrap_or_default();
    cj.retain(|j| j.bbl != bbl);
    s.cityJobs = Some(cj);
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text: format!("Construction takeover · {} · {}% built, ${}M to complete, delivery {}.",
        rec.address, to_fixed(done * 100.0, 0), to_fixed(remaining / 1e6, 1), super::econ::month_label(m + months)), bbl: None, why: None, lease: None });
    Some(max(0.0, remaining - commitment) + round(remaining * 0.06))
}
