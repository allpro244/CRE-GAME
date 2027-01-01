//! THE LOAD PATH (group (c)): what a saved or generated town goes through before play. normalizeParcels works on
//! the table's JSON (a "mixed" lot is not a ParcelRecord the typed table can hold), in JavaScript's key order.
use crate::jsnum::{fixed, max, min};
use crate::jsvalue::{self as jv, JsStr, KeyRef, Obj, Value};

/// mix.ts hash01: a stable per-parcel jitter, in ten-thousandths.
fn mix_hash01(key: &str) -> f64 {
    let mut h: i32 = 2166136261u32 as i32;
    for c in key.encode_utf16() { h ^= c as i32; h = h.wrapping_mul(16777619); }
    ((h as u32) % 10000) as f64 / 10000.0
}
fn num(o: &Obj, k: &str) -> f64 { match o.get_str(k) { Some(Value::Num(x)) => *x, _ => f64::NAN } }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
const MATERIAL: f64 = 0.04;

/// mix.ts deriveMix: a mixed building's legs from its floors and its flats.
fn derive_mix(bbl: &str, floors: f64, units_res: f64) -> Vec<(&'static str, f64)> {
    let j = mix_hash01(bbl);
    let floors = max(1.0, if truthy(floors) { floors } else { 1.0 });
    let retail = max(0.06, min(0.42, (1.0 / floors) * (1.05 + 0.3 * j)));
    let rest = 1.0 - retail;
    let res_lean = if units_res > 0.0 { 0.58 + 0.3 * j } else { 0.18 + 0.34 * j };
    let multifamily = rest * res_lean;
    let office = rest - multifamily;
    // mix.ts normalize
    let raw = [("retail", retail), ("multifamily", multifamily), ("office", office)];
    let kept: Vec<(&'static str, f64)> = raw.into_iter().filter(|(_, v)| *v > MATERIAL).collect();
    let total = kept.iter().fold(0.0, |a, (_, v)| a + v);
    if total <= 0.0 { return vec![("office", 1.0)]; }
    kept.into_iter().map(|(k, v)| (k, fixed(v / total, 4))).collect()
}

/// mix.ts normalizeParcels on a parcel table's JSON: each "mixed" lot given its derived mix, filed under its
/// biggest leg.
pub fn normalize_parcels(text: &str) -> Result<String, String> {
    let mut t = jv::parse(text).map_err(|e| format!("parcels: {e:?}"))?;
    let Value::Obj(table) = &mut t else { return Err("parcels: not an object".into()) };
    let mut fixes: Vec<(JsStr, Value)> = Vec::new();
    for (k, v) in table.iter() {
        let Value::Obj(rec) = v else { continue };
        if !matches!(rec.get_str("class"), Some(Value::Str(c)) if c.to_string_lossy() == "mixed") { continue; }
        let bbl = match rec.get_str("bbl") { Some(Value::Str(b)) => b.to_string_lossy(), _ => String::new() };
        let m = derive_mix(&bbl, num(rec, "floors"), num(rec, "unitsRes"));
        let mut mix = Obj::new();
        for (leg, share) in &m { mix.set(JsStr::from_str(leg), Value::Num(*share)); }
        // (Object.keys(m)).sort((a, b) => m[b] - m[a])[0]: a stable sort, biggest first
        let mut order: Vec<(&str, f64)> = m.clone();
        order.sort_by(|a, b| { let d = b.1 - a.1; if d > 0.0 { std::cmp::Ordering::Greater } else if d < 0.0 { std::cmp::Ordering::Less } else { std::cmp::Ordering::Equal } });
        let mut r = rec.clone();
        r.set(JsStr::from_str("mix"), Value::Obj(mix));
        r.set(JsStr::from_str("class"), Value::Str(JsStr::from_str(order[0].0)));
        let key = match k { KeyRef::Int(i) => JsStr::from_str(&i.to_string()), KeyRef::Str(s) => s.clone() };
        fixes.push((key, Value::Obj(r)));
    }
    for (k, v) in fixes { table.set(k, v); }
    Ok(jv::stringify(&t))
}

/// sim.ts restoreCuts: the recorded splits' lots put back into the parcel table (state::PARCELS) in the order they
/// were cut, then every recorded split (each is idempotent). The lots added, in order.
pub fn restore_cuts(s: &crate::state::types::GameState) -> Vec<String> {
    let mut added = Vec::new();
    if let Some(order) = s.cutOrder.as_ref().filter(|o| !o.is_empty()) {
        for c in order {
            if !c.starts_with('s') { continue; }
            let k: String = c.chars().skip(2).collect();
            // splits.get(k): the recorded split whose String(id) is k
            if let Some(sp) = s.splits.iter().flatten().find(|sp| crate::fmt::number_to_string(sp.id.0) == k) {
                crate::month::splits::materialize_split(sp, &mut added);
            }
        }
    }
    if s.splits.is_some() { crate::month::splits::materialize_splits(s, &mut added); }
    added
}

// ── a save read back (save.ts migrateSaveState, on a save this version wrote) ──

use crate::state::types::GameState;
use crate::state::{b64_decode, b64_encode, JsNum, TypedArray};

/// households.ts FIELDS: the register's columns, in order, and each one's array kind.
const HH_FIELDS: [(&str, &str); 45] = [
    ("id", "Uint32Array"), ("wt", "Float32Array"), ("age", "Uint8Array"), ("adults", "Uint8Array"), ("kids", "Uint8Array"),
    ("ten", "Uint8Array"), ("blk", "Int32Array"), ("rent", "Float32Array"), ("leaseEnd", "Int32Array"),
    ("emp1", "Int32Array"), ("wage1", "Float32Array"), ("un1", "Uint16Array"), ("emp2", "Int32Array"), ("wage2", "Float32Array"), ("un2", "Uint16Array"),
    ("sav", "Float32Array"), ("debt", "Float32Array"), ("debtRate", "Float32Array"), ("mort", "Float32Array"), ("mortRate", "Float32Array"),
    ("mortPmt", "Float32Array"), ("hval", "Float32Array"), ("arrears", "Uint8Array"), ("credit", "Uint8Array"), ("clean", "Uint8Array"),
    ("yperm", "Float32Array"), ("ind1", "Uint8Array"), ("ind2", "Uint8Array"),
    ("emp3", "Int32Array"), ("wage3", "Float32Array"), ("un3", "Uint16Array"), ("ind3", "Uint8Array"),
    ("taste", "Float32Array"), ("owed", "Float32Array"), ("kOld", "Uint8Array"), ("kYoung", "Uint8Array"), ("partner", "Uint8Array"), ("oAge", "Uint8Array"),
    ("bufM", "Float32Array"), ("disp", "Uint8Array"), ("own", "Float32Array"), ("renew", "Float32Array"), ("tasteB", "Float32Array"), ("free", "Float32Array"),
    ("__end", ""),
];
fn bytes_per(kind: &str) -> usize { match kind { "Uint8Array" => 1, "Uint16Array" => 2, "Float64Array" => 8, _ => 4 } }
/// households.ts FIELD_DEFAULT: what a save from before a column holds in it.
fn hh_default(k: &str) -> Option<f64> {
    let ind_none = crate::month::tables::IND_NONE;
    match k {
        "ind1" | "ind2" | "ind3" => Some(ind_none), "emp3" => Some(crate::month::tables::EMP_NONE),
        "taste" | "bufM" | "own" | "tasteB" => Some(f64::NAN), "kOld" | "kYoung" | "partner" | "oAge" => Some(255.0),
        "disp" | "renew" => Some(0.0), _ => None,
    }
}

/// households.ts alloc: an empty register's columns at `cap` rows.
pub fn household_arrays(cap: usize) -> crate::state::types::HouseholdArrays {
    let parts: Vec<String> = HH_FIELDS.iter().filter(|f| f.0 != "__end")
        .map(|(k, kind)| format!("{}:{{\"__ta\":\"{kind}\",\"b64\":\"{}\"}}", serde_json::Value::from(*k), b64_encode(&vec![0u8; cap * bytes_per(kind)]))).collect();
    serde_json::from_str(&format!("{{{}}}", parts.join(","))).expect("household columns")
}
/// households.ts unpackHouseholds (and mendPeople): a saved register's packed columns read back at its capacity.
pub fn unpack_households(s: &mut GameState) -> Result<(), String> {
    let Some(r) = s.households.as_mut() else { return Ok(()) };
    let cap = r.cap.0 as usize;
    if r.a.is_some() { return Ok(()); }
    let packed = r.packed.take();
    let n = r.n.0 as usize;
    let mut parts: Vec<String> = Vec::new();
    for (k, kind) in HH_FIELDS.iter().filter(|f| f.0 != "__end") {
        let bpe = bytes_per(kind);
        let mut buf = vec![0u8; cap * bpe];
        match packed.as_ref().and_then(|p| p.get(k)).filter(|b| !b.is_empty()) {
            Some(b64) => { let u8s = b64_decode(b64)?; let m = u8s.len().min(cap * bpe); buf[..m].copy_from_slice(&u8s[..m]); }
            None => if packed.is_some() {
                if let Some(d) = hh_default(k) {
                    let mut t = TypedArray::from_bytes(kind, buf);
                    for i in 0..n.min(cap) { t.set(i, d); }
                    buf = t.to_bytes();
                }
            },
        }
        parts.push(format!("{}:{{\"__ta\":\"{kind}\",\"b64\":\"{}\"}}", serde_json::Value::from(*k), b64_encode(&buf)));
    }
    r.a = Some(serde_json::from_str(&format!("{{{}}}", parts.join(","))).map_err(|e| format!("households: {e}"))?);
    if packed.is_some() { mend_people(r); }
    Ok(())
}
/// households.ts mendPeople: a register saved before stage 4 read as stage 3 did.
fn mend_people(r: &mut crate::state::types::HouseholdRegister) {
    const ADULT_AT: f64 = 18.0;
    const SIB_GAP: f64 = 2.5;
    let n = r.n.0 as usize;
    let a = r.a.as_mut().unwrap();
    for i in 0..n {
        if a.partner.get(i) == 255.0 { let v = if a.adults.get(i) >= 2.0 { 1.0 } else { 0.0 }; a.partner.set(i, v); }
        if a.oAge.get(i) == 255.0 {
            let others = crate::jsnum::max(0.0, a.adults.get(i) - 1.0 - if a.partner.get(i) == 1.0 { 1.0 } else { 0.0 });
            let age = a.age.get(i);
            let v = if others > 0.0 { crate::jsnum::max(18.0, if age >= 46.0 { age - 28.0 } else { age }) } else { 0.0 };
            a.oAge.set(i, v);
        }
        if a.kOld.get(i) == 255.0 || a.kYoung.get(i) == 255.0 {
            let kids = a.kids.get(i);
            let k_old = if kids > 0.0 { crate::jsnum::max(0.0, crate::jsnum::min(ADULT_AT - 1.0, a.age.get(i) - 28.0)) } else { 0.0 };
            a.kOld.set(i, k_old);
            let ko = a.kOld.get(i);
            a.kYoung.set(i, if kids > 0.0 { crate::jsnum::max(0.0, crate::jsnum::round(ko - SIB_GAP * (kids - 1.0))) } else { 0.0 });
        }
    }
}

/// economy.ts growCols (regrowEconomy on a save this version wrote: its columns are typed, cut to the rows in use):
/// each firm column back at the slot ledger's capacity.
pub fn regrow_economy(s: &mut GameState) -> Result<(), String> {
    let Some(e) = s.economy.as_mut() else { return Ok(()) };
    let cap = e.L.slot.cash.len();
    if e.f.id.len() >= cap { return Ok(()); }
    let n = e.L.slot.n.0 as usize;
    let mut v = serde_json::to_value(&e.f).map_err(|x| x.to_string())?;
    for (_, col) in v.as_object_mut().unwrap().iter_mut() {
        let kind = col.get("__ta").and_then(|x| x.as_str()).ok_or("economy: a firm column is not a typed array")?.to_string();
        let bpe = bytes_per(&kind);
        let b = b64_decode(col.get("b64").and_then(|x| x.as_str()).unwrap_or(""))?;
        let mut buf = vec![0u8; cap * bpe];
        let m = (n * bpe).min(b.len());
        buf[..m].copy_from_slice(&b[..m]);
        *col = serde_json::json!({ "__ta": kind, "b64": b64_encode(&buf) });
    }
    e.f = serde_json::from_value(v).map_err(|x| format!("economy: {x}"))?;
    Ok(())
}

/// save.ts migrateSaveState on a save this version wrote (v 40): the register unpacked, the firm columns regrown, and
/// the steps every load takes (the streams seeded, the lives anchored, the sales tape's start). An older save
/// migrates in TypeScript.
pub fn load_save(s: &mut GameState) -> Result<(), String> {
    if s.v.0 != 40.0 { return Err(format!("load: a save of version {} migrates in TypeScript (save.ts)", s.v.0)); }
    unpack_households(s)?;
    regrow_economy(s)?;
    // market.ts ensureStreams: every seeded channel a save lacks, from the campaign seed
    let seed = s.seed.0;
    if let Some(st) = s.streams.as_mut() {
        for ch in crate::rng::RNG_CHANNELS.iter().filter(|c| **c != "econ") {
            if st.get(ch).is_none() { st.set(ch, JsNum(crate::rng::channel_seed(seed, ch))); }
        }
    }
    if s.lifeAnchorM.is_none() { s.lifeAnchorM = Some(s.month); }
    // the month's reserve is module memory a save does not keep (the firms' opex tally is kept: the fee on a lease a tenant of
    // the player's signs elsewhere is noted after the firms' month, for their next one)
    s.monthReserve = None;
    if s.salesTape.is_none() && s.salesTapeFrom.is_none() && s.month.0 > 0.0 { s.salesTapeFrom = Some(s.month); }
    crate::month::lenderfile::open_older(s);
    crate::month::sales::private_buyers_leave(s);
    Ok(())
}
