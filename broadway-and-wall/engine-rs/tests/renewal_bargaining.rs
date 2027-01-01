//! WHAT A SITTING TENANT SIGNS FOR: an early extension is the old rent and a renewal's blended, and not every tenant wants
//! one (actions/leasing.rs `blend_extend_quote`); a tenant that has signed for a rival's building goes there, and nowhere else
//! (month/devlease.rs `sign_for_job`); a counter far over what a tenant can pay gains nothing (month/respond.rs `tenant_answer`),
//! nor does an ask raised for a month (month/leasedesk.rs `renewal_post`); a renewal signed ahead outlives a sale
//! (month/streetmonth.rs `renewal_starts`); and a dearer ask never makes a household's renewal cheaper (month/households.rs `renewal_offer`).
#![cfg(feature = "typed-state")]

use engine_rs::actions::leasing::blend_extend_quote;
use engine_rs::month::{claimjob, holding, households, leasedesk, leasereads, leasingmonth, lots, rent, respond, streetmonth, tenantmkt, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

type P = JsMap<ParcelRecord>;
fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn month() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!r.starts_with("error"), "{}", &r[..r.len().min(300)]); }
fn look<R>(f: impl FnOnce(&mut GameState, &P) -> R) -> R { with_held(|s| lots::with_parcels(|p| Ok(f(s, p)))).unwrap() }
fn rec_of(s: &GameState, p: &P, b: &str) -> ParcelRecord { lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b).unwrap() }
/// The saved town at four times in its life. One of them holds some 160 renewals, and what they say as a body moves by a
/// tenth from one to the next.
const YEARS: [&[u8]; 4] = [include_bytes!("../regress/conserve-550991-m012.state.json.gz"), include_bytes!("../regress/conserve-550991-m060.state.json.gz"),
    include_bytes!("../regress/conserve-550991-m120.state.json.gz"), include_bytes!("../regress/conserve-550991-m239.state.json.gz")];
/// A town three months on, with one let building in five the player's.
fn town() -> Vec<String> { town_at(YEARS[1]) }
fn town_at(saved: &[u8]) -> Vec<String> {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(saved)), "");
    for _ in 0..3 { month(); }
    look(|s, p| {
        let m = s.month;
        s.cash = JsNum(1e9);
        let all: Vec<String> = s.econ.streetRolls.as_ref().unwrap().0.iter().filter(|(b, r)| r.t.len() > 1 && s.holdings.get(b).is_none()).map(|(b, _)| b.clone()).collect();
        let bbls: Vec<String> = all.into_iter().step_by(5).collect();
        for b in &bbls {
            let rec = rec_of(s, p, b);
            let roll = s.econ.streetRolls.as_mut().unwrap().remove(b).unwrap();
            for r in s.rivals.iter_mut() { r.bbls.retain(|x| x != b); }
            s.listings.retain(|l| l.bbl != *b);
            let grade = holding::initial_condition(&rec);
            let idx = holding::cond_idx_for_grade(s, &rec, Some(grade));
            let mut h: Holding = serde_json::from_value(serde_json::json!({ "bbl": b, "boughtM": m, "costBasis": 1e6, "loan": null, "condition": grade,
                "condIdx": idx, "tenants": [], "service": 0, "svcIdx": 0.55, "stance": 0, "plan": 1, "cfHistory": [] })).unwrap();
            h.tenants = roll.t;
            s.holdings.set(b, h);
        }
        bbls
    })
}

#[cfg_attr(test, test)]
fn an_extension_blends_the_old_rent_with_a_renewals() {
    let bbls = town();
    look(|s, p| {
        let m = s.month.0;
        let (mut asked, mut signed, mut dear, mut kept) = (0, 0, 0, 0);
        let mut at: Vec<(f64, f64, f64)> = Vec::new();
        for b in &bbls {
            let rec = rec_of(s, p, b);
            for i in 0..s.holdings.get(b).unwrap().tenants.len() {
                for (over, left) in [(0.8, 24.0), (0.98, 24.0), (1.3, 24.0), (2.2, 19.0), (2.2, 60.0)] {
                    let mut h = s.holdings.get(b).unwrap().clone();
                    let use_ = h.tenants[i].r#use.unwrap().as_str().to_string();
                    let market = holding::managed_rent_psf_yr(&rec, &s.econ, &holding::HoldView::of(&h), &use_);
                    (h.tenants[i].endM, h.tenants[i].rentPsf) = (JsNum(m + left), JsNum(market * over));
                    asked += 1;
                    let Ok(q) = blend_extend_quote(s, &rec, &h, i as f64) else { continue };
                    signed += 1;
                    if left == 24.0 || over > 2.0 { at.push((over + left / 1000.0, q.new_rent / market, q.add_m)); }
                    assert!(q.new_rent <= q.current + 1e-9 && q.add_m >= 12.0, "{}", q.name);
                    if q.current <= q.renew_at { kept += 1; assert_eq!(q.new_rent, q.current, "{} pays less than a renewal and its rent was cut", q.name); continue; }
                    assert!(q.new_rent >= q.renew_at - 0.01, "{}: ${} under a renewal at ${}", q.name, q.new_rent, q.renew_at);
                    // over the years added it saves the landlord's old rent no more than the time it has left is worth
                    if over > 2.0 && left == 19.0 {
                        dear += 1;
                        let share = left / (left + q.add_m);
                        assert!((q.new_rent - q.renew_at) / (q.current - q.renew_at) < share + 0.25, "{}: {} of {} at a renewal of {}, {} months added", q.name, q.new_rent, q.current, q.renew_at, q.add_m);
                    }
                    // the more it overpays, the longer it once signed for
                    h.tenants[i].rentPsf = JsNum(market * over * 1.5);
                    assert_eq!(blend_extend_quote(s, &rec, &h, i as f64).unwrap().add_m, q.add_m);
                }
            }
        }
        for (over, left) in [(1.3, 24.0), (2.2, 19.0), (2.2, 60.0)] {
            let mut v: Vec<f64> = at.iter().filter(|x| x.0 == over + left / 1000.0).map(|x| x.1).collect();
            v.sort_by(f64::total_cmp);
            let add: f64 = at.iter().filter(|x| x.0 == over + left / 1000.0).map(|x| x.2).sum::<f64>() / v.len().max(1) as f64;
            println!("{over} times the market, {left} months left: {} would sign, at {:.2} times it at the median, {add:.0} months more", v.len(), v.get(v.len() / 2).copied().unwrap_or(0.0));
        }
        println!("{asked} asked, {signed} would sign, {dear} far over the market, {kept} keep their rent");
        assert!(dear > 10 && kept > 10 && signed < asked, "{asked} {signed} {dear} {kept}");
    });
}

/// Tenants of the player's that sign for the rivals' buildings going up, their leases ending as each opens or a little before: the building, the job, the firm, its name.
fn poached(bbls: &[String]) -> Vec<(String, String, f64, String)> {
    look(|s, p| {
        let jobs: Vec<GameStateCityJobsItem> = s.cityJobs.iter().flatten().filter(|j| j.firmId.is_some() && j.orphaned != Some(true) && j.groundLease != Some(true) && j.deliverM.0 > s.month.0 + 3.0).cloned().collect();
        let mut out = Vec::new();
        for (n, j) in jobs.iter().enumerate() {
            for (_, h) in s.holdings.0.iter_mut() { for t in h.tenants.iter_mut().filter(|t| t.next.is_none()) { t.endM = JsNum(j.deliverM.0 + [-2.0, 3.0][n % 2]); } }
            let rec = p.get(&j.bbl).unwrap().clone();
            for i in 0..s.rivals.len() { for u in ["office", "retail", "industrial"] { claimjob::poach_for_build_to_suit(s, p, i, &rec, u, 1e6, j.deliverM.0); } }
        }
        for b in bbls { for (i, t) in s.holdings.get(b).unwrap().tenants.iter().enumerate() {
            let Some(next) = &t.next else { assert!(t.leavingFor.is_none(), "{} is said to have signed and has no lease", t.name); continue };
            assert!(blend_extend_quote(s, &rec_of(s, p, b), s.holdings.get(b).unwrap(), i as f64).is_err(), "{} has signed elsewhere and would extend", t.name);
            let papers = s.cityJobs.iter().flatten().find(|j| j.bbl == next.bbl).unwrap().signed.as_ref().unwrap();
            assert!(papers.iter().any(|x| x.name == t.name && x.sf == next.lease.sf), "the job does not count {} among its tenants", t.name);
            out.push((b.clone(), next.bbl.clone(), next.lease.fid.unwrap().0, t.name.clone()));
        } }
        // the others stay
        for (_, h) in s.holdings.0.iter_mut() { for t in h.tenants.iter_mut().filter(|t| t.next.is_none()) { t.endM = JsNum(s.month.0 + 90.0); } }
        out
    })
}
/// The town at the first of its saved years in which some of them do: one or two such buildings are going up at a time, and
/// in some years nobody of the player's wants the space.
fn town_poached() -> Vec<(String, String, f64, String)> {
    YEARS.iter().map(|y| poached(&town_at(y))).find(|x| !x.is_empty()).expect("nobody signed for a building going up, in any of the saved years")
}
/// The month in which each has left the building it was in: how many are in the one they signed for, and how many are gone from the town.
fn follow(took: &[(String, String, f64, String)]) -> (usize, usize) {
    let (mut came, mut closed, mut left) = (0, 0, took.to_vec());
    for _ in 0..40 {
        month();
        look(|s, _| left.retain(|(b, to, fid, name)| {
            let is = |t: &Tenant| t.fid.is_some_and(|f| f.0 == *fid);
            let rolls = s.econ.streetRolls.as_ref().unwrap();
            if rolls.get(to).is_some_and(|r| r.t.iter().any(is)) { came += 1; return false; }
            if s.holdings.get(b).is_some_and(|h| h.tenants.iter().any(|t| is(t) || t.name == *name)) || rolls.get(b).is_some_and(|r| r.t.iter().any(is)) { return true; }
            assert!(!s.econ.seekers.iter().flatten().any(|k| k.fid.0 == *fid && k.t.is_some()), "it signed for {to} and is looking for space again");
            closed += 1;
            false
        }));
        if left.is_empty() { break; }
    }
    println!("{} signed for a building going up: {came} moved in, {closed} closed, {} still to go", took.len(), left.len());
    assert!(left.is_empty(), "{} have not left", left.len());
    (came, closed)
}

#[cfg_attr(test, test)]
fn a_tenant_signed_for_a_rivals_building_goes_there() {
    let took = town_poached();
    assert!(follow(&took).0 > 0);
}

#[cfg_attr(test, test)]
fn it_goes_there_from_a_building_sold_meanwhile() {
    let took = town_poached();
    look(|s, _| for (b, ..) in &took {
        let Some(h) = s.holdings.remove(b) else { continue };
        s.econ.heldTenants.get_or_insert_with(JsMap::new).set(b, h.tenants);
    });
    assert!(follow(&took).0 > 0);
}

#[cfg_attr(test, test)]
fn a_building_that_will_not_open_lets_its_tenants_go() {
    let took = town_poached();
    look(|s, p| {
        for j in s.cityJobs.iter_mut().flatten() { j.orphaned = Some(true); }
        // one month from the end of its lease, and at it
        for (n, (b, _, _, name)) in took.iter().enumerate() {
            let m = s.month.0;
            for t in s.holdings.get_mut(b).unwrap().tenants.iter_mut().filter(|t| t.name == *name) { t.endM = JsNum(m + 1.0 + (n % 2) as f64); }
        }
        s.month.0 += 1.0;
        let mut sn = lots::TownSnap::new(s, p);
        leasingmonth::tick_leasing(s, p, &mut sn);
        for (b, _, _, name) in &took {
            let h = s.holdings.get(b).unwrap();
            let t = h.tenants.iter().find(|t| t.name == *name).unwrap_or_else(|| panic!("{name} went with nowhere to go"));
            assert!(t.leavingFor.is_none());
            assert!(t.next.is_some() || t.nonRenewM.is_some() || s.lois.iter().any(|l| l.bbl == *b && l.name == *name), "{name} was not asked again");
        }
    });
}

/// The town with a month of renewal letters on the desk: every tenant's lease ends in six months.
fn letters(bbls: &[String]) {
    look(|s, p| {
        for b in bbls { let m = s.month.0; for t in s.holdings.get_mut(b).unwrap().tenants.iter_mut() { t.endM = JsNum(m + 7.0); } }
        s.lois.clear();
        s.month.0 += 1.0;
        let mut sn = lots::TownSnap::new(s, p);
        leasingmonth::tick_leasing(s, p, &mut sn);
    });
}

#[cfg_attr(test, test)]
fn a_counter_out_of_reach_gains_nothing() {
    // three months' letters at each of four times in the town's life, counted together: one letter that leaves moves a
    // single month's average by a point, which is about all there is between asking 1.3 and 1.6 times the offer
    let overs = [1.0, 1.04, 1.08, 1.15, 1.3, 1.6, 2.5];
    let year = |saved: &[u8]| {
        let (mut wrote_n, mut sum, mut left) = (0, [0.0; 7], [0; 7]);
        let bbls = town_at(saved);
        for _ in 0..3 {
            letters(&bbls);
            look(|s, p| {
                // for each letter: what the tenant's last word is worth, or None where it left; a deal at once is what was asked
                let mut ask = |s: &mut GameState, l: &LOI, over: f64| -> (&'static str, f64) {
                    let was = s.clone();
                    let c = respond::Counter { rent_psf: Some(l.rentPsf.0 * over), ti_psf: Some(l.tiPsf.0), free_m: Some(l.freeM.0), bump_pct: l.bumpPct.map(|b| b.0), term_m: Some(l.termM.0), best_final: false, due: true };
                    let mut sn = lots::TownSnap::new(s, p);
                    let _ = respond::respond_loi(s, p, &mut sn, l.id.0, respond::Action::Counter, Some(c));
                    let out = match s.lois.iter().find(|x| x.id == l.id) {
                        Some(x) => ("final", x.rentPsf.0 / l.rentPsf.0),
                        None if s.holdings.get(&l.bbl).unwrap().tenants[l.tenantIdx.unwrap().0 as usize].nonRenewM.is_some() => ("left", 0.0),
                        None => ("signed", over),
                    };
                    *s = was;
                    out
                };
                let wrote: Vec<LOI> = s.lois.iter().filter(|l| l.kind == LOIKind::Renewal).cloned().collect();
                assert!(wrote.len() > 30);
                wrote_n += wrote.len();
                for (k, over) in overs.into_iter().enumerate() {
                    let got: Vec<(&str, f64)> = wrote.iter().map(|l| ask(s, l, over)).collect();
                    assert!(got.iter().all(|x| x.0 != "final" || x.1 <= (1.0 + over) / 2.0 + 0.05), "a tenant came more than halfway to {over} times its offer");
                    let n = |k: &str| got.iter().filter(|x| x.0 == k).count();
                    println!("{over} times the offer: {} signed, {} last words, {} left", n("signed"), n("final"), n("left"));
                    left[k] += n("left");
                    sum[k] += got.iter().map(|x| x.1).sum::<f64>();
                }
            });
        }
        (wrote_n, sum, left)
    };
    // (each in a thread of its own: a town is held by the thread it is loaded on)
    let read: Vec<(usize, [f64; 7], [usize; 7])> = std::thread::scope(|c| YEARS.map(|y| c.spawn(move || year(y))).map(|h| h.join().unwrap()).into());
    let (mut wrote_n, mut sum, mut left) = (0, [0.0; 7], [0; 7]);
    for (n, s, l) in read { wrote_n += n; for k in 0..7 { sum[k] += s[k]; left[k] += l[k]; } }
    let mean = sum.map(|x| x / wrote_n as f64);
    println!("rent, of the first offers: {mean:.3?}");
    // 1.3 times the offer against 1.6 and 2.5: past what most could meet halfway a higher ask gains nothing, then costs. (1.3
    // and 1.6 come out even: 1.060 and 1.058 before shop rents followed the leases signed, 1.062 and 1.064 after. One month's
    // letters had been read as 1.6 doing worse.)
    assert!(mean[5] < mean[4] + 0.01 && mean[6] < mean[4] - 0.05 && mean.iter().all(|x| *x < 1.08), "the highest ask is the best counter: {mean:?}");
    assert!(left[6] > left[3], "nobody left over an ask far out of reach: {left:?}");
}

/// WHAT CAPS A SITTING TENANT'S RENT IS THE MOVE: like space at the going rent, and what moving to it would cost. With nothing empty in town a shop
/// would pay all its sales left, two and three times the market. The same rule holds on the street, and the renewal card says it.
#[cfg_attr(test, test)]
fn no_tenant_pays_more_to_stay_than_to_move() {
    let bbls = town();
    look(|s, p| {
        let mut dv = streetmonth::DeskViews::new(p);
        let (mut over, mut said, mut none, mut shops) = (Vec::new(), Vec::new(), 0, 0);
        for b in &bbls {
            let rec = rec_of(s, p, b);
            for i in 0..s.holdings.get(b).unwrap().tenants.len() {
                let h = s.holdings.get(b).unwrap().clone();
                let mut firm = h.tenants[i].clone();
                let c = leasedesk::renewal_case(&mut s.econ, &rec, &h, &firm, s.month.0);
                let most = tenantmkt::stay_most(&s.econ, &c.use_, c.mkt, c.term_m, &firm);
                let seen = streetmonth::renewal_choices(s, &mut dv, &firm, &rec, &c).unwrap();
                assert!(seen.market == c.mkt && seen.moving > 0.0);
                said.push((seen.market + seen.moving) / most);
                assert_eq!(seen.places == 0, seen.from.is_none());
                let Ok(o) = streetmonth::renewal_for_player(s, &mut dv, &mut firm, &rec, &c) else { continue };
                assert!(o.alt.is_none() || seen.places > 0, "{} was shown {:?}, and the card says there is nothing else", firm.name, o.alt);
                let limit = o.res.unwrap();
                assert!(limit <= most + 1e-9, "{}: up to ${limit:.2}, and moving costs it ${most:.2}", firm.name);
                none += (seen.places == 0) as i32;
                if c.use_ == "retail" { shops += 1; over.push(limit / c.mkt); }
            }
        }
        over.sort_by(f64::total_cmp);
        println!("{shops} shops, limit {:.2} of the market at the median, {:.2} at the top tenth; {none} tenants with nothing else in town", over[over.len() / 2], over[over.len() * 9 / 10]);
        // what the card tells the landlord is a fair idea of the most, and not the figure itself
        said.sort_by(f64::total_cmp);
        let at = |x: f64| said[(said.len() as f64 * x) as usize];
        println!("the card's figure over the tenant's own: {:.2} at the bottom tenth, {:.2} at the median, {:.2} at the top tenth", at(0.1), at(0.5), at(0.9));
        assert!(shops > 20 && at(0.5) > 0.8 && at(0.5) < 1.25);
        // the street's own bargain is held to it too
        let stay = tenantmkt::DealSide { post: 20.0, joint: 30.0, res: 8.0 };
        assert_eq!(tenantmkt::stay_bargain(&stay, None, 14.0), 14.0);
        assert_eq!(tenantmkt::stay_bargain(&stay, None, 25.0), 20.0);
        assert_eq!(tenantmkt::stay_bargain(&stay, Some(&tenantmkt::DealSide { post: 15.0, joint: 5.0, res: 10.0 }), 16.0), 12.0);
        assert_eq!(tenantmkt::stay_bargain(&stay, None, 5.0), 5.0);
    });
}

/// The market rent in a tenant's reply is what others sign at, whatever this building asks; and a tenant on its way out is said to be, however near its lease's end.
#[cfg_attr(test, test)]
fn your_own_ask_is_not_the_market() {
    let bbls = town();
    letters(&bbls);
    look(|s, p| {
        let (mut walked, mut going) = (0, 0);
        for l in s.lois.clone().iter().filter(|l| l.kind == LOIKind::Renewal) {
            let (was, rec) = (s.clone(), rec_of(s, p, &l.bbl));
            s.holdings.get_mut(&l.bbl).unwrap().stance = Some(JsNum(3.75));
            let h = s.holdings.get(&l.bbl).unwrap().clone();
            let signs = rent::use_rent_psf_yr(&rec, &s.econ, h.condition.as_str(), l.r#use.unwrap().as_str(), h.condIdx.map(|c| c.0));
            let c = respond::Counter { rent_psf: Some(l.rentPsf.0 * 9.0), best_final: true, ..Default::default() };
            let mut sn = lots::TownSnap::new(s, p);
            let said = respond::respond_loi(s, p, &mut sn, l.id.0, respond::Action::Counter, Some(c)).unwrap();
            let r = &s.leaseReplies.as_ref().unwrap()[0];
            assert!((r.marketPsf.0 - signs).abs() < 0.006, "{said} Others sign at ${signs:.2}, and the reply calls ${} the market", r.marketPsf.0);
            walked += 1;
            let i = l.tenantIdx.unwrap().0;
            let h = s.holdings.get(&l.bbl).unwrap();
            if h.tenants[i as usize].nonRenewM.is_some() {
                going += 1;
                let why = blend_extend_quote(s, &rec, h, i).err().unwrap();
                assert!(why.contains("is leaving"), "{why}");
            }
            *s = was;
        }
        assert!(walked > 20 && going > 20, "{walked} {going}");
    });
}

#[cfg_attr(test, test)]
fn an_ask_raised_for_a_month_is_no_news_to_a_sitting_tenant() {
    let bbls = town();
    look(|s, p| {
        for b in &bbls {
            let rec = rec_of(s, p, b);
            let u = leasedesk::leasable_uses(&rec)[0].clone();
            let mut h = s.holdings.get(b).unwrap().clone();
            let at = |h: &Holding| leasedesk::renewal_post(&s.econ, &rec, h, &u).0;
            let (posted, before) = (|h: &Holding| leasereads::current_ask_psf_yr(&rec, &s.econ, h, &u), at(&h));
            leasedesk::ask_changes(&mut h);
            h.stance = Some(JsNum(1.25));
            assert!((posted(&h) / before - 1.1).abs() < 1e-6 && (at(&h) - before).abs() < 1e-6, "{b}: raised today, it is asked of the tenant today");
            leasedesk::ask_stood(&mut h, 1.0);
            assert!(at(&h) > before && at(&h) < before * 1.02);
            for _ in 0..60 { leasedesk::ask_stood(&mut h, 1.0); }
            assert!(h.stanceSeen.is_none() && (at(&h) / before - 1.1).abs() < 1e-6, "a raise that stands is never asked of the tenant");
            // a cut counts at once
            leasedesk::ask_changes(&mut h);
            h.stance = Some(JsNum(0.0));
            assert!((at(&h) - before).abs() < 1e-6);
            leasedesk::ask_stood(&mut h, 1.0);
            assert!(h.stanceSeen.is_none());
            // put down and up again on one day, it is as it was
            for st in [-0.625, 0.0] { leasedesk::ask_changes(&mut h); h.stance = Some(JsNum(st)); }
            assert!((at(&h) - before).abs() < 1e-6);
        }
    });
}

#[cfg_attr(test, test)]
fn a_renewal_signed_ahead_starts_in_its_month_with_the_next_owner() {
    let bbls = town();
    // three months from now each first tenant's renewal starts: a dearer rent, and a third of the room given back by every other one
    let sold: Vec<(String, f64, f64, f64, f64)> = look(|s, _| bbls.iter().enumerate().filter_map(|(n, b)| {
        let (m, mut h) = (s.month.0, s.holdings.remove(b).unwrap());
        let t = h.tenants.iter_mut().find(|t| t.fid.is_some() && t.sf.0 > 3000.0)?;
        (t.next, t.nonRenewM, t.nonRenewWhy, t.leavingFor, t.freeUntilM) = (None, None, None, None, None);
        // (its yearly raise falls outside these months)
        (t.startM, t.rentM, t.endM) = (JsNum(m - 18.0), None, JsNum(m + 63.0));
        let (rent, sf) = (t.rentPsf.0, if n % 2 == 0 { t.sf.0 } else { (t.sf.0 * 0.67).round() });
        t.renewal = Some(serde_json::from_value(serde_json::json!({ "fromM": m + 3.0, "rentPsf": rent + 1.0, "sf": sf, "bumpPct": 2.5, "freeM": 0 })).unwrap());
        let out = (b.clone(), t.fid.unwrap().0, rent, t.sf.0, sf);
        s.econ.heldTenants.get_or_insert_with(JsMap::new).set(b, h.tenants);
        Some(out)
    }).collect());
    let mut seen = [0, 0];
    for n in 1..=4 {
        month();
        look(|s, _| for (b, fid, rent, was, sf) in &sold {
            let Some(t) = s.econ.streetRolls.as_ref().unwrap().get(b).and_then(|r| r.t.iter().find(|t| t.fid.is_some_and(|f| f.0 == *fid))) else { continue };
            // (a firm with a third less room than it had can want half as much again, and takes what is free beside it the month after)
            let grew = n > 3 && t.sf.0 + 1.0 > *sf * 1.5;
            let want = if n < 3 { (*rent, *was, true) } else { (*rent + 1.0, if grew { t.sf.0 } else { *sf }, false) };
            assert_eq!((t.rentPsf.0, t.sf.0, t.renewal.is_some()), want, "{} at {b}, {n} months after the sale", t.name);
            seen[(n >= 3) as usize] += 1;
        });
    }
    println!("{} sold, {seen:?} months read", sold.len());
    assert!(seen[0] > 20 && seen[1] > 20);
}

#[cfg_attr(test, test)]
fn a_dearer_ask_never_makes_a_renewal_cheaper() {
    town();
    look(|s, p| {
        let flats: Vec<(String, FlatRoll)> = s.econ.flatRolls.as_ref().unwrap().0.iter().filter(|(b, r)| r.occ.0 > 0.0 && s.holdings.get(b).is_none()).map(|(b, r)| (b.clone(), r.clone())).step_by(10).collect();
        for (b, _) in &flats {
            let rec = rec_of(s, p, b);
            let grade = holding::initial_condition(&rec);
            let mut was = 0.0;
            for step in 0..=5 {
                let stance = step as f64 * 0.5;
                let mut h: Holding = serde_json::from_value(serde_json::json!({ "bbl": b, "boughtM": s.month, "costBasis": 1e6, "loan": null, "condition": grade, "tenants": [],
                    "stance": stance, "cfHistory": [], "occ": 0.9 })).unwrap();
                // two months' wait at the market's rent, and at a dearer one what the town's renters make of it (13 to 1)
                let wait = 2.0 * (1.0_f64 + 0.08 * stance).powf(13.0);
                h.flats = Some(serde_json::from_value(serde_json::json!({ "occ": 0, "m": s.month, "at": 0.9, "in": 0, "out": 0, "yes": 0, "fm": wait })).unwrap());
                let psf = households::held_renewal_psf(s, &rec, &h).unwrap();
                assert!(psf >= was - 0.01, "{b}: {}% over the market offers ${psf:.2} to stay, and less over offered ${was:.2}", step * 4);
                was = psf;
            }
        }
        assert!(flats.len() > 5);
    });
}

/// THE CARD'S RANGE, from the offer to the market rent and a move: 4 in 10 tenants have offered all they would pay, and 1 in 5 would
/// pay the top (src/ui/panels/LoiNegotiate.tsx says so in those words).
#[cfg_attr(test, test)]
fn the_range_on_the_card_is_true() {
    let (mut of, mut at_offer, mut at_top) = (0.0, 0.0, 0.0);
    for saved in YEARS {
        let bbls = town_at(saved);
        look(|s, p| {
            let mut dv = streetmonth::DeskViews::new(p);
            for b in &bbls {
                let rec = rec_of(s, p, b);
                for i in 0..s.holdings.get(b).unwrap().tenants.len() {
                    let h = s.holdings.get(b).unwrap().clone();
                    let mut firm = h.tenants[i].clone();
                    let c = leasedesk::renewal_case(&mut s.econ, &rec, &h, &firm, s.month.0);
                    let seen = streetmonth::renewal_choices(s, &mut dv, &firm, &rec, &c).unwrap();
                    let Ok(o) = streetmonth::renewal_for_player(s, &mut dv, &mut firm, &rec, &c) else { continue };
                    let (offer, most, top) = (o.bid * c.post, o.res.unwrap(), seen.market + seen.moving);
                    assert!(most >= offer - 0.01, "{} offers ${offer:.2} and would pay ${most:.2}", firm.name);
                    if top <= offer { continue; }
                    of += 1.0;
                    at_offer += (most <= offer * 1.01) as i32 as f64;
                    at_top += (most >= top) as i32 as f64;
                }
            }
        });
    }
    println!("{of} renewals: {:.2} have offered their most, {:.2} would pay the top", at_offer / of, at_top / of);
    assert!(of > 400.0 && (0.33..0.47).contains(&(at_offer / of)) && (0.13..0.27).contains(&(at_top / of)));
}

fn main() {}

/// A lease can be extended until its renewal starts, and not after: no month with neither, none with both.
#[cfg_attr(test, test)]
fn a_lease_is_extended_until_its_renewal_starts() {
    let bbls = town();
    let too_late = |why: &str| why.starts_with("Early extension needs");
    let at = |left: f64| look(|s, p| {
        let mut out = Vec::new();
        for b in &bbls {
            let rec = rec_of(s, p, b);
            let h = s.holdings.get(b).unwrap();
            for (i, t) in h.tenants.iter().enumerate() {
                if t.endM.0 - s.month.0 == left && t.renewal.is_none() { out.push((b.clone(), t.name.clone(), blend_extend_quote(s, &rec, h, i as f64).err())); }
            }
        }
        out
    });
    // every lease seven months from its end
    look(|s, _| { let m = s.month.0; for b in &bbls { for t in s.holdings.get_mut(b).unwrap().tenants.iter_mut() { t.endM = JsNum(m + 7.0); } } });
    let open = at(7.0);
    assert!(open.len() > 20 && open.iter().all(|x| !x.2.as_deref().is_some_and(too_late)), "{open:?}");
    month();
    let shut = at(6.0);
    assert!(shut.len() > 20 && shut.iter().all(|x| x.2.is_some()), "{shut:?}");
    let asked = look(|s, _| shut.iter().filter(|(b, name, _)| {
        let h = s.holdings.get(b).unwrap();
        let i = h.tenants.iter().position(|t| t.name == *name).unwrap();
        h.tenants[i].nonRenewM.is_some() || s.lois.iter().any(|l| l.bbl == *b && l.tenantIdx.map(|v| v.0) == Some(i as f64))
    }).count());
    assert!(asked * 10 > shut.len() * 9, "{asked} of {} asked about renewing", shut.len());
}
