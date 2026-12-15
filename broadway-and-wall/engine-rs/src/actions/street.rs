//! THE STREET'S SMALL READS: a holder who will not take your call, the tape's cap read in a line, the street's
//! distress, a tenant's free-rent ceiling, the brokers, a builder's name, a story's rank, a delivery worth the
//! ceremony, answered as TypeScript answers them and nothing moved (owners.ts coldOnDeed, coldRefuseMsg;
//! propmarket.ts capReadLine; history.ts distressTally; tenantMarket.ts freeCeilM; broker.ts brokerScore,
//! houseBrokerName; contractors.ts contractorName; stories.ts storyRank; deliveryNotice.ts deliveryWorthCeremony).

use serde_json::{json, Value};
use crate::fmt::{number_to_string, to_fixed};
use crate::month::{lots, tables as T};
use crate::state::types::GameState;
use super::Outcome;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> f64 { a.get(i).and_then(Value::as_f64).unwrap_or(f64::NAN) }

/// propmarket.ts capReadLine: the class's cap read in a line, or None with no read.
fn cap_read_line(s: &GameState, k: &str) -> Option<String> {
    let r = s.econ.capRead.as_ref()?.get(k)?;
    let word = T::get(T::CAP_CLASS_WORD, k).unwrap_or("undefined");
    if r.win.0 == 0.0 || r.win.0.is_nan() {
        let cap = s.econ.capRate.get(k).map_or(f64::NAN, |v| v.0);
        return Some(format!("{word} cap {}%: no {word} sale or bid in three years \u{2014} the read is stale", to_fixed(cap, 2)));
    }
    let n = r.trades.0;
    let mut out = format!("{word} cap {}%: {} trade{} in {} months ({}-{}%)", to_fixed(r.med.0, 2), number_to_string(n), if n == 1.0 { "" } else { "s" },
        number_to_string(r.win.0), to_fixed(r.p25.0, 1), to_fixed(r.p75.0, 1));
    if let Some(d) = r.debt { out += &format!(", buyers' debt {}%", to_fixed(d.0, 1)); }
    if let Some(b) = r.bidAsk { out += &format!(", bid-ask {}pp", to_fixed(b.0, 1)); }
    Some(out)
}

fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    Some(match name {
        // coldOnDeed(s, parcels, bbl): the named holder who will not sell to you, whole
        "coldOnDeed" => {
            let h = lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); crate::month::owners::holder_of(s, p, &mut snap, arg_str(a, 0)) });
            match h.filter(|h| crate::month::brokercalls::is_cold(s, &h.id)) { Some(h) => serde_json::to_value(h).unwrap(), None => Value::Null }
        }
        // coldRefuseMsg(held): the holder by its name
        "coldRefuseMsg" => json!(format!("{} will not sell to you. Whatever happened between you, they have not forgotten it. It is still for sale \u{2014} just not to you.", arg_str(a, 0))),
        "capReadLine" => match cap_read_line(s, arg_str(a, 0)) { Some(t) => json!(t), None => Value::Null },
        // distressTally(s, months = 12)
        "distressTally" => { let (defaults, firms, banks) = crate::month::opening::distress_tally(s, a.first().and_then(Value::as_f64).unwrap_or(12.0));
            json!({ "defaults": defaults, "firms": firms, "banks": banks }) }
        "freeCeilM" => json!(crate::month::tenantmkt::free_ceil_m(arg_num(a, 0), arg_str(a, 1))),
        "brokerScore" => json!(crate::month::listings::broker_score(s, arg_str(a, 0))),
        "houseBrokerName" => json!(crate::month::listings::house_broker_name(s, arg_num(a, 0))),
        // contractorName(e, gc): undefined, the out-of-town builder, a firm still trading, or none
        "contractorName" => match a.first().and_then(Value::as_f64) {
            None => Value::Null,
            Some(gc) if gc == T::OUT_OF_TOWN => json!(T::OUT_OF_TOWN_NAME),
            Some(gc) => match s.econ.gcs.as_ref().and_then(|b| b.firms.iter().find(|f| f.id.0 == gc && f.failedM.is_none())) { Some(f) => json!(f.name), None => Value::Null },
        },
        // storyRank(s, month): the story as { score, m }
        "storyRank" => { let st = a.first().cloned().unwrap_or(Value::Null); let g = |k: &str| st.get(k).and_then(Value::as_f64).unwrap_or(f64::NAN);
            json!(g("score") + 3.0 * crate::fmath::exp(-crate::jsnum::max(0.0, arg_num(a, 1) - g("m")) / 18.0)) }
        "deliveryWorthCeremony" => json!(lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let bbl = arg_str(a, 0);
            let sf = lots::resolve_rec(p, s, &mut snap, bbl).map_or(0.0, |r| r.bldgArea.0);
            if !(sf > 0.0) { return false; }
            let mut others: Vec<f64> = Vec::new();
            for (id, _) in &p.0 {
                if id == bbl { continue; }
                let ar = lots::resolve_rec(p, s, &mut snap, id).map_or(0.0, |r| r.bldgArea.0);
                if ar > 0.0 { others.push(ar); }
            }
            if others.is_empty() { return true; }
            crate::month::firmops::js_sort_by(&mut others, |x, y| y - x);
            others.len() < 5 || sf >= others[4]
        })),
        _ => return None,
    })
}

/// The reads here, as an action answers: the value, nothing moved.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    read(name, s, a).map(|v| Outcome { ret: Some(v), ..Outcome::ok() })
}
