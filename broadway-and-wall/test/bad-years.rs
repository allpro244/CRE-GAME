//! WHAT A BAD YEAR DOES TO TENANTS AND THEN TO OWNERS, month by month: the same town left alone and hit, every link of the
//! chain read in one pass (tools/bad-years.mjs builds it into the QA engine, plays many towns and puts them side by side).
//!   bad-years <town dir> <months before> <months after> <nudge $> <out.jsonl> <event,event,...>
//! `nudge`: dollars added to one firm's cash on the first day, so a town can be put beside itself (docs/agents/checks.md).
//! Events, each as tools/shocks/*.mjs has it: recession, rates (3 points for two years), crunch (loan sheets halved for
//! three years), employer (3% of the jobs), slump (recession and crunch together).
use engine_rs::month::{econ, streetloans, tenantmkt, with_held};
use engine_rs::state::types::*;
use engine_rs::state::JsNum;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Write;

const USES: [&str; 4] = ["office", "retail", "industrial", "multifamily"];
fn v(x: Option<JsNum>) -> f64 { x.map_or(0.0, |x| x.0) }
fn use_of(t: &Tenant) -> &'static str { t.r#use.map_or("office", |u| u.as_str()) }

/// One firm's lease on the street as a month leaves it.
#[derive(Clone)]
struct Lease { k: &'static str, sf: f64, end: f64, heads: f64, sales: f64 }
type Leases = HashMap<(u64, String), Lease>;
/// A firm's month of sales, off the town's own books, in this month's dollars.
fn sales_of(s: &GameState) -> HashMap<u64, f64> {
    let Some(e) = &s.economy else { return HashMap::new() };
    (0..e.f.id.len()).filter(|&n| e.f.id.get(n) >= 0.0).map(|n| (e.f.id.get(n) as u64, e.f.rev.get(n))).collect()
}
fn leases(s: &GameState) -> Leases {
    let sales = sales_of(s);
    let mut out = HashMap::new();
    for (b, r) in s.econ.streetRolls.iter().flat_map(|r| r.0.iter()) { for t in &r.t {
        let Some(f) = t.fid else { continue };
        let f = f.0 as u64;
        out.insert((f, b.to_string()), Lease { k: use_of(t), sf: t.sf.0, end: t.endM.0, heads: tenantmkt::tenant_heads(t), sales: sales.get(&f).copied().unwrap_or(0.0) });
    } }
    out
}
/// Close the firms with 3% of the town's jobs, largest first, as a street firm that fails goes (tools/shocks/demand.mjs).
fn close_employers(s: &mut GameState) {
    let mut heads: Vec<(u64, f64)> = Vec::new();
    for ((f, _), l) in leases(s).into_iter().filter(|x| x.1.k != "multifamily") {
        match heads.iter_mut().find(|x| x.0 == f) { Some(x) => x.1 += l.heads, None => heads.push((f, l.heads)) }
    }
    heads.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    let (mut left, mut gone) = (0.03 * v(s.econ.jobs), HashSet::new());
    for (f, h) in heads { if left <= 0.0 { break; } left -= h; gone.insert(f); }
    let m = s.month.0 + 1.0;
    let mut dark = Vec::new();
    for (b, r) in s.econ.streetRolls.iter_mut().flat_map(|r| r.0.iter_mut()) {
        for t in r.t.iter().filter(|t| t.fid.is_some_and(|f| gone.contains(&(f.0 as u64)))) {
            let k = use_of(t);
            let ready = serde_json::json!({ "use": k, "sf": t.sf, "readyM": m + (econ::relet_months(k) * 0.5).round().max(1.0) });
            r.ready.get_or_insert_with(Vec::new).push(serde_json::from_value(ready).unwrap());
            dark.push(serde_json::json!({ "m": m, "bbl": b, "name": t.name, "fid": t.fid, "sf": t.sf, "use": k, "why": "dark", "credit": t.credit }));
        }
        r.t.retain(|t| !t.fid.is_some_and(|f| gone.contains(&(f.0 as u64))));
    }
    for d in dark { s.econ.streetFailed.get_or_insert_with(Vec::new).push(serde_json::from_value(d).unwrap()); }
    if let Some(l) = s.econ.seekers.as_mut() { l.retain(|k| !gone.contains(&(k.fid.0 as u64))); }
}
/// What an event does before month `i` of it. `policy`: the untouched town's policy rate each month.
fn hit(s: &mut GameState, event: &str, i: usize, policy: &[f64]) {
    if matches!(event, "recession" | "slump") && i < 18 {
        if let Some(d) = s.econ.nat.as_mut().and_then(|n| n.dem.as_mut()) {
            let add = if i == 0 { 1.0 } else { 0.15 };
            d.cc = Some(JsNum(v(d.cc) - 0.05 * add));
            d.kc = Some(JsNum(v(d.kc) - 0.08 * add));
        }
    }
    if matches!(event, "crunch" | "slump") { if i == 0 { engine_rs::journal::lending_share(0.5); } if i == 36 { engine_rs::journal::lending_share(1.0); } }
    if event == "rates" { if let Some(n) = s.econ.nat.as_mut() {
        if i < 24 { let lo = policy[i] + 3.0; n.policy = JsNum(n.policy.0.max(lo)); n.policyHold = Some(EconNatPolicyHold { lo: Some(JsNum(lo)), hi: None }); }
        if i == 24 { n.policyHold = None; }
    } }
    if event == "employer" && i == 0 { close_employers(s); }
}

/// One month's row. Flows are the month's; rents are before inflation.
fn row(s: &GameState, was: &Leases, now: &Leases, dead: &mut HashSet<String>) -> BTreeMap<String, f64> {
    let m = s.month.0;
    let mut o: BTreeMap<String, f64> = BTreeMap::new();
    let cpi = s.econ.cpi.map_or(1.0, |x| x.0);
    let price = v(s.econ.priceLevel).max(1e-9) * cpi;
    o.insert("m".into(), m);
    for k in USES {
        let mut set = |n: &str, x: f64| { o.insert(format!("{n}.{k}"), x); };
        set("vac", 100.0 * s.econ.cityVac.get(k).map_or(0.0, |x| x.0));
        set("ask", s.econ.rentIdx.get(k).map_or(f64::NAN, |x| x.0) / price);
        set("eff", s.econ.effRentIdx.as_ref().and_then(|r| r.get(k)).map_or(f64::NAN, |x| x.0) / price);
        set("sublet", s.econ.sublet.as_ref().and_then(|x| x.get(k)).map_or(0.0, |x| x.0));
        set("offer", s.econ.streetSpace.as_ref().and_then(|m| m.get(k)).and_then(|x| x.onOffer).map_or(0.0, |x| x.0));
        set("stock", s.econ.stock.get(k).map_or(0.0, |x| x.0));
        set("cap", s.econ.capRate.get(k).map_or(0.0, |x| x.0));
        if k == "multifamily" { continue; }
        // the firms of the use: how many, their staff, sales and feet, and the same firms' staff and sales on last month's
        let (mut n, mut heads, mut sales, mut sf) = (0.0, 0.0, 0.0, 0.0);
        let mut same = [0.0; 4];
        let (mut given, mut taken) = (0.0, 0.0);
        for (key, l) in now.iter().filter(|x| x.1.k == k) {
            n += 1.0; heads += l.heads; sales += l.sales; sf += l.sf;
            if let Some(w) = was.get(key) { same[0] += w.heads; same[1] += l.heads; same[2] += w.sales; same[3] += l.sales; given += (w.sf - l.sf).max(0.0); taken += (l.sf - w.sf).max(0.0); }
        }
        set("firms", n); set("heads", heads); set("sales", sales / price); set("sf", sf);
        set("sameHeads0", same[0]); set("sameHeads1", same[1]); set("sameSales0", same[2]); set("sameSales1", same[3] );
        set("shrunk", given); set("grown", taken);
        // the feet that went dark, and why
        let (mut fail_n, mut fail, mut close, mut left) = (0.0, 0.0, 0.0, 0.0);
        for f in s.econ.streetFailed.iter().flatten().filter(|f| f.m.0 == m && f.r#use.as_str() == k) {
            if f.why == Some(EconStreetFailedItemWhy::Dark) { if f.credit.is_some() { fail_n += 1.0; fail += f.sf.0; } else { close += f.sf.0; } } else { left += f.sf.0; }
        }
        set("failN", fail_n); set("fail", fail); set("closed", close); set("left", left);
        // firms short of cash, and what they have
        let (mut short, mut loss, mut all) = (0.0, 0.0, 0.0);
        let (mut rent_due, mut rent_all) = (0.0, 0.0);
        let (mut new_n, mut new_free, mut new_sf, mut new_rent, mut again_n, mut again_free, mut new_term) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
        let looking: HashSet<u64> = s.econ.seekers.iter().flatten().map(|k| k.fid.0 as u64).collect();
        for (b, r) in s.econ.streetRolls.iter().flat_map(|r| r.0.iter()) { for t in r.t.iter().filter(|t| use_of(t) == k) {
            let free = (v(t.freeUntilM) - m).max(0.0);
            rent_all += t.rentPsf.0 * t.sf.0; if free <= 0.0 { rent_due += t.rentPsf.0 * t.sf.0; }
            if let Some(f) = &t.fin { all += 1.0; if f.liqM.0 < 1.0 { short += 1.0; } if f.cover.0 < 1.0 { loss += 1.0; } }
            let Some(fid) = t.fid else { continue };
            let key = (fid.0 as u64, b.to_string());
            match was.get(&key) {
                None if t.startM.0 == m => { new_n += 1.0; new_free += free; new_sf += t.sf.0; new_rent += t.sf.0 * t.rentPsf.0; new_term += t.endM.0 - m; }
                Some(w) if w.end <= m && t.endM.0 > m && !looking.contains(&key.0) => { again_n += 1.0; again_free += free; }
                _ => {}
            }
        } }
        set("short", 100.0 * short / f64::max(1.0, all)); set("uncovered", 100.0 * loss / f64::max(1.0, all));
        set("roll", rent_all / price); set("collected", rent_due / price);
        set("newN", new_n); set("newFree", new_free); set("newSf", new_sf); set("newRent", new_rent / price); set("newTerm", new_term); set("renewN", again_n); set("renewFree", again_free);
        // leases up this month: the feet, and those that stay
        let (mut up, mut stay) = (0.0, 0.0);
        for (key, w) in was.iter().filter(|x| x.1.k == k && x.1.end <= m) { up += w.sf; if let Some(l) = now.get(key).filter(|_| !looking.contains(&key.0)) { stay += l.sf.min(w.sf); } }
        set("upSf", up); set("staySf", stay);
        let (mut w, mut x) = ([0.0; 2], [0.0; 2]);
        for c in s.econ.comps.as_ref().and_then(|c| c.get(k)).into_iter().flatten().filter(|c| c.m.0 == m) { let i = c.r.is_some_and(|r| r.0 > 0.0) as usize; w[i] += c.sf.0; x[i] += c.sf.0 * c.e.0; }
        set("newEffSf", w[0]); set("newEff", x[0]); set("renewEffSf", w[1]); set("renewEff", x[1]);
        // firms with no floor yet, those with one that want another, and of the first those larger than any space on offer could be
        let homeless = |x: &&Seeker| x.from.is_none();
        let mine = || s.econ.seekers.iter().flatten().filter(|x| x.r#use.as_str() == k);
        set("seekNew", mine().filter(homeless).map(|x| x.want.0).sum()); set("seekNewN", mine().filter(homeless).count() as f64);
        set("seekNew10", mine().filter(homeless).filter(|x| x.want.0 >= 10_000.0).map(|x| x.want.0).sum());
        set("seekOld", mine().filter(homeless).filter(|x| m - x.since.0 > 12.0).map(|x| x.want.0).sum());
        set("seekMid", mine().filter(|x| x.midLease == Some(true)).map(|x| x.want.0).sum());
        // what the use's trades hold or look for over what their work needs, and the feet each trade is short of, over the feet let
        set("ratio", s.econ.streetSpace.as_ref().and_then(|x| x.get(k)).and_then(|x| x.ratio).map_or(f64::NAN, |x| x.0));
        set("seek", s.econ.seekers.iter().flatten().filter(|x| x.r#use.as_str() == k).map(|x| x.want.0).sum());
    }
    let mut set = |n: &str, x: f64| { o.insert(n.into(), x); };
    set("cpi", price); set("policy", s.econ.nat.as_ref().map_or(0.0, |n| n.policy.0)); set("natU", 100.0 * s.econ.nat.as_ref().map_or(0.0, |n| n.unemp.0)); set("u", 100.0 * v(s.econ.unemployment));
    set("jobs", v(s.econ.jobs)); set("people", v(s.econ.population));
    // owners: what their buildings earn, what their loans cost, and who is late
    let mut own = [0.0; 7];
    for (_, l) in s.streetLoans.iter().flat_map(|x| &x.0) {
        let (i, a) = streetloans::street_debt_service(s, l);
        own[0] += l.balance.0; own[1] += l.noiYr.0; own[2] += 12.0 * (i + a); own[5] += l.value.0;
        if l.arrearsMs.0 >= 1.0 { own[3] += l.balance.0; }
        if l.klass != "land" && l.noiYr.0 < 12.0 * (i + a) { own[4] += l.balance.0; }
        if l.arrearsMs.0 >= 3.0 { own[6] += l.balance.0; }
    }
    set("privDebt", own[0]); set("privNoi", own[1] / price); set("privDue", own[2] / price); set("privLate", own[3]); set("privUnder", own[4]); set("privLate90", own[6]); set("privRate", s.streetLoans.iter().flat_map(|x| &x.0).map(|(_, l)| l.balance.0 * l.ratePct.0).sum::<f64>() / own[0].max(1.0));
    let mut f = [0.0; 4];
    for (_, l) in s.cityLoans.iter().flat_map(|x| &x.0) {
        f[0] += l.balance.0; if v(l.arrearsMs) >= 1.0 { f[1] += l.balance.0; }
        if l.dflt == Some(true) || v(l.arrearsMs) >= 3.0 || l.status == CityLoanStatus::Workout { f[2] += l.balance.0; }
        if l.test.as_ref().is_some_and(|t| t.sweep == Some(true)) { f[3] += l.balance.0; }
    }
    set("firmDebt", f[0]); set("firmLate", f[1]); set("firmBad", f[2]); set("firmSwept", f[3]);
    let live = || s.rivals.iter().filter(|r| r.failedM.is_none());
    set("firmNoi", live().map(|r| v(r.markNoi)).sum::<f64>() / price); set("owners", live().count() as f64); set("firmCash", live().map(|r| r.cash.0).sum::<f64>() / price);
    set("broke", s.rivals.iter().filter(|r| r.failedM.is_some() && r.endReason.is_some_and(|e| e.as_str() == "failed") && dead.insert(r.id.clone())).count() as f64);
    let (mut sales, mut forced) = (0.0, 0.0);
    for c in s.comps.iter().flatten().filter(|c| c.m.0 == m && c.cls != "land") { sales += 1.0; if c.distress == Some(true) || c.forced == Some(true) { forced += 1.0; } }
    set("sold", sales); set("forced", forced);
    set("starts", s.cityJobs.iter().flatten().filter(|j| j.startM.0 == m).count() as f64);
    o.retain(|_, x| x.is_finite());
    o
}
fn play(months: usize, event: &str, policy: &[f64], out: &mut std::fs::File) -> Vec<f64> {
    let mut dead: HashSet<String> = HashSet::new();
    with_held(|s| { for r in &s.rivals { if r.failedM.is_some() { dead.insert(r.id.clone()); } } Ok(()) }).unwrap();
    let mut was = with_held(|s| Ok(leases(s))).unwrap();
    // each firm's staff a year ago, with its use: the jobs added and cut by firms that stay, as the Census counts them
    let staff = |l: &Leases| { let mut o: HashMap<u64, (&'static str, f64)> = HashMap::new(); for ((f, _), x) in l { o.entry(*f).or_insert((x.k, 0.0)).1 += x.heads; } o };
    let mut year_ago = staff(&was);
    let mut rates = Vec::new();
    for i in 0..months {
        with_held(|s| { rates.push(s.econ.nat.as_ref().map_or(0.0, |n| n.policy.0)); hit(s, event, i, policy); Ok(()) }).unwrap();
        let r = engine_rs::month_run_held(r#"{"prologue":true,"lanes":1}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;   // nobody plays: the run goes on
            let now = leases(s);
            let mut o = serde_json::to_value(row(s, &was, &now, &mut dead)).unwrap();
            if (i + 1) % 12 == 0 {
                let new = staff(&now);
                for k in ["office", "retail", "industrial"] { for (band, lo, hi) in [("", 0.0, f64::INFINITY), ("20", 20.0, 100.0)] {
                    let (mut base, mut cut, mut add) = (0.0, 0.0, 0.0);
                    let mut both: Vec<(f64, f64)> = year_ago.iter().filter(|(_, x)| x.0 == k && x.1 >= lo && x.1 < hi).filter_map(|(f, x)| Some((x.1, new.get(f)?.1))).collect();
                    both.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
                    for (a, b) in both { base += (a + b) / 2.0; cut += (a - b).max(0.0); add += (b - a).max(0.0); }
                    o[format!("jobBase{band}.{k}")] = base.into(); o[format!("jobCut{band}.{k}")] = cut.into(); o[format!("jobAdd{band}.{k}")] = add.into();
                } }
                year_ago = new;
            }
            o["run"] = event.into(); o["i"] = (i + 1).into();
            writeln!(out, "{o}").unwrap();
            was = now;
            Ok(())
        }).unwrap();
    }
    rates
}
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, before, after, nudge) = (&a[0], a[1].parse::<usize>().unwrap(), a[2].parse::<usize>().unwrap(), a[3].parse::<f64>().unwrap());
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    with_held(|s| { s.rivals[1].cash.0 += nudge; Ok(()) }).unwrap();
    let mut out = std::fs::File::create(format!("{}.part", a[4])).unwrap();
    play(before, "before", &[], &mut out);
    // (each run starts from the state's own text, so nothing an earlier one kept in memory reaches the next)
    let held = engine_rs::state_held();
    let mut policy = Vec::new();
    for event in std::iter::once("alone").chain(a[5].split(',').filter(|e| !e.is_empty())) {
        engine_rs::journal::lending_share(1.0);
        assert_eq!(engine_rs::state_hold(&held), "");
        let rates = play(after, event, &policy, &mut out);
        if event == "alone" { policy = rates; }
    }
    std::fs::rename(format!("{}.part", a[4]), &a[4]).unwrap();
}
