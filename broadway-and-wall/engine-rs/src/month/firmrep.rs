//! What the city says about the player's firm (firm.ts tickFirm, claimsNow):
//! each epithet is a claim with a threshold, and the month it first came true.

use crate::state::types::{Epithet, GameState, Holding, ParcelRecord};
use crate::state::{JsMap, JsNum};
use super::tables::INDUSTRY_LABEL;
use super::{credit, lots, streetmonth};

const START_YEAR: f64 = super::tables::START_YEAR;

struct Claim { id: String, text: String, weight: f64 }

/// firm.ts titleCase: a letter after the start, a space or a hyphen is upper-cased.
fn title_case(d: &str) -> String {
    let mut out = String::with_capacity(d.len());
    let mut after = true;
    for c in d.chars() {
        if after && c.is_ascii_lowercase() { out.push(c.to_ascii_uppercase()); } else { out.push(c); }
        after = c.is_whitespace() || c == '-';
    }
    out
}

/// An ordered tally: a JS Map's insertion order, which the ties below read.
fn bump(v: &mut Vec<(String, f64)>, k: &str, amt: f64) {
    match v.iter_mut().find(|(x, _)| x == k) { Some(e) => e.1 += amt, None => v.push((k.to_string(), amt)) }
}
/// `[...m.entries()].sort((a, b) => b[1] - a[1])[0]`: a stable sort, so the first-inserted of a tie.
fn top(v: &[(String, f64)]) -> Option<(String, f64)> {
    let mut best: Option<&(String, f64)> = None;
    for e in v { if best.map_or(true, |b| e.1 > b.1) { best = Some(e); } }
    best.cloned()
}

fn claims_now(s: &mut GameState, p: &JsMap<ParcelRecord>) -> Vec<Claim> {
    let mut out: Vec<Claim> = Vec::new();
    let holds: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    if holds.is_empty() { return out; }
    credit::loc_memo_clear();
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);

    // ---- scale, by class
    let mut by_class: Vec<(String, f64)> = Vec::new();
    let mut total = 0.0;
    for h in &holds {
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        let v = credit::owned_holding_value(s, &mut dv, p, &mut snap, h);
        total += v;
        bump(&mut by_class, rec.class.as_str(), v);
    }

    // the largest landlord in a district, against the street's register
    let mut rival_district: Vec<(String, Vec<(String, f64)>)> = Vec::new();
    let rivals: Vec<(String, Vec<String>)> = s.rivals.iter().filter(|r| r.failedM.is_none()).map(|r| (r.name.clone(), r.bbls.to_vec())).collect();
    for (name, bbls) in &rivals {
        for b in bbls {
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
            if rec.district.is_empty() { continue; }
            let i = match rival_district.iter().position(|(d, _)| *d == rec.district) {
                Some(i) => i,
                None => { rival_district.push((rec.district.clone(), Vec::new())); rival_district.len() - 1 }
            };
            bump(&mut rival_district[i].1, name, 1.0);
        }
    }
    let mut mine_by_district: Vec<(String, f64)> = Vec::new();
    for h in &holds {
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        if !rec.district.is_empty() { bump(&mut mine_by_district, &rec.district, 1.0); }
    }
    for (d, mine) in &mine_by_district {
        if *mine < 4.0 { continue; }
        let best = rival_district.iter().find(|(x, _)| x == d).map_or(0.0, |(_, m)| m.iter().fold(0.0_f64, |a, (_, n)| a.max(*n)));
        if *mine > best { out.push(Claim { id: format!("biggest-{d}"), text: format!("the largest landlord in {}", title_case(d)), weight: 0.9 }); }
    }

    // ---- a builder, or a buyer
    let delivered = s.delivered.map_or(0.0, |v| v.0);
    if delivered >= 3.0 {
        let big = delivered >= 10.0;
        out.push(Claim {
            id: "builder".into(),
            text: if big { "who has put up more of this city than anybody living" } else { "a developer rather than a buyer" }.into(),
            weight: if big { 0.95 } else { 0.6 },
        });
    }

    // ---- temperament
    let last_sale = if s.exits.is_empty() { None } else { Some(s.exits.iter().fold(f64::NEG_INFINITY, |a, e| a.max(e.soldM.0))) };
    if holds.len() >= 5 {
        match last_sale {
            None => out.push(Claim { id: "never-sold".into(), text: "who has never sold a building".into(), weight: 0.85 }),
            Some(m) if s.month.0 - m >= 96.0 => out.push(Claim {
                id: "no-sales-since".into(),
                text: format!("who has not sold a building since {}", START_YEAR + (m / 12.0).floor()),
                weight: 0.8,
            }),
            _ => {}
        }
    }
    if s.exits.len() >= 12 {
        let held = s.exits.iter().fold(0.0, |a, e| a + (e.soldM.0 - e.boughtM.0)) / s.exits.len() as f64 / 12.0;
        if held < 4.0 { out.push(Claim { id: "trader".into(), text: "who trades buildings the way other people trade shares".into(), weight: 0.75 }); }
    }

    // ---- concentration in one tenant industry
    let mut roll: Vec<(String, f64)> = Vec::new();
    let mut roll_total = 0.0;
    for h in &holds {
        for t in &h.tenants {
            let a = t.rentPsf.0 * t.sf.0;
            bump(&mut roll, t.sector.as_str(), a);
            roll_total += a;
        }
    }
    if roll_total > 0.0 {
        let (sector, amt) = top(&roll).unwrap_or((String::new(), 0.0));
        if amt / roll_total > 0.42 && holds.len() >= 5 {
            let label = INDUSTRY_LABEL.iter().find(|(k, _)| *k == sector).map_or(sector.as_str(), |(_, l)| *l);
            out.push(Claim { id: format!("sector-{sector}"), text: format!("whose rents lean on {} tenants", label.to_lowercase()), weight: 0.7 });
        }
    }

    // ---- the class you are known for
    if total > 0.0 && holds.len() >= 6 {
        let (cls, amt) = top(&by_class).unwrap_or((String::new(), 0.0));
        if amt / total > 0.62 && cls != "land" {
            out.push(Claim { id: format!("class-{cls}"), text: format!("who owns mostly {}", match cls.as_str() { "office" => "offices", "retail" => "shops", "multifamily" => "apartments", "house" => "houses", _ => "industrial buildings" }), weight: 0.55 });
        }
    }

    // ---- leverage, off the public record
    let debt = holds.iter().fold(0.0, |a, h| a + h.loan.val().map_or(0.0, |l| l.balance.0));
    if total > 0.0 && holds.len() >= 5 {
        let lev = debt / total;
        if lev > 0.72 { out.push(Claim { id: "levered".into(), text: "levered to the eyeballs".into(), weight: 0.8 }); }
        else if lev < 0.18 && total > 20_000_000.0 { out.push(Claim { id: "unlevered".into(), text: "who owns almost everything free and clear".into(), weight: 0.7 }); }
    }

    // ---- the mark nobody forgets
    let forced = s.exits.iter().filter(|e| e.forced == Some(true)).count();
    if forced >= 2 {
        let n = if forced == 2 { "two buildings".to_string() } else { format!("{forced} buildings") };
        out.push(Claim { id: "forced".into(), text: format!("who has handed {n} back to the banks"), weight: 0.9 });
    }
    out
}

/// firm.ts tickFirm: the live epithets, each keeping the month it first came true.
pub fn tick_firm(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.firm.is_none() { return; }
    let claims = claims_now(s, p);
    let month = s.month;
    let firm = s.firm.as_mut().unwrap();
    let prev = std::mem::take(&mut firm.epithets);
    firm.epithets = claims.into_iter().map(|c| {
        // a JS Map built from the old list: a repeated id keeps the last one
        let since = prev.iter().rev().find(|e| e.id == c.id).map_or(month, |e| e.sinceM);
        Epithet { id: c.id, text: c.text, weight: JsNum(c.weight), sinceM: since }
    }).collect();
}
