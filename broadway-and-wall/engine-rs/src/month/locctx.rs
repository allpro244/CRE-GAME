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

use std::cell::OnceCell;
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
pub struct NumHasher(u64);
impl Hasher for NumHasher {
    fn write(&mut self, bytes: &[u8]) { for &b in bytes { self.write_u64(b as u64); } }
    fn write_u64(&mut self, k: u64) { let k = self.0 ^ k; let h = (k ^ (k >> 32)).wrapping_mul(0x9e37_79b9_7f4a_7c15); self.0 = h ^ (h >> 32); }
    fn finish(&self) -> u64 { self.0 }
}
/// A map keyed by a number's bits. Read by key only.
pub type NumMap<V> = HashMap<u64, V, BuildHasherDefault<NumHasher>>;
/// A JavaScript Map keyed by a number: insertion order, a set on a key keeps its place.
#[derive(Clone, Debug, Default)]
pub struct OrdMap<V> { keys: Vec<f64>, vals: Vec<V>, at: NumMap<usize> }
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
/// The hours a year a metre costs: to a firm traded with, and of one worker's way to work
const LINK_H: f64 = LINK_TRIPS_YR * 2.0 / SPEED_M_PER_H;
const COMMUTE_H: f64 = COMMUTE_DAYS * 2.0 / SPEED_M_PER_H * COMMUTE_VOT * COMMUTE_FIRM_SHARE;

/// Items by the firm they are of, one firm's after another's: firm `i`'s from `from[i]` to `from[i + 1]`, in the order given.
#[derive(Clone)]
struct ByFirm<T> { from: Vec<u32>, all: Vec<T> }
impl<T: Copy + Default> ByFirm<T> {
    fn of<I: Iterator<Item = (usize, T)>>(firms: usize, items: impl Fn() -> I) -> ByFirm<T> {
        let mut next = vec![0u32; firms + 1];
        for (i, _) in items() { next[i + 1] += 1; }
        for i in 0..firms { next[i + 1] += next[i]; }
        let from = next.clone();
        let mut all = vec![T::default(); from[firms] as usize];
        for (i, x) in items() { all[next[i] as usize] = x; next[i] += 1; }
        ByFirm { from, all }
    }
    fn run(&self, i: usize) -> &[T] { &self.all[self.from[i] as usize..self.from[i + 1] as usize] }
}

/// Each housed firm's points by its place in `at`: [x, y, hoursPerMetreYr, kind(0 link, 1 worker, 2 customers)], flattened,
/// put together when they are first asked for (of the thousands housed, a month reads those of the few hundred that look).
#[derive(Clone)]
pub struct Points {
    /// each firm's building
    spots: Vec<[f64; 2]>,
    /// the firms each trades with by name, by their places
    links: ByFirm<u32>,
    /// each firm's people in the register's order: the block they live on, and their weight; and each block's place
    people: ByFirm<(f64, f64)>,
    homes: Vec<Option<[f64; 2]>>,
    /// each firm's industry, and where each industry's customers are
    of: Vec<Option<usize>>,
    customers: Vec<Option<[f64; 2]>>,
    made: Vec<OnceCell<Vec<f64>>>,
}
impl Points {
    fn run(&self, i: usize) -> &[f64] { self.made[i].get_or_init(|| self.make(i)) }
    fn make(&self, i: usize) -> Vec<f64> {
        let mut out = Vec::new();
        let links = self.links.run(i);
        for &o in links { let q = self.spots[o as usize]; out.extend([q[0], q[1], LINK_H, 0.0]); }
        // its people by block, the blocks as first met
        let mut near: Vec<(f64, f64)> = Vec::new();
        for &(b, w) in self.people.run(i) { match near.iter_mut().find(|x| x.0 == b) { Some(x) => x.1 += w, None => near.push((b, 0.0 + w)) } }
        for (b, w) in near { if let Some(q) = self.homes.get(b as usize).copied().flatten() { out.extend([q[0], q[1], COMMUTE_H * w, 1.0]); } }
        if let Some(q) = self.of[i].and_then(|j| self.customers[j]) {
            let short = LINKS_EXPECTED - links.len() as f64;
            if short > 0.0 { out.extend([q[0], q[1], LINK_H * short, 2.0]); }
        }
        out
    }
    pub fn values(&self) -> impl Iterator<Item = &[f64]> { (0..self.made.len()).map(|i| self.run(i)).filter(|r| !r.is_empty()) }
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
    let mut ind: OrdMap<f64> = OrdMap::new();
    let ec = s.economy.as_ref();
    if let Some(E) = ec {
        let n = E.L.slot.n.0 as usize;
        ind.reserve(n);
        for q in 0..n { let id = E.f.id.get(q); if id >= 0.0 { ind.set(id, E.f.ind.get(q)); } }
    }
    let pairs = ec.and_then(|E| E.lk.as_ref()).map_or(Vec::new(), |lk| runs(lk.s.len(), 2048, |l, out| {
        if let (Some(a), Some(b)) = (at.place(lk.s.get(l)), at.place(lk.c.get(l))) { out.push((a as u32, b as u32)); }
    }));
    let links = ByFirm::of(at.len(), || pairs.iter().flatten().flat_map(|&(a, b)| [(a as usize, b), (b as usize, a)]));
    let (mut living, mut homes) = (Vec::new(), Vec::new());
    if let Some(R) = s.households.as_ref() { if let Some(a) = R.a.as_ref().filter(|_| R.n.0 > 0.0) {
        // the street firms' people, in the register's order: the firm's place, the block they live on, their weight
        living = runs(R.n.0 as usize, 2048, |i, out| {
            let b = a.blk.get(i);
            if b < 0.0 { return; }
            for emp in [a.emp1.get(i), a.emp2.get(i)] {
                if emp < 0.0 { continue; }
                if let Some(f) = at.place(emp) { out.push((f as u32, b, a.wt.get(i))); }
            }
        });
        homes = lanes::each(R.blocks.len(), 256, |b| place(&R.blocks[b]));
    } }
    let people = ByFirm::of(at.len(), || living.iter().flatten().map(|&(f, b, w)| (f as usize, (b, w))));
    let n = T::INDUSTRY_IDS.len();
    let (mut of, mut customers) = (vec![None; at.len()], vec![None; n]);
    if !ind.is_empty() {
        let (mut cx, mut cy, mut cw) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
        let (mut sx, mut sy, mut sw) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
        for (i, (&fid, q)) in at.keys.iter().zip(&at.vals).enumerate() {
            of[i] = ind.get(fid).map(|j| *j as usize);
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
        for i in 0..n { if cw[i] > 0.0 { customers[i] = Some([cx[i] / cw[i], cy[i] / cw[i]]); } }
    }
    let pts = Points { spots: at.vals.clone(), links, people, homes, of, customers, made: vec![OnceCell::new(); at.len()] };
    LocCtx { m: s.month.0, pts, at, ind }
}
