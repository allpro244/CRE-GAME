//! THE DELIVERIES (dev.ts tickCityGrowth's first loop, with rivals.ts `jobDelivered` and dev.ts `settleMerchant` and
//! `settleBuilder`; RUST_PORT_PLAN.md phase 3 item 5). Each city job whose month has come opens: the building is on
//! the map with its ground floor, the block's demand nudged, the record written, and it goes to whoever built it: a
//! ground lessee, the firm (the deed, its construction loan rolled into a takeout, its team resized), or an old
//! register's merchant builder (worth marked against the loan; the keys handed back when it is worth less).
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;

const CLASSES: [&str; 4] = ["office", "retail", "multifamily", "industrial"];
fn mix_of(m: &JsMap<JsNum>) -> crate::land::value::Mix {
    let mut out = crate::land::value::Mix::empty();
    for (k, v) in m.0.iter() { if let Some(i) = CLASSES.iter().position(|c| c == k) { out.set(i, v.0); } }
    out
}
fn js_mix(m: &crate::land::value::Mix) -> JsMap<JsNum> {
    let mut out = JsMap::new();
    for i in 0..m.n { out.set(CLASSES[m.k[i]], JsNum(m.v[i])); }
    out
}
fn over_mix(mix: &JsMap<JsNum>, f: impl Fn(&str) -> f64) -> f64 {
    let (mut sum, mut w) = (0.0, 0.0);
    for (k, v) in mix.0.iter() { sum += f(k) * v.0; w += v.0; }
    if w > 0.0 { sum / w } else { 0.0 }
}
fn class_noun(k: &str) -> &str { match k { "multifamily" => "apartments", "land" => "a site", "mixed" => "mixed use", "office" => "offices", "retail" => "shops", "industrial" => "industrial space", x => x } }

/// rivals.ts jobDelivered: the firm takes the deed, its construction loan becomes a takeout row on the building, its
/// team is resized, and the opening is logged (news when you have a stake nearby).
pub fn job_delivered(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, firm_id: &str, cost: f64, memo: &mut super::firmend::StreetMemo) {
    let Some(ri) = s.rivals.iter().position(|r| r.id == firm_id) else { return };
    // the works go on top of what the lot cost. Where the lot is in the job's own cost (claimjob.rs `site`) it is on the
    // firm's books already, from the day it was bought, and it was counted twice
    let site = s.cityJobs.iter().flatten().find(|j| j.bbl == bbl && j.firmId.as_deref() == Some(firm_id)).and_then(|j| j.site).map_or(0.0, |v| v.0);
    let on_books = s.rivals[ri].bbls.iter().any(|b| b == bbl);
    let played = super::room::played(s);
    super::seller::add_cost(&mut s.rivals[ri], bbl, cost - if on_books && played { site } else { 0.0 }, played);
    {
        let town = super::maturities::Town::new(s, p);
        super::transfer::transfer_deed(s, &town, bbl, ri, 0.0, true, None, memo);
    }
    let ji = s.cityJobs.as_ref().and_then(|js| js.iter().position(|j| j.bbl == bbl && j.firmId.as_deref() == Some(firm_id)));
    if let Some(i) = ji { super::cityjobs::release_letting(s, ri, i); }
    let cdebt = ji.map_or(0.0, |i| round(s.cityJobs.as_ref().unwrap()[i].debt.map_or(0.0, |v| v.0)));
    if let (Some(i), true) = (ji, cdebt > 0.0) {
        s.cityJobs.as_mut().unwrap()[i].debt = Some(JsNum(0.0));
        let holder = s.cityJobs.as_ref().unwrap()[i].lender.clone().filter(|l| !l.is_empty()).unwrap_or_else(|| super::tables::CONSTRUCTION_LENDER.to_string());
        let rec0 = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl) };
        let (v0, noi0, read, klass) = match &rec0 {
            Some(r) => {
                let cond = super::holding::initial_condition(r);
                let mk = super::land::market_of(&s.econ); let lp = super::value::LandPx::new(&s.econ, mk.as_ref());
                let v0 = super::value::asset_value(&lp, r, &s.econ, cond, None);
                (v0, super::dealview::noi_after_tax_yr(r, &s.econ, cond, v0), super::balloon::read_of(s, r, Some(cond)), Some(r.class.as_str().to_string()))
            }
            None => (cost, 0.0, Default::default(), None),
        };
        let ask = super::rivaldebt::Ask { klass: klass.as_deref(), read, uses: Some(super::liquid::payoff(cdebt)), ..Default::default() };
        super::rivaldebt::takeout_row(s, ri, bbl, cdebt, &holder, max(v0, cost), noi0, ask);
    }
    let month = s.month;
    s.rivals[ri].deliveredM.get_or_insert_with(JsMap::new).set(bbl, month);
    // the record a purchase or a repositioning left is of the building that stood here: the new one opens in its own condition
    if let Some(c) = s.rivals[ri].cond.as_mut() { c.remove(bbl); }
    if let Some(w) = s.rivals[ri].works.as_mut() { w.remove(bbl); }
    forget_old_building(s, bbl);
    {
        let town = super::maturities::Town::new(s, p);
        super::transfer::size_dev_team_with(s, ri, Some(&town));
    }
    let rec = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl) };
    let tail = match &rec { Some(r) if r.bldgArea.0 != 0.0 && !r.bldgArea.0.is_nan() => format!(": {}k sf of {}", crate::fmt::number_to_string(round(r.bldgArea.0 / 1000.0)), class_noun(r.class.as_str())), _ => String::new() };
    let id = s.rivals[ri].id.clone();
    let text = format!("Opened {}{tail}", rec.as_ref().map_or(bbl.to_string(), |r| r.address.clone()));
    super::firmops::log_firm(s, &id, FirmMove::Open, text, Some(bbl), Some(cost));
    if let Some(r) = &rec {
        let stake = { let town = super::maturities::Town::new(s, p); super::firmdebt::stake_in(s, &town, r, firm_id) };
        if stake {
            let text = format!("{} opened {}. It is vacant and will compete for tenants.", s.rivals[ri].name, r.address);
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: None, why: None, lease: None });
        }
    }
}

/// dev.ts settleMerchant: the building the day it opens, restated for the market that arrived, against what it cost
/// and what is owed; worth less than the loan, the keys go back and the desk lists it.
fn settle_merchant(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, m: &MerchantBook, who: Option<&Builder>) -> Option<f64> {
    let rec = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl)? };
    if rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return None; }
    let e = &s.econ;
    let lu1 = over_mix(&m.mix, |u| super::econ::lease_up_months_of(e, u, 0.0, 0.0, e.cityVac.get(u).map_or_else(|| super::citygov::opening_vac(u), |v| v.0), false));
    let lu0 = m.lu0.map_or(lu1, |v| v.0);
    let blend_rent = over_mix(&m.mix, |u| e.effRentIdx.as_ref().and_then(|x| x.get(u)).or_else(|| e.rentIdx.get(u)).map_or(f64::NAN, |v| v.0));
    let blend_cap = over_mix(&m.mix, |u| e.capRate.get(u).map_or(7.0, |v| v.0));
    let noi1 = m.noi.0 * blend_rent / max(1e-6, m.rent0.0);
    let yld1 = m.yld.0 * blend_cap / max(0.1, m.cap0.0);
    let worth = max(0.0, round(noi1 / max(0.01, yld1) - m.leaseUp.0 * max(0.0, lu1 / max(0.5, lu0) - 1.0)));
    let month = s.month;
    let (basis, loan) = (m.basis.0, m.loan.0);
    {
        let e = &mut s.econ;
        let t = e.merchantTotals.get_or_insert_with(|| EconMerchantTotals { delivered: JsNum(0.0), underBasis: JsNum(0.0), handedBack: JsNum(0.0), lossToLenders: JsNum(0.0), equityLost: JsNum(0.0) });
        t.delivered = JsNum(t.delivered.0 + 1.0);
        let log = e.merchantLog.get_or_insert_with(Vec::new);
        log.push(EconMerchantLogItem { m: month, ratio: JsNum(fixed(worth / max(1.0, basis), 3)), atStart: Some(JsNum(fixed((m.noi.0 / max(0.01, m.yld.0)) / max(1.0, basis), 3))) });
        if log.len() > 100 { log.remove(0); }
        if worth < basis { t.underBasis = JsNum(t.underBasis.0 + 1.0); t.equityLost = JsNum(t.equityLost.0 + round(min(basis - loan, basis - worth))); }
    }
    let Some(lender) = m.lender.clone().filter(|l| !l.is_empty()) else { return Some(worth) };
    if worth >= loan { return Some(worth); }
    let ask = super::streetloans::reo_ask(worth);
    let who_name = who.map_or("a builder".to_string(), |b| b.name.clone());
    let who_id = format!("mb:{}", who.map_or(bbl.to_string(), |b| b.id.clone()));
    super::rivaldebt::charge_lender_loss(s, &lender, max(0.0, loan - ask), Some(super::rivaldebt::Who { borrower: who_name, id: Some(who_id), bbl: Some(bbl.to_string()), cls: LossClass::Construction, how: Some("building handed back".into()), why: None }));
    {
        let t = s.econ.merchantTotals.as_mut().unwrap();
        t.handedBack = JsNum(t.handedBack.0 + 1.0);
        t.lossToLenders = JsNum(t.lossToLenders.0 + round(max(0.0, loan - ask)));
    }
    if s.holdings.get(bbl).is_none() && !s.listings.iter().any(|l| l.bbl == bbl) {
        let mk = super::land::market_of(&s.econ); let lp = super::value::LandPx::new(&s.econ, mk.as_ref());
        let reserve = super::holderbooks::reo_reserve(s, &lp, &rec, bbl, &lender, loan, worth, ask);
        let l: Listing = serde_json::from_value(serde_json::json!({ "bbl": bbl, "ask": ask, "listedM": month.0, "expiresM": month.0 + 12.0, "distress": true, "receiverFor": lender,
            "reason": "receiver", "loanBasis": min(worth, loan), "mark": round(worth), "reoBook": min(ask, loan), "reoLoss": max(0.0, loan - ask), "reoShare": 1 })).unwrap();
        // set, not through JSON: a NaN reserve (a jittered replay's) stays NaN, as TypeScript's object keeps it
        let mut l = l;
        l.reserve = Some(JsNum(reserve));
        s.listings.push(l);
    }
    let money = super::demand::money;
    let head = match who { Some(b) => format!("{}, builder of the new {},", b.name, rec.address), None => format!("The builder of the new {}", rec.address) };
    let text = format!("{head} handed it back to the lender at opening: {} owed, {} value. {lender} is selling it at {}.", money(loan), money(worth), money(ask));
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("warn").unwrap(), text, bbl: None, why: None, lease: None });
    Some(worth)
}

/// dev.ts settleBuilder: an old register's builder takes its share of what the scheme made or lost, and its record.
fn settle_builder(s: &mut GameState, bi: usize, co_invest: Option<f64>, sf: f64, merchant: Option<&MerchantBook>, worth: Option<f64>, address: &str) {
    let month = s.month;
    let b = &mut s.builders.as_mut().unwrap()[bi];
    b.delivered = JsNum(b.delivered.0 + 1.0);
    b.sfDelivered = JsNum(b.sfDelivered.0 + round(sf));
    let (Some(m), Some(worth)) = (merchant, worth) else { return };
    let gain = worth - m.basis.0;
    let equity = max(1.0, m.basis.0 - m.loan.0);
    let share = match co_invest { Some(c) => max(0.0, min(1.0, c / equity)), None => 0.0 };
    let result = if gain >= 0.0 { share * gain + 0.2 * (1.0 - share) * gain } else { max(-co_invest.unwrap_or(share * equity), share * gain) };
    b.capital = JsNum(round(b.capital.0 + result));
    b.profit = JsNum(round(b.profit.0 + result));
    let ratio = worth / max(1.0, m.basis.0);
    b.best = Some(JsNum(max(b.best.map_or(ratio, |v| v.0), ratio)));
    b.worst = Some(JsNum(min(b.worst.map_or(ratio, |v| v.0), ratio)));
    if worth < m.basis.0 { b.underwater = JsNum(b.underwater.0 + 1.0); }
    if m.lender.as_deref().is_some_and(|l| !l.is_empty()) && worth < m.loan.0 { b.handedBack = JsNum(b.handedBack.0 + 1.0); }
    if b.capital.0 <= 0.0 || b.handedBack.0 >= 2.0 {
        b.failedM = Some(month); b.endReason = BuilderEndReason::from_js("folded");
        let (d, hb) = (b.delivered.0, b.handedBack.0);
        let back = if hb != 0.0 { format!(", and {} gone back to the lender", if hb == 1.0 { "one has".to_string() } else { format!("{} have", crate::fmt::number_to_string(hb)) }) } else { String::new() };
        let text = format!("{} has folded. Delivered {} building{} ({}k sf) since {}; the last, {address}, opened at {}% of cost{back}. Its projects under way fail with it.",
            b.name, crate::fmt::number_to_string(d), if d == 1.0 { "" } else { "s" }, crate::fmt::to_locale_string(round(b.sfDelivered.0 / 1000.0)), super::econ::month_label(b.bornM.0),
            crate::fmt::number_to_string(round(ratio * 100.0)));
        s.news.insert(0, NewsItem { q: month, kind: NewsItemKind::from_js("warn").unwrap(), text, bbl: None, why: None, lease: None });
    }
}

/// The city's own record of a building's condition, and of work under way in it, is of what stood on the lot before.
fn forget_old_building(s: &mut GameState, bbl: &str) {
    if let Some(d) = s.deedCond.as_mut() { d.remove(bbl); }
    if let Some(d) = s.deedWorks.as_mut() { d.remove(bbl); }
}

/// tickCityGrowth's deliveries: every job whose month has come opens (or, an orphaned frame, waits for its buyer).
pub fn tick_deliveries(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.cityJobs.is_none() { s.cityJobs = Some(Vec::new()); }
    let month = s.month.0;
    let mut memo = super::firmend::StreetMemo::new();
    let mut still: Vec<GameStateCityJobsItem> = Vec::new();
    let n = s.cityJobs.as_ref().unwrap().len();
    for i in 0..n {
        let j = s.cityJobs.as_ref().unwrap()[i].clone();
        if j.orphaned == Some(true) {
            if !s.built.get(&j.bbl).is_some_and(|b| b.bldgArea.0 > 0.0) && s.holdings.get(&j.bbl).is_none() { still.push(j); }
            continue;
        }
        if month < j.deliverM.0 { still.push(j); continue; }
        let Some(rec) = p.get(&j.bbl).cloned() else { continue };
        let gl = j.groundLease == Some(true);
        if (s.holdings.get(&j.bbl).is_some() && !gl) || s.built.get(&j.bbl).is_some_and(|b| b.bldgArea.0 > 0.0) { continue; }
        let cmix = match &j.mix { Some(m) => m.clone(), None => {
            let mk = super::land::market_of(&s.econ).unwrap();
            let kr = super::land::rec_of(&rec, &s.econ).unwrap_or_else(|| panic!("deliveries: a lot the land kernel will not take"));
            js_mix(&crate::land::street_programme(mix_of(&super::groundbreak::dev_mix(&j.r#use)), j.floors.0, j.sf.0 / crate::jsnum::max(1.0, j.floors.0), &kr, &mk))
        } };
        let dom = super::devmonth::dominant_of(&cmix);
        let product = j.product.as_deref().filter(|k| crate::land::products::PRODUCTS.iter().any(|x| x.key == *k));
        s.built.set(&j.bbl, BuiltOverride { class: BuiltClassOrLand::from_js(dom).unwrap(), design: super::devmonth::design_of(&j.shell), mix: Some(cmix.clone()), bldgArea: j.sf, floors: j.floors, buildSpec: j.spec,
            yearBuilt: JsNum(T::START_YEAR + (month / 12.0).floor()), suites: None, cov: None, product: product.map(String::from), draw: if product.is_some() { j.draw } else { None }, anchors: None, house: None, net: j.net, shell: j.shell.clone() });
        forget_old_building(s, &j.bbl);
        let block = { let dm = super::demand::demand_model(p); dm.of_bbl_ix.get(&j.bbl).map(|&i| dm.of_bbl[i].1.clone()) };
        if let Some(b) = block { super::devmonth::nudge_block_demand(s, &b, min(3.0, 0.8 + j.sf.0 / 180_000.0)); }
        let party = if gl {
            s.groundLeases.as_ref().and_then(|g| g.get(&j.bbl)).map(|g| g.tenant.clone())
                .or_else(|| s.cityGroundLeases.as_ref().and_then(|g| g.get(&j.bbl)).map(|g| g.tenant.clone())).unwrap_or_else(|| "Ground lessee".into())
        } else if let Some(f) = j.firmId.as_deref() { s.rivals.iter().find(|r| r.id == f).map_or("Developer".to_string(), |r| r.name.clone()) } else { "The city".into() };
        let ev = PropertyEvent { m: s.month, kind: PropertyEventKind::from_js("delivered").unwrap(), r#use: Some(dom.to_string()), sf: Some(j.sf), floors: Some(j.floors), party: Some(party), otherParty: None, amount: None, outcome: None };
        super::firmops::record_property_event(s, &j.bbl, ev);
        s.cityBuilt.push(j.bbl.clone());
        if gl {
            let mine = s.groundLeases.as_ref().is_some_and(|g| g.get(&j.bbl).is_some());
            let g = if mine { s.groundLeases.as_mut().and_then(|g| g.get_mut(&j.bbl)) } else { s.cityGroundLeases.as_mut().and_then(|g| g.get_mut(&j.bbl)) };
            if let Some(g) = g { g.builtM = Some(s.month); g.sf = Some(j.sf); g.floors = Some(j.floors); g.r#use = TenantUse::from_js(dom); }
            if mine {
                let text = format!("The tenant on your land has finished its building · {}: {} floor{} of {} ({} sf). The ground rent does not change; {}.",
                    rec.address, crate::fmt::number_to_string(j.floors.0), if j.floors.0 == 1.0 { "" } else { "s" }, class_noun(dom), crate::fmt::to_locale_string(round(j.sf.0)),
                    // groundlease.rs free_reversion: only a long lease hands the building over free
                    if s.groundLeases.as_ref().and_then(|g| g.get(&j.bbl)).is_some_and(|g| (g.endM.0 - g.startM.0) / 12.0 + 1e-6 >= T::GROUND_TOWER_TERM_MIN) { "the building comes to you when the ground lease ends" }
                    else { "when the ground lease ends you buy the building, or it is removed" });
                s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("info").unwrap(), text, bbl: None, why: None, lease: None });
            }
        } else if let Some(f) = j.firmId.clone() {
            if let Some(sg) = j.signed.as_ref().filter(|x| !x.is_empty()) { s.econ.preleased.get_or_insert_with(JsMap::new).set(&j.bbl, sg.clone()); }
            job_delivered(s, p, &j.bbl, &f, super::cityjobs::job_cost_now(&j), &mut memo);
        } else if let Some(m) = j.merchant.as_ref() {
            let bi = j.builderId.as_deref().and_then(|id| s.builders.as_ref().and_then(|bs| bs.iter().position(|b| b.id == id)));
            let b = bi.map(|i| s.builders.as_ref().unwrap()[i].clone());
            let worth = settle_merchant(s, p, &j.bbl, m, b.as_ref());
            if let (Some(i), Some(b)) = (bi, b.as_ref()) { if b.failedM.is_none() { settle_builder(s, i, j.coInvest.map(|v| v.0), j.sf.0, Some(m), worth, &rec.address); } }
            let lead = super::devmonth::dominant_of(&j.mix.clone().unwrap_or_else(|| super::groundbreak::dev_mix(&j.r#use)));
            let share = j.mix.as_ref().and_then(|x| x.get(lead)).map_or(1.0, |v| v.0);
            if let (Some(b), Some(w)) = (b.as_ref(), worth) {
                let walked = m.lender.as_deref().is_some_and(|l| !l.is_empty()) && w < m.loan.0;
                if j.sf.0 * share >= 0.015 * max(1.0, s.econ.stock.get(lead).map_or(0.0, |v| v.0)) && !walked {
                    let r = w / max(1.0, m.basis.0);
                    let vac = s.econ.cityVac.get(lead).map_or(0.0, |v| v.0);
                    let text = format!("{} opened {}: {} sf of {} into {}% vacancy, worth {}% of cost{}", b.name, rec.address, crate::fmt::to_locale_string(round(j.sf.0)), class_noun(lead),
                        crate::fmt::to_fixed(vac * 100.0, 1), crate::fmt::number_to_string(round(r * 100.0)), if r >= 1.15 { "." } else if r < 1.0 { " (loss)." } else { "." });
                    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js(if r >= 1.0 { "info" } else { "warn" }).unwrap(), text, bbl: Some(j.bbl.clone()), why: None, lease: None });
                }
            }
        } else if let Some(id) = j.builderId.as_deref() {
            if let Some(bi) = s.builders.as_ref().and_then(|bs| bs.iter().position(|b| b.id == id)) {
                if s.builders.as_ref().unwrap()[bi].failedM.is_none() { settle_builder(s, bi, j.coInvest.map(|v| v.0), j.sf.0, None, None, &rec.address); }
            }
        }
        let near = s.holdings.0.iter().any(|(b2, _)| super::lots::resolve_rec_only(p, s, b2).is_some_and(|r2| r2.district == rec.district));
        let tall = j.floors.0 >= 8.0 && !s.cityJobs.iter().flatten().any(|o| o.bbl != j.bbl && o.floors.0 > j.floors.0);
        if j.firmId.is_none() && !gl && (near || tall) {
            let label = rec.districtName.clone().unwrap_or_else(|| rec.district.clone());
            let text = if near { format!("Delivered · {} · {} floor{} of {} · {label} (competes with yours).", rec.address, crate::fmt::number_to_string(j.floors.0), if j.floors.0 == 1.0 { "" } else { "s" }, class_noun(&j.r#use)) }
                else { format!("Delivered · {} · {} floors of {}.", rec.address, crate::fmt::number_to_string(j.floors.0), class_noun(&j.r#use)) };
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("info").unwrap(), text, bbl: None, why: None, lease: None });
        }
    }
    s.cityJobs = Some(still);
}
