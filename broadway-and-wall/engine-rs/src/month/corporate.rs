//! corporate.ts tickCorporate: the firms as companies. Principals die in the month they die and retire each January
//! (firmMind.ts principalDeaths / retireAndLog); a firm whose founding generation has gone faces its succession
//! (heirs keep or sell, a sponsor's next partners raise, sell to an institution, merge, or run off); each September
//! the mid-market merges for scale and platforms sell to institutions on gain from trade.

use crate::fmath::pow;
use crate::jsnum::{max, min, round};
use crate::state::types::{CapitalSource, FirmMind, FirmMove, GameState, GameStateDeedHolderEntry, Holder, HolderTier,
    NewsItem, NewsItemKind, ParcelRecord, Person, RecordEnd, Rival, RivalCareerItem, RivalCondEntry, RivalDealsItem, RivalEndReason, SellerKind,
    TakePrivateRecordCapital};
use crate::state::{JsMap, JsNum, Nullable};
use super::value::LandPx;
use super::{appr, firmend, firmops, firmplans, holderfloor, holding, investors, life, lots, mark, mind, rent, rivalbook, rivaldebt, room,
    tables as T, takeprivate, workout};

type Recs<'a> = room::Recs<'a>;

fn cap_str(c: CapitalSource) -> &'static str { c.as_str() }
fn year(s: &GameState) -> f64 { T::START_YEAR + (s.month.0 / 12.0).floor() }
fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn news(s: &mut GameState, kind: &str, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js(kind).unwrap(), text, bbl: None, why: None, lease: None });
}
fn career(s: &mut GameState, i: usize, text: String) {
    let m = s.month;
    s.rivals[i].career.get_or_insert_with(Vec::new).push(RivalCareerItem { m, text: text.clone() });
    let r = s.rivals[i].clone();
    firmend::log_firm(s, &r, FirmMove::Event, text);
}
/// corporate.ts mind: the firm's mind, founded now if it has none (written to the firm).
fn mind_at(s: &mut GameState, i: usize) -> FirmMind {
    if s.rivals[i].mind.is_none() { let m = mind::found_mind(s, &s.rivals[i]); s.rivals[i].mind = Some(m); }
    s.rivals[i].mind.clone().unwrap()
}
fn living(s: &GameState) -> Vec<usize> { (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect() }
fn roles_of(c: &str) -> &'static [&'static str] { T::get(T::MIND_ROLES, c).unwrap() }

// ---------------------------------------------------------------- the people

/// firmMind.ts sexOf: the sex a principal's life is read on (their given name's; a name outside the lists reads male).
fn sex_of(p: &Person) -> life::Sex {
    const FEMALE: [&str; 13] = ["Mara", "Ruth", "Anika", "Iris", "Lucia", "Nadia", "Priya", "Vera", "Yara", "Greta", "Joan", "Lena", "Noor"];
    if FEMALE.contains(&p.name.split(' ').next().unwrap_or("")) { life::Sex::F } else { life::Sex::M }
}
/// firmMind.ts principalDiesM: drawn once, conditional on being alive at the age they took the seat; kept on the person.
fn principal_dies_m(s: &GameState, r: &Rival, p: &mut Person) -> f64 {
    if let Some(d) = p.diesM { return d.0; }
    let start_m = max(0.0, p.joinedM.map(|v| v.0).or(r.mind.as_ref().map(|m| m.foundedM.0)).unwrap_or(r.bornM.0));
    let start_age = max(0.0, T::START_YEAR + start_m / 12.0 - p.born.0);
    let t = life::death_age_after(sex_of(p), start_age, life::life_u(s.seed.0, &format!("firm:{}", r.id), 0.0, &format!("{}:{}", p.name, crate::fmt::number_to_string(p.born.0))), false);
    let d = max(start_m + 1.0, round(12.0 * (p.born.0 - T::START_YEAR + t)));
    p.diesM = Some(JsNum(d));
    d
}
/// firmMind.ts principalsLeave: the people at `left` leave their seats; the second steps up, a hire fills each seat,
/// and a lead's leaving restarts the fund sequence.
fn principals_leave(s: &mut GameState, i: usize, left: &[usize]) -> bool {
    if left.is_empty() { return false; }
    let m = s.rivals[i].mind.clone().unwrap();
    let c = cap_str(m.capital);
    let lead_left = !m.people.is_empty() && left.contains(&0);
    let stay: Vec<&Person> = m.people.iter().enumerate().filter(|(k, _)| !left.contains(k)).map(|(_, p)| p).collect();
    let hires = mind::successor_team(s, &s.rivals[i], c);
    let roles = roles_of(c);
    let mut people = Vec::new();
    for k in 0..m.people.len().max(2) {
        people.push(match stay.get(k) {
            Some(p) => match roles.get(k) { Some(role) if p.role != *role => Person { role: role.to_string(), ..(*p).clone() }, _ => (*p).clone() },
            None => hires.get(k).unwrap_or(hires.last().unwrap()).clone(),
        });
    }
    let r = &mut s.rivals[i];
    r.mind = Some(FirmMind { people, ..m });
    if lead_left { if let Some(f) = r.record.as_mut().and_then(|x| x.fund.as_mut()) { f.n = JsNum(1.0); } }
    lead_left
}
/// The names who left, and the suffixes of the line (a new lead; this month's hires).
fn leave_line(s: &GameState, i: usize, before: Option<&str>, left: &[String], lead_left: bool, verb: &str) -> String {
    let now = &s.rivals[i].mind.as_ref().unwrap().people;
    let mut text = format!("{} {verb} in {}", left.join(" and "), crate::fmt::number_to_string(year(s)));
    if lead_left { if let Some(p0) = now.first() { if Some(p0.name.as_str()) != before { text += &format!("; {} now leads the firm", p0.name); } } }
    let hired: Vec<&str> = now.iter().filter(|p| p.joinedM.is_some_and(|j| j.0 == s.month.0)).map(|p| p.name.as_str()).collect();
    if !hired.is_empty() { text += &format!("; hired {}", hired.join(" and ")); }
    text
}
/// corporate.ts deathsAndLog: this month's deaths at one firm, to its log and the street's news. True when somebody died.
fn deaths_and_log(s: &mut GameState, i: usize) -> bool {
    let before = mind_at(s, i).people.first().map(|p| p.name.clone());
    // firmMind.ts principalDeaths (each principal's month drawn once, kept on the person)
    let mut m = s.rivals[i].mind.clone().unwrap();
    let r0 = s.rivals[i].clone();
    let mut left = Vec::new();
    for (k, p) in m.people.iter_mut().enumerate() { if principal_dies_m(s, &r0, p) <= s.month.0 { left.push(k); } }
    s.rivals[i].mind = Some(m.clone());
    let names: Vec<String> = left.iter().map(|&k| m.people[k].name.clone()).collect();
    if left.is_empty() { return false; }
    let lead_left = principals_leave(s, i, &left);
    let text = leave_line(s, i, before.as_deref(), &names, lead_left, "died");
    let r = s.rivals[i].clone();
    firmend::log_firm(s, &r, FirmMove::Event, text);
    if lead_left {
        let now0 = r.mind.as_ref().unwrap().people.first().map(|p| p.name.clone());
        let t = format!("{} of {} has died. {}", before.as_deref().unwrap_or("undefined"), r.name, now0.map_or(String::new(), |n| format!("{n} now leads the firm.")));
        news(s, "info", t.trim().to_string());
    }
    true
}
/// firmMind.ts retireAndLog: this January's retirements at one firm, to its log.
fn retire_and_log(s: &mut GameState, i: usize) {
    let before = mind_at(s, i).people.first().map(|p| p.name.clone());
    let m = s.rivals[i].mind.clone().unwrap();
    let yr = year(s);
    let left: Vec<usize> = (0..m.people.len()).filter(|&k| yr - m.people[k].born.0 >= T::RETIRE_AGE).collect();
    if left.is_empty() { return; }
    let names: Vec<String> = left.iter().map(|&k| m.people[k].name.clone()).collect();
    let lead_left = principals_leave(s, i, &left);
    let text = leave_line(s, i, before.as_deref(), &names, lead_left, "retired");
    let r = s.rivals[i].clone();
    firmend::log_firm(s, &r, FirmMove::Event, text);
}
/// corporate.ts foundersGoneOf: every seat's holder joined after `gen` or has reached RETIRE_AGE (`any_age`: every
/// seat's holder has reached it, whenever they joined).
fn founders_gone_of(s: &GameState, m: &FirmMind, gen: f64, any_age: bool) -> bool {
    let yr = year(s);
    m.people.iter().all(|p| (!any_age && p.joinedM.map_or(m.foundedM.0, |v| v.0) > gen) || yr - p.born.0 >= T::RETIRE_AGE)
}
/// corporate.ts foundersGone.
fn founders_gone(s: &mut GameState, i: usize) -> bool {
    let m = mind_at(s, i);
    founders_gone_of(s, &m, s.rivals[i].genM.map_or(m.foundedM.0, |v| v.0), false)
}

// ---------------------------------------------------------------- the record

/// rivals.ts eqOf.
fn eq_of(r: &Rival) -> f64 { r.aum.map_or(0.0, |v| v.0) - r.debt.0 + r.cash.0 }
/// corporate.ts tenYearReturn: how a dollar did with the firm over the ten years to now, a year (the record's index;
/// before the record, its race chart); undefined under two years of record in the window.
fn ten_year_return(s: &GameState, r: &Rival) -> Option<f64> {
    let month = s.month.0;
    if let Some(rec) = r.record.as_ref().filter(|x| !x.yr.is_empty()) {
        let a = month - 120.0;
        let mut k = 0;
        while k < rec.yr.len() {
            if rec.yr[k].0 < a { k += 3; continue; }
            let b_m = match &rec.end { Some(e) => e.m.0, None => rec.cm.map_or(month, |v| v.0) };
            let idx_a = rec.yr.get(k + 2).map_or(f64::NAN, |v| v.0);
            if b_m - rec.yr[k].0 < 24.0 || !(idx_a > 0.0) { break; }
            if !(rec.idx.0 > 0.0) { return Some(-1.0); }
            return Some(pow(rec.idx.0 / idx_a, 12.0 / (b_m - rec.yr[k].0)) - 1.0);
        }
    }
    let empty = Vec::new();
    let h = r.eqHist.as_ref().unwrap_or(&empty);
    let first = h.iter().find(|p| p.0 .0 * 12.0 >= month - 120.0)?;
    if !(first.1 .0 > 0.0) { return None; }
    let failed = r.failedM.is_some() && r.endReason == Some(RivalEndReason::Failed);
    let last = match r.failedM { None => (month / 12.0, eq_of(r)), Some(f) if failed => (f.0 / 12.0, 0.0), Some(_) => { let l = h.last().unwrap(); (l.0 .0, l.1 .0) } };
    let yrs = last.0 - first.0 .0;
    if yrs * 12.0 < 24.0 { return None; }
    if !(last.1 > 0.0) { return Some(-1.0); }
    Some(pow(last.1 / first.1 .0, 1.0 / yrs) - 1.0)
}
/// corporate.ts streetTenYearReturn: the street's median ten-year return, every firm with two years of record, living or not.
fn street_ten_year_return(s: &GameState) -> Option<f64> {
    let mut xs: Vec<f64> = s.rivals.iter().filter_map(|r| ten_year_return(s, r)).collect();
    appr::js_sort_numbers(&mut xs);
    if xs.is_empty() { None } else { Some(xs[xs.len() / 2]) }
}
/// fundSize.ts chungSlope.
fn chung_slope(n: f64) -> f64 { let k = min(T::CHUNG_N_MAX, max(1.0, n.floor())); T::CHUNG_B0 + T::CHUNG_BN * k }
/// fundSize.ts excessOf.
fn excess_of(own: Option<f64>, street: Option<f64>) -> f64 { match (own, street) { (Some(o), Some(st)) => o - st, _ => 0.0 } }
/// fundSize.ts poolGrowth: the pools it closed on now, over then; 1 with no close on the record.
fn pool_growth(s: &mut GameState, i: usize) -> f64 {
    let Some(f) = s.rivals[i].record.as_ref().and_then(|x| x.fund.clone()) else { return 1.0 };
    if !(f.poolCap.0 > 0.0) { return 1.0; }
    let cap = investors::investor_pool(s).cap.clone();
    f.ids.iter().fold(0.0, |t, id| t + max(0.0, cap.get(id.as_str()).map_or(0.0, |v| v.0))) / f.poolCap.0
}
/// corporate.ts nextTeamWeight: what the next partners could raise over the last fund (the fund-growth law at a first fund).
fn next_team_weight(s: &mut GameState, i: usize) -> f64 {
    let g = pool_growth(s, i);
    max(0.0, g + chung_slope(1.0) * excess_of(ten_year_return(s, &s.rivals[i]), street_ten_year_return(s)))
}

// ---------------------------------------------------------------- the deeds moving with a company

/// rivals.ts conveyedCondIdx: the building's condition as it conveys.
fn conveyed_cond_idx(s: &GameState, rec: &ParcelRecord) -> f64 {
    let d = holding::disclosure_for(s, &rec.bbl);
    if let Some(q) = d.as_ref().and_then(|d| d.cond_idx) { return q; }
    if let Some(r) = s.rivals.iter().find(|r| r.bbls.iter().any(|b| b == &rec.bbl)) { if r.failedM.is_none() { return mark::deed_cond_idx(s, r, rec); } }
    if let Some(q) = s.holdings.get(&rec.bbl).and_then(|h| h.condIdx) { return q.0; }
    holding::cond_idx_for_grade(s, rec, d.and_then(|d| d.cond))
}
fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}
/// rivals.ts takeConveyedCond: the buyer takes the building in the condition it was sold in.
fn take_conveyed_cond(s: &mut GameState, i: usize, rec: &ParcelRecord, q0: Option<f64>) {
    let Some(q0) = q0 else { return };
    if rec.class.as_str() == "land" || !(rec.bldgArea.0 > 0.0) { return; }
    let q = max(0.20, min(rent::cond_ceiling(rec, s.month.0), q0));
    let g = cond_grade(q);
    let m = s.month;
    let r = &mut s.rivals[i];
    let c0 = JsNum(r.condIdx.map_or(0.72, |v| v.0));
    let entry: RivalCondEntry = serde_json::from_value(serde_json::json!({ "grade": if g == "obsolete" { "worn" } else { g }, "m": m, "q": JsNum(q), "c0": c0 })).unwrap();
    r.cond.get_or_insert_with(JsMap::new).set(&rec.bbl, entry);
}
/// rivals.ts transferDeed for a deed that moves with a company (no price, not a deal): the ledger and the hold clock
/// go with it, the old owner's paper settles at nothing.
fn transfer_deed_in_kind(s: &mut GameState, bbl: &str, to: usize) {
    let mut since: Option<f64> = None;
    for k in 0..s.rivals.len() {
        if k == to || !s.rivals[k].bbls.iter().any(|b| b == bbl) { continue; }
        if since.is_none() { since = Some(s.rivals[k].heldSince.as_ref().and_then(|h| h.get(bbl)).map_or(s.rivals[k].bornM.0, |v| v.0)); }
        // rivalLedger.ts moveRivalLedger
        if let Some(l) = firmops::take_rival_ledger(&mut s.rivals[k], bbl) { s.rivals[to].deedCf.get_or_insert_with(JsMap::new).set(bbl, l); }
        s.rivals[k].bbls.retain(|b| b != bbl);
        if let Some(j) = s.rivals[k].jvs.as_mut() { j.remove(bbl); }
        let mut r = s.rivals[k].clone();
        firmops::forget_deed(Some(s), &mut r, bbl);
        s.rivals[k] = r;
        rivaldebt::settle_sale(s, k, bbl, 0.0, 0.0);
    }
    let to_r = &mut s.rivals[to];
    if !to_r.bbls.iter().any(|b| b == bbl) { to_r.bbls.push(bbl.to_string()); }
    // rivals.ts dealLog
    if to_r.deals.is_none() {
        let log: Vec<RivalDealsItem> = to_r.heldSince.as_ref().map_or_else(Vec::new, |h| h.0.iter().map(|(b, m)| RivalDealsItem { m: *m, to: JsNum(m.0 + T::DEAL_WORK_M), bbl: b.clone() }).collect());
        to_r.deals = Some(log);
    }
    let m = s.month.0;
    to_r.heldSince.get_or_insert_with(JsMap::new).set(bbl, JsNum(since.unwrap_or(m)));
}
/// rivalDebt.ts assumeBook: the survivor takes the paper.
fn assume_book(s: &mut GameState, from: usize, to: usize) {
    let (fid, tid) = (s.rivals[from].id.clone(), s.rivals[to].id.clone());
    if let Some(l) = s.cityLoans.as_mut() { for (_, x) in l.0.iter_mut() { if x.obligorId == fid { x.obligorId = tid.clone(); } } }
    let lb = s.rivals[from].lineBal.map_or(0.0, |v| v.0);
    if lb > 0.0 { rivaldebt::add_to_line(s, to, lb); s.rivals[from].lineBal = Some(JsNum(0.0)); }
    rivaldebt::sync_debt(s, from);
    rivaldebt::sync_debt(s, to);
}

// ---------------------------------------------------------------- mergers

/// corporate.ts MERGES: the kinds of money that merge as companies.
fn merges(c: &str) -> bool {
    if matches!(c, "family_office" | "owner_user" | "pension_sma" | "cross_border") { return false; }
    let p = T::get(T::CAPITAL_POOL, c).unwrap();
    p == "pooled" || p == "deal" || c == "private_operator"
}
fn capital_of_mind(s: &GameState, r: &Rival) -> &'static str { cap_str(mind::mind_of(s, r).capital) }
/// corporate.ts bookMix: the book's shares by class and district, in the order first met.
fn book_mix(r: &Rival, recs: Recs) -> Vec<(String, f64)> {
    let n = r.bbls.len() as f64;
    let mut m: Vec<(String, f64)> = Vec::new();
    for b in &r.bbls {
        let Some(rec) = recs(b) else { continue };
        let k = format!("{}|{}", if rec.class.as_str() == "land" || !(rec.bldgArea.0 > 0.0) { "land" } else { rec.class.as_str() }, rec.district);
        match m.iter_mut().find(|(x, _)| *x == k) { Some(e) => e.1 += 1.0 / n, None => m.push((k, 1.0 / n)) }
    }
    m
}
/// corporate.ts overlap.
fn overlap(a: &[(String, f64)], b: &[(String, f64)]) -> f64 {
    let mut o = 0.0;
    for (k, x) in a { if let Some((_, y)) = b.iter().find(|(z, _)| z == k) { if *y != 0.0 && !y.is_nan() { o += min(*x, *y); } } }
    o
}
/// corporate.ts canAbsorb: the same kind of money, one that merges; the survivor sound; the combined debt under its
/// ceiling; and a plan for every deed it takes.
fn can_absorb(s: &GameState, lp: &LandPx, recs: Recs, into: usize, from: usize) -> bool {
    let (a, b) = (&s.rivals[into], &s.rivals[from]);
    let c = capital_of_mind(s, a);
    if into == from || truthy(a.stressMs) || a.runOffM.is_some() || !merges(c) || capital_of_mind(s, b) != c { return false; }
    let aum = a.aum.map_or(0.0, |v| v.0) + b.aum.map_or(0.0, |v| v.0);
    if !(aum > 0.0) || (a.debt.0 + b.debt.0) / aum > takeprivate::ltv_ceiling(s, a) { return false; }
    for bbl in &b.bbls {
        let Some(rec) = recs(bbl) else { return false };
        let v = holderfloor::holder_view(s, lp, &rec, bbl, None).map(|x| x.0);
        if !firmplans::box_admits(s, a, &rec, v.as_ref(), &firmplans::PlanOpts::default()) { return false; }
    }
    true
}
/// corporate.ts growthOver: the equity multiple over the last `yrs` year-ends; -Infinity when the chart is shorter.
fn growth_over(r: &Rival, yrs: f64) -> f64 {
    let n = r.eqHist.as_ref().map_or(0, |h| h.len());
    if yrs < 1.0 || (n as f64) < yrs + 1.0 { return f64::NEG_INFINITY; }
    let h = r.eqHist.as_ref().unwrap();
    let (e0, e1) = (h[n - 1 - yrs as usize].1 .0, h[n - 1].1 .0);
    if e0 > 0.0 { e1 / e0 } else { f64::NEG_INFINITY }
}
/// corporate.ts absorb: everything the absorbed firm had in motion goes with the company.
fn absorb(s: &mut GameState, p: &JsMap<ParcelRecord>, from: usize, into: usize) {
    { let mut r = s.rivals[into].clone(); let nav = rivalbook::nav_of(&r); rivalbook::open_record(s, &mut r, nav, false); s.rivals[into] = r; }
    let nav = rivalbook::nav_of(&s.rivals[from]);
    { let mut r = s.rivals[from].clone(); firmend::close_record(s, &mut r, nav, RecordEnd::Absorbed); s.rivals[from] = r; }
    { let mut r = s.rivals[from].clone(); let mut memo = firmend::StreetMemo::new(); firmend::spin_on_end(s, &mut r, &mut memo); s.rivals[from] = r; }
    { let mut r = s.rivals[into].clone(); workout::note_flow(s, &mut r, nav, true); s.rivals[into] = r; }
    let (fname, fid, iname, iid) = (s.rivals[from].name.clone(), s.rivals[from].id.clone(), s.rivals[into].name.clone(), s.rivals[into].id.clone());
    let n = s.rivals[from].bbls.len();
    { let mut r = s.rivals[into].clone(); firmend::milestone(s, &mut r, format!("Absorbed {fname} and its {n} building{}", if n == 1 { "" } else { "s" })); s.rivals[into] = r; }
    { let mut r = s.rivals[from].clone(); firmend::milestone(s, &mut r, format!("Absorbed into {iname}")); s.rivals[from] = r; }
    for li in s.listings.iter_mut() { if li.sellerId.as_deref() == Some(fid.as_str()) { li.sellerId = Some(iid.clone()); } }
    if let Some(ns) = s.rivalNotes.as_mut() { for rn in ns.iter_mut() { if rn.firmId == fid { rn.firmId = iid.clone(); rn.firm = iname.clone(); } } }
    let fb = s.rivals[from].bbls.clone();
    if let Some(ps) = s.portfolios.as_mut() { ps.retain(|x| !x.bbls.iter().any(|b| fb.contains(b))); }
    assume_book(s, from, into);
    if let Some(js) = s.cityJobs.as_mut() { for j in js.iter_mut() { if j.firmId.as_deref() == Some(fid.as_str()) && j.orphaned != Some(true) { j.firmId = Some(iid.clone()); } } }
    let mut snap = lots::TownSnap::new(s, p);
    for bbl in fb {
        let rec_b = lots::resolve_rec(p, s, &mut snap, &bbl);
        let q0 = rec_b.as_ref().filter(|r| r.class.as_str() != "land" && r.bldgArea.0 > 0.0).map(|r| conveyed_cond_idx(s, r));
        transfer_deed_in_kind(s, &bbl, into);
        if let Some(r) = rec_b { take_conveyed_cond(s, into, &r, q0); }
    }
    let fc = s.rivals[from].cash.0;
    s.rivals[into].cash = JsNum(s.rivals[into].cash.0 + fc);
    if let Some(u) = s.rivals[from].uncalled { s.rivals[into].uncalled = Some(JsNum(s.rivals[into].uncalled.map_or(0.0, |v| v.0) + u.0)); }
    s.rivals[into].basis = Some(JsNum(s.rivals[into].basis.map_or(0.0, |v| v.0) + s.rivals[from].basis.map_or(0.0, |v| v.0)));
    rivaldebt::sync_debt(s, into);
    let m = s.month;
    let r = &mut s.rivals[from];
    r.bbls = Vec::new(); r.debt = JsNum(0.0); r.cash = JsNum(0.0); r.uncalled = Some(JsNum(0.0)); r.aum = Some(JsNum(0.0)); r.stressMs = Some(JsNum(0.0));
    r.heldSince = Some(JsMap::new());
    r.extendedTo = None; r.balloonSale = None; r.deliveredM = None; r.fundRaise = None;
    r.failedM = Some(m);
    r.endReason = Some(RivalEndReason::Absorbed);
    r.takenOverBy = Some(iid);
    r.epilogueM = Some(JsNum(-1.0));
}
/// corporate.ts completeMerger: the survivor takes the book, its paper and partners, and keeps its own mind.
fn complete_merger(s: &mut GameState, p: &JsMap<ParcelRecord>, into: usize, from: usize, lead: String) {
    let n = s.rivals[from].bbls.len();
    let fname = s.rivals[from].name.clone();
    absorb(s, p, from, into);
    let aum = {
        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
        let mk = super::land::market_of(&s.econ);
        let lp = LandPx::new(&s.econ, mk.as_ref());
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        mark::mark_rival(s, &lp, &recs, &s.rivals[into]).aum
    };
    s.rivals[into].aum = Some(JsNum(round(aum)));
    career(s, into, format!("Merged with {fname} in {}", crate::fmt::number_to_string(year(s))));
    let t = format!("Merger · {lead}{} now owns {} buildings, {n} from {fname}. One fewer competing bidder.", s.rivals[into].name, s.rivals[into].bbls.len());
    news(s, "event", t);
}

/// plans.ts planValues' own view when none is given: a building read at its market appraisal (value.ts
/// marketAppraisal, no grade: rawMarketAppraisal times the market check). Dirt needs none.
fn appraised_view(s: &GameState, lp: &LandPx, rec: &ParcelRecord) -> Option<super::dealview::DealView> {
    if rec.class.as_str() == "land" || !(rec.bldgArea.0 > 0.0) { return None; }
    let bbl = &rec.bbl;
    if s.holdings.get(bbl).is_some() { panic!("corporate: not ported: marketAppraisal on a deed of yours (ownedHoldingValueFromRec)"); }
    let d = holding::disclosure_for(s, bbl);
    let cond = d.as_ref().and_then(|d| d.cond).unwrap_or_else(|| holding::initial_condition(rec));
    let idx = d.as_ref().and_then(|d| d.cond_idx).unwrap_or_else(|| holding::cond_idx_for_grade(s, rec, d.as_ref().and_then(|d| d.cond)));
    let raw = match &d {
        None => super::value::asset_value(lp, rec, &s.econ, cond, Some(idx)),
        Some(d) => {
            let mut v = holding::as_if_owned(s, bbl, 0.0, d, rec);
            v.cost_basis = 0.0;
            v.assessed = Some(super::value::asset_value(lp, rec, &s.econ, cond, Some(idx)));
            super::appraise::holding_value(lp, rec, &s.econ, &v, Some(s.month.0))
        }
    };
    let mark = raw * mark::market_adj(s, rec);
    super::dealview::deal_view(s, lp, rec, bbl, mark, None, None, false, false, false, false)
}
/// plans.ts firmLimit(s, parcels, r, rec): its value for the deed, with no view of its own given.
fn limit_max(s: &GameState, lp: &LandPx, recs: Recs, mk: Option<&crate::land::market::Market>, r: &Rival, rec: &ParcelRecord) -> Option<f64> {
    let lot = mk.and_then(|m| firmplans::lot_of(s, rec, m));
    let v = appraised_view(s, lp, rec);
    firmplans::firm_limit(s, lp, recs, r, rec, v.as_ref(), &firmplans::PlanOpts::default(), lot.as_ref()).map(|l| l.max)
}

/// The month's read of the town for the firms' valuations (a land market, a price ruler, records by deed).
fn with_reads<T>(s: &GameState, p: &JsMap<ParcelRecord>, f: impl FnOnce(&LandPx, Recs, Option<&crate::land::market::Market>) -> T) -> T {
    let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
    let mk = super::land::market_of(&s.econ);
    let lp = LandPx::new(&s.econ, mk.as_ref());
    let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
    f(&lp, &recs, mk.as_ref())
}

/// corporate.ts mergers: once a year, the mid-market pairs off on the same kind of money; the pair whose books
/// overlap most merges, the bigger taking the smaller, when the smaller has grown more slowly. At most one a year.
fn mergers(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let live: Vec<usize> = living(s).into_iter().filter(|&i| { let r = &s.rivals[i]; !truthy(r.stressMs) && r.runOffM.is_none() && r.bbls.len() >= 2 }).collect();
    if live.len() < 6 { return; }
    let aum = |i: usize| s.rivals[i].aum.map_or(0.0, |v| v.0);
    let mut sizes: Vec<f64> = live.iter().map(|&i| aum(i)).collect();
    appr::js_sort_numbers(&mut sizes);
    let (lo, hi) = (sizes[(sizes.len() as f64 * 0.2).floor() as usize], sizes[(sizes.len() as f64 * 0.75).floor() as usize]);
    let mid: Vec<usize> = live.into_iter().filter(|&i| aum(i) >= lo && aum(i) <= hi && merges(capital_of_mind(s, &s.rivals[i]))).collect();
    let pick = with_reads(s, p, |lp, recs, _| {
        let mixes: Vec<Vec<(String, f64)>> = mid.iter().map(|&i| book_mix(&s.rivals[i], recs)).collect();
        let mut pairs: Vec<(usize, usize, f64)> = Vec::new();
        for a in 0..mid.len() { for b in a + 1..mid.len() {
            let (ra, rb) = (&s.rivals[mid[a]], &s.rivals[mid[b]]);
            if capital_of_mind(s, ra) != capital_of_mind(s, rb) { continue; }
            let o = overlap(&mixes[a], &mixes[b]);
            if !(o > 0.0) { continue; }
            let (aa, ab) = (aum(mid[a]), aum(mid[b]));
            if aa > ab || (aa == ab && ra.id < rb.id) { pairs.push((mid[a], mid[b], o)); } else { pairs.push((mid[b], mid[a], o)); }
        } }
        pairs.sort_by(|x, y| {
            let d = y.2 - x.2;
            if d < 0.0 { return std::cmp::Ordering::Less; }
            if d > 0.0 { return std::cmp::Ordering::Greater; }
            let (xi, yi) = (&s.rivals[x.0].id, &s.rivals[y.0].id);
            if xi != yi { return xi.cmp(yi); }
            s.rivals[x.1].id.cmp(&s.rivals[y.1].id)
        });
        for (into, from, _) in pairs {
            let (ri, rf) = (&s.rivals[into], &s.rivals[from]);
            let yrs = min(10.0, min(rf.eqHist.as_ref().map_or(0, |h| h.len()) as f64 - 1.0, ri.eqHist.as_ref().map_or(0, |h| h.len()) as f64 - 1.0));
            if yrs >= 1.0 && growth_over(rf, yrs) > growth_over(ri, yrs) { continue; }
            if !can_absorb(s, lp, recs, into, from) { continue; }
            return Some((into, from));
        }
        None
    });
    if let Some((into, from)) = pick {
        let lead = format!("{} and {}. ", s.rivals[into].name, s.rivals[from].name);
        complete_merger(s, p, into, from, lead);
    }
}

// ---------------------------------------------------------------- platform sales

const INSTITUTIONS: [&str; 6] = ["Commonwealth Teachers' Pension", "Hanover Mutual", "Northern Assurance", "the State Employees' Fund",
    "Laurentian Life", "Merchant Navy Pension Trust"];
/// firmMind.ts institutionSource: an insurer or a pension fund by name is a separate account.
fn institution_source(name: &str) -> &'static str {
    const SMA: [&str; 6] = ["Mutual", "Life", "Assurance", "Pension", "Insurance", "Employees"];
    let words: Vec<&str> = name.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')).collect();
    if words.iter().any(|w| SMA.contains(w)) { "pension_sma" } else { "core_open_end" }
}
/// corporate.ts institutionFor: the next institution on the list, as a firm with its own founded mind.
fn institution_for(s: &GameState, i: usize) -> (String, &'static str, Rival) {
    let buyer = INSTITUTIONS[(s.platformSales.map_or(0.0, |v| v.0) as usize) % INSTITUTIONS.len()].to_string();
    let capital = institution_source(&buyer);
    let mut inst = s.rivals[i].clone();
    inst.id = format!("{}:sold{}", inst.id, crate::fmt::number_to_string(s.month.0));
    inst.capital = Some(serde_json::from_value::<TakePrivateRecordCapital>(serde_json::json!(capital)).unwrap());
    inst.targetLtv = JsNum(f64::NAN); inst.mind = None; inst.founder = None; inst.bornM = s.month; inst.fundM = None; inst.fundEndM = None;
    inst.mind = Some(mind::found_mind(s, &inst));
    (buyer, capital, inst)
}
/// corporate.ts gainFromTrade: the institution's values for the deeds, less moving the entity, over the founders' keep.
fn gain_from_trade(s: &GameState, p: &JsMap<ParcelRecord>, i: usize, inst: &Rival) -> bool {
    with_reads(s, p, |lp, recs, mk| {
        let q = takeprivate::take_private_quote(s, lp, recs, mk, &s.rivals[i]);
        if q.deeds == 0 || q.gross - q.debt <= 0.0 { return false; }
        let mut worth = 0.0;
        for b in &q.deed_bbls {
            let Some(rec) = recs(b) else { continue };
            worth += limit_max(s, lp, recs, mk, inst, &rec).unwrap_or(0.0);
        }
        let cost = q.gross * (firmplans::transfer_tax_rate(s) + 0.02) + q.debt * 0.01;
        let keep = q.keep + q.debt - q.cash;
        worth - cost > keep
    })
}
/// corporate.ts poolCovers: the pensions' and endowments' money there this year.
fn pool_covers(s: &mut GameState, nav: f64) -> bool { investors::pool_left(s, "endowment") + investors::pool_left(s, "pension") >= nav }
/// corporate.ts completePlatformSale: sold at NAV; the record reopens under the institution's money and mandate.
fn complete_platform_sale(s: &mut GameState, i: usize, buyer: &str, capital: &str, inst: &Rival, nav: f64, text: String) {
    investors::draw_rival_raise(s, nav, &["endowment", "pension"]);
    let m = s.month;
    s.rivals[i].soldToM = Some(m);
    s.platformSales = Some(JsNum(s.platformSales.map_or(0.0, |v| v.0) + 1.0));
    { let mut r = s.rivals[i].clone(); let mut memo = firmend::StreetMemo::new(); firmend::spin_on_end(s, &mut r, &mut memo); s.rivals[i] = r; }
    s.rivals[i].endSpunM = None;
    s.rivals[i].record = None;
    { let mut r = s.rivals[i].clone(); rivalbook::open_record(s, &mut r, nav, false); s.rivals[i] = r; }
    let r = &mut s.rivals[i];
    r.capital = Some(serde_json::from_value::<TakePrivateRecordCapital>(serde_json::json!(capital)).unwrap());
    r.mind = Some(FirmMind { foundedM: m, ..inst.mind.clone().unwrap() });
    r.genM = Some(m);
    r.targetLtv = r.mind.as_ref().unwrap().ltvTarget;
    r.fundRaise = None;
    career(s, i, format!("Sold to {buyer} in {}: an institution's money now", crate::fmt::number_to_string(year(s))));
    news(s, "event", text);
}
/// corporate.ts salesToInstitutions: once a year, a platform with a decade's doubling, credit open and the money there
/// sells to an institution on gain from trade.
fn sales_to_institutions(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    for i in living(s) {
        let nav = {
            let r = &s.rivals[i];
            if truthy(r.stressMs) || r.soldToM.is_some() || r.runOffM.is_some() || r.bbls.len() < 5 { continue; }
            if s.month.0 - r.bornM.0 < 180.0 || { let c = s.econ.creditIdx.0; if c.is_nan() { 1.0 } else { c } } < 1.0 { continue; }
            let h = r.eqHist.as_deref().unwrap_or(&[]);
            if h.len() < 11 { continue; }
            let (e0, e1) = (h[h.len() - 11].1 .0, h[h.len() - 1].1 .0);
            if !(e0 > 0.0) || e1 / e0 < 2.0 { continue; }
            let cur = capital_of_mind(s, r);
            if cur == "pension_sma" || cur == "core_open_end" || cur == "owner_user" { continue; }
            max(0.0, eq_of(r))
        };
        if !(nav > 0.0) || !pool_covers(s, nav) { continue; }
        let (buyer, capital, inst) = institution_for(s, i);
        if !gain_from_trade(s, p, i, &inst) { continue; }
        let text = format!("{} sold itself to {buyer} after a decade of strong returns. Founders out; name retained; expect a more conservative strategy.", s.rivals[i].name);
        complete_platform_sale(s, i, &buyer, capital, &inst, nav, text);
    }
}
/// corporate.ts sellToInstitution: a retiring sponsor's platform that beat the street, sold at NAV on gain from trade.
fn sell_to_institution(s: &mut GameState, p: &JsMap<ParcelRecord>, i: usize) -> bool {
    if truthy(s.rivals[i].stressMs) || { let c = s.econ.creditIdx.0; if c.is_nan() { 1.0 } else { c } } < 1.0 { return false; }
    let nav = max(0.0, eq_of(&s.rivals[i]));
    if !(nav > 0.0) { return false; }
    let (own, street) = (ten_year_return(s, &s.rivals[i]), street_ten_year_return(s));
    match (own, street) { (Some(o), Some(st)) if o >= st => {}, _ => return false }
    if !pool_covers(s, nav) { return false; }
    let (buyer, capital, inst) = institution_for(s, i);
    if !gain_from_trade(s, p, i, &inst) { return false; }
    let text = format!("{}'s founders have retired and sold the firm to {buyer}, on a decade's record that beat the street. Name retained; expect a more conservative strategy.", s.rivals[i].name);
    complete_platform_sale(s, i, &buyer, capital, &inst, nav, text);
    true
}
/// corporate.ts merge: at the departing firm's equity, to the first firm that could take it as a company and values
/// its deeds, less the debt plus the cash, at the equity or more.
fn merge(s: &mut GameState, p: &JsMap<ParcelRecord>, from: usize) -> bool {
    if s.rivals[from].bbls.is_empty() { return false; }
    let nav = max(0.0, eq_of(&s.rivals[from]));
    let pick = with_reads(s, p, |lp, recs, mk| {
        let mine = book_mix(&s.rivals[from], recs);
        let mut offers: Vec<(usize, f64)> = Vec::new();
        for x in living(s) {
            if x == from || !merges(capital_of_mind(s, &s.rivals[x])) { continue; }
            let o = overlap(&book_mix(&s.rivals[x], recs), &mine);
            if o > 0.0 { offers.push((x, o)); }
        }
        offers.sort_by(|a, b| { let d = b.1 - a.1; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { s.rivals[a.0].id.cmp(&s.rivals[b.0].id) } });
        let f = &s.rivals[from];
        for (into, _) in offers {
            if !can_absorb(s, lp, recs, into, from) { continue; }
            let (mut value, mut every) = (0.0, true);
            for b in &f.bbls {
                let lim = recs(b).and_then(|rec| limit_max(s, lp, recs, mk, &s.rivals[into], &rec));
                match lim { Some(l) => value += l, None => { every = false; break; } }
            }
            if !every || value - f.debt.0 + f.cash.0 < nav { continue; }
            return Some(into);
        }
        None
    });
    let Some(into) = pick else { return false };
    let lead = format!("{}'s founders have retired, and {} has taken the firm on. ", s.rivals[from].name, s.rivals[into].name);
    complete_merger(s, p, into, from, lead);
    true
}

// ---------------------------------------------------------------- the succession

#[derive(Clone, Copy, PartialEq, Eq)]
enum Path { Sponsor, Heirs, Institution }
/// corporate.ts pathOf: whose money a firm is decides its succession.
fn path_of(r: &Rival) -> Path {
    let c = mind::source_of(r);
    if c == "family_office" { return Path::Heirs; }
    match c.as_str() {
        "value_add_fund" | "opportunity_fund" | "land_fund" | "syndicator" | "merchant_builder" => Path::Sponsor,
        "private_operator" | "developer_owner" => Path::Heirs,
        _ => Path::Institution,
    }
}
/// corporate.ts handOver: the people in the seats become the firm's next generation.
fn hand_over(s: &mut GameState, i: usize, path: Path) {
    let m = mind_at(s, i);
    let gen = s.rivals[i].genM.map_or(m.foundedM.0, |v| v.0);
    if m.people.is_empty() || founders_gone_of(s, &m, gen, true) {
        let people = mind::successor_team(s, &s.rivals[i], cap_str(m.capital));
        s.rivals[i].mind = Some(FirmMind { people, ..m });
    }
    s.rivals[i].genM = Some(s.month);
    let lead = mind_at(s, i).people.first().map_or("a new team".to_string(), |p| p.name.clone());
    let y = crate::fmt::number_to_string(year(s));
    let text = match path {
        Path::Heirs => format!("A new generation took over in {y}, led by {lead}"),
        Path::Sponsor => format!("The founders retired in {y}; {lead} and the next partners carry the firm on"),
        Path::Institution => format!("New leadership in {y}: {lead}"),
    };
    career(s, i, text);
    if path == Path::Institution { return; }
    let name = s.rivals[i].name.clone();
    news(s, "info", if path == Path::Heirs { format!("{name} passed to the next generation; the family keeps the buildings.") }
        else { format!("{name}'s founders have retired. The next partners carry the firm on, raising on the record they inherit.") });
}
/// corporate.ts runOff: no new deals, no raise; the book goes out against a deadline.
fn run_off(s: &mut GameState, i: usize, until_m: f64) {
    let m = s.month;
    let live_job = s.cityJobs.as_ref().is_some_and(|js| js.iter().any(|j| j.firmId.as_deref() == Some(s.rivals[i].id.as_str()) && j.orphaned != Some(true)));
    let r = &mut s.rivals[i];
    r.runOffM = Some(m);
    r.fundRaise = None;
    if r.uncalled.is_some() && r.fundEndM.is_none() {
        r.fundEndM = Some(m);
        let empty = r.bbls.is_empty() && !live_job;
        if empty && r.uncalled.map_or(0.0, |v| v.0) > 0.0 { r.uncalled = Some(JsNum(0.0)); }
    }
    r.sellByM = Some(JsNum(max(m.0, until_m)));
}
/// corporate.ts heirsSellByM: the team's own pace to sell the book, plus a fund's allowance for an orderly sale.
fn heirs_sell_by_m(s: &GameState, r: &Rival) -> f64 {
    let slots = max(1.0, room::staff_of(s, r).1);
    s.month.0 + (T::PREMARKET_M + 1.0 + T::CONTRACT_CLOSE_M) + T::DEAL_WORK_M * (max(0.0, r.bbls.len() as f64 - 1.0) / slots).floor() + T::FUND_EXTENSION_M
}
/// rivals.ts canRetireInKind / retireInKind: a family, private operator or holding developer that owes nothing it
/// cannot clear winds up and keeps the buildings as a family holder.
fn retire_in_kind(s: &mut GameState, i: usize) -> bool {
    {
        let r = &s.rivals[i];
        if r.failedM.is_some() || truthy(r.stressMs) || r.bbls.is_empty() { return false; }
        let m = mind::mind_of(s, r);
        if !matches!(cap_str(m.capital), "family_office" | "private_operator" | "developer_owner") || !matches!(m.holdYears, Nullable::Null) { return false; }
        if s.cityJobs.as_ref().is_some_and(|js| js.iter().any(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true))) { return false; }
        if r.debt.0 > r.cash.0 { return false; }
        if s.listings.iter().any(|l| l.sellerId.as_deref() == Some(r.id.as_str())) { return false; }
    }
    let r = s.rivals[i].clone();
    let id = format!("x{}", r.id);
    let base = strip_suffix(&r.name);
    let holder = Holder {
        id: id.clone(), name: format!("{base} Family Holdings"), kind: SellerKind::Local,
        tier: if r.bbls.len() >= 4 { HolderTier::Major } else { HolderTier::Middle },
        since: JsNum(T::START_YEAR + (max(0.0, r.bornM.0) / 12.0).floor()),
        note: format!("Operated as {} until {}; wound up and kept the buildings. Family office; does not bid.", r.name, crate::fmt::number_to_string(year(s))),
    };
    let hname = holder.name.clone();
    s.retiredHolders.get_or_insert_with(Vec::new).push(holder);
    { let mut x = s.rivals[i].clone(); let nav = rivalbook::nav_of(&x); firmend::close_record(s, &mut x, nav, RecordEnd::Retired); s.rivals[i] = x; }
    let m = s.month;
    for b in r.bbls.clone() {
        s.deedHolder.get_or_insert_with(JsMap::new).set(&b, GameStateDeedHolderEntry { id: id.clone(), m });
        let mut x = s.rivals[i].clone(); firmops::forget_deed(Some(s), &mut x, &b); s.rivals[i] = x;
    }
    let n = r.bbls.len();
    let rid = r.id.clone();
    if let Some(l) = s.cityLoans.as_mut() { let gone: Vec<String> = l.0.iter().filter(|(_, x)| x.obligorId == rid).map(|(k, _)| k.clone()).collect(); for k in gone { l.remove(&k); } }
    let x = &mut s.rivals[i];
    x.cash = JsNum(x.cash.0 - x.debt.0);
    x.distributed = Some(JsNum(x.distributed.map_or(0.0, |v| v.0) + max(0.0, x.cash.0)));
    x.lineBal = Some(JsNum(0.0));
    x.debt = JsNum(0.0); x.cash = JsNum(0.0); x.bbls = Vec::new(); x.uncalled = Some(JsNum(0.0)); x.aum = Some(JsNum(0.0));
    x.heldSince = Some(JsMap::new());
    x.failedM = Some(m);
    x.endReason = Some(RivalEndReason::Retired);
    x.retiredM = Some(m);
    x.epilogueM = Some(JsNum(-1.0));
    let t = format!("{} has wound itself up. Debt repaid; the family keeps all {n} building{} as {hname}, a long-term holder that no longer bids.", x.name, if n == 1 { "" } else { "s" });
    news(s, "event", t);
    true
}
/// rivals.ts retireInKind's name: the firm's name less its company word (`/\s+(Co\.|Partners|…)$/i`: the leftmost
/// run of spaces after which one of the words ends the name).
fn strip_suffix(name: &str) -> String {
    const W: [&str; 11] = ["Co.", "Partners", "Holdings", "Capital", "Group", "Realty", "Trust", "Investments", "Estate Co.", "Property Co.", "Development Co."];
    let cs: Vec<(usize, char)> = name.char_indices().collect();
    for (k, &(i, c)) in cs.iter().enumerate() {
        if !c.is_whitespace() { continue; }
        let mut j = k;
        while j < cs.len() && cs[j].1.is_whitespace() { j += 1; }
        // \s+ backtracks, but no word starts with a space: the run is taken whole
        let rest = if j < cs.len() { &name[cs[j].0..] } else { "" };
        if W.iter().any(|w| rest.eq_ignore_ascii_case(w)) { return name[..i].to_string(); }
    }
    name.to_string()
}
/// corporate.ts succession: the case decided when the last of a generation's founding principals leaves.
fn succession(s: &mut GameState, p: &JsMap<ParcelRecord>, i: usize) {
    if s.rivals[i].failedM.is_some() || s.rivals[i].runOffM.is_some() { return; }
    let path = path_of(&s.rivals[i]);
    if path == Path::Institution { return hand_over(s, i, path); }
    if path == Path::Heirs {
        let (own, street) = (ten_year_return(s, &s.rivals[i]), street_ten_year_return(s));
        match (own, street) { (Some(o), Some(st)) if o < st => {}, _ => return hand_over(s, i, path) }
        if retire_in_kind(s, i) { return; }
        let by = heirs_sell_by_m(s, &s.rivals[i]);
        run_off(s, i, by);
        career(s, i, format!("The heirs decided to sell, in {}", crate::fmt::number_to_string(year(s))));
        let t = format!("{} heirs are exiting: {} buildings to be sold over the next few years.", s.rivals[i].name, s.rivals[i].bbls.len());
        news(s, "deal", t);
        return;
    }
    if sell_to_institution(s, p, i) { return; }
    if next_team_weight(s, i) >= 0.25 { return hand_over(s, i, path); }
    if merge(s, p, i) { return; }
    let m = mind_at(s, i);
    let by_hold = s.month.0 + 12.0 * m.holdYears.val().map_or(0.0, |v| v.0);
    let h = &m.horizon;
    let closed_end = h.get("kind").and_then(|k| k.as_str()) == Some("closed_end");
    let end_m = h.get("endM").and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    run_off(s, i, if closed_end && end_m > s.month.0 { min(end_m, by_hold) } else { by_hold });
    career(s, i, format!("The founders retired in {} with nobody to raise on their record; the firm is running off its book", crate::fmt::number_to_string(year(s))));
    let n = s.rivals[i].bbls.len();
    let t = format!("{}'s founders have retired and nobody has taken the firm on. It is running off: no new deals, and its {n} building{} will be sold as their holds end.", s.rivals[i].name, if n == 1 { "" } else { "s" });
    news(s, "deal", t);
}

/// corporate.ts tickCorporate.
pub fn tick_corporate(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.rivals.is_empty() { return; }
    for i in living(s) {
        if !deaths_and_log(s, i) { continue; }
        if s.rivals[i].runOffM.is_none() && founders_gone(s, i) { succession(s, p, i); }
    }
    let m = s.month.0;
    if m % 12.0 == 8.0 { mergers(s, p); sales_to_institutions(s, p); }
    if m % 12.0 != 0.0 { return; }
    for i in living(s) {
        retire_and_log(s, i);
        if s.rivals[i].runOffM.is_none() && founders_gone(s, i) { succession(s, p, i); }
    }
}

