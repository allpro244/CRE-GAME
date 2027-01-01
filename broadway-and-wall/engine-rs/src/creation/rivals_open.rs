//! THE OPENING'S FIRMS (rivals.ts initRivals): the town's deeds shared by kind of owner, the firm seats each kind of
//! money gets, the deeds dealt to them, the firms named and their books opened.
use super::composition::{self as C, NF};
use crate::month::tables::{self as T, get};
use crate::state::types::{AssetClass, GameState, ParcelRecord, Rival};
use crate::state::{JsMap, JsNum};
use serde_json::{Map, Value};

/// What the deal reads before any firm exists (rivals.ts openingProbe.last): the target, the seats, the party of each
/// deed, the builders.
pub struct Deal { pub target: C::Target, pub seats: Vec<f64>, pub party: Vec<(String, usize)>, pub builders0: f64 }

fn built_class(c: AssetClass) -> Option<&'static str> {
    match c { AssetClass::Office => Some("office"), AssetClass::Retail => Some("retail"), AssetClass::Multifamily => Some("multifamily"), AssetClass::Industrial => Some("industrial"), _ => None }
}

/// initRivals up to the deal: the town's deeds, their target, the seats and each deed's party.
pub fn opening_deal(s: &GameState, parcels: &JsMap<ParcelRecord>) -> Deal {
    let mk = crate::month::land::market_of(&s.econ);
    let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
    let mut deeds = Vec::new();
    for (b, rec) in parcels.0.iter() {
        let Some(k) = built_class(rec.class) else { continue };
        if !(rec.bldgArea.0 > 0.0) { continue; }
        let v = crate::month::value::asset_value(&lp, rec, &s.econ, crate::month::holding::initial_condition(rec), None);
        if v > 0.0 { deeds.push((b.clone(), k, rec.bldgArea.0, v)); }
    }
    let field = s.setup.as_ref().map(|x| x.field.as_str());
    let drop: Vec<&str> = field.and_then(|f| get(T::FIELD_DROP, f)).map_or(Vec::new(), |d| d.split(',').filter(|x| !x.is_empty()).collect());
    let pop = s.econ.population.map_or(0.0, |v| v.0);
    let dollar = s.econ.priceLevel.map_or(1.0, |v| v.0) * s.econ.cpi.map_or(1.0, |v| v.0);
    let target = C::town_target(deeds, pop, dollar, !drop.contains(&"value_add_fund"));
    let builders0 = if s.builderFirms == Some(true) { C::opening_builders(&s.econ) } else { 0.0 };
    let w: Vec<f64> = (0..NF).map(|k| if drop.contains(&T::FIRM_KINDS[k]) { 0.0 } else { target.deeds[k] }).collect();
    let (seats, party) = seat_and_deal(&target.rows, C::cbp_firms(pop, builders0, crate::month::playerquote::firm_most(s)), w);
    Deal { target, seats, party, builders0 }
}
/// The firm seats of each kind of money and each deed's party. A listed or non-traded REIT or a private operator is named
/// for the kind of building it owns (init_rivals), so it needs one. Seats go by how many deeds a kind should hold and
/// deeds by value, so in a town with few big buildings such a kind can be given a seat and no building. It is then not in
/// this town, like a kind the setup leaves out: its seats and its share go to the others. (At most once a kind. A town
/// where every one of them holds something is dealt once.)
fn seat_and_deal(rows: &[C::Row], n: f64, mut w: Vec<f64>) -> (Vec<f64>, Vec<(String, usize)>) {
    loop {
        let seats = C::apportion(n, &w);
        let party = C::deal_deeds(rows, &seats);
        match (0..NF).find(|&k| seats[k] > 0.0 && OF_A_CLASS.contains(&T::FIRM_KINDS[k]) && !party.iter().any(|x| x.1 == k)) {
            Some(none) => w[none] = 0.0,
            None => return (seats, party),
        }
    }
}
/// The kinds of firm that keep to a class of building (init_rivals gives each firm one it holds).
const OF_A_CLASS: [&str; 3] = ["reit_listed", "reit_nontraded", "private_operator"];

fn shares_value(s: &C::Shares) -> Value {
    let mut m = Map::new();
    for (i, v) in s.iter().enumerate() { m.insert(C::party_name(i).into(), num(*v)); }
    Value::Object(m)
}
fn num(x: f64) -> Value { serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number) }
/// The deal as openingProbe.last holds it (JSON, compared as sets).
pub fn deal_value(d: &Deal) -> Value {
    let t = &d.target;
    let rows: Vec<Value> = t.rows.iter().map(|r| serde_json::json!({ "id": r.id, "k": r.k, "sf": num(r.sf), "v": num(r.v), "s": shares_value(&r.s) })).collect();
    let mut seats = Map::new();
    for k in 0..NF { seats.insert(T::FIRM_KINDS[k].into(), num(d.seats[k])); }
    let mut party = Map::new();
    for (b, p) in &d.party { party.insert(b.clone(), Value::from(C::party_name(*p))); }
    serde_json::json!({
        "target": { "emp": num(t.emp), "stock": num(t.stock), "synCut": num(t.syn_cut), "value": shares_value(&t.value), "deeds": shares_value(&t.deeds), "rows": rows },
        "seats": seats, "party": party, "builders0": num(d.builders0),
    })
}

// ── the firms ───────────────────────────────────────────────────────────

/// rivals.ts spareFirmName (as month/firmentry.rs has it, private there).
fn spare_firm_name(used: &[String], lead: Option<&str>, houses: &[&str]) -> Option<String> {
    let pool = T::NAME_POOL;
    let heads: Vec<&str> = match lead { Some(l) => vec![l], None => pool.to_vec() };
    let has = |n: &str| used.iter().any(|u| u == n);
    for a in &heads { for h in houses { let n = format!("{a} {h}"); if !has(&n) { return Some(n); } } }
    for a in &heads {
        for b in pool {
            if a == b { continue; }
            let n = format!("{a} & {b}"); if !has(&n) { return Some(n); }
            let m = format!("{a} {b} {}", T::HOUSES[(a.encode_utf16().count() + b.encode_utf16().count()) % T::HOUSES.len()]); if !has(&m) { return Some(m); }
        }
    }
    None
}
/// rivals.ts kindNames: `n` names for a kind of money, the roster's own first, in this town's order.
fn kind_names(s: &GameState, kind: &str, n: usize, used: &mut Vec<String>) -> Vec<String> {
    use crate::month::mind::founding;
    let of_kind = |xs: &[(&str, &str)], used: &Vec<String>| -> Vec<String> {
        let mut v: Vec<&str> = xs.iter().filter(|(nm, k)| *k == kind && !used.iter().any(|u| u == nm)).map(|(nm, _)| *nm).collect();
        crate::month::firmops::js_sort_by(&mut v, |a, b| founding(s, a, "seat") - founding(s, b, "seat"));
        v.into_iter().map(String::from).collect()
    };
    let mut names = of_kind(T::ROSTER_OPENING_KINDS, used);
    names.extend(of_kind(T::ROSTER_SPARE_KINDS, used));
    names.truncate(n);
    used.extend(names.iter().cloned());
    let pool = T::NAME_POOL;
    for i in names.len()..n {
        let forms: Vec<&str> = if kind == "pension_sma" { T::PENSION_HOUSES.to_vec() } else if kind.starts_with("reit") { T::REIT_HOUSES.to_vec() } else { T::HOUSES.iter().copied().filter(|h| *h != "Development Co.").collect() };
        let lead = pool[(founding(s, &format!("{kind}:{i}"), "lead") * pool.len() as f64).floor() as usize];
        let at = (founding(s, &format!("{kind}:{i}"), "house") * forms.len() as f64).floor() as usize;
        let rot: Vec<&str> = forms[at..].iter().chain(forms[..at].iter()).copied().collect();
        let name = spare_firm_name(used, Some(lead), &rot).or_else(|| spare_firm_name(used, None, T::HOUSES)).unwrap_or_else(|| format!("{lead} {i}"));
        used.push(name.clone());
        names.push(name);
    }
    names
}

/// rivals.ts openingLoan: what a deed carries at the opening (the LTV, the street's refinance, 1.25x at a stressed rate).
fn opening_loan(s: &GameState, rec: &ParcelRecord, v: f64, ltv: f64) -> (f64, f64) {
    use crate::fmath::pow;
    use crate::jsnum::{max, min, round};
    let noi = max(0.0, crate::month::dealview::noi_after_tax_yr(rec, &s.econ, crate::month::holding::initial_condition(rec), v));
    let i = (s.econ.indexRate.0 + T::RATE_SPREAD + 2.0) / 100.0 / 12.0;
    let stress_k = (i / (1.0 - pow(1.0 + i, -360.0))) * 12.0;
    let debt = min(min(round(v * ltv), crate::month::dealview::street_refi_proceeds(s, v, noi, ltv, None, None).principal), round(noi / (1.25 * stress_k)));
    (debt, noi)
}

/// rivals.ts homeDistrict: the district holding most of a firm's deeds (the first to reach it).
fn home_district(parcels: &JsMap<ParcelRecord>, bbls: &[String]) -> Option<String> {
    let mut c: Vec<(String, f64)> = Vec::new();
    for b in bbls {
        let Some(d) = parcels.get(b).map(|r| r.district.clone()).filter(|d| !d.is_empty()) else { continue };
        match c.iter_mut().find(|(x, _)| *x == d) { Some(e) => e.1 += 1.0, None => c.push((d, 1.0)) }
    }
    let (mut best, mut n) = (None, 0.0);
    for (d, k) in c { if k > n { n = k; best = Some(d); } }
    best
}

/// rivals.ts initRivals: the opening's firms, made, dealt their deeds and their books opened. The firms are put in
/// `s.rivals` as they are made (TypeScript holds them aside until it returns them): the loans' writer finds a firm
/// by its place there.
pub fn init_rivals(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    use crate::jsnum::{max, min, round};
    use crate::month::holding::initial_condition;
    let deal = opening_deal(s, parcels);
    let rows = &deal.target.rows;
    let party_of = |id: &str| deal.party.iter().find(|(b, _)| b == id).map(|x| x.1);
    let mut used: Vec<String> = Vec::new();
    let mut out: Vec<Rival> = Vec::new();
    let mk = crate::month::land::market_of(&s.econ);
    for kind_i in 0..NF {
        let n = deal.seats[kind_i] as usize;
        if n == 0 { continue; }
        let kind = T::FIRM_KINDS[kind_i];
        let mut mine: Vec<&C::Row> = rows.iter().filter(|r| party_of(&r.id) == Some(kind_i)).collect();
        mine.sort_by(|a, b| (b.v - a.v).partial_cmp(&0.0).unwrap_or(std::cmp::Ordering::Equal).then_with(|| a.id.cmp(&b.id)));
        let mut by_class = [0.0; 4];
        for r in &mine { by_class[class_ix(r.k)] += r.v; }
        let per_class = C::apportion(n as f64, &by_class);
        let sectors: Vec<&str> = (0..4).flat_map(|k| std::iter::repeat(crate::month::appr::BUILT_CLASSES[k]).take(per_class[k] as usize)).collect();
        let names = kind_names(s, kind, n, &mut used);
        let mut firms: Vec<Rival> = Vec::new();
        for i in 0..n {
            let id = format!("r{}", out.len() + i);
            let text = format!(r#"{{"id":{},"name":{},"capital":{},"cash":0,"bbls":[],"debt":0,"targetLtv":0,"bornM":0,"basis":0}}"#,
                Value::from(id.clone()), Value::from(names[i].clone()), Value::from(kind));
            let mut r: Rival = serde_json::from_str(&text).expect("rival");
            if OF_A_CLASS.contains(&kind) {
                r.classes = Some(serde_json::from_str(&format!("[{}]", Value::from(sectors[i]))).expect("classes"));
            }
            r.targetLtv = JsNum(crate::month::firmentry::founded_ltv(s, &id, kind));
            firms.push(r);
        }
        let each = mine.iter().fold(0.0, |a, r| a + r.v) / n as f64;
        let mut left: Vec<f64> = vec![each; n];
        let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
        for row in &mine {
            let rec = parcels.get(&row.id).unwrap();
            let land = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
            let mut view: Option<Option<crate::month::dealview::DealView>> = None;
            let mut view_of = || -> Option<crate::month::dealview::DealView> {
                if view.is_none() {
                    view = Some(if land { None } else {
                        let c = initial_condition(rec);
                        let v = crate::month::value::asset_value(&lp, rec, &s.econ, c, None);
                        crate::month::dealview::deal_view(s, &lp, rec, &rec.bbl, v, Some(c), None, false, false, false, false)
                    });
                }
                view.clone().unwrap()
            };
            let o = crate::month::firmplans::PlanOpts::default();
            let mut pick = |ok: &dyn Fn(usize) -> bool| -> Option<usize> {
                let mut best: Option<usize> = None;
                for j in 0..firms.len() {
                    if !ok(j) { continue; }
                    let vw = view_of();
                    if !crate::month::firmplans::box_admits(s, &firms[j], rec, vw.as_ref(), &o) { continue; }
                    match best { None => best = Some(j), Some(b) => if left[j] > left[b] || (left[j] == left[b] && firms[j].id < firms[b].id) { best = Some(j) } }
                }
                best
            };
            let empty: Vec<bool> = firms.iter().map(|r| r.bbls.is_empty()).collect();
            let lv = left.clone();
            let mut best = pick(&|j| empty[j]).or_else(|| pick(&|j| lv[j] >= row.v / 2.0));
            if best.is_none() { for j in 0..firms.len() { if best.is_none_or(|b| left[j] > left[b]) { best = Some(j); } } }
            let b = best.unwrap();
            firms[b].bbls.push(row.id.clone());
            left[b] -= row.v;
        }
        out.extend(firms);
    }
    let mult = s.setup.as_ref().and_then(|x| x.rivalCapital).and_then(|c| get(T::RIVAL_CAPITAL_MULT, c.as_str())).unwrap_or(1.0);
    // the firms stand in s.rivals from here, as the loans' writer reads them there (TypeScript's s.rivals is still the
    // literal's empty roster: nothing below reads the roster)
    let base = s.rivals.len();
    s.rivals.extend(out);
    for i in base..s.rivals.len() {
        let mut equity = 0.0;
        let mut first_loan_m = f64::INFINITY;
        let bbls = s.rivals[i].bbls.clone();
        let mut book = crate::month::room::Borrows::opening(s, &s.rivals[i]);
        for bbl in &bbls {
            let rec = parcels.get(bbl).unwrap();
            let c = initial_condition(rec);
            let v = { let mk = crate::month::land::market_of(&s.econ); let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref()); crate::month::value::asset_value(&lp, rec, &s.econ, c, None) };
            let (debt, noi) = opening_loan(s, rec, v, book.on_new(v));
            book = book.with(v, debt);
            let ask = crate::month::rivaldebt::Ask { klass: Some(rec.class.as_str()), read: Some(c).into(), opening: true, ..Default::default() };
            if crate::month::rivaldebt::originate_row(s, i, bbl, debt, v, noi, ask, true) > 0.0 {
                let m = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).map_or(f64::NAN, |x| x.originM.0);
                first_loan_m = min(first_loan_m, m);
            }
            let r = &mut s.rivals[i];
            r.basis = Some(JsNum(round(r.basis.map_or(0.0, |x| x.0) + v)));
            equity += v - debt;
        }
        let src = crate::month::mind::source_of(&s.rivals[i]);
        if first_loan_m.is_finite() && get(T::CAPITAL_LIFE, &src).is_some_and(|l| !l.is_empty()) {
            let mut m = JsMap::new();
            for b in &bbls { m.set(b, JsNum(first_loan_m)); }
            s.rivals[i].deedFundM = Some(m);
        }
        let id = s.rivals[i].id.clone();
        let dry = crate::month::mind::founding(s, &id, "dry");
        s.rivals[i].cash = JsNum(round(equity * dry * T::SUCCESSOR_DRY_SHARE * mult));
        if let Some(h) = home_district(parcels, &bbls) { s.rivals[i].home = Some(h); }
        let _ = max;
    }
}
fn class_ix(k: &str) -> usize { match k { "office" => 0, "retail" => 1, "multifamily" => 2, _ => 3 } }

// ── the books struck on the settled opening ─────────────────────────────

/// rivals.ts settleOpeningRates: each firm holding deeds pays the index as it opened.
pub fn settle_opening_rates(s: &mut GameState) {
    let ix = s.econ.indexRate;
    for r in s.rivals.iter_mut() { if !r.bbls.is_empty() { r.rateYr = Some(ix); } }
}
/// rivals.ts bookAppraisal (as month/mark.rs has it, private there).
fn book_appraisal(s: &GameState, lp: &crate::month::value::LandPx, rec: &ParcelRecord, cond: &'static str) -> f64 {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return crate::month::value::asset_value(lp, rec, &s.econ, cond, None); }
    crate::month::appraise::conveyed_value(s, lp, rec, false, Some(cond)) * crate::month::mark::market_adj(s, rec)
}
/// rivals.ts restrikeOpeningBooks: the firms' opening mortgages struck again on the values the surveys settled.
pub fn restrike_opening_books(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    use crate::jsnum::{max, round};
    let mult = s.setup.as_ref().and_then(|x| x.rivalCapital).and_then(|c| get(T::RIVAL_CAPITAL_MULT, c.as_str())).unwrap_or(1.0);
    for i in 0..s.rivals.len() {
        if s.rivals[i].bbls.is_empty() { continue; }
        let (mut equity, mut basis) = (0.0, 0.0);
        let bbls = s.rivals[i].bbls.clone();
        let mut book = crate::month::room::Borrows::opening(s, &s.rivals[i]);
        let id = s.rivals[i].id.clone();
        for bbl in &bbls {
            let Some(rec) = parcels.get(bbl) else { continue };
            let v = {
                let mk = crate::month::land::market_of(&s.econ);
                let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
                book_appraisal(s, &lp, rec, crate::month::mark::asset_grade(s, &s.rivals[i], rec))
            };
            let (debt, noi) = opening_loan(s, rec, v, book.on_new(v));
            book = book.with(v, debt);
            let mine = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).is_some_and(|x| x.obligorId == id);
            if mine {
                if debt > 0.0 {
                    let row = s.cityLoans.as_mut().unwrap().get_mut(bbl).unwrap();
                    row.balance = JsNum(debt);
                    row.origValue = JsNum(round(max(v, 1.0)));
                } else {
                    s.cityLoans.as_mut().unwrap().remove(bbl);
                }
            } else if debt > 0.0 {
                let c = crate::month::holding::initial_condition(rec);
                let ask = crate::month::rivaldebt::Ask { klass: Some(rec.class.as_str()), read: Some(c).into(), opening: true, ..Default::default() };
                crate::month::rivaldebt::originate_row(s, i, bbl, debt, v, noi, ask, true);
            }
            basis += v;
            equity += v - debt;
        }
        crate::month::rivaldebt::sync_debt(s, i);
        s.rivals[i].basis = Some(JsNum(round(basis)));
        let dry = crate::month::mind::founding(s, &id, "dry");
        s.rivals[i].cash = JsNum(round(equity * dry * T::SUCCESSOR_DRY_SHARE * mult));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Four thousand small towns: a firm named for a class of building always has a building to be named for (a new game
    /// stopped here on a town with a seat for a listed REIT and no building of its: natural streets, map seed 9).
    #[test]
    fn a_firm_of_a_class_holds_a_building() {
        let mut x = 9u64;
        let mut rnd = || { x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (x >> 33) as f64 / (1u64 << 31) as f64 };
        let mut again = 0;
        for _ in 0..4000 {
            let deeds = (0..1 + (rnd() * 60.0) as usize).map(|i| {
                let sf = 1500.0 * crate::fmath::exp(rnd() * 6.0);
                (format!("{i}"), crate::month::appr::BUILT_CLASSES[(rnd() * 4.0) as usize], sf, sf * (60.0 + 500.0 * rnd()))
            }).collect();
            let t = C::town_target(deeds, 2000.0 + 60000.0 * rnd(), 1.0, true);
            let n = 1.0 + (rnd() * 30.0).floor();
            let w = t.deeds[..NF].to_vec();
            let first = C::apportion(n, &w);
            let (seats, party) = seat_and_deal(&t.rows, n, w);
            if seats != first { again += 1; }
            for k in 0..NF {
                assert!(seats[k] == 0.0 || !OF_A_CLASS.contains(&T::FIRM_KINDS[k]) || party.iter().any(|p| p.1 == k));
            }
        }
        assert!(again > 0, "no town here tried it");
    }
}
