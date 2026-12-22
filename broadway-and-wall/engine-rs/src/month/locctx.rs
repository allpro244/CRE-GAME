//! EACH FIRM'S PLACES THAT MATTER, this month (tenantMarket.ts `locCtx`): the
//! buildings of the firms it trades with by name, the homes of its people on
//! the island, and for a firm with fewer named relationships than usual the
//! centre of its industry's customers. Each point carries the hours a year a
//! metre of distance to it costs the firm.
//!
//! The TypeScript keeps the context the month first builds (`CTX`, keyed on
//! the state and the month) until the month ends; the caller holds it here.
//! Its JavaScript Maps are walked in insertion order where a sum depends on
//! the order, so those are `OrdMap`s.

#![allow(non_snake_case)]

use std::collections::HashMap;
use crate::state::JsMap;
use crate::state::types::*;
use super::tenantmkt as tm;
use super::tables as T;

/// A JavaScript Map keyed by a number: insertion order, a set on a key keeps its place.
#[derive(Clone, Debug, Default)]
pub struct OrdMap<V> { keys: Vec<f64>, vals: Vec<V>, at: HashMap<u64, usize> }
fn key_bits(k: f64) -> u64 { if k == 0.0 { 0 } else { k.to_bits() } }
impl<V> OrdMap<V> {
    pub fn new() -> Self { OrdMap { keys: Vec::new(), vals: Vec::new(), at: HashMap::new() } }
    pub fn get(&self, k: f64) -> Option<&V> { self.at.get(&key_bits(k)).map(|&i| &self.vals[i]) }
    pub fn get_mut(&mut self, k: f64) -> Option<&mut V> { match self.at.get(&key_bits(k)) { Some(&i) => Some(&mut self.vals[i]), None => None } }
    pub fn has(&self, k: f64) -> bool { self.at.contains_key(&key_bits(k)) }
    pub fn set(&mut self, k: f64, v: V) {
        match self.at.get(&key_bits(k)) { Some(&i) => self.vals[i] = v, None => { self.at.insert(key_bits(k), self.keys.len()); self.keys.push(k); self.vals.push(v); } }
    }
    pub fn len(&self) -> usize { self.keys.len() }
    pub fn is_empty(&self) -> bool { self.keys.is_empty() }
    pub fn iter(&self) -> impl Iterator<Item = (f64, &V)> { self.keys.iter().copied().zip(self.vals.iter()) }
}

const SPEED_M_PER_H: f64 = 15_000.0;
const LINK_TRIPS_YR: f64 = 50.0;
const COMMUTE_DAYS: f64 = 230.0;
const COMMUTE_VOT: f64 = 0.5;
const COMMUTE_FIRM_SHARE: f64 = 0.5;
const LINKS_EXPECTED: f64 = 3.0;

/// The month's location context.
#[derive(Clone)]
pub struct LocCtx {
    pub m: f64,
    /// fid -> [x, y, hoursPerMetreYr, kind(0 link, 1 worker, 2 customers)] flattened
    pub pts: HashMap<u64, Vec<f64>>,
    /// each housed firm's position
    pub at: OrdMap<[f64; 2]>,
    /// each firm's industry
    pub ind: OrdMap<f64>,
}
impl LocCtx {
    pub fn pts_of(&self, fid: Option<f64>) -> Option<&[f64]> { fid.and_then(|f| self.pts.get(&key_bits(f))).map(|v| v.as_slice()) }
}

/// tenantMarket.ts locCtx (built afresh: the caller keeps it for the month)
pub fn loc_ctx(s: &GameState, p: &JsMap<ParcelRecord>) -> LocCtx {
    // a lot's place is its centroid, which nothing built on it moves: read off the parcel table, not a resolved record
    let place = |bbl: &str| p.get(bbl).and_then(tm::pos_of);
    let mut at: OrdMap<[f64; 2]> = OrdMap::new();
    let mut heads: HashMap<u64, f64> = HashMap::new();
    let mut place_all = |ts: &[Tenant], bbl: &str| {
        let mut pl: Option<Option<[f64; 2]>> = None;
        for t in ts {
            let Some(fid) = t.fid.map(|v| v.0) else { continue };
            if t.r#use == Some(TenantUse::Multifamily) { continue; }
            if pl.is_none() { pl = Some(place(bbl)); }
            if let Some(Some(q)) = pl { at.set(fid, q); }
            heads.insert(key_bits(fid), tm::tenant_heads(t));
        }
    };
    if let Some(r) = s.econ.streetRolls.as_ref() { for (bbl, roll) in r.0.iter() { place_all(&roll.t, bbl); } }
    for (bbl, h) in s.holdings.0.iter() { place_all(&h.tenants, bbl); }
    let mut pts: HashMap<u64, Vec<f64>> = HashMap::new();
    let add = |pts: &mut HashMap<u64, Vec<f64>>, fid: f64, q: [f64; 2], h: f64, kind: f64| { pts.entry(key_bits(fid)).or_default().extend([q[0], q[1], h, kind]); };
    let mut ind: OrdMap<f64> = OrdMap::new();
    let ec = s.economy.as_ref();
    if let Some(E) = ec {
        let n = E.L.slot.n.0 as usize;
        for q in 0..n { let id = E.f.id.get(q); if id >= 0.0 { ind.set(id, E.f.ind.get(q)); } }
    }
    let link_h = LINK_TRIPS_YR * 2.0 / SPEED_M_PER_H;
    let mut n_links: HashMap<u64, f64> = HashMap::new();
    if let Some(lk) = ec.and_then(|E| E.lk.as_ref()) {
        for l in 0..lk.s.len() {
            let (a, b) = (lk.s.get(l), lk.c.get(l));
            if let (Some(&pa), Some(&pb)) = (at.get(a), at.get(b)) {
                add(&mut pts, a, pb, link_h, 0.0); add(&mut pts, b, pa, link_h, 0.0);
                *n_links.entry(key_bits(a)).or_insert(0.0) += 1.0; *n_links.entry(key_bits(b)).or_insert(0.0) += 1.0;
            }
        }
    }
    if let Some(R) = s.households.as_ref() {
        if let Some(a) = R.a.as_ref() { if R.n.0 > 0.0 {
            let commute_h = COMMUTE_DAYS * 2.0 / SPEED_M_PER_H * COMMUTE_VOT * COMMUTE_FIRM_SHARE;
            let mut home: HashMap<u64, Option<[f64; 2]>> = HashMap::new();
            let mut acc: OrdMap<OrdMap<f64>> = OrdMap::new();
            for i in 0..(R.n.0 as usize) {
                let b = a.blk.get(i);
                if b < 0.0 { continue; }
                for emp in [a.emp1.get(i), a.emp2.get(i)] {
                    if emp < 0.0 || !at.has(emp) { continue; }
                    if !acc.has(emp) { acc.set(emp, OrdMap::new()); }
                    let m = acc.get_mut(emp).unwrap();
                    let v = m.get(b).copied().unwrap_or(0.0) + a.wt.get(i);
                    m.set(b, v);
                }
            }
            for (fid, m) in acc.iter() { for (b, w) in m.iter() {
                let q = *home.entry(key_bits(b)).or_insert_with(|| R.blocks.get(b as usize).and_then(|bb| place(bb)));
                if let Some(q) = q { add(&mut pts, fid, q, commute_h * w, 1.0); }
            } }
        } }
    }
    if !ind.is_empty() {
        let n = T::INDUSTRY_IDS.len();
        let (mut cx, mut cy, mut cw) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
        let (mut sx, mut sy, mut sw) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
        for (fid, q) in at.iter() {
            let Some(&j) = ind.get(fid) else { continue };
            let j = j as usize;
            let h = heads.get(&key_bits(fid)).copied().unwrap_or(1.0);
            sx[j] += q[0] * h; sy[j] += q[1] * h; sw[j] += h;
        }
        for i in 0..n { for j in 0..n {
            if !(sw[j] > 0.0) { continue; }
            let a = T::IO_A_FLAT.get(j * n + i).copied().unwrap_or(0.0);
            if !(a > 0.0) { continue; }
            cx[i] += a * sx[j]; cy[i] += a * sy[j]; cw[i] += a * sw[j];
        } }
        for (fid, _) in at.iter() {
            let Some(&i) = ind.get(fid) else { continue };
            let i = i as usize;
            if !(cw[i] > 0.0) { continue; }
            let short = LINKS_EXPECTED - n_links.get(&key_bits(fid)).copied().unwrap_or(0.0);
            if short > 0.0 { add(&mut pts, fid, [cx[i] / cw[i], cy[i] / cw[i]], link_h * short, 2.0); }
        }
    }
    LocCtx { m: s.month.0, pts, at, ind }
}
