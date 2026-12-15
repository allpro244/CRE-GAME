//! THE INVESTORS' READ OF THE PLAYER (reputation.ts), as the interface asks it: bandIdx, nextBandNeeds,
//! playerTerms, rankStreet, reputationNow, scaleMult and termsLine. Every one is a read: it leaves the state as
//! handed and answers the function's return value (`ret`). The record, the score, the bands and the street's
//! ranking are the month's own (month/reputation.rs); this module only writes them out as TypeScript returns them.
//! Proved by test/rs-action.mjs (test/rs-action/reputation.mjs, `read: true`).
use serde_json::{json, Map, Value};
use crate::fmt::{number_to_string, to_fixed};
use crate::month::reputation as R;
use crate::state::types::*;
use super::{arg, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
/// `+x.toFixed(d)`: the number its fixed-point text reads back as.
fn fixed(x: f64, d: u32) -> f64 { to_fixed(x, d).parse().unwrap_or(f64::NAN) }
fn band_of(s: &GameState) -> &'static str { s.reputation.as_ref().map_or("Unknown", |r| r.band.as_str()) }
fn fund_done(s: &GameState) -> bool { s.fundHistory.as_deref().unwrap_or(&[]).iter().any(|x| x.called.0 > 0.0 && x.distributed.0 >= x.called.0) }

/// reputation.ts nextBandNeeds.
fn next_band_needs(s: &GameState) -> Value {
    let cur = band_of(s);
    let i = R::band_idx(cur);
    if i >= R::BANDS.len() as i32 - 1 { return Value::Null; }
    let next = R::BANDS[(i + 1) as usize];
    let sc = R::score_of(&R::player_evidence_with(s, false), s.month.0);
    let street = R::rank_street(s);
    let me = street.iter().find(|x| x.id == "you");
    let of = (street.len() as f64).max(1.0);
    let mut rows: Vec<Value> = Vec::new();
    let row = |label: &str, have: String, need: String, ok: bool| json!({ "label": label, "have": have, "need": need, "ok": ok });
    let f1 = |x: f64| to_fixed(x, 1);
    if sc.misconduct { rows.push(row("Misconduct on the record", "live".into(), "faded (20 years)".into(), false)); }
    // (score, n, deals, inv, fund) the floor of each band (floorBand)
    let floor: Option<(f64, f64, f64, f64, bool)> = match next {
        "Questioned" => Some((-40.0, 0.0, 0.0, 0.0, false)), "Unknown" => Some((-10.0, 0.0, 0.0, 0.0, false)), "Emerging" => Some((10.0, 0.0, 0.0, 0.0, false)),
        "Proven" => Some((25.0, 3.0, 2.0, 0.0, false)), "Institutional" => Some((40.0, 8.0, 3.0, 1.0, false)), "Blue-chip" => Some((55.0, 12.0, 4.0, 0.0, true)),
        _ => None,
    };
    if let Some((fs, fnn, fd, finv, ffund)) = floor {
        rows.push(row("Track-record score", f1(sc.score), format!("{}+", number_to_string(fs)), sc.score >= fs));
        if fnn != 0.0 { rows.push(row("Experience (deals weighted by size)", f1(sc.n), format!("{}+", number_to_string(fnn)), sc.n >= fnn)); }
        if fd != 0.0 { rows.push(row("Good deals (sold, or held 2+ years at the mark)", number_to_string(sc.deals), format!("{}+", number_to_string(fd)), sc.deals >= fd)); }
        if finv != 0.0 {
            let long_own = sc.n >= 12.0 && sc.deals >= 6.0;
            rows.push(row("…one with outside investors, or 6+ deals and 12+ experience on your own",
                format!("{} with investors · {} deals, {}", number_to_string(sc.inv), number_to_string(sc.deals), f1(sc.n)), "1+ · or 6+ and 12+".into(), sc.inv >= finv || long_own));
        }
        if ffund { let ok = fund_done(s); rows.push(row("A fund that returned its capital", (if ok { "yes" } else { "no" }).into(), "yes".into(), ok)); }
    }
    if R::band_idx(next) >= R::band_idx("Emerging") {
        if let Some(me) = me {
            let mut cut = 0.0;
            let mut r = 1.0;
            while r <= of { if R::band_idx(R::rank_band(r, of)) >= R::band_idx(next) { cut = r; } r += 1.0; }
            let best = me.rank.min(me.size_rank);
            rows.push(row("Rank on the street (record or size)", format!("#{} by record · #{} by size", number_to_string(me.rank), number_to_string(me.size_rank)),
                format!("#{} or better on either", number_to_string(cut)), best <= cut));
        }
    }
    json!({ "next": next, "rows": rows })
}

fn standing(x: &R::Standing) -> Value {
    json!({ "id": x.id, "name": x.name, "score": n(x.score), "n": n(x.n), "rank": n(x.rank), "band": x.band, "sizeRank": n(x.size_rank), "eq": n(x.eq) })
}

/// reputation.ts reputationNow.
fn reputation_now(s: &GameState) -> Value {
    let street = R::rank_street(s);
    let me = street.iter().find(|x| x.id == "you").expect("the player is on the street");
    let ev = R::player_evidence_with(s, true);
    let sc = R::score_of(&ev, s.month.0);
    let of = street.len() as f64;
    let evidence: Vec<Value> = ev.iter().map(|e| {
        let mut o = Map::new();
        o.insert("m".into(), n(e.m)); o.insert("ev".into(), n(e.ev)); o.insert("size".into(), n(e.size));
        o.insert("kind".into(), Value::String(e.kind.into())); o.insert("label".into(), Value::String(e.label.clone()));
        if e.misconduct { o.insert("misconduct".into(), Value::Bool(true)); }
        Value::Object(o)
    }).collect();
    json!({
        "score": n(me.score), "n": n(sc.n), "deals": n(sc.deals), "rank": n(me.rank), "of": n(of),
        "percentile": n(if of > 1.0 { crate::jsnum::round(100.0 * (of - me.rank) / (of - 1.0)) } else { 100.0 }),
        "bandNow": me.band, "band": band_of(s), "evidence": evidence,
    })
}

/// reputation.ts playerTerms.
fn player_terms(s: &GameState) -> Value {
    let band = band_of(s);
    let t = &R::BAND_TERMS[R::band_idx(band) as usize];
    json!({
        "perOwn": n(if t.per_own > 0.0 { fixed(t.per_own * R::scale_mult(s), 2) } else { 0.0 }),
        "hurdles": t.hurdles, "promotes": t.promotes, "devFee": n(t.dev_fee), "amFee": n(t.am_fee),
        "investor": t.investor, "guarantee": t.guarantee, "band": band,
    })
}

/// reputation.ts termsLine(t): the waterfall in a line. `t` is { hurdles, promotes } as the interface passes it.
fn terms_line(t: &Value) -> String {
    let at = |k: &str, i: usize| t.get(k).and_then(|a| a.get(i)).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let len = t.get("hurdles").and_then(|a| a.as_array()).map_or(0, |a| a.len());
    let pc = |x: f64| format!("{}%", number_to_string(fixed(x * 100.0, 1)));
    let mut parts = vec![format!("{} pref", pc(at("hurdles", 0)))];
    let mut first = true;
    for k in 0..len {
        let p = at("promotes", k);
        if !(p > 0.0) { continue; }
        let above = if k == 0 { "the pref".to_string() } else { format!("a {} IRR", pc(at("hurdles", k))) };
        parts.push(format!("{} {}above {above}", pc(p), if first { "to you " } else { "" }));
        first = false;
    }
    if first { parts.push("no promote".into()); }
    parts.join(" · ")
}

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "bandIdx" => ans(n(arg(args, 0).as_str().map_or(-1.0, |b| R::band_idx(b) as f64))),
        "nextBandNeeds" => ans(next_band_needs(s)),
        "playerTerms" => ans(player_terms(s)),
        "rankStreet" => ans(Value::Array(R::rank_street(s).iter().map(standing).collect())),
        "reputationNow" => ans(reputation_now(s)),
        "scaleMult" => ans(n(R::scale_mult(s))),
        "termsLine" => ans(Value::String(terms_line(arg(args, 0)))),
        _ => return None,
    })
}
