//! WHAT EACH BUILDING PROJECT MADE, PART BY PART, competitors' and a player's in the same town and months: the land, the
//! works, the letting budget, the interest, the fees, the months to approve, build, let and sell, the partners and the
//! price (FINDINGS_BUILDERS.md). A project starts when its site is signed for or its ground is broken, and ends at its sale,
//! or is read a year after it opens. Plays a town tools/month-bench.mjs wrote and writes one line of JSON a project;
//! tools/projects.mjs sums them.
//!   projects <town dir> <years> <out.jsonl> [play]
//! `play`: a player buys lots that pay, builds the scheme the Build desk rates best and sells it the month it opens (`play=let`:
//! once it is 85% let, or 18 months old), by the game's own actions. Its rows have who = "you".
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("projects needs --features typed-state"); }

#[cfg(feature = "typed-state")]
fn main() { run::main() }

#[cfg(feature = "typed-state")]
mod run {
    use engine_rs::month::{appraise, claimjob, credit, devplan, firmbills, firmplans, holding, landclose, lots, mark, maturities::Town, mind, room, seller, streetmonth, value, with_held};
    use engine_rs::state::types::*;
    use engine_rs::state::JsNum;
    use serde_json::{json, Value};
    use std::collections::{BTreeMap, HashSet};
    use std::io::Write;

    fn v(x: Option<JsNum>) -> f64 { x.map_or(0.0, |x| x.0) }
    /// One project's lines, in the money of its day.
    #[derive(Clone, Default)]
    struct Proj {
        x: BTreeMap<&'static str, f64>, who: String, kind: String, bbl: String, use_: String, end: &'static str, route: &'static str,
        jv: Option<RivalJvsEntry>, taxed: [f64; 2], tax_at: [f64; 2], own_basis: f64, loan: f64, why: String,
    }
    impl Proj {
        fn add(&mut self, k: &'static str, a: f64) { *self.x.entry(k).or_insert(0.0) += a; }
        fn set(&mut self, k: &'static str, a: f64) { self.x.insert(k, a); }
        fn get(&self, k: &str) -> f64 { self.x.get(k).copied().unwrap_or(0.0) }
        fn has(&self, k: &str) -> bool { self.x.contains_key(k) }
        fn line(&self, price: f64) -> String {
            let mut o = serde_json::Map::new();
            for (k, a) in &self.x { o.insert((*k).into(), json!(a)); }
            for (k, a) in [("who", &self.who), ("kind", &self.kind), ("bbl", &self.bbl), ("use", &self.use_), ("why", &self.why)] { o.insert(k.into(), json!(a)); }
            o.insert("end".into(), json!(self.end)); o.insert("route".into(), json!(self.route)); o.insert("price0".into(), json!(price));
            Value::Object(o).to_string()
        }
    }
    fn plan_into(pr: &mut Proj, u: &devplan::Plan) {
        for (k, a) in [("planCost", u.cost_total), ("planHard", u.hard_cost), ("planSoft", u.soft_cost + u.demo), ("planContingency", u.contingency), ("planLeaseUp", u.lease_up), ("planForgone", u.lease_up_forgone),
            ("planReserve", u.interest_reserve), ("planPoints", u.points_cost), ("planNoi", u.stab_noi), ("planYield", u.exit_yield), ("planMonths", u.months), ("planHurdle", u.hurdle_ratio), ("planEquity", u.equity),
            ("planLoan", u.commitment), ("planLand", u.land_basis), ("planLtc", u.ltc), ("planRate", u.rate_pct)] { pr.set(k, a); }
    }
    fn act(name: &str, args: Value) -> Result<String, String> {
        let r = engine_rs::iface_act(name, &args.to_string());
        let head = r.split('\u{1}').next().unwrap_or("").to_string();
        if r.starts_with("error") { return Err(head); }
        let h: Value = serde_json::from_str(&head).unwrap_or(Value::Null);
        match h.get("err").and_then(Value::as_str) { Some(e) => Err(e.to_string()), None => Ok(r) }
    }
    /// The Build desk's best scheme for the lot at this land price, on its hurdle, within the money.
    fn scheme(s: &GameState, bbl: &str, basis: Option<f64>, money: f64) -> Option<(devplan::Plan, &'static str, f64)> {
        lots::with_parcels(|p| {
            let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl)?;
            let kr = engine_rs::month::land::rec_of(&rec, &s.econ)?;
            let mut best: Option<(devplan::Plan, &'static str, f64)> = None;
            for (ki, use_) in engine_rs::month::appr::BUILT_CLASSES.iter().enumerate() {
                let cov = 0.7f64.min(engine_rs::land::value::MAX_COVERAGE[ki]);
                let top = engine_rs::land::max_floors_for(&kr, cov, ki);
                for fl in [40.0, 25.0, 16.0, 10.0, 6.0, 4.0, 3.0, 2.0, 1.0] {
                    if fl > top { continue; }
                    let ask = devplan::Ask { use_: use_.to_string(), floors: fl, coverage: cov, cost_mult: None, bts: None, land_basis: basis, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false, player: Some(Default::default()) };
                    let Some(u) = devplan::plan_development(s, p, bbl, &ask) else { continue };
                    if !(u.hurdle_ratio >= 1.05) || u.equity + u.points_cost + 0.12 * u.cost_total > money { continue; }
                    if best.as_ref().is_none_or(|b| u.hurdle_ratio > b.0.hurdle_ratio) { best = Some((u, *use_, cov)); }
                }
            }
            best
        })
    }
    /// What the firm's own log last said of a deed it no longer has.
    fn why_lost(s: &GameState, r: &Rival, b: &str) -> String {
        if r.failedM.is_some() { return format!("firm failed: {}", r.endReason.as_ref().map_or("", |x| x.as_str())); }
        let l = s.firmLog.iter().flatten().rev().find(|e| e.bbl.as_deref() == Some(b) && e.firmId == r.id && e.m.0 >= s.month.0 - 1.0);
        let c = s.comps.iter().flatten().rev().find(|c| c.bbl == *b);
        format!("{} | {}", l.map_or("", |e| e.text.as_str()), c.map_or(String::new(), |c| format!("{} {} {}", s.month.0 - c.m.0, c.seller, c.price.0)))
    }
    fn is_land(s: &GameState, bbl: &str) -> bool { lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl).is_some_and(|r| r.class == AssetClass::Land || !(r.bldgArea.0 > 0.0))) }
    fn held<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }

    pub fn main() {
        let a: Vec<String> = std::env::args().skip(1).collect();
        let (dir, years, out) = (&a[0], a[1].parse::<usize>().expect("years"), &a[2]);
        let play = a.get(3).map(|x| x.as_str());
        let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
        assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
        assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
        assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
        let mut file = std::fs::File::create(out).unwrap();
        let mut open: BTreeMap<(String, String), Proj> = BTreeMap::new();
        let mut tried: BTreeMap<String, f64> = BTreeMap::new();
        let price_of = |s: &GameState| v(s.econ.priceLevel).max(1e-9) * s.econ.cpi.map_or(1.0, |x| x.0);
        let price0 = held(|s| price_of(s));
        held(|s| s.autoLeaseNew = Some(true));
        let mut year: BTreeMap<String, f64> = BTreeMap::new();
        let mut dead: HashSet<String> = held(|s| s.rivals.iter().filter(|r| r.failedM.is_some()).map(|r| r.id.clone()).collect());
        let mut refusals: BTreeMap<String, usize> = BTreeMap::new();
        for _ in 0..years * 12 {
            if play.is_some() { you(&mut open, &mut tried, &mut refusals, play == Some("play=let")); }
            // what the month is about to change: each firm's scheme as it will be priced on the day it starts, and what each open
            // project has taken in and what its sale would be taxed
            held(|s| lots::with_parcels(|p| {
                let s = &*s;
                let m1 = s.month.0 + 1.0;
                for pl in s.cityPlans.iter().flatten() {
                    let Some(f) = pl.firmId.clone().filter(|f| !f.is_empty()) else { continue };
                    let key = (f.clone(), pl.bbl.clone());
                    let pr = open.entry(key).or_insert_with(|| {
                        let r = s.rivals.iter().find(|r| r.id == f);
                        let mut x = Proj { who: f.clone(), kind: r.map_or("?".into(), |r| mind::mind_of(s, r).capital.as_str().to_string()), bbl: pl.bbl.clone(), use_: pl.r#use.clone(), end: "open", route: "signed", ..Default::default() };
                        x.set("signM", pl.decidedM.0); x.set("dealt", if r.is_some_and(|r| r.bornM.0 <= 0.0) { 1.0 } else { 0.0 });
                        x
                    });
                    if let Some(c) = &pl.contract { pr.set("land", landclose::signed_for(c).0); pr.set("deposit", landclose::signed_for(c).1); }
                    pr.set("breakM", pl.breakM.0);
                    if pl.breakM.0 <= m1 {
                        if let Some(u) = devplan::underwrite_development(s, p, &pl.bbl, &pl.r#use, pl.floors.0, pl.plate.0, pl.contract.as_ref().map(|c| c.price.0), 0.0, None, pl.spec.0, Some(pl.ltc.0)) { plan_into(pr, &u.plan); }
                    }
                }
                let town = Town::new(s, p);
                for ((f, b), pr) in open.iter_mut() {
                    let Some(r) = s.rivals.iter().find(|r| r.id == *f) else { continue };
                    if let Some(l) = r.deedCf.as_ref().and_then(|d| d.get(b)) { pr.set("ox", v(l.ox)); }
                    // (what it collects this month, as month/rivalbook.rs `rival_money` marks it: no ledger keeps a deed's rent on its own)
                    if r.bbls.contains(b) {
                        let rent = town.read(s, |lp, recs, _| recs(b).map_or(0.0, |rec| { let a = mark::mark_asset(s, lp, r, &rec, false); a.cash.unwrap_or(a.noi) }));
                        pr.add("ni", rent / 12.0);
                    }
                    pr.jv = r.jvs.as_ref().and_then(|j| j.get(b)).cloned();
                    pr.loan = s.cityLoans.as_ref().and_then(|l| l.get(b)).filter(|x| x.obligorId == r.id).map_or(0.0, |x| x.balance.0);
                    if pr.has("openM") && r.bbls.contains(b) {
                        town.read(s, |lp, recs, _| {
                            let Some(rec) = recs(b) else { return };
                            let mk = mark::mark_value(s, lp, r, &rec, false).max(1.0);
                            pr.tax_at = [0.8 * mk, 1.5 * mk];
                            pr.taxed = pr.tax_at.map(|px| seller::gains_tax_on(s, lp, r, b, Some(&rec), px));
                            pr.own_basis = seller::deed_cost(r, b, true);
                        });
                    }
                }
            }));
            let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
            assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
            held(|s| { s.gameOver = engine_rs::state::Nullable::Null; });
            let mut done: Vec<((String, String), Proj)> = Vec::new();
            held(|s| lots::with_parcels(|p| {
                let s = &*s;
                let m = s.month.0;
                let price = price_of(s) / price0;
                // the jobs under way
                let mut live: HashSet<(String, String)> = HashSet::new();
                for j in s.cityJobs.iter().flatten() {
                    let Some(f) = j.firmId.clone().filter(|f| !f.is_empty()) else { continue };
                    let key = (f.clone(), j.bbl.clone());
                    live.insert(key.clone());
                    let Some(r) = s.rivals.iter().find(|r| r.id == f) else { continue };
                    let pr = open.entry(key).or_insert_with(|| {
                        let mut x = Proj { who: f.clone(), kind: mind::mind_of(s, r).capital.as_str().to_string(), bbl: j.bbl.clone(), use_: j.r#use.clone(), end: "open", route: "own", ..Default::default() };
                        x.set("dealt", if r.bornM.0 <= 0.0 { 1.0 } else { 0.0 });
                        x
                    });
                    if j.startM.0 <= 0.0 { pr.route = "before"; }
                    if !pr.has("startM") {
                        pr.set("startM", j.startM.0); pr.set("sf", j.sf.0); pr.set("floors", j.floors.0); pr.set("price", price); pr.set("abate", s.econ.gov.as_ref().and_then(|g| g.policy.abate.val()).map_or(0.0, |a| a.pct.0));
                        pr.set("redev", if j.site.is_none() && s.built.get(&j.bbl).is_some() { 1.0 } else { 0.0 });
                        if !pr.has("planCost") {
                            // (a firm's own site: the plan as the desk prices it today, scaled to what the job signed for)
                            let cov = j.sf.0 / j.floors.0.max(1.0) / p.get(&j.bbl).map_or(1.0, |x| x.lotArea.0).max(1.0);
                            if let Some(u) = devplan::underwrite_development(s, p, &j.bbl, &j.r#use, j.floors.0, cov, None, 0.0, j.product.as_deref(), 0.5, None) { plan_into(pr, &u.plan); }
                        }
                        let site = v(j.site);
                        let k = if pr.get("planCost") > 0.0 { (v(j.cost) - site) / pr.get("planCost") } else { 1.0 };
                        for q in ["planCost", "planHard", "planSoft", "planLeaseUp", "planForgone"] { let y = pr.get(q); pr.set(q, y * k); }
                        if !pr.has("land") { pr.set("land", if site > 0.0 { site } else { pr.get("planLand") }); }
                        if site > 0.0 { pr.set("land", site); }
                        pr.set("site", site); pr.set("budget", v(j.cost) - site); pr.set("contingency", v(j.contingency)); pr.set("commitment", v(j.commitment));
                        // (the letting budget kept for the letting, and the lender's fee it paid as it started)
                        if v(j.letting) > 0.0 { pr.set("kept", 1.0); pr.set("fee", pr.get("planPoints") * v(j.commitment) / pr.get("planLoan").max(1.0) / 1.12); }
                        pr.set("niPre", pr.get("ni"));
                    }
                    pr.set("cost", engine_rs::month::cityjobs::job_cost_now(j) - pr.get("site")); pr.set("deliverM", j.deliverM.0); pr.set("spent", v(j.spent));
                    if j.orphaned == Some(true) { if pr.end != "stopped" { pr.end = "stopped"; pr.set("stopM", m); } continue; }
                    let rate = v(j.ratePct) / 1200.0;
                    pr.add("interest", v(j.debt) * rate / (1.0 + rate)); pr.set("debt", v(j.debt));
                    if let Some(jv) = r.jvs.as_ref().and_then(|x| x.get(&j.bbl)) { pr.set("lp", jv.lp.0); }
                }
                let planned: HashSet<(String, String)> = s.cityPlans.iter().flatten().filter_map(|pl| Some((pl.firmId.clone()?, pl.bbl.clone()))).collect();
                let town = Town::new(s, p);
                for (key, pr) in open.iter_mut() {
                    let (f, b) = key;
                    if f.starts_with("you") { continue; }
                    let Some(r) = s.rivals.iter().find(|r| r.id == *f) else { pr.end = "gone"; done.push((key.clone(), pr.clone())); continue };
                    let has = r.bbls.contains(b);
                    if has { if let Some(x) = s.cityLoans.as_ref().and_then(|l| l.get(b)).filter(|x| x.obligorId == r.id) { pr.add(if pr.has("openM") { "interestOpen" } else { "interestLot" }, x.balance.0 * x.ratePct.0 / 1200.0); } }
                    let sale = s.comps.iter().flatten().rev().take_while(|c| c.m.0 >= m).find(|c| c.bbl == *b && c.m.0 == m && c.seller == r.name);
                    if pr.has("startM") && !live.contains(key) && !pr.has("openM") {
                        if has && s.built.get(b).is_some_and(|x| x.bldgArea.0 > 0.0) { pr.set("openM", m); pr.set("niBuild", pr.get("ni")); pr.set("oxBuild", pr.get("ox")); pr.end = "opened"; }
                        else if pr.end == "stopped" { done.push((key.clone(), pr.clone())); continue; }
                        else { pr.end = "lost"; pr.why = why_lost(s, r, b); done.push((key.clone(), pr.clone())); continue; }
                    }
                    if !pr.has("startM") && !planned.contains(key) {
                        if !pr.has("dropM") { pr.set("dropM", m); pr.end = if has { "kept lot" } else { "walked" }; }
                        if !has { if let Some(c) = sale { pr.set("salePx", c.price.0); pr.end = "lot sold"; } pr.set("endM", m); done.push((key.clone(), pr.clone())); }
                        continue;
                    }
                    if !pr.has("openM") { if !pr.has("startM") && !has && pr.has("dropM") { done.push((key.clone(), pr.clone())); } continue; }
                    let age = m - pr.get("openM");
                    if has {
                        if age == 0.0 || age == 12.0 || age == 24.0 {
                            town.read(s, |lp, recs, _| if let Some(rec) = recs(b) {
                                let mk = mark::mark_asset(s, lp, r, &rec, true);
                                let k = if age == 0.0 { ["v0", "noi0", "occ0"] } else if age == 12.0 { ["v12", "noi12", "occ12"] } else { ["v24", "noi24", "occ24"] };
                                pr.set(k[0], mk.v); pr.set(k[1], mk.noi); pr.set(k[2], mk.occ.unwrap_or(f64::NAN));
                            });
                            if age == 12.0 { for (k, q) in [("ni12", "ni"), ("ox12", "ox"), ("int12", "interestOpen")] { let y = pr.get(q); pr.set(k, y); } }
                        }
                        if let Some(l) = s.listings.iter().find(|l| l.bbl == *b) { if !pr.has("listM") { pr.set("listM", m); pr.set("ask", l.ask.0); if l.distress == Some(true) || l.reason.is_some_and(|x| x.as_str() != "voluntary") { pr.set("forced", 1.0); } } }
                    } else {
                        pr.set("endM", m);
                        if let Some(c) = sale {
                            let px = c.price.0;
                            let t = |x: f64| if pr.tax_at[1] > pr.tax_at[0] { (pr.taxed[0] + (pr.taxed[1] - pr.taxed[0]) * (x - pr.tax_at[0]) / (pr.tax_at[1] - pr.tax_at[0])).max(0.0) } else { 0.0 };
                            let (tax, costs) = (t(px), firmplans::street_sale_cost(px, s));
                            let net = px - pr.loan.min(px) - tax - costs;
                            let out = seller::jv_lp_take(pr.jv.as_ref(), net, m);
                            for (k, a) in [("salePx", px), ("saleCost", costs), ("saleTax", tax), ("lpOut", out), ("basisShare", pr.own_basis), ("mv", v(c.mv))] { pr.set(k, a); }
                            if let Some(j) = pr.jv.clone() { pr.set("lp", j.lp.0); pr.set("gp", j.gp.0); }
                            pr.end = "sold";
                        } else { pr.end = "lost"; pr.why = why_lost(s, r, b); }
                        done.push((key.clone(), pr.clone()));
                    }
                }
                for r in s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none() && m % 12.0 == 0.0) {
                    let mi = mind::mind_of(s, r);
                    if mi.build == BuildMode::None { continue; }
                    let jobs: Vec<_> = s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true)).collect();
                    let row = json!({ "firm": r.id, "kind": mi.capital.as_str(), "m": m, "dealt": r.bornM.0 <= 0.0, "price": price, "nav": v(r.aum) - r.debt.0 + r.cash.0, "aum": v(r.aum), "debt": r.debt.0, "cash": r.cash.0, "land": v(r.markLand), "noi": v(r.markNoi),
                        "idx": r.record.as_ref().map_or(1.0, |x| x.idx.0), "ga": 12.0 * firmbills::office_cost_monthly(s, r, v(r.aum)), "team": 12.0 * firmbills::dev_team_cost_monthly(s, firmbills::managers(s, r)), "int": 12.0 * firmbills::monthly_service(s, r).0,
                        "jobs": jobs.len(), "jobCost": jobs.iter().map(|j| v(j.cost)).sum::<f64>(), "plans": planned.iter().filter(|k| k.0 == r.id).count(), "n": r.bbls.len(), "share": room::sponsor_share_of(s, r), "ltv": mi.ltvTarget.0, "tax": v(r.taxPaid) });
                    writeln!(file, "{row}").unwrap();
                }
            }));
            held(|s| {
                let (m, price) = (s.month.0, price_of(s) / price0);
                let mut add = |k: String, x: f64| *year.entry(k).or_default() += x;
                for j in s.cityJobs.iter().flatten().filter(|j| j.startM.0 == m) { add(format!("starts.{}", j.r#use), 1.0); add(format!("startSf.{}", j.r#use), j.sf.0); add("starts".into(), 1.0); }
                for c in s.comps.iter().flatten().filter(|c| c.m.0 == m && c.cls != "land") { add("sales".into(), 1.0); if c.distress == Some(true) || c.forced == Some(true) { add("forced".into(), 1.0); } }
                for r in &s.rivals { if r.failedM.is_some() && dead.insert(r.id.clone()) { let e = r.endReason.map_or("other", |e| e.as_str()); add(format!("end.{e}"), 1.0); add("ended".into(), 1.0); } if r.bornM.0 == m { add("founded".into(), 1.0); } }
                let (mut all, mut late) = (0.0, 0.0);
                for (_, l) in s.cityLoans.iter().flat_map(|x| &x.0) { all += l.balance.0; if v(l.arrearsMs) >= 1.0 { late += l.balance.0; } }
                if all > 0.0 { add("late".into(), 100.0 * late / all / 12.0); }
                if m % 12.0 == 0.0 {
                    let mut row = std::mem::take(&mut year);
                    for k in engine_rs::month::appr::BUILT_CLASSES {
                        row.insert(format!("vac.{k}"), 100.0 * s.econ.cityVac.get(k).map_or(0.0, |x| x.0));
                        row.insert(format!("rent.{k}"), s.econ.history.last().and_then(|h| h.rent.as_ref()).and_then(|r| r.get(k)).map_or(0.0, |x| x.0) / price);
                        row.insert(format!("stock.{k}"), s.econ.stock.get(k).map_or(0.0, |x| x.0));
                    }
                    let mut top: Vec<(f64, bool)> = s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none()).map(|r| (v(r.aum) - r.debt.0 + r.cash.0, r.bornM.0 > 0.0)).collect();
                    top.sort_by(|a, b| b.0.total_cmp(&a.0));
                    let all: f64 = top.iter().map(|x| x.0.max(0.0)).sum();
                    row.insert("newInTop5".into(), top.iter().take(5).filter(|x| x.1).count() as f64);
                    row.insert("largest".into(), 100.0 * top.first().map_or(0.0, |x| x.0) / all.max(1.0));
                    row.insert("newShare".into(), 100.0 * top.iter().filter(|x| x.1).map(|x| x.0.max(0.0)).sum::<f64>() / all.max(1.0));
                    row.insert("firms".into(), top.len() as f64);
                    row.insert("year".into(), m / 12.0);
                    writeln!(file, "{}", json!({ "town": row })).unwrap();
                }
            });
            for (key, pr) in done { open.remove(&key); if pr.end != "sold-you" { writeln!(file, "{}", pr.line(price0)).unwrap(); } }
        }
        for (_, pr) in open { writeln!(file, "{}", pr.line(price0)).unwrap(); }
        held(|s| { eprintln!("{dir} {years} years, taxes {:.2}M cash {:.2}M nw {:.2}M {refusals:?}", s.taxesPaid.0 / 1e6, s.cash.0 / 1e6, s.nwHistory.last().map_or(0.0, |x| x.0) / 1e6); });
        let _ = (appraise::conveyed_value, claimjob::deal_pitch, holding::physical_occ, value::freehold_value);
    }

    /// The player's month, before it runs.
    fn you(open: &mut BTreeMap<(String, String), Proj>, tried: &mut BTreeMap<String, f64>, no: &mut BTreeMap<String, usize>, let_first: bool) {
        let no = std::cell::RefCell::new(no);
        let refuse = |what: &str, e: String| { let k: String = format!("{what}: {e}").chars().filter(|c| !c.is_ascii_digit() && !"$,.".contains(*c)).take(70).collect(); *no.borrow_mut().entry(k).or_insert(0) += 1; };
        let m = held(|s| s.month.0);
        let price = held(|s| v(s.econ.priceLevel).max(1e-9) * s.econ.cpi.map_or(1.0, |x| x.0));
        // letters: a tenant at 88% of the market or better
        let lois: Vec<Value> = held(|s| s.lois.iter().map(|l| json!(l.id)).collect());
        for id in lois { let _ = act("respondLOI", json!([id, "accept", true])); }
        // what has happened to its projects since last month
        let mine: Vec<String> = open.iter().filter(|(k, _)| k.0 == "you").map(|(k, _)| k.1.clone()).collect();
        for b in mine {
            let key = ("you".to_string(), b.clone());
            let gone = held(|s| {
                let pr = open.get_mut(&key).unwrap();
                if let Some(d) = s.developments.get(&b) {
                    pr.set("cost", d.costTotal.0 - v(d.leaseUpReserve) - (d.contingency.0 - d.contingencyUsed.0).max(0.0)); pr.set("interest", d.reserveUsed.0); pr.set("deliverM", d.deliverM.0); pr.set("debt", d.loanBalance.0);
                    return false;
                }
                let cf = |s: &GameState| s.deedCf.as_ref().and_then(|d| d.get(&b)).map(|l| (l.cf.iter().skip(1).step_by(2).map(|x| x.0).sum::<f64>(), v(l.ox)));
                match s.holdings.get(&b).cloned() {
                    Some(h) => {
                        if !pr.has("openM") { pr.set("openM", v(h.deliveredM)); pr.end = "opened"; }
                        if let Some((net, ox)) = cf(s) { pr.set("cf", net); pr.set("ox", ox); }
                        if let Nullable::Val(l) = &h.loan { pr.set("loan", l.balance.0); pr.add("interestOpen", l.balance.0 * l.ratePct.0 / 1200.0); }
                        let age = m - pr.get("openM");
                        if age == 0.0 || age == 12.0 {
                            let vv = lots::with_parcels(|p| { let mut dv = streetmonth::DeskViews::new(p); credit::owned_holding_value(s, &mut dv, p, &mut lots::TownSnap::new(s, p), &h) });
                            pr.set(if age == 0.0 { "v0" } else { "v12" }, vv);
                        }
                        false
                    }
                    None => {
                        let e = s.exits.iter().rev().find(|e| e.bbl == b);
                        if let Some(e) = e { pr.set("salePx", e.price.0); pr.set("endM", e.soldM.0); pr.set("gain", e.gain.0); pr.set("equityIn", v(e.equityIn)); pr.set("equityOut", v(e.equityOut)); pr.end = "sold"; if e.forced == Some(true) { pr.set("forced", 1.0); } } else { pr.end = "lost"; }
                        pr.set("saleCost", firmplans::street_sale_cost(pr.get("salePx"), s));
                        true
                    }
                }
            });
            if gone { let mut pr = open.remove(&key).unwrap(); pr.set("closed", 1.0); let n = (format!("you#{m}"), b.clone()); open.insert(n, pr); }
        }
        // for sale the month it opens, or once let; an offer at 92% of its value or better is taken, after a year 80%
        let sell: Vec<(String, f64, f64, bool, bool, bool)> = held(|s| {
            let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).filter(|h| s.developments.get(&h.bbl).is_none()).collect();
            hs.into_iter().map(|h| {
                let vv = lots::with_parcels(|p| { let mut dv = streetmonth::DeskViews::new(p); credit::owned_holding_value(s, &mut dv, p, &mut lots::TownSnap::new(s, p), &h) });
                let land = is_land(s, &h.bbl);
                let sf: f64 = h.tenants.iter().map(|t| t.sf.0).sum();
                let full = lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &h.bbl).map_or(1.0, |r| lots::rentable_sf(&r))).max(1.0);
                let flats = v(h.occ);
                (h.bbl.clone(), vv, m - h.deliveredM.unwrap_or(h.boughtM).0, land, h.sale.is_some(), sf / full >= 0.85 || flats >= 0.85)
            }).collect()
        });
        for (b, vv, age, land, on, full) in sell {
            let floor = if age > 12.0 { 0.8 } else { 0.92 };
            if on { let _ = act("setSaleInstructions", json!([b, { "acceptAtOrAbove": (vv * floor).round() }])); continue; }
            if (land && age > 24.0) || (!land && (!let_first || (full && age >= 6.0) || age >= 18.0)) {
                if let Err(e) = act("listForSale", json!([b, (vv * 1.02).round(), "marketed", { "acceptAtOrAbove": (vv * floor).round() }])) { refuse("list", e); }
            }
        }
        // its own lots, then listed ones, then two owners a month
        let jobs = |s: &GameState| s.developments.0.len();
        let spare = |s: &GameState| s.cash.0 - s.developments.0.iter().map(|(_, d)| (d.equityBudget.0 - d.equitySpent.0).max(0.0)).sum::<f64>() - 250_000.0 * price.min(4.0);
        let most = held(|s| 3 + ((s.nwHistory.last().map_or(s.cash.0, |x| x.0) / 5e6 / price) as usize).min(5));
        let start = |open: &mut BTreeMap<(String, String), Proj>, b: &str, land: f64, route: &'static str| {
            let Some((u, use_, cov)) = held(|s| scheme(s, b, None, spare(s))) else { return false };
            let c0 = held(|s| s.cash.0);
            match act("startDevelopment", json!([b, use_, u.floors, cov, "gmp"])) {
                // (the plans went to the city, and the lot waits for them)
                Ok(_) if held(|s| s.developments.get(b).is_none()) => false,
                Ok(_) => held(|s| {
                    let mut pr = Proj { who: "you".into(), kind: "you".into(), bbl: b.to_string(), use_: use_.into(), end: "open", route, ..Default::default() };
                    plan_into(&mut pr, &u);
                    pr.set("land", land); pr.set("signM", m); pr.set("startM", m); pr.set("sf", u.sf); pr.set("floors", u.floors); pr.set("price", price); pr.set("budget", u.cost_total);
                    pr.set("points", c0 - s.cash.0 - u.equity_at_close);
                    open.insert(("you".into(), b.to_string()), pr);
                    true
                }),
                Err(e) => { refuse("start", e); false }
            }
        };
        let own: Vec<(String, f64)> = held(|s| s.holdings.0.iter().filter(|(_, h)| s.developments.get(&h.bbl).is_none() && h.sale.is_none() && h.deliveredM.is_none()).map(|(_, h)| (h.bbl.clone(), credit::cost_paid(h))).collect());
        for (b, paid) in own { if held(|s| is_land(s, &b) && jobs(s) < most) { start(open, &b, paid, "bought"); } }
        if held(|s| jobs(s) >= most || spare(s) < 150_000.0 * price) { return; }
        let listed: Vec<(String, f64)> = held(|s| {
            let cash = spare(s);
            let l: Vec<(String, f64)> = s.listings.iter().filter(|l| l.halfBuilt.is_none() && l.ask.0 < 0.6 * cash && tried.get(&l.bbl).is_none_or(|t| *t < m - 6.0) && s.holdings.get(&l.bbl).is_none()).map(|l| (l.bbl.clone(), l.ask.0)).collect();
            l.into_iter().filter(|(b, _)| is_land(s, b)).collect()
        });
        let mut good: Vec<(String, f64, f64)> = Vec::new();
        for (b, ask) in listed { tried.insert(b.clone(), m); if let Some((u, _, _)) = held(|s| scheme(s, &b, Some(ask * 1.03), spare(s) - ask * 1.03)) { good.push((b, ask, u.hurdle_ratio)); } }
        good.sort_by(|a, b| b.2.total_cmp(&a.2));
        for (b, _, _) in good {
            if held(|s| jobs(s) >= most) { break; }
            match act("buyListing", json!([b, "cash", 1])) { Ok(_) => { if let Some(paid) = held(|s| s.holdings.get(&b).map(credit::cost_paid)) { start(open, &b, paid, "listed"); } } Err(e) => refuse("buy", e) }
        }
        let cold: Vec<String> = held(|s| lots::with_parcels(|p| {
            let on: HashSet<&str> = s.listings.iter().map(|l| l.bbl.as_str()).collect();
            let all: Vec<&String> = p.0.iter().filter(|(b, r)| r.lotArea.0 > 2000.0 && !on.contains(b.as_str()) && s.holdings.get(b).is_none() && engine_rs::state::firm_of(&s.rivals, b).is_none() && s.built.get(b).map_or(r.class == AssetClass::Land, |x| !(x.bldgArea.0 > 0.0)) && tried.get(b).is_none_or(|t| *t < m - 24.0)).map(|(b, _)| b).collect();
            if all.is_empty() { return Vec::new(); }
            (0..4).map(|i| all[(m as usize * 7919 + i * 104_729) % all.len()].clone()).collect()
        }));
        for b in cold {
            if held(|s| jobs(s) >= most) { break; }
            tried.insert(b.clone(), m);
            if act("approachOwner", json!([b])).is_err() { continue; }
            let Some(ask) = held(|s| s.approaches.get(&b).and_then(|a| a.ask).map(|x| x.0)) else { continue };
            if ask > held(|s| 0.6 * spare(s)) || held(|s| scheme(s, &b, Some(ask * 1.03), spare(s) - ask * 1.03)).is_none() { continue; }
            match act("buyOffMarket", json!([b, "cash", 1])) { Ok(_) => { if let Some(paid) = held(|s| s.holdings.get(&b).map(credit::cost_paid)) { start(open, &b, paid, "called"); } } Err(e) => refuse("call", e) }
        }
    }
    use engine_rs::state::Nullable;
}
