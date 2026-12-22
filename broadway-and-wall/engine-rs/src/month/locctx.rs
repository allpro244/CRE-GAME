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
use std::hash::{BuildHasherDefault, Hasher};
use crate::state::JsMap;
use crate::state::types::*;
use super::lanes;
use super::tenantmkt as tm;
use super::tables as T;

/// The hash of a whole number held as a float: its low bits are all zero, so its high half is folded down before the
/// multiply and the product's after it (a table reads a hash's low bits). Only for a map read by key, never walked.
#[derive(Clone, Copy, Default)]
struct NumHasher(u64);
impl Hasher for NumHasher {
    fn write(&mut self, bytes: &[u8]) { for &b in bytes { self.write_u64(b as u64); } }
    fn write_u64(&mut self, k: u64) { let k = self.0 ^ k; let h = (k ^ (k >> 32)).wrapping_mul(0x9e37_79b9_7f4a_7c15); self.0 = h ^ (h >> 32); }
    fn finish(&self) -> u64 { self.0 }
}
/// A JavaScript Map keyed by a number: insertion order, a set on a key keeps its place.
#[derive(Clone, Debug, Default)]
pub struct OrdMap<V> { keys: Vec<f64>, vals: Vec<V>, at: HashMap<u64, usize, BuildHasherDefault<NumHasher>> }
fn key_bits(k: f64) -> u64 { if k == 0.0 { 0 } else { k.to_bits() } }
impl<V> OrdMap<V> {
    pub fn new() -> Self { OrdMap { keys: Vec::new(), vals: Vec::new(), at: HashMap::default() } }
    /// a key's place in the order of insertion
    fn place(&self, k: f64) -> Option<usize> { self.at.get(&key_bits(k)).copied() }
    pub fn get(&self, k: f64) -> Option<&V> { self.place(k).map(|i| &self.vals[i]) }
    pub fn get_mut(&mut self, k: f64) -> Option<&mut V> { match self.at.get(&key_bits(k)) { Some(&i) => Some(&mut self.vals[i]), None => None } }
    pub fn has(&self, k: f64) -> bool { self.at.contains_key(&key_bits(k)) }
    pub fn set(&mut self, k: f64, v: V) { self.put(k, v); }
    /// `set`, and the key's place
    fn put(&mut self, k: f64, v: V) -> usize {
        let next = self.keys.len();
        let i = *self.at.entry(key_bits(k)).or_insert(next);
        if i == next { self.keys.push(k); self.vals.push(v); } else { self.vals[i] = v; }
        i
    }
    /// Room for `n` more keys.
    fn reserve(&mut self, n: usize) { self.keys.reserve(n); self.vals.reserve(n); self.at.reserve(n); }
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

/// Each housed firm's points by its place in `at`: [x, y, hoursPerMetreYr, kind(0 link, 1 worker, 2 customers)], flattened,
/// one firm's run after another's (firm `i`'s from `from[i]` to `from[i + 1]`).
#[derive(Clone)]
pub struct Points { from: Vec<usize>, all: Vec<f64> }
impl Points {
    /// `found`, each firm's own in the order found
    fn of(firms: usize, found: &[(usize, [f64; 4])]) -> Points {
        let mut from = vec![0; firms + 1];
        for (i, _) in found { from[i + 1] += 4; }
        for i in 0..firms { from[i + 1] += from[i]; }
        let (mut next, mut all) = (from.clone(), vec![0.0; found.len() * 4]);
        for (i, q) in found { all[next[*i]..next[*i] + 4].copy_from_slice(q); next[*i] += 4; }
        Points { from, all }
    }
    fn run(&self, i: usize) -> &[f64] { &self.all[self.from[i]..self.from[i + 1]] }
    pub fn values(&self) -> impl Iterator<Item = &[f64]> { (0..self.from.len() - 1).map(|i| self.run(i)).filter(|r| !r.is_empty()) }
}

/// The month's location context.
#[derive(Clone)]
pub struct LocCtx {
    pub m: f64,
    pub pts: Points,
    /// each housed firm's position
    pub at: OrdMap<[f64; 2]>,
    /// each firm's industry
    pub ind: OrdMap<f64>,
}
impl LocCtx {
    pub fn pts_of(&self, fid: Option<f64>) -> Option<&[f64]> { fid.and_then(|f| self.at.place(f)).map(|i| self.pts.run(i)).filter(|r| !r.is_empty()) }
}

/// What `f` makes of each of `n` rows, in their order, read a run of rows at a time and shared out.
fn runs<R: Send>(n: usize, rows: usize, f: impl Fn(usize, &mut Vec<R>) + Sync) -> Vec<Vec<R>> {
    lanes::each(n.div_ceil(rows), 1, |c| { let mut out = Vec::new(); for i in c * rows..n.min((c + 1) * rows) { f(i, &mut out); } out })
}

/// tenantMarket.ts locCtx (built afresh: the caller keeps it for the month). Only a housed firm has points, so all
/// that is counted by firm is kept by its place in `at`; a firm's own points stay in the order they are found, which
/// is the order its distances are added in.
pub fn loc_ctx(s: &GameState, p: &JsMap<ParcelRecord>) -> LocCtx {
    // a lot's place is its centroid, which nothing built on it moves: read off the parcel table, not a resolved record
    let place = |bbl: &str| p.get(bbl).and_then(tm::pos_of);
    let mut at: OrdMap<[f64; 2]> = OrdMap::new();
    let mut heads: Vec<f64> = Vec::new();
    // each firm in a building: its id, where it is, its heads
    type Housed = (f64, Option<[f64; 2]>, f64);
    let housed = |ts: &[Tenant], bbl: &str, out: &mut Vec<Housed>| {
        let mut pl: Option<Option<[f64; 2]>> = None;
        for t in ts {
            let Some(fid) = t.fid.map(|v| v.0) else { continue };
            if t.r#use == Some(TenantUse::Multifamily) { continue; }
            out.push((fid, *pl.get_or_insert_with(|| place(bbl)), tm::tenant_heads(t)));
        }
    };
    let rolls = s.econ.streetRolls.as_ref().map_or(&[][..], |r| &r.0);
    let mut firms = runs(rolls.len(), 128, |i, out| housed(&rolls[i].1.t, &rolls[i].0, out));
    let mut held = Vec::new();
    for (bbl, h) in s.holdings.0.iter() { housed(&h.tenants, bbl, &mut held); }
    firms.push(held);
    let n_firms = firms.iter().map(Vec::len).sum();
    at.reserve(n_firms); heads.reserve(n_firms);
    for (fid, q, h) in firms.into_iter().flatten() {
        let Some(i) = q.map(|q| at.put(fid, q)).or_else(|| at.place(fid)) else { continue };
        if i == heads.len() { heads.push(h); } else { heads[i] = h; }
    }
    // each point by its firm's place in `at`
    let mut found: Vec<(usize, [f64; 4])> = Vec::new();
    let mut ind: OrdMap<f64> = OrdMap::new();
    let ec = s.economy.as_ref();
    if let Some(E) = ec {
        let n = E.L.slot.n.0 as usize;
        ind.reserve(n);
        for q in 0..n { let id = E.f.id.get(q); if id >= 0.0 { ind.set(id, E.f.ind.get(q)); } }
    }
    let link_h = LINK_TRIPS_YR * 2.0 / SPEED_M_PER_H;
    let mut n_links: Vec<f64> = vec![0.0; at.len()];
    if let Some(lk) = ec.and_then(|E| E.lk.as_ref()) {
        let pairs = runs(lk.s.len(), 2048, |l, out| if let (Some(a), Some(b)) = (at.place(lk.s.get(l)), at.place(lk.c.get(l))) { out.push((a, b)); });
        for (a, b) in pairs.into_iter().flatten() {
            let (pa, pb) = (at.vals[a], at.vals[b]);
            found.push((a, [pb[0], pb[1], link_h, 0.0])); found.push((b, [pa[0], pa[1], link_h, 0.0]));
            n_links[a] += 1.0; n_links[b] += 1.0;
        }
    }
    if let Some(R) = s.households.as_ref() {
        if let Some(a) = R.a.as_ref() { if R.n.0 > 0.0 {
            let commute_h = COMMUTE_DAYS * 2.0 / SPEED_M_PER_H * COMMUTE_VOT * COMMUTE_FIRM_SHARE;
            let mut home: Vec<Option<Option<[f64; 2]>>> = vec![None; R.blocks.len()];
            // the street firms' people, in the register's order: the firm's place, the block they live on, their weight
            let people = runs(R.n.0 as usize, 2048, |i, out| {
                let b = a.blk.get(i);
                if b < 0.0 { return; }
                for emp in [a.emp1.get(i), a.emp2.get(i)] {
                    if emp < 0.0 { continue; }
                    if let Some(f) = at.place(emp) { out.push((f, b, a.wt.get(i))); }
                }
            });
            // each firm's people by block, the blocks as first met: a chain through one list (a street firm's are few, so
            // a walk finds one)
            const NONE: usize = usize::MAX;
            struct Near { b: f64, w: f64, next: usize }
            let mut near: Vec<Near> = Vec::with_capacity(people.iter().map(Vec::len).sum());
            let mut ends = vec![(NONE, NONE); at.len()];
            for (f, b, w) in people.into_iter().flatten() {
                let (first, last) = &mut ends[f];
                let mut j = *first;
                while j != NONE && near[j].b != b { j = near[j].next; }
                if j != NONE { near[j].w += w; continue; }
                let j = near.len();
                near.push(Near { b, w: 0.0 + w, next: NONE });
                if *first == NONE { *first = j; } else { near[*last].next = j; }
                *last = j;
            }
            found.reserve(near.len() + at.len());
            for (f, &(first, _)) in ends.iter().enumerate() {
                let mut j = first;
                while j != NONE {
                    let Near { b, w, next } = near[j];
                    j = next;
                    let Some(bb) = R.blocks.get(b as usize) else { continue };
                    if let Some(q) = *home[b as usize].get_or_insert_with(|| place(bb)) { found.push((f, [q[0], q[1], commute_h * w, 1.0])); }
                }
            }
        } }
    }
    if !ind.is_empty() {
        let n = T::INDUSTRY_IDS.len();
        let (mut cx, mut cy, mut cw) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
        let (mut sx, mut sy, mut sw) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
        let of: Vec<Option<usize>> = at.keys.iter().map(|&fid| ind.get(fid).map(|j| *j as usize)).collect();
        for (i, q) in at.vals.iter().enumerate() {
            let Some(j) = of[i] else { continue };
            let h = heads[i];
            sx[j] += q[0] * h; sy[j] += q[1] * h; sw[j] += h;
        }
        for i in 0..n { for j in 0..n {
            if !(sw[j] > 0.0) { continue; }
            let a = T::IO_A_FLAT.get(j * n + i).copied().unwrap_or(0.0);
            if !(a > 0.0) { continue; }
            cx[i] += a * sx[j]; cy[i] += a * sy[j]; cw[i] += a * sw[j];
        } }
        for (f, i) in of.iter().enumerate() {
            let Some(i) = *i else { continue };
            if !(cw[i] > 0.0) { continue; }
            let short = LINKS_EXPECTED - n_links[f];
            if short > 0.0 { found.push((f, [cx[i] / cw[i], cy[i] / cw[i], link_h * short, 2.0])); }
        }
    }
    LocCtx { m: s.month.0, pts: Points::of(at.len(), &found), at, ind }
}
