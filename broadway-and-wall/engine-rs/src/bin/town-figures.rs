//! A TOWN'S FIGURES BY YEAR, WITH NOBODY PLAYING: what a change to the firms does to building, empty lots, rents, vacancy,
//! prices, sales, loans, failures and jobs. Plays a town tools/month-bench.mjs wrote (`month-bench new` deals it), and
//! writes one line of JSON a year; tools/town-figures.mjs plays many towns and puts two builds side by side.
//!   town-figures <town dir> <years> <out.jsonl>
#[cfg(not(feature = "typed-state"))]
fn main() { eprintln!("town-figures needs --features typed-state"); }

/// A building for sale, as its months on the market leave it: its first ask and its last, the firms that opened talks on
/// it, the most any of them would pay and the most any offered.
#[cfg(feature = "typed-state")]
#[derive(Default)]
struct Listed { listed: f64, term: f64, first: f64, last: f64, reserve: f64, read: f64, cls: &'static str, why: &'static str, forced: bool, firm: bool, bidders: f64, top: f64, offer: f64 }

#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::month::{appr::BUILT_CLASSES, flats, land, lots, value, with_held};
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
    let v = |x: Option<JsNum>| x.map_or(0.0, |x| x.0);
    let median = |mut x: Vec<f64>| { x.sort_by(f64::total_cmp); if x.is_empty() { f64::NAN } else { x[x.len() / 2] } };
    // how each lot a firm holds came to it: signed for as a site (landclose.rs), bought some other way, or held at the start
    let mut route: HashMap<String, &'static str> = HashMap::new();
    let mut dead: HashSet<String> = HashSet::new();
    with_held(|s| { for r in &s.rivals { if r.failedM.is_some() { dead.insert(r.id.clone()); } } Ok(()) }).unwrap();
    // what happens to each building put up for sale by an owner nobody is forcing (one line each in <out>.listings), the
    // loans already seen, and what each building was worth and earned a year ago
    let mut open: BTreeMap<String, Listed> = BTreeMap::new();
    let mut fates = std::fs::File::create(format!("{out}.listings")).unwrap();
    let mut loans: HashSet<(String, u64, bool)> = HashSet::new();
    let mut worth: HashMap<String, (&'static str, f64, f64, f64)> = HashMap::new();
    for _ in 0..years {
        let mut sum: BTreeMap<&str, f64> = BTreeMap::new();
        let (mut psf, mut land_psf): (Vec<f64>, Vec<f64>) = Default::default();
        let (mut of_ask, mut waits, mut ltvs, mut priv_ltvs): (Vec<f64>, Vec<f64>, Vec<f64>, Vec<f64>) = Default::default();
        let (mut lent, mut lent_on) = (0.0, 0.0);
        for _ in 0..12 {
            let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
            assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
            with_held(|s| {
                let m = s.month.0;
                // (nobody plays: the run goes on)
                s.gameOver = engine_rs::state::Nullable::Null;
                let price = v(s.econ.priceLevel).max(1e-9) * s.econ.cpi.map_or(1.0, |x| x.0);
                let mut add = |k: &'static str, x: f64| *sum.entry(k).or_default() += x;
                for c in s.comps.iter().flatten().filter(|c| c.m.0 == m) {
                    let forced = c.distress == Some(true) || c.forced == Some(true);
                    if c.cls == "land" { add("landSales", 1.0); if c.psf.0 > 0.0 { land_psf.push(c.psf.0 / price); } }
                    else { add("sales", 1.0); if forced { add("forced", 1.0); } if c.psf.0 > 0.0 && !forced { psf.push(c.psf.0 / price); } }
                }
                for l in s.firmLog.iter().flatten().filter(|l| l.m.0 == m) {
                    let Some(b) = &l.bbl else { continue };
                    if l.text.starts_with("Did not start") { add("notStarted", 1.0); }
                    if l.text.starts_with("Failed a loan test") { add("testFailed", 1.0); }
                    if l.text.ends_with("to pass its test") { add("testCured", 1.0); }
                    if l.text.starts_with("Walked from the contract") { add("walked", 1.0); }
                    if l.kind == FirmMove::Buy { let site = l.text.contains("to build on"); if site { add("sitesBought", 1.0); } route.insert(b.clone(), if site { "site" } else { "market" }); }
                }
                for j in s.cityJobs.iter().flatten().filter(|j| j.startM.0 == m) { add("starts", 1.0); add("startSf", j.sf.0); if j.r#use == "multifamily" { add("flatsStarts", 1.0); } }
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
                    let o = open.entry(l.bbl.clone()).or_insert_with(|| Listed { listed: l.listedM.0, first: l.ask.0, cls: rec.class.as_str(), forced, firm: l.sellerId.is_some(), why: l.reason.map_or("", |r| r.as_str()), ..Default::default() });
                    (o.last, o.reserve, o.read, o.term) = (l.ask.0, v(l.reserve), v(l.read), l.expiresM.0 - l.listedM.0);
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
                set(&mut row, &format!("vac.{k}"), 100.0 * s.econ.cityVac.get(k).map_or(0.0, |x| x.0));
                set(&mut row, &format!("rent.{k}"), s.econ.history.last().and_then(|h| h.rent.as_ref()).and_then(|r| r.get(k)).map_or(f64::NAN, |x| x.0) / price);
                set(&mut row, &format!("cap.{k}"), s.econ.capRate.get(k).map_or(0.0, |x| x.0));
                set(&mut row, &format!("stock.{k}"), s.econ.stock.get(k).map_or(0.0, |x| x.0));
            }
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
            set(&mut row, "psf", median(std::mem::take(&mut psf)));
            set(&mut row, "landPsf", median(std::mem::take(&mut land_psf)));
            let owner: HashMap<&str, usize> = s.rivals.iter().enumerate().filter(|(_, r)| r.failedM.is_none()).flat_map(|(i, r)| r.bbls.iter().map(move |b| (b.as_str(), i))).collect();
            let jobs: HashSet<&str> = s.cityJobs.iter().flatten().map(|j| j.bbl.as_str()).collect();
            let plans: HashSet<&str> = s.cityPlans.iter().flatten().map(|j| j.bbl.as_str()).collect();
            lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut built_of: HashMap<usize, f64> = HashMap::new();
                let (mut built, mut value_px, mut n_px) = (0.0, 0.0, 0.0);
                let (mut n, mut firm, mut flats, mut firm_flats, mut planned, mut need) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
                let mut by: BTreeMap<&str, f64> = BTreeMap::new();
                let mut holders: HashSet<usize> = HashSet::new();
                let mut now: HashMap<String, (&'static str, f64, f64, f64)> = HashMap::new();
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
                        now.insert(b.clone(), (k, rec.bldgArea.0, worth_now, lines.noi - tax * value::tax_borne_share(&rec)));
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
                    let (mut then, mut gain) = (0.0, 0.0);
                    for (b, (c, sf, w, noi)) in &now { if let Some((_, _, w0, noi0)) = worth.get(b).filter(|x| *c == k && x.0 == k && x.1 == *sf) { then += w0; gain += w - w0 + (noi + noi0) / 2.0; } }
                    if then > 0.0 { set(&mut row, &format!("return.{k}"), 100.0 * gain / then); }
                }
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
