//! THE TOWN'S BUILDERS, ONCE A MONTH (dev.ts `publicOpenings`, `tickBuilders`: `convertRegister`, `tickBuilderFirms`,
//! `foundersFor`; step 7 PRs 7.13 and 7.17; RUST_PORT_PLAN.md phase 3 item 5). A withdrawn listing whose scheme clears
//! its last ask is an opening; each opening has one would-be founder, who sets up when it can raise what it must from
//! the year's first-time money, there is a seat on the street, and the scheme passes at its own terms. At the January
//! sizing a builder whose looks found nothing in a year, with nothing on its books, winds up.
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;
use super::firmreview as fr;

const FOUNDER_ROWS: [&str; 2] = ["merchant_builder", "developer_owner"];
/// rivals.ts FIRM_CEILING_MIN / FIRM_CEILING_MAX.
const FIRM_CEILING_MIN: f64 = 100.0;
const FIRM_CEILING_MAX: f64 = 150.0;
/// rivals.ts FIRST_TIME_SHARE: what first-time sponsors raise of the year's money (Preqin 2015-2023) [S].
const FIRST_TIME_SHARE: f64 = 0.06;

pub(crate) fn ltv_row(row: &str) -> &'static [f64] { T::get(T::CAPITAL_LTV, row).unwrap() }
fn rec_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<ParcelRecord> {
    let mut snap = super::lots::TownSnap::new(s, p);
    super::lots::resolve_rec(p, s, &mut snap, bbl)
}

/// dev.ts founderProbe: a would-be founder of one kind of money, before it exists (no record, no book).
fn founder_probe(s: &GameState, row: &str, bbl: &str) -> Rival {
    serde_json::from_value(serde_json::json!({ "id": format!("founder:{bbl}:{row}"), "name": "founder", "capital": row, "cash": 0, "debt": 0, "bbls": [],
        "targetLtv": ltv_row(row)[1], "bornM": s.month.0 })).unwrap()
}
/// dev.ts builderProfOf: the neutral record of a builder of this kind of money.
pub(crate) fn builder_prof_of(row: &str) -> BuilderProf {
    serde_json::from_value(serde_json::json!({ "bar": 1, "minDemand": 0, "spec": 0.5, "maxFloors": 200, "ltc": ltv_row(row)[1],
        "uses": ["office", "retail", "multifamily", "industrial"], "outlook": 1, "momentum": 0, "maxShare": 1 })).unwrap()
}

/// dev.ts publicOpenings: a land or teardown listing withdrawn unsold last month whose scheme, priced by a merchant
/// builder of no record, clears its last ask on terms a construction desk would lend on.
pub fn public_openings(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let Some(mk) = super::land::market_of(&s.econ) else { return };
    let month = s.month.0;
    let ws: Vec<(String, f64)> = s.withdrawn.iter().flat_map(|w| &w.0).filter(|(_, x)| !(x.m.0 < month - 1.0)).map(|(b, x)| (b.clone(), x.ask.0)).collect();
    // each lot by itself, shared out (an opening noted is read by none of them), then noted in the list's order
    let st: &GameState = s;
    let snap = std::cell::RefCell::new(super::lots::TownSnap::new(st, p));
    let found = super::lanes::read(st, &super::value::LandPx::new(&st.econ, Some(&mk)), &|b: &str| super::lots::resolve_rec(p, st, &mut snap.borrow_mut(), b), ws.len(), 1, |_, recs, i| {
        let (s, bbl, ask) = (st, ws[i].0.as_str(), ws[i].1);
        if s.cityJobs.iter().flatten().any(|j| j.bbl == bbl) || s.cityPlans.iter().flatten().any(|pl| pl.bbl == bbl) { return None; }
        let rec = recs(bbl)?;
        if !(rec.lotArea.0 > 0.0) || s.holdings.get(bbl).is_some() || s.developments.get(bbl).is_some() || s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { return None; }
        let standing = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
        if standing && fr::worth_clearing(s, &rec, &mk).is_none() { return None; }
        let probe = founder_probe(s, "merchant_builder", bbl);
        let ds = super::citygrowth::dev_scheme(s, &probe, &rec, &mk, None)?;
        let demo = if standing { super::value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0) } else { 0.0 };
        if !(ds.on.start - demo >= ask) { return None; }
        let use_: &str = if ds.on.use_ == "retail" && fr::retail_wants_mixed(s, &rec) { "mixed" } else { ds.on.use_ };
        let lead = super::devmonth::dominant_of(&super::groundbreak::dev_mix(use_));
        let ltv_max = super::mind::mind_of(s, &probe).ltvMax.0;
        let product = ds.product.map(|i| crate::land::products::PRODUCTS[i].key);
        let u = super::devplan::underwrite_site(s, p, &rec, use_, ds.floors, fr::city_coverage(use_), Some(ask), T::get(T::PLAN_LEAD_M, lead).unwrap(), product, 0.5, Some(ltv_max))?;
        u.financeable.then_some((u.plan.basis_total, u.plan.ltc))
    });
    for ((bbl, ask), f) in ws.iter().zip(found) { if let Some((basis, ltc)) = f { fr::note_opening(s, bbl, basis, ltc, Some(*ask)); } }
}

/// rivals.ts firmCeiling: the street's seats, grown with the built stock from the street the town opened with.
fn firm_ceiling(s: &mut GameState) -> f64 {
    let now: f64 = ["office", "retail", "multifamily", "industrial"].iter().map(|k| max(0.0, s.econ.stock.get(k).map_or(0.0, |v| v.0))).sum();
    if !s.firmStock0.is_some_and(|v| v.0 > 0.0) && now > 0.0 { s.firmStock0 = Some(JsNum(now)); }
    let grow = match s.firmStock0 { Some(v) if v.0 > 0.0 => now / v.0, _ => 1.0 };
    let base = max(FIRM_CEILING_MIN, min(FIRM_CEILING_MAX, s.firmLive0.map_or(FIRM_CEILING_MIN, |v| v.0)));
    max(FIRM_CEILING_MIN, min(FIRM_CEILING_MAX, round(base * grow)))
}
/// rivals.ts firmSeats: seats open on the street for a new firm.
fn firm_seats(s: &mut GameState) -> f64 {
    let live = s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none()).count() as f64;
    firm_ceiling(s) - live
}
/// rivals.ts firstCloseOf (local and family): what a first-time sponsor raises this year.
fn first_close_of(s: &mut GameState) -> f64 {
    let p = super::investors::investor_pool(s);
    FIRST_TIME_SHARE * ["local", "family"].iter().map(|id| max(0.0, p.cap.get(id).map_or(0.0, |v| v.0))).sum::<f64>()
}
/// rivals.ts firstClosedThisYear.
pub(super) fn first_closed_this_year(s: &GameState) -> f64 {
    let y = (s.month.0 / 12.0).floor();
    match &s.firstCloseYr { Some(f) if f.y.0 == y => f.amt.0, _ => 0.0 }
}
/// rivals.ts noteFirstClose.
fn note_first_close(s: &mut GameState, amt: f64) {
    let y = (s.month.0 / 12.0).floor();
    s.firstCloseYr = Some(GameStateFirstCloseYr { y: JsNum(y), amt: JsNum(first_closed_this_year(s) + max(0.0, amt)) });
}

/// The builders a town opens with (creation/pipeline_open.rs). dev.ts founderScheme: for each kind of money, its own scheme on the site less the ground's price; the better.
pub(crate) fn founder_scheme(s: &GameState, p: &JsMap<ParcelRecord>, mk: &crate::land::market::Market, o: &GameStateBuilderOpeningsItem) -> Option<(&'static str, f64, Rival, &'static str)> {
    let rec = rec_of(s, p, &o.bbl)?;
    if !(rec.lotArea.0 > 0.0) { return None; }
    let standing = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
    let land = match o.land { Some(l) => l.0, None => if standing { super::devfeas::redevelopment_basis(s, &rec, mk) } else {
        let lp = super::value::LandPx::new(&s.econ, Some(mk));
        super::listings::owner_ask_psf(&lp, &rec, s) * rec.lotArea.0
    } };
    let mut best: Option<(&'static str, f64, Rival, &'static str)> = None;
    for row in FOUNDER_ROWS {
        let probe = founder_probe(s, row, &o.bbl);
        let Some(ds) = super::citygrowth::dev_scheme(s, &probe, &rec, mk, None) else { continue };
        let surplus = ds.on.start - if standing { super::value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0) } else { 0.0 } - land;
        if surplus >= 0.0 && best.as_ref().is_none_or(|b| surplus > b.1) { best = Some((row, surplus, probe, ds.on.use_)); }
    }
    best
}
/// Who would found a firm on this opening, and what for: the kind of money, the scheme and the firm.
struct Founding { row: &'static str, over: f64, firm: Rival, use_: &'static str, basis: f64, ltc: f64 }
/// A FOUNDER SETS UP TO BUILD ON A SITE IT WOULD SIGN FOR, read by the firm it is about to open, on the test that firm puts to
/// every site (firmreview.rs would_sign): the better of the two kinds of money. It was a shorter test (the scheme over the
/// asking price), by nobody in particular: 107 of 185 founders in three small towns raised money for a site they then turned down,
/// and lived on it with nothing to build.
fn founding(s: &GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>, mk: &crate::land::market::Market, stretch: f64, bbl: &str) -> Option<Founding> {
    let mut best: Option<Founding> = None;
    for row in FOUNDER_ROWS {
        let firm = would_be(s, row, 0.0, bbl);
        let Some((plan, over)) = fr::would_sign(s, p, adj, mk, stretch, &firm, bbl) else { continue };
        if best.as_ref().is_some_and(|b| over <= b.over) { continue; }
        best = Some(Founding { row, over, firm, use_: super::devmonth::dominant_of(&plan.mix), basis: plan.basis_total, ltc: plan.ltc });
    }
    best
}
/// What a founder raises: its own cheque into the scheme, its office until the building opens, and a development manager while it is
/// built (firmbills.rs managers), the building's opening
/// being the first day it can bring money in: the months to plan it and to build one of its kind, as every firm's own team is
/// timed (room.rs dev_team_of). It raised a year of them until 2026-12-25, so the 19 months of planning ate the money for the
/// building before it was started: 95% of small towns' new builders were gone in ten years, where 65% of the workplaces
/// opened in the US in 2013 were [S: BLS, 34.7% still open in 2023].
/// https://www.bls.gov/opub/ted/2024/34-7-percent-of-business-establishments-born-in-2013-were-still-operating-in-2023.htm
fn founder_need(s: &GameState, f: &Founding) -> f64 {
    let cheque = max(0.0, f.basis * (1.0 - f.ltc)) * super::room::sponsor_share_of(s, &f.firm);
    let lead = f.use_;
    let build = T::get(T::BUILD_MONTHS, lead).unwrap();
    let building = (build[0] + build[1]) / 2.0;
    let months = T::get(T::PLAN_LEAD_M, lead).unwrap() + building;
    round(cheque + months * super::firmbills::firm_overhead_annual(s.econ.costIdx.0, 0.0) / 12.0 + building * super::firmbills::dev_team_cost_monthly(s, super::firmbills::managers_for(1.0)))
}

const BUILDER_SURNAMES: [&str; 48] = [
    "Halvorsen", "Ostrander", "Pruitt", "Castellano", "Brannigan", "Okafor", "Lindqvist", "Marchetti",
    "Delacroix", "Whitcombe", "Fairbanks", "Kowalczyk", "Ruiz", "Tremblay", "Abernathy", "Nakamura",
    "Sorensen", "Galloway", "Petrakis", "Mbeki", "Hollister", "Vasquez", "Drummond", "Kessler",
    "Albright", "Ferraro", "Quinlan", "Stavros", "Mendel", "Okonkwo", "Bergstrom", "Calloway",
    "Desmond", "Engstrom", "Fitzgerald", "Grimaldi", "Haverford", "Iverson", "Jablonski", "Kincaid",
    "Lowenthal", "Moriarty", "Novak", "Orsini", "Pendleton", "Rourke", "Szabo", "Valentine",
];
const BUILDER_FIRST: [&str; 20] = ["Ana", "Ben", "Carla", "Dev", "Elena", "Frank", "Grace", "Hugo", "Iris", "Jon", "Kai", "Lena", "Marco", "Nadia", "Omar", "Priya", "Ray", "Sofia", "Tom", "Vera"];
const BUILDER_KIND: [&str; 7] = ["Development", "Builders", "Building Co.", "Development Group", "Construction", "Properties", "& Partners"];
/// dev.ts builderName: a name not already on the street (world generation, hashed), and its founder.
pub fn builder_name(s: &GameState, n: f64) -> (String, String) {
    let seed = crate::fmt::number_to_string(s.seed.0);
    let n = crate::fmt::number_to_string(n);
    let hash = |k: usize, x: &str| super::demand::hash01(&format!("{seed}:builder:{n}:{k}:{x}"));
    for k in 0..40 {
        let h = |x: &str| hash(k, x);
        let sur = BUILDER_SURNAMES[(h("s") * BUILDER_SURNAMES.len() as f64).floor() as usize];
        let kind = BUILDER_KIND[(h("k") * BUILDER_KIND.len() as f64).floor() as usize];
        let name = if kind == "& Partners" { format!("{sur} & Partners") } else { format!("{sur} {kind}") };
        if s.builders.iter().flatten().any(|b| b.name == name) || s.rivals.iter().any(|r| r.name == name) { continue; }
        return (name, format!("{} {sur}", BUILDER_FIRST[(h("f") * BUILDER_FIRST.len() as f64).floor() as usize]));
    }
    // THE PLAIN NAMES ARE TAKEN (late game 6: "Builder No. 503"). Builders come and go for a century and 48 surnames in 7
    // forms run out. Real ones then trade under the founder's full name or two partners' surnames: 6,720 and 15,792 more.
    // Looked up from this builder's own place in the list, so it always ends on a free one while there is one.
    let used: std::collections::HashSet<&str> = s.builders.iter().flatten().map(|b| b.name.as_str()).chain(s.rivals.iter().map(|r| r.name.as_str())).collect();
    let (ns, nf, nk) = (BUILDER_SURNAMES.len(), BUILDER_FIRST.len(), BUILDER_KIND.len());
    let full = ns * nf * nk;
    let two = ns * ns * nk;
    let start = |of: &str, len: usize| (hash(40, of) * len as f64).floor() as usize;
    let form = |lead: String, kind: &str| if kind == "& Partners" { format!("{lead} & Partners") } else { format!("{lead} {kind}") };
    let at = start("full", full);
    for j in 0..full {
        let i = (at + j) % full;
        let (sur, first) = (BUILDER_SURNAMES[i % ns], BUILDER_FIRST[i / ns % nf]);
        let name = form(format!("{first} {sur}"), BUILDER_KIND[i / (ns * nf)]);
        if !used.contains(name.as_str()) { return (name, format!("{first} {sur}")); }
    }
    let at = start("two", two);
    let first = BUILDER_FIRST[start("f", nf)];
    for j in 0..two {
        let i = (at + j) % two;
        let (a, b, kind) = (BUILDER_SURNAMES[i % ns], BUILDER_SURNAMES[i / ns % ns], BUILDER_KIND[i / (ns * ns)]);
        if a == b { continue; }
        let name = if kind == "& Partners" { format!("{a}, {b} & Partners") } else { format!("{a} & {b} {kind}") };
        if !used.contains(name.as_str()) { return (name, format!("{first} {a}")); }
    }
    (format!("{first} {} {n}", BUILDER_SURNAMES[start("s", ns)]), first.into())
}
fn new_rival(s: &GameState, name: &str, founder: &str, prof: BuilderProf, row: &str, cash: f64, target_ltv: f64, site: Option<&str>, career: &str) -> Rival {
    let mut v = serde_json::json!({ "id": format!("r{}", s.rivals.len()), "name": name, "founder": founder, "builderProf": prof, "capital": row,
        "cash": cash, "debt": 0, "bbls": [], "targetLtv": target_ltv, "bornM": s.month.0, "career": [{ "m": s.month.0, "text": career }] });
    if let Some(b) = site { v["foundingSite"] = serde_json::json!(b); }
    serde_json::from_value(v).unwrap()
}
/// A new firm on the street, with its building team and its record from the month it opens: opened later, its first
/// results were lost.
fn open_firm(s: &mut GameState, r: Rival) -> usize {
    s.rivals.push(r);
    let i = s.rivals.len() - 1;
    super::transfer::size_dev_team(s, i);
    let mut r = s.rivals[i].clone();
    let nav = super::rivalbook::nav_of(&r);
    super::rivalbook::open_record(s, &mut r, nav, false);
    s.rivals[i] = r;
    i
}
/// dev.ts foundBuilderFirm: a founder's firm on the street, its kind of money, what it raised, the site it set up for.
fn found_builder_firm(s: &mut GameState, row: &str, raised: f64, site: &str) -> usize {
    let r = would_be(s, row, raised, site);
    s.nextBuilderId = Some(JsNum(s.nextBuilderId.map_or(1.0, |v| v.0) + 1.0));
    open_firm(s, r)
}
/// The next firm a founder would open: its name, its people and how it judges a site come with its place on the street.
fn would_be(s: &GameState, row: &str, raised: f64, site: &str) -> Rival {
    let (name, founder) = builder_name(s, s.nextBuilderId.map_or(1.0, |v| v.0));
    let holds = row == "developer_owner";
    let career = format!("Founded by {founder}, a local {}, on {} raised from local and family money",
        if holds { "developer that holds what it builds" } else { "builder that sells what it builds" }, super::demand::money(raised));
    new_rival(s, &name, &founder, builder_prof_of(row), row, raised, fixed(ltv_row(row)[1], 2), Some(site), &career)
}
/// dev.ts newBuilderFirm: an old register's builder becomes a firm, its own habits and its free money.
fn new_builder_firm(s: &mut GameState, b: &Builder, capital: f64) -> usize {
    let row = if b.prof.ltc.0 < ltv_row("merchant_builder")[0] { "developer_owner" } else { "merchant_builder" };
    let holds = row == "developer_owner";
    let career = format!("Founded by {}, a local {}, with {}", b.founder, if holds { "developer building on its own money" } else { "builder that sells what it builds" }, super::demand::money(capital));
    let r = new_rival(s, &b.name, &b.founder, b.prof.clone(), row, capital, fixed(max(0.0, min(0.8, b.prof.ltc.0)), 2), None, &career);
    open_firm(s, r)
}

/// The most schemes read ahead of their founders' turns: lanes enough for any machine, and few to throw away.
const SCHEMES_AHEAD: usize = 8;
/// dev.ts foundersFor: who sets up this month, one would-be founder an opening.
fn founders_for(s: &mut GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>) {
    let open = s.builderOpenings.take().unwrap_or_default();
    s.builderOpenings = Some(Vec::new());
    let Some(mk) = super::land::market_of(&s.econ) else { return };
    // The founders' schemes ahead of their turns, shared out: no more at a time than there are seats, so none is worked
    // out that no founder could sit down for, and those left are read again once a firm has opened: the next founder's is
    // another firm, with a judgement of its own.
    let stretch = super::streetread::equity_stretch(s);
    let mut schemes = std::collections::VecDeque::new();
    for (at, o) in open.iter().enumerate() {
        let seats = firm_seats(s);
        if seats <= 0.0 { break; }
        if schemes.is_empty() {
            let (st, n) = (&*s, SCHEMES_AHEAD.min(seats as usize).clamp(1, open.len() - at));
            let snap = std::cell::RefCell::new(super::lots::TownSnap::new(st, p));
            schemes.extend(super::lanes::read(st, &super::value::LandPx::new(&st.econ, Some(&mk)), &|b: &str| super::lots::resolve_rec(p, st, &mut snap.borrow_mut(), b), n, 1, |_, _, i| founding(st, p, adj, &mk, stretch, &open[at + i].bbl)));
        }
        let Some(f) = schemes.pop_front().unwrap() else { continue };
        let need = founder_need(s, &f);
        if !(need > 0.0) || need > first_close_of(s) - first_closed_this_year(s) { continue; }
        let left = { let pl = super::investors::investor_pool(s); super::investors::pool_left(pl, "local") + super::investors::pool_left(pl, "family") };
        if left < need { continue; }
        super::investors::draw_rival_raise(s, need, &["local", "family"]);
        note_first_close(s, need);
        let row = f.row;
        let i = found_builder_firm(s, row, need, &o.bbl);
        schemes.clear();
        let r = &s.rivals[i];
        let text = format!("New {} · {} · founder {} · {} raised to build on an available site.", if row == "developer_owner" { "developer" } else { "builder" },
            r.name, r.founder.as_deref().unwrap_or(""), super::demand::money(r.cash.0));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("info").unwrap(), text, bbl: None, why: None, lease: None });
    }
}

/// dev.ts convertRegister: an old save's register builders become firms; its plans with no builder come off file.
fn convert_register(s: &mut GameState) {
    let mut owed: Vec<(String, f64)> = Vec::new();
    for j in s.cityJobs.iter().flatten() {
        if let (Some(b), None) = (j.builderId.as_deref(), j.firmId.as_deref()) {
            let c = j.coInvest.map_or(0.0, |v| v.0);
            match owed.iter_mut().find(|x| x.0 == b) { Some(x) => x.1 += c, None => owed.push((b.to_string(), c)) }
        }
    }
    let n = s.builders.as_ref().map_or(0, |b| b.len());
    for bi in 0..n {
        if s.builders.as_ref().unwrap()[bi].failedM.is_some() { continue; }
        let b = s.builders.as_ref().unwrap()[bi].clone();
        let o = owed.iter().find(|x| x.0 == b.id).map_or(0.0, |x| x.1);
        let free = max(0.0, round(b.capital.0 - o));
        {
            let bm = &mut s.builders.as_mut().unwrap()[bi];
            bm.capital = JsNum(bm.capital.0 - free);
            bm.committed = JsNum(o);
        }
        let ri = new_builder_firm(s, &b, free);
        let rid = s.rivals[ri].id.clone();
        for pl in s.cityPlans.iter_mut().flatten() { if pl.builderId.as_deref() == Some(b.id.as_str()) { pl.firmId = Some(rid.clone()); pl.builderId = None; } }
        let bm = &mut s.builders.as_mut().unwrap()[bi];
        bm.failedM = Some(s.month);
        bm.endReason = BuilderEndReason::from_js("retired");
    }
    if let Some(pl) = s.cityPlans.as_mut() { pl.retain(|x| x.firmId.as_deref().is_some_and(|f| !f.is_empty())); } else { s.cityPlans = Some(Vec::new()); }
    s.builderFirms = Some(true);
}

/// dev.ts tickBuilderFirms: the founders, then at the January sizing a builder with a year of looks and nothing found,
/// and nothing on its books, winds up.
fn tick_builder_firms(s: &mut GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>) {
    founders_for(s, p, adj);
    if s.month.0 % 12.0 != 0.0 { return; }
    let month = s.month;
    let mut memo = super::firmend::StreetMemo::new();
    for i in 0..s.rivals.len() {
        let r = &s.rivals[i];
        if r.builderProf.is_none() || r.failedM.is_some() || r.retiredM.is_some() { continue; }
        let looks = r.devLooks.map_or(0.0, |v| v.0);
        s.rivals[i].devLooks = Some(JsNum(0.0));
        let r = &s.rivals[i];
        let l = r.devTeam.as_ref().map_or(0.0, |t| t.L.0);
        if !(l > 0.0) || looks < 12.0 * l { continue; }
        if r.lastPencilM.map_or(f64::NEG_INFINITY, |v| v.0) > month.0 - 12.0 { continue; }
        if !r.bbls.is_empty() || s.cityJobs.iter().flatten().any(|j| j.firmId.as_deref() == Some(r.id.as_str())) || s.cityPlans.iter().flatten().any(|pl| pl.firmId.as_deref() == Some(r.id.as_str())) { continue; }
        if r.debt.0 > 0.0 || r.lineBal.map_or(0.0, |v| v.0) > 0.0 { continue; }
        let mut r = s.rivals[i].clone();
        let cash = r.cash.0;
        super::firmend::close_record(s, &mut r, cash, RecordEnd::WoundUp);
        super::firmend::spin_on_end(s, &mut r, &mut memo);
        r.cash = JsNum(0.0); r.uncalled = Some(JsNum(0.0)); r.aum = Some(JsNum(0.0));
        r.retiredM = Some(month); r.failedM = Some(month); r.endReason = Some(RivalEndReason::Retired);
        let text = format!("{} closed the firm after a year with no viable project", r.founder.as_deref().unwrap_or(""));
        r.career.get_or_insert_with(Vec::new).push(RivalCareerItem { m: month, text });
        s.rivals[i] = r;
    }
}

/// dev.ts tickBuilders: the roster, once a month.
pub fn tick_builders(s: &mut GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>) {
    if s.builderFirms != Some(true) { convert_register(s); }
    tick_builder_firms(s, p, adj);
}
