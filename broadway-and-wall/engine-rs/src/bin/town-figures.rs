//! A TOWN'S FIGURES BY YEAR, WITH NOBODY PLAYING: what a change to the firms does to building, empty lots, rents, vacancy,
//! prices, sales, loans, failures and jobs, and what its leases do: the share of the space at a lease end that is let on to
//! the same firm (`stay`: what it gives back does not count,
//! a firm that shops around and stays counts as staying), lease lengths, free months and what tenants pay. `Small` is a
//! building whose whole space of the use is under the 2,000 feet a suite is cut to: how many, the share empty, the share that stays. Plays a town tools/month-bench.mjs wrote (`month-bench new` deals it), and
//! writes one line of JSON a year; tools/town-figures.mjs plays many towns and puts two builds side by side.
//!   town-figures <town dir> <years> <out.jsonl> [<out>.lands]
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("town-figures needs --features typed-state"); }

/// A building for sale, as its months on the market leave it: its first ask and its last, the firms that opened talks on
/// it, the most any of them would pay and the most any offered.
#[cfg(feature = "typed-state")]
#[derive(Default)]
struct Listed { listed: f64, term: f64, first: f64, last: f64, reserve: f64, read: f64, cls: &'static str, why: &'static str, forced: bool, firm: bool, bidders: f64, top: f64, offer: f64 }

/// LAND, WITH NOBODY PLAYING, a line of JSON each (the fifth argument names the file): every lot sold, with its price a foot
/// and what the desk said of it the month before; every building sold with its site; each quarter the districts' reading;
/// every lot and every site in January, and the loans on land.
#[cfg(feature = "typed-state")]
fn land_lines(s: &engine_rs::state::types::GameState, out: &mut impl std::io::Write, before: &mut std::collections::HashMap<String, serde_json::Value>) {
    use engine_rs::month::{appraise, land, lots, value};
    use engine_rs::state::types::*;
    use serde_json::json;
    let Some(mk) = land::market_of(&s.econ) else { return };
    let (cx, lp, m) = (engine_rs::land::Ctx::new(&mk), value::LandPx::new(&s.econ, Some(&mk)), s.month.0);
    let cpi = s.econ.cpi.map_or(1.0, |x| x.0);
    let reals = cpi * s.econ.priceLevel.map_or(1.0, |x| x.0);
    let of = |rec: &ParcelRecord| {
        let kr = land::rec_of(&appraise::bare_lot(rec), &s.econ)?;
        let mut open = kr.clone(); open.kept = None;
        let r = engine_rs::land::land_read_whole(&open, &cx);
        let g = kr.ground.max(0.05).min(1.0);
        Some(json!({ "d": rec.district, "lot": rec.lotArea.0, "score": rec.demandScore.0, "farC": kr.far_comm, "farR": kr.far_res, "ground": g, "kept": lp.psf(rec) / reals, "evidence": r.psf / reals,
            "inc": r.income / reals, "builder": r.builder / reals, "holder": r.holder / reals, "sales": r.sales / reals, "w": r.sales_w }))
    };
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        for c in s.comps.iter().flatten().filter(|c| c.m.0 == m) {
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, &c.bbl) else { continue };
            let forced = c.forced == Some(true) || c.distress == Some(true);
            if c.cls == "land" {
                writeln!(out, "{}", json!({ "t": "lot", "m": m, "bbl": c.bbl, "psf": c.psf.0 / reals, "mark": c.mark.map(|v| v.0 / reals), "inc": c.inc.map(|v| v.0 / reals), "forced": forced, "off": c.offMarket == Some(true), "was": before.get(&c.bbl), "now": of(&rec), "buyer": c.buyer })).unwrap();
            } else if rec.class != AssetClass::Land {
                writeln!(out, "{}", json!({ "t": "bldg", "m": m, "bbl": c.bbl, "cls": c.cls, "px": c.price.0 / reals, "mv": c.mv.map(|v| v.0 / reals), "sf": c.sf.0, "forced": forced, "was": before.get(&c.bbl), "now": of(&rec), "site": lp.site(&rec) / reals })).unwrap();
            }
        }
        if m % 3.0 == 0.0 { writeln!(out, "{}", json!({ "t": "desk", "m": m, "comps": s.econ.landComps, "share": s.econ.siteShare, "fit": s.econ.landSales.as_ref().map(|f| f.b.clone()) })).unwrap(); }
        let year = m % 12.0 == 0.0;
        if year {
            let (mut n, mut bal, mut late) = (0.0, 0.0, 0.0);
            for (_, l) in s.cityLoans.iter().flat_map(|x| &x.0) { if l.klass == "land" { n += 1.0; bal += l.balance.0; if l.arrearsMs.map_or(0.0, |v| v.0) >= 1.0 { late += l.balance.0; } } }
            writeln!(out, "{}", json!({ "t": "loans", "m": m, "n": n, "bal": bal / reals, "late": late / reals })).unwrap();
        }
        before.clear();
        for (b, _) in &p.0 {
            if s.merged.as_ref().is_some_and(|m| m.get(b).is_some_and(|x| !x.is_empty())) { continue; }
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
            let stands = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
            let listed = s.listings.iter().any(|l| l.bbl == *b);
            if !(year && !stands || listed || year && stands && rec.bldgArea.0 < 0.5 * rec.lotArea.0) { continue; }
            let Some(mut x) = of(&rec) else { continue };
            if stands { let grade = engine_rs::month::flats::grade_of(s, &rec); x["ap"] = json!(appraise::conveyed_value(s, &lp, &rec, false, None) / reals); x["earns"] = json!(value::income_value_as_is(&rec, &s.econ, grade, None) / reals); x["site"] = json!(lp.site(&rec) / reals); x["sf"] = json!(rec.bldgArea.0); }
            if year { let mut y = x.clone(); y["t"] = json!(if stands { "site" } else { "read" }); y["m"] = json!(m); y["bbl"] = json!(b); writeln!(out, "{y}").unwrap(); }
            before.insert(b.clone(), x);
        }
    });
}

#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::month::{appr::BUILT_CLASSES, appraise, bidround, dealview, firmplans, flats, land, lots, value, with_held};
    use engine_rs::state::types::*;
    use engine_rs::state::JsNum;
    use std::collections::{BTreeMap, HashMap, HashSet};
    use std::io::Write;
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, years, out) = (&a[0], a[1].parse::<usize>().expect("years"), &a[2]);
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    let mut file = std::fs::File::create(out).unwrap();
    let mut lands = a.get(3).filter(|f| f.ends_with(".lands")).map(|f| std::io::BufWriter::new(std::fs::File::create(f).unwrap()));
    let mut lots_before = HashMap::new();
    let v = |x: Option<JsNum>| x.map_or(0.0, |x| x.0);
    let median = |mut x: Vec<f64>| { x.sort_by(f64::total_cmp); if x.is_empty() { f64::NAN } else { x[x.len() / 2] } };
    // how each lot a firm holds came to it: signed for as a site (landclose.rs), bought some other way, or held at the start
    let mut route: HashMap<String, &'static str> = HashMap::new();
    let mut dead: HashSet<String> = HashSet::new();
    // the leases that ended and wait for the firm's answer: (its firm, building) -> feet, use, the month it ended
    let mut ending: BTreeMap<(u64, String), (f64, &'static str, f64)> = BTreeMap::new();
    let on_street = |s: &GameState| -> Vec<(u64, String, f64, &'static str, f64, f64, f64, f64)> {
        s.econ.streetRolls.iter().flat_map(|r| r.0.iter()).flat_map(|(b, r)| r.t.iter().filter_map(move |t| {
            let k = t.r#use.map_or("office", |u| u.as_str());
            Some((t.fid?.0 as u64, b.to_string(), t.sf.0, k, t.startM.0, t.endM.0, t.freeUntilM.map_or(0.0, |x| x.0), t.rentPsf.0))
        })).collect()
    };
    with_held(|s| { for r in &s.rivals { if r.failedM.is_some() { dead.insert(r.id.clone()); } } Ok(()) }).unwrap();
    // what happens to each building put up for sale by an owner nobody is forcing (one line each in <out>.listings), the
    // loans already seen, and what each building was worth and earned a year ago
    let mut open: BTreeMap<String, Listed> = BTreeMap::new();
    let mut fates = std::fs::File::create(format!("{out}.listings")).unwrap();
    let mut asks = std::io::BufWriter::new(std::fs::File::create(format!("{out}.asks")).unwrap());
    // every firm that closes (one line each in <out>.ends): why, its kind of money, its age, the most buildings it held
    let mut ends = std::fs::File::create(format!("{out}.ends")).unwrap();
    let mut most: HashMap<String, usize> = HashMap::new();
    let mut loans: HashSet<(String, u64, bool)> = HashSet::new();
    let mut worth: HashMap<String, (&'static str, f64, f64, f64, f64)> = HashMap::new();
    // who holds each building, by the kind of money behind the firm (a private owner or a lender has no entry), as of last month
    let holders_of = |s: &GameState| -> HashMap<String, String> {
        s.rivals.iter().filter(|r| r.failedM.is_none()).flat_map(|r| { let k = r.mind.as_ref().map_or("none", |m| m.capital.as_str()); r.bbls.iter().map(move |b| (b.to_string(), k.to_string())) }).collect()
    };
    let mut held: HashMap<String, String> = HashMap::new();
    // every building sale (one line each in <out>.sales): who sold it and to whom, why, for what, and how long it was held
    let mut deals = std::fs::File::create(format!("{out}.sales")).unwrap();
    let firm_row = |s: &GameState, r: &Rival| serde_json::json!({ "id": r.id, "capital": r.mind.as_ref().map_or("none", |m| m.capital.as_str()), "plan": r.mind.as_ref().and_then(|m| m.holdYears.val()).map(|v| v.0),
        "builder": r.builderProf.is_some(), "ends": r.fundEndM.map(|v| v.0), "age": s.month.0 - r.bornM.0, "n": r.bbls.len(), "cash": r.cash.0, "debt": r.debt.0 });
    type Owned = (String, f64, bool, serde_json::Value);
    let owners_of = |s: &GameState| -> HashMap<String, Owned> {
        s.rivals.iter().filter(|r| r.failedM.is_none()).flat_map(|r| { let row = firm_row(s, r); r.bbls.iter().map(move |b| (b.to_string(), (r.id.clone(),
            r.heldSince.as_ref().and_then(|h| h.get(b)).map_or(r.bornM.0, |v| v.0), r.deliveredM.as_ref().is_some_and(|d| d.get(b).is_some()), row.clone()))) }).collect()
    };
    let mut owned: HashMap<String, Owned> = HashMap::new();
    let mut since: HashMap<String, f64> = HashMap::new();
    with_held(|s| {
        owned = owners_of(s);
        lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); for (b, _) in &p.0 { if let Some(m) = engine_rs::month::listings::deed_basis_month(s, p, &mut snap, b) { since.insert(b.clone(), m); } } });
        Ok(())
    }).unwrap();
    let jumps = std::env::var_os("BW_JUMPS").is_some();
    let mut seen_v: HashMap<String, (f64, f64, &'static str, f64, f64)> = HashMap::new();
    with_held(|s| { held = holders_of(s); Ok(()) }).unwrap();
    for _ in 0..years {
        let mut sum: BTreeMap<&str, f64> = BTreeMap::new();
        let (mut psf, mut land_psf): (Vec<f64>, Vec<f64>) = Default::default();
        let (mut of_ask, mut waits, mut ltvs, mut priv_ltvs): (Vec<f64>, Vec<f64>, Vec<f64>, Vec<f64>) = Default::default();
        let (mut lent, mut lent_on) = (0.0, 0.0);
        let (mut more, mut over_mark): (BTreeMap<String, f64>, Vec<f64>) = Default::default();
        // by use: feet at a lease end, of them staying; new leases, their feet, months and free months; the same of renewals
        let mut lease: BTreeMap<&'static str, [f64; 10]> = BTreeMap::new();
        let mut small: BTreeMap<&'static str, [f64; 2]> = BTreeMap::new();
        // (its feet of each use, read at the year's start)
        let mut whole: HashMap<(String, &'static str), f64> = HashMap::new();
        // each building put up for sale by choice this year: its first ask over its appraisal, and once it is off the market
        // the most a buyer in talks would pay over its last ask
        let (mut ask_mark, mut top_ask): (Vec<f64>, Vec<f64>) = Default::default();
        // by use: feet let to new firms this year and the rent on them, before inflation
        let mut struck: BTreeMap<&'static str, [f64; 2]> = BTreeMap::new();
        with_held(|s| {
            let s = &*s;
            lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                for (b, _) in s.econ.streetRolls.iter().flat_map(|r| r.0.iter()) {
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                    for k in ["office", "retail", "industrial"] { let x = lots::use_rentable_sf(&rec, k); if x > 0.0 { whole.insert((b.to_string(), k), x); } }
                }
            });
            Ok(())
        }).unwrap();
        for _ in 0..12 {
            let mut was: HashMap<(u64, String), f64> = HashMap::new();
            with_held(|s| {
                let next = s.month.0 + 1.0;
                for (f, b, sf, k, _, end, _, _) in on_street(s) {
                    if end <= next { ending.entry((f, b.clone())).or_insert((sf, k, next)); }
                    was.insert((f, b), end);
                }
                Ok(())
            }).unwrap();
            let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
            assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
            with_held(|s| {
                let m = s.month.0;
                // (nobody plays: the run goes on)
                s.gameOver = engine_rs::state::Nullable::Null;
                if let Some(f) = &mut lands { land_lines(s, f, &mut lots_before); }
                let price = v(s.econ.priceLevel).max(1e-9) * s.econ.cpi.map_or(1.0, |x| x.0);
                let looking: HashSet<u64> = s.econ.seekers.iter().flatten().map(|k| k.fid.0 as u64).collect();
                let failed: HashSet<u64> = s.econ.streetFailed.iter().flatten().filter(|x| x.why == Some(EconStreetFailedItemWhy::Dark)).filter_map(|x| Some(x.fid?.0 as u64)).collect();
                let now: HashMap<(u64, String), (f64, f64)> = on_street(s).into_iter().map(|(f, b, sf, k, start, end, free, rent)| {
                    let key = (f, b);
                    let old = was.get(&key).copied();
                    let l = lease.entry(k).or_default();
                    let free = (free - m).max(0.0);
                    if old.is_none() && start == m { l[2] += 1.0; l[3] += end - start - free; l[4] += free; let x = struck.entry(k).or_default(); x[0] += sf; x[1] += sf * rent / price; }
                    // (a firm that shops around gets six months more on the lease it has, and a firm's name stays on the list meanwhile)
                    if old.is_some_and(|o| o <= m) && end > m && !looking.contains(&key.0) { l[5] += 1.0; l[6] += end - m - free; l[7] += free; }
                    (key, (end, sf))
                }).collect();
                ending.retain(|key, (sf, k, _)| {
                    let l = lease.entry(*k).or_default();
                    let tiny = whole.get(&(key.1.clone(), *k)).is_some_and(|x| *x < 2000.0);
                    match now.get(key) {
                        Some((end, keeps)) if *end > m && !looking.contains(&key.0) => { l[0] += *sf; l[1] += keeps.min(*sf); l[8] += 1.0; l[9] += 1.0; if tiny { let x = small.entry(*k).or_default(); x[0] += 1.0; x[1] += 1.0; } false }
                        Some(_) => true,
                        // closed for good, not a choice
                        None if failed.contains(&key.0) => false,
                        None => { l[0] += *sf; l[8] += 1.0; if tiny { small.entry(*k).or_default()[0] += 1.0; } false }
                    }
                });
                // (asked for, since it values every building every month) how far an unchanged building's appraisal moves in a month
                if jumps {
                    let mk = land::market_of(&s.econ).expect("a land market");
                    let lp = value::LandPx::new(&s.econ, Some(&mk));
                    lots::with_parcels(|p| {
                        let mut snap = lots::TownSnap::new(s, p);
                        let mut now = HashMap::new();
                        for (b, _) in &p.0 {
                            if s.merged.as_ref().is_some_and(|m| m.get(b).is_some_and(|x| !x.is_empty())) { continue; }
                            let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                            if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
                            let grade = flats::grade_of(s, &rec);
                            let v = value::asset_value(&lp, &rec, &s.econ, grade, None);
                            let stand = value::income_value_as_is(&rec, &s.econ, grade, None);
                            let lot = lp.value(&rec);
                            if let Some((v0, a0, g0, st0, l0)) = seen_v.get(b) { if *a0 == rec.bldgArea.0 && *g0 == grade && *v0 > 0.0 && v > 0.0 {
                                let d = engine_rs::fmath::log(v / v0).abs();
                                *more.entry("jumpOf".into()).or_default() += 1.0;
                                if d > 0.15 && *st0 > 0.0 && engine_rs::fmath::log(stand / st0).abs() < 0.05 { *more.entry("jumpLand".into()).or_default() += 1.0; }
                                if d > 0.15 { *more.entry("jump15".into()).or_default() += 1.0; }
                                if d > 0.40 { *more.entry("jump50".into()).or_default() += 1.0; }
                                let w = more.entry("jumpWorst".into()).or_default(); *w = w.max(100.0 * (engine_rs::fmath::exp(d) - 1.0));
                            } }
                            now.insert(b.clone(), (v, rec.bldgArea.0, grade, stand, lot));
                        }
                        seen_v = now;
                    });
                }
                let now_held = holders_of(s);
                for c in s.comps.iter().flatten().filter(|c| c.m.0 == m && c.cls != "land") {
                    let (from, to) = (held.get(&c.bbl).map_or("private", |x| x.as_str()), now_held.get(&c.bbl).map_or("private", |x| x.as_str()));
                    *more.entry(format!("soldBy.{from}")).or_default() += 1.0;
                    *more.entry(format!("boughtBy.{to}")).or_default() += 1.0;
                    let forced = c.distress == Some(true) || c.forced == Some(true);
                    let why = open.get(&c.bbl).map_or("not listed", |o| o.why);
                    *more.entry(format!("soldFor.{}", if forced { "forced" } else { why })).or_default() += 1.0;
                    let o = open.get(&c.bbl);
                    let was = owned.get(&c.bbl);
                    let to = s.rivals.iter().find(|r| r.failedM.is_none() && r.bbls.iter().any(|b| **b == *c.bbl)).map(|r| firm_row(s, r));
                    let from_m = was.map(|w| w.1).or_else(|| since.get(&c.bbl).copied());
                    writeln!(deals, "{}", serde_json::json!({ "m": m, "bbl": c.bbl, "cls": c.cls, "sf": c.sf.0, "price": c.price.0 / price, "mv": c.mv.map(|x| x.0 / price), "forced": forced, "why": why, "off": c.offMarket == Some(true),
                        "held": from_m.map(|x| m - x), "built": was.is_some_and(|w| w.2), "seller": was.map(|w| &w.3), "buyer": to, "reserve": o.map(|o| o.reserve / price), "read": o.map(|o| o.read / price), "first": o.map(|o| o.first / price), "wait": o.map(|o| m - o.listed) })).unwrap();
                    since.insert(c.bbl.clone(), m);
                    if let Some(mv) = c.mv { if mv.0 > 0.0 && !forced { over_mark.push(100.0 * c.price.0 / mv.0); } }
                }
                held = now_held;
                owned = owners_of(s);
                for (id, n) in s.rivals.iter().map(|r| (&r.id, r.bbls.len())) { let e = most.entry(id.clone()).or_insert(0); *e = (*e).max(n); }
                for r in s.rivals.iter().filter(|r| r.failedM.is_some() && !dead.contains(&r.id)) {
                    writeln!(ends, "{}", serde_json::json!({ "m": m, "why": r.endReason.map_or("other", |e| e.as_str()), "capital": r.mind.as_ref().map_or("none", |m| m.capital.as_str()), "builder": r.builderProf.is_some(), "born": r.bornM.0, "most": most.get(&r.id),
                        "distributed": r.distributed.map_or(0.0, |v| v.0) / price, "last": r.career.iter().flatten().last().map(|c| c.text.clone()) })).unwrap();
                }
                for r in &s.rivals { if r.failedM.is_some() && !dead.contains(&r.id) { *more.entry(format!("end.{}", r.endReason.map_or("other", |e| e.as_str()))).or_default() += 1.0; } }
                let mut add = |k: &'static str, x: f64| *sum.entry(k).or_default() += x;
                for c in s.comps.iter().flatten().filter(|c| c.m.0 == m) {
                    let forced = c.distress == Some(true) || c.forced == Some(true);
                    if c.cls == "land" { add("landSales", 1.0); if c.psf.0 > 0.0 { land_psf.push(c.psf.0 / price); } }
                    else { add("sales", 1.0); if forced { add("forced", 1.0); } if c.psf.0 > 0.0 && !forced { psf.push(c.psf.0 / price); } }
                }
                for l in s.firmLog.iter().flatten().filter(|l| l.m.0 == m) {
                    let Some(b) = &l.bbl else { continue };
                    if l.text.starts_with("Repositioning") {
                        let r = s.rivals.iter().find(|r| r.id == l.firmId).and_then(|r| r.mind.as_ref());
                        add(if r.is_some_and(|m| m.r#box.plans.contains(&PlanKind::Reposition)) { "worksOther" } else { "worksFunds" }, 1.0);
                    }
                    if l.text.starts_with("Did not start") { add("notStarted", 1.0); }
                    if l.text.starts_with("Failed a loan test") { add("testFailed", 1.0); }
                    if l.text.ends_with("to pass its test") { add("testCured", 1.0); }
                    if l.text.starts_with("Walked from the contract") { add("walked", 1.0); }
                    if l.kind == FirmMove::Buy { let site = l.text.contains("to build on"); if site { add("sitesBought", 1.0); } route.insert(b.clone(), if site { "site" } else { "market" }); }
                }
                for j in s.cityJobs.iter().flatten().filter(|j| j.startM.0 == m) { add("starts", 1.0); add("startSf", j.sf.0); if j.r#use == "multifamily" { add("flatsStarts", 1.0); } }
                for j in s.cityJobs.iter().flatten().filter(|j| j.startM.0 == m) { *more.entry(format!("startSf.{}", j.r#use)).or_default() += j.sf.0; }
                add("signed", s.cityPlans.iter().flatten().filter(|p| p.decidedM.0 == m).count() as f64);
                for r in &s.rivals { if r.failedM.is_some() && dead.insert(r.id.clone()) { add("failed", 1.0); } if r.bornM.0 == m { add("founded", 1.0); } }
                let (mut all, mut late, mut bad) = (0.0, 0.0, 0.0);
                for (_, l) in s.cityLoans.iter().flat_map(|x| &x.0) { all += l.balance.0; if v(l.arrearsMs) >= 1.0 { late += l.balance.0; } if l.dflt == Some(true) || v(l.arrearsMs) >= 3.0 || l.status == CityLoanStatus::Workout { bad += l.balance.0; } }
                if all > 0.0 { add("late", 100.0 * late / all / 12.0); add("default", 100.0 * bad / all / 12.0); }
                // the buildings for sale: those that left the market this month, sold or not, then what is on it now
                let on: HashMap<&str, &Listing> = s.listings.iter().map(|l| (l.bbl.as_str(), l)).collect();
                let gone: Vec<String> = open.iter().filter(|(b, o)| on.get(b.as_str()).is_none_or(|l| l.listedM.0 != o.listed)).map(|(b, _)| b.clone()).collect();
                for b in gone {
                    let o = open.remove(&b).unwrap();
                    let sale = s.comps.iter().flatten().find(|c| c.m.0 == m && c.bbl == b);
                    if s.holdings.get(&b).is_some() { continue; }
                    if !o.forced {
                        if o.top > 0.0 { top_ask.push(100.0 * o.top / o.last); }
                        add("listEnded", 1.0);
                        if let Some(c) = sale { add("listSold", 1.0); of_ask.push(100.0 * c.price.0 / o.first); waits.push(m - o.listed); }
                    }
                    let price = sale.map(|c| c.price.0);
                    writeln!(fates, "{}", serde_json::json!({ "bbl": b, "cls": o.cls, "why": o.why, "firm": o.firm, "forced": o.forced, "listed": o.listed, "end": m, "term": o.term, "first": o.first, "last": o.last, "reserve": o.reserve, "read": o.read, "bidders": o.bidders, "top": o.top, "offer": o.offer, "sold": price })).unwrap();
                }
                for l in &s.listings {
                    let Some(rec) = lots::with_parcels(|p| lots::resolve_rec_only(p, s, &l.bbl)) else { continue };
                    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
                    let forced = l.distress == Some(true) || l.receiverFor.is_some();
                    *more.entry("onMarket".into()).or_default() += 1.0 / 12.0;
                    if !forced && !open.contains_key(&l.bbl) {
                        let mk = land::market_of(&s.econ).expect("a land market");
                        let mark = engine_rs::month::tape::market_appraisal_as(s, &value::LandPx::new(&s.econ, Some(&mk)), &rec, &l.bbl, None);
                        if mark > 0.0 { ask_mark.push(100.0 * l.ask.0 / mark); }
                    }
                    if !open.contains_key(&l.bbl) { *more.entry(format!("listed.{}", if forced { "forced" } else { l.reason.map_or("none", |r| r.as_str()) })).or_default() += 1.0; }
                    let o = open.entry(l.bbl.clone()).or_insert_with(|| Listed { listed: l.listedM.0, first: l.ask.0, cls: rec.class.as_str(), forced, firm: l.sellerId.is_some(), why: l.reason.map_or("", |r| r.as_str()), ..Default::default() });
                    (o.last, o.reserve, o.read, o.term) = (l.ask.0, v(l.reserve), v(l.read), l.expiresM.0 - l.listedM.0);
                }
                // what each building an owner chose to sell asks, beside its appraisal that month, and in its first month beside
                // the best and the second best that the town's firms would pay and can (one line each in <out>.asks)
                {
                    let mk = land::market_of(&s.econ);
                    let lp = value::LandPx::new(&s.econ, mk.as_ref());
                    lots::with_parcels(|p| {
                        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
                        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
                        for l in &s.listings {
                            if l.distress == Some(true) || l.receiverFor.is_some() || l.reason == Some(ListingReason::Maturity) || l.halfBuilt.is_some() { continue; }
                            let Some(rec) = recs(&l.bbl).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0) else { continue };
                            let ap = appraise::conveyed_value(s, &lp, &rec, false, None);
                            let mut line = serde_json::json!({ "m": m, "bbl": l.bbl, "cls": rec.class.as_str(), "firm": l.sellerId.is_some(), "listed": l.listedM.0, "ask": l.ask.0, "ap": ap });
                            if l.listedM.0 == m {
                                let lot = mk.as_ref().and_then(|mk| firmplans::lot_of(s, &rec, mk));
                                let li = bidround::RoundListing { bbl: l.bbl.clone(), ask: l.ask.0, floor: Some(0.0), ..Default::default() };
                                let mut pays: Vec<f64> = bidround::bid_round(s, &lp, &recs, &rec, &li, lot.as_ref(), None).0.iter().map(|b| b.max.min(b.afford)).collect();
                                pays.sort_by(|a, b| b.total_cmp(a));
                                line["best"] = pays.first().copied().unwrap_or(0.0).into();
                                line["next"] = pays.get(1).copied().unwrap_or(0.0).into();
                            }
                            writeln!(asks, "{line}").unwrap();
                        }
                    });
                }
                for (_, n) in s.negs.iter().flat_map(|x| &x.0) {
                    let Some(o) = open.get_mut(&n.bbl).filter(|o| n.via == NegotiationVia::Listing && n.t0.0 >= o.listed && n.buyer.get("k").is_some_and(|k| k == "firm")) else { continue };
                    if n.t0.0 == m { o.bidders += 1.0; }
                    o.top = o.top.max(n.r#priv.as_ref().and_then(|p| p.W).map_or(0.0, |w| w.0));
                    o.offer = n.offers.iter().filter(|x| x.by == NegOfferBy::Buyer).fold(o.offer, |a, x| a.max(x.price.0));
                }
                // the loans written this month on standing buildings, a firm's and a private owner's
                for (b, l) in s.cityLoans.iter().flat_map(|x| &x.0) {
                    if l.klass != "construction" && l.klass != "land" && l.origValue.0 > 0.0 && loans.insert((b.clone(), l.originM.0.to_bits(), true)) && l.originM.0 == m { ltvs.push(100.0 * l.balance.0 / l.origValue.0); lent += l.balance.0; lent_on += l.origValue.0; }
                }
                for (b, l) in s.streetLoans.iter().flat_map(|x| &x.0) {
                    if l.value.0 > 0.0 && loans.insert((b.clone(), l.originM.0.to_bits(), false)) && l.originM.0 == m { priv_ltvs.push(100.0 * l.balance.0 / l.value.0); }
                }
                add("officeJobSf", s.cityJobs.iter().flatten().filter(|j| j.r#use == "office" && !j.orphaned.unwrap_or(false)).map(|j| j.sf.0).sum::<f64>() / 12.0);
                // the firms' loans whose lender is taking the building's spare rent
                let (mut on, mut firm_debt) = (0.0, 0.0);
                for (_, l) in s.cityLoans.iter().flat_map(|x| &x.0) { firm_debt += l.balance.0; if l.test.as_ref().is_some_and(|t| t.sweep == Some(true)) { on += l.balance.0; } }
                if firm_debt > 0.0 { add("swept", 100.0 * on / firm_debt / 12.0); }
                add("unemp", 100.0 * v(s.econ.unemployment) / 12.0);
                add("natUnemp", 100.0 * s.econ.nat.as_ref().map_or(0.0, |n| n.unemp.0) / 12.0);
                Ok(())
            }).unwrap();
        }
        with_held(|s| {
            let s = &*s;
            let price = v(s.econ.priceLevel).max(1e-9) * s.econ.cpi.map_or(1.0, |x| x.0);
            let mk = land::market_of(&s.econ).expect("a land market");
            let lp = value::LandPx::new(&s.econ, Some(&mk));
            let mut row: BTreeMap<String, f64> = sum.iter().map(|(k, x)| (k.to_string(), *x)).collect();
            let set = |row: &mut BTreeMap<String, f64>, k: &str, x: f64| { row.insert(k.to_string(), x); };
            for k in BUILT_CLASSES {
                // what tenants that renew pay over what new ones sign for, by feet, over the last twelve months' leases
                let signed = |again: bool| { let (mut w, mut x) = (0.0, 0.0);
                    for c in s.econ.comps.as_ref().and_then(|c| c.get(k)).into_iter().flatten().filter(|c| c.m.0 > s.month.0 - 12.0 && c.r.is_some_and(|r| r.0 > 0.0) == again) { w += c.sf.0; x += c.sf.0 * c.e.0; }
                    x / w };
                if k != "multifamily" { set(&mut row, &format!("renewalOverNew.{k}"), 100.0 * (signed(true) / signed(false) - 1.0)); }
                set(&mut row, &format!("vac.{k}"), 100.0 * s.econ.cityVac.get(k).map_or(0.0, |x| x.0));
                set(&mut row, &format!("rent.{k}"), s.econ.history.last().and_then(|h| h.rent.as_ref()).and_then(|r| r.get(k)).map_or(f64::NAN, |x| x.0) / price);
                set(&mut row, &format!("cap.{k}"), s.econ.capRate.get(k).map_or(0.0, |x| x.0));
                set(&mut row, &format!("stock.{k}"), s.econ.stock.get(k).map_or(0.0, |x| x.0));
            }
            for (k, x) in &more { set(&mut row, k, *x); }
            if let Some(n) = more.get("jumpOf") { for k in ["jump15", "jump50", "jumpLand"] { set(&mut row, k, 1000.0 * more.get(k).copied().unwrap_or(0.0) / n); } }
            set(&mut row, "askLow", 100.0 * ask_mark.iter().filter(|x| **x < 70.0).count() as f64 / ask_mark.len() as f64);
            set(&mut row, "askOfMark", median(std::mem::take(&mut ask_mark)));
            set(&mut row, "topOfAsk", median(std::mem::take(&mut top_ask)));
            set(&mut row, "ofMark", median(std::mem::take(&mut over_mark)));
            set(&mut row, "people", v(s.econ.population));
            let had = |k: &str| sum.get(k).copied().unwrap_or(0.0);
            set(&mut row, "officeUnderWay", 100.0 * had("officeJobSf") / s.econ.stock.get("office").map_or(1.0, |x| x.0.max(1.0)));
            set(&mut row, "listSoldPct", 100.0 * had("listSold") / had("listEnded"));
            set(&mut row, "soldOfAsk", median(std::mem::take(&mut of_ask)));
            set(&mut row, "monthsToSell", median(std::mem::take(&mut waits)));
            let mean = |x: &[f64]| x.iter().sum::<f64>() / x.len() as f64;
            set(&mut row, "ltvNew", mean(&ltvs)); set(&mut row, "ltvNewDollars", 100.0 * lent / lent_on); set(&mut row, "ltvUnder45", 100.0 * ltvs.iter().filter(|x| **x < 45.0).count() as f64 / ltvs.len() as f64); set(&mut row, "loansNew", ltvs.len() as f64); set(&mut row, "ltvNewPrivate", mean(&priv_ltvs));
            if let Some(h) = &s.households { for (k, x) in [("theta", h.theta), ("thetaRef", h.thetaRef), ("layoffs", h.flow.layoffs), ("hires", h.flow.hires), ("quits", h.flow.quits), ("vacPosted", h.vacPosted)] { set(&mut row, k, v(x)); }
                set(&mut row, "vacLeft", h.vacLeft.iter().flatten().map(|x| x.0).sum()); }
            if let Some(l) = engine_rs::month::economy::register_labour(s) { set(&mut row, "jobless", l.unemployed); set(&mut row, "labour", l.lf); }
            for k in ["office", "retail", "industrial"] {
                let l = lease.get(k).copied().unwrap_or_default();
                if l[0] > 0.0 { set(&mut row, &format!("stay.{k}"), 100.0 * l[1] / l[0]); set(&mut row, &format!("stayN.{k}"), 100.0 * l[9] / l[8]); }
                set(&mut row, &format!("endSf.{k}"), l[0]); set(&mut row, &format!("staySf.{k}"), l[1]);
                set(&mut row, &format!("newN.{k}"), l[2]);
                if l[2] > 0.0 { set(&mut row, &format!("newYrs.{k}"), l[3] / l[2] / 12.0); set(&mut row, &format!("newFree.{k}"), l[4] / l[2]); }
                if l[5] > 0.0 { set(&mut row, &format!("renewYrs.{k}"), l[6] / l[5] / 12.0); set(&mut row, &format!("renewFree.{k}"), l[7] / l[5]); }
                set(&mut row, &format!("eff.{k}"), s.econ.effRentIdx.as_ref().and_then(|r| r.get(k)).map_or(f64::NAN, |x| x.0) / price);
                let x = struck.get(k).copied().unwrap_or_default();
                if x[0] > 0.0 { set(&mut row, &format!("struck.{k}"), x[1] / x[0]); }
                let x = small.get(k).copied().unwrap_or_default();
                if x[0] > 0.0 { set(&mut row, &format!("staySmall.{k}"), 100.0 * x[1] / x[0]); }
                let let_: HashSet<String> = on_street(s).into_iter().filter(|x| x.3 == k).map(|x| x.1).collect();
                let tiny: Vec<&String> = whole.iter().filter(|(b, x)| b.1 == k && **x < 2000.0 && s.econ.streetRolls.as_ref().is_some_and(|r| r.get(&b.0).is_some())).map(|(b, _)| &b.0).collect();
                set(&mut row, &format!("small.{k}"), tiny.len() as f64);
                if !tiny.is_empty() { set(&mut row, &format!("vacSmall.{k}"), 100.0 * tiny.iter().filter(|b| !let_.contains(**b)).count() as f64 / tiny.len() as f64); }
                let (mut w, mut x) = (0.0, 0.0);
                for (_, _, sf, u, _, _, _, rent) in on_street(s) { if u == k { w += sf; x += sf * rent; } }
                if w > 0.0 { set(&mut row, &format!("paid.{k}"), x / w / price); }
            }
            set(&mut row, "psf", median(std::mem::take(&mut psf)));
            set(&mut row, "landPsf", median(std::mem::take(&mut land_psf)));
            let owner: HashMap<&str, usize> = s.rivals.iter().enumerate().filter(|(_, r)| r.failedM.is_none()).flat_map(|(i, r)| r.bbls.iter().map(move |b| (b.as_str(), i))).collect();
            let jobs: HashSet<&str> = s.cityJobs.iter().flatten().map(|j| j.bbl.as_str()).collect();
            let plans: HashSet<&str> = s.cityPlans.iter().flatten().map(|j| j.bbl.as_str()).collect();
            lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                // what a foot goes for today, on average over every standing building of the use
                for k in ["office", "retail", "industrial"] {
                    let (mut w, mut x) = (0.0, 0.0);
                    for (b, _) in s.econ.streetRolls.iter().flat_map(|r| r.0.iter()) {
                        let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                        let sf = lots::use_rentable_sf(&rec, k);
                        if sf > 0.0 { w += sf; x += sf * engine_rs::month::rent::use_rent_psf_yr(&rec, &s.econ, "standard", k, None); }
                    }
                    if w > 0.0 { set(&mut row, &format!("mkt.{k}"), x / w / price); }
                }
                let mut built_of: HashMap<usize, f64> = HashMap::new();
                let (mut built, mut value_px, mut n_px) = (0.0, 0.0, 0.0);
                let (mut n, mut firm, mut flats, mut firm_flats, mut planned, mut need) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
                let mut by: BTreeMap<&str, f64> = BTreeMap::new();
                let mut holders: HashSet<usize> = HashSet::new();
                let mut now: HashMap<String, (&'static str, f64, f64, f64, f64)> = HashMap::new();
                let mut stack: BTreeMap<&str, [f64; 3]> = BTreeMap::new();
                for (b, _) in &p.0 {
                    if s.merged.as_ref().is_some_and(|m| m.get(b).is_some_and(|x| !x.is_empty())) || jobs.contains(b.as_str()) { continue; }
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                    let own = owner.get(b.as_str()).copied();
                    if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 { built += 1.0; if let Some(i) = own { *built_of.entry(i).or_default() += 1.0; }
                        // (income, running costs with the property tax, and the return on what it was worth a year ago)
                        let k = rec.class.as_str();
                        let grade = flats::grade_of(s, &rec);
                        let lines = value::noi_lines(&rec, &s.econ, grade, false, None);
                        let worth_now = value::asset_value(&lp, &rec, &s.econ, grade, None);
                        let tax = worth_now * value::tax_rate(&s.econ);
                        if lines.egi > 0.0 && worth_now > 0.0 { let x = stack.entry(k).or_default(); x[0] += lines.egi; x[1] += lines.opex + lines.mgmt + tax; x[2] += lines.noi - tax * value::tax_borne_share(&rec); }
                        // (fit-outs, commissions and replacements, a year: a published return is after them)
                        let (leasing, works) = dealview::upkeep_of(&rec, &s.econ, grade, None, s.month.0, true);
                        now.insert(b.clone(), (k, rec.bldgArea.0, worth_now, lines.noi - tax * value::tax_borne_share(&rec), leasing + works));
                        continue;
                    }
                    if rec.class != AssetClass::Land || !(rec.lotArea.0 >= 1500.0) || s.civicLand.as_ref().is_some_and(|c| c.get(b).is_some()) { continue; }
                    n += 1.0;
                    { let x = lp.psf(&rec); value_px += x / price; n_px += 1.0; }
                    if own.is_some() { firm += 1.0; *by.entry(route.get(b).copied().unwrap_or("start")).or_default() += 1.0; if plans.contains(b.as_str()) { planned += 1.0; } }
                    let Some(sc) = land::residual_scheme(&rec, &s.econ, &mk).ok().flatten() else { continue };
                    if sc.use_ != 2 { continue; }
                    flats += 1.0;
                    if let Some(i) = own { firm_flats += 1.0; holders.insert(i);
                        if let Some(u) = engine_rs::month::devplan::underwrite_development(s, p, b, "multifamily", sc.floors, sc.coverage, None, 0.0, None, 0.5, None) { need += u.plan.equity; }
                    }
                }
                for k in BUILT_CLASSES {
                    if let Some(x) = stack.get(k) { set(&mut row, &format!("costShare.{k}"), 100.0 * x[1] / x[0]); }
                    let (mut then, mut gain, mut spent, mut earned) = (0.0, 0.0, 0.0, 0.0);
                    for (b, (c, sf, w, noi, cx)) in &now { if let Some((_, _, w0, noi0, cx0)) = worth.get(b).filter(|x| *c == k && x.0 == k && x.1 == *sf) { then += w0; gain += w - w0 + (noi + noi0) / 2.0; spent += (cx + cx0) / 2.0; earned += (noi + noi0) / 2.0; } }
                    if then > 0.0 { set(&mut row, &format!("return.{k}"), 100.0 * gain / then); set(&mut row, &format!("returnNet.{k}"), 100.0 * (gain - spent) / then); set(&mut row, &format!("capital.{k}"), 100.0 * spent / earned); }
                }
                // what a foot is worth on the books, every building of the kind together, so what happens to be sold does not move it
                for k in BUILT_CLASSES {
                    let (w, a) = now.values().filter(|x| x.0 == k).fold((0.0, 0.0), |(w, a), x| (w + x.2, a + x.1));
                    if a > 0.0 { set(&mut row, &format!("worth.{k}"), w / a / price); }
                }
                let (w, a) = now.values().fold((0.0, 0.0), |(w, a), x| (w + x.2, a + x.1));
                let owed = s.cityLoans.iter().flat_map(|x| &x.0).map(|(_, l)| l.balance.0).sum::<f64>() + s.streetLoans.iter().flat_map(|x| &x.0).map(|(_, l)| l.balance.0).sum::<f64>();
                set(&mut row, "worth", w / a.max(1.0) / price); set(&mut row, "debtToWorth", 100.0 * owed / w.max(1.0));
                set(&mut row, "salesPct", 100.0 * had("sales") / f64::max(1.0, built)); set(&mut row, "forcedPct", 100.0 * had("forced") / had("sales"));
                worth = now;
                set(&mut row, "emptyLots", n); set(&mut row, "firmLots", firm); set(&mut row, "flatsLots", flats); set(&mut row, "firmFlatsLots", firm_flats); set(&mut row, "plannedLots", planned);
                set(&mut row, "flatsNeedM", need / 1e6 / price); set(&mut row, "flatsHoldersCashM", holders.iter().map(|i| s.rivals[*i].cash.0.max(0.0)).sum::<f64>() / 1e6 / price); set(&mut row, "landMark", value_px / f64::max(1.0, n_px));
                for k in ["start", "site", "market"] { set(&mut row, &format!("firmLots.{k}"), by.get(k).copied().unwrap_or(0.0)); }
                let firms: f64 = built_of.values().sum();
                set(&mut row, "built", built); set(&mut row, "firmBuilt", firms);
                set(&mut row, "largest", 100.0 * built_of.values().fold(0.0, |a: f64, b| a.max(*b)) / firms.max(1.0));
                // whose they are, by the kind of money behind the firm, and which kind the largest is
                let kind = |i: usize| s.rivals[i].mind.as_ref().map_or("none", |m| m.capital.as_str());
                for (&i, n) in &built_of { *row.entry(format!("own.{}", kind(i))).or_insert(0.0) += 100.0 * n / firms.max(1.0); }
                let mut top: Vec<(usize, f64)> = built_of.iter().map(|(i, n)| (*i, *n)).collect();
                top.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
                if let Some((i, _)) = top.first() { set(&mut row, &format!("largestIs.{}", kind(*i)), 100.0); }
            });
            set(&mut row, "firmCashM", s.rivals.iter().filter(|r| r.failedM.is_none()).map(|r| r.cash.0.max(0.0)).sum::<f64>() / 1e6 / price);
            set(&mut row, "firms", s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none()).count() as f64);
            set(&mut row, "year", (s.month.0 / 12.0).round());
            row.retain(|_, x| x.is_finite());
            writeln!(file, "{}", serde_json::to_string(&row).unwrap()).unwrap();
            Ok(())
        }).unwrap();
    }
    let text = engine_rs::state_held();
    let h = text.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3));
    println!("{dir} {years} years, state {h:016x}");
}
