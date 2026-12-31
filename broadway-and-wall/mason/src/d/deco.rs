//! STEPPED ART DECO, after the Empire State Building (1931), the Guardian Building (1929) and the Eastern Columbia
//! Building (1930). The plan is a grid of whole bays and every bay has a height in whole floors. Walls, piers, caps,
//! parapets and terraces all follow from that one height map, so no step can cut a bay.
use crate::kit::{grow, hole, sides, block, Hole, Kit, Side};
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::collections::HashMap;
use std::f64::consts::PI;

const FL: f64 = 3.55;
const MG: f64 = 0.8; // grid line to lot line: room for pier, plinth and paving
const PW: f64 = 0.575; // half width of a pier
const E1: f64 = 0.16; // its two planes
const E2: f64 = 0.46;
const BK: f64 = 0.5; // how far back it runs
const PAR: f64 = 1.05; // terrace parapet
const GE: f64 = -0.46; // glass
const KW: f64 = 0.68; // the jacket round a pier in the base
const KE: f64 = 0.60;
const SF: f64 = 4.55; // top of the shop band
const SW: f64 = 0.46; // half width of a pier between two shops
const SD: f64 = -0.6; // how far back the shop doors stand
const AR: f64 = 3.1; // depth of the arcade walk

/// Sections of the piers, in the order that makes their faces look out (F's frame is left handed), the open side (inside the building) between the last point and the first.
/// `l` is the level of detail: further away the steps of the section become one slope.
fn flat(l: u8) -> Vec<V2> { if l > 0 { vec![[-PW, -BK], [-0.43, E2], [0.43, E2], [PW, -BK]] } else { flat0() } }
fn conv(l: u8) -> Vec<V2> {
    match l {
        0 => conv0(),
        1 => vec![[-BK, -PW], [E2, -0.42], [E2, -0.03], [0.05, 0.05], [-0.03, E2], [-0.42, E2], [-PW, -BK]],
        _ => vec![[-BK, -PW], [E2, -0.36], [-0.36, E2], [-PW, -BK]],
    }
}
fn conc(l: u8) -> Vec<V2> { if l > 0 { vec![[PW, -BK], [0.45, 0.45], [-BK, PW]] } else { conc0() } }
fn flat0() -> Vec<V2> { vec![[-PW, -BK], [-PW, E1], [-PW + 0.19, E1], [-PW + 0.19, E2], [PW - 0.19, E2], [PW - 0.19, E1], [PW, E1], [PW, -BK]] }
fn conv0() -> Vec<V2> {
    let (q, m) = (0.03, 0.08);
    vec![[-BK, -PW], [E1, -PW], [E1, -PW + 0.16], [E2, -PW + 0.16], [E2, -q], [m, -q], [m, m], [-q, m], [-q, E2], [-PW + 0.16, E2], [-PW + 0.16, E1], [-PW, E1], [-PW, -BK]]
}
fn conc0() -> Vec<V2> { vec![[PW, -BK], [PW, E1], [E2, E1], [E2, E2], [E1, E2], [E1, PW], [-BK, PW]] }
fn bxs(a0: f64, b0: f64, a1: f64, b1: f64) -> Vec<V2> { vec![[a0, b0], [a1, b0], [a1, b1], [a0, b1]] }
fn odd(l: f64, p: f64) -> i32 {
    let n = (round_even(l / p) as i32).max(3);
    if n % 2 == 1 { n } else if l / (n + 1) as f64 > 2.95 { n + 1 } else { n - 1 }
}
fn signed(s: &[V2]) -> f64 { (0..s.len()).map(|q| { let p = s[(q + s.len() - 1) % s.len()]; p[0] * s[q][1] - s[q][0] * p[1] }).sum() }

/// A frame in plan: a point and two ways out of it. `rev` where the pair is left handed.
#[derive(Clone, Copy)]
struct Frame { p: V2, a: V2, b: V2 }
impl Frame { fn of(&self, s: &[V2]) -> Vec<V2> { s.iter().map(|q| [self.p[0] + self.a[0] * q[0] + self.b[0] * q[1], self.p[1] + self.a[1] * q[0] + self.b[1] * q[1]]).collect() } }

/// A wall frame: u along the wall, e outwards, z up. k = 0 south, 1 east, 2 north, 3 west.
#[derive(Clone, Copy)]
struct Wall { k: usize, pl: f64 }
impl Wall {
    fn p(&self, u: f64, e: f64, z: f64) -> V3 {
        match self.k { 0 => [u, self.pl - e, z], 1 => [self.pl + e, u, z], 2 => [-u, self.pl + e, z], _ => [self.pl - e, -u, z] }
    }
}
/// A stretch of wall of one height: side, grid line, first bay, the floor each bay starts from, and its top.
struct Run { k: usize, l: i32, n0: i32, los: Vec<i32>, hh: i32 }
impl Run { fn cnt(&self) -> i32 { self.los.len() as i32 } }

/// stepped head: n steps of st at each top corner
fn ziggurat(c: f64, a: f64, z0: f64, z1: f64, st: f64, n: usize) -> Vec<V2> {
    let mut l = vec![[c - a, z0]];
    for i in 0..n { let (i, n) = (i as f64, n as f64); l.push([c - a + i * st, z1 - (n - i) * st]); l.push([c - a + (i + 1.0) * st, z1 - (n - i) * st]) }
    l.push([c - a + n as f64 * st, z1]);
    let r: Vec<V2> = l.iter().rev().map(|q| [2.0 * c - q[0], q[1]]).collect();
    l.extend(r);
    l
}

struct B<'a> {
    m: &'a mut Mesh, info: Info,
    w: f64, d: f64, n: i32, sh: u8, gr: u8,
    nx: i32, ny: i32, bx: f64, by: f64, x: Vec<f64>, y: Vec<f64>,
    b: i32, zb: f64, h: Vec<Vec<i32>>, top: i32, cr: f64,
    runs: Vec<Run>, rank: HashMap<(usize, i32, i32), (i32, i32)>, tray: Vec<Vec<bool>>,
    /// bays times floors of all outer walls: how much drawing the walls are
    much: i32,
    /// a step of a player's own building with another on it: one sheer block
    sheer: bool,
    step: bool,
    /// the plan of the lantern or the tank house in the middle of the highest roof, where that is broad enough for one
    spot: Option<Spot>,
}

/// Where the lantern or the tank house stands: its plan, and the length its heights are measured by.
#[derive(Clone, Copy)]
struct Spot { r: [f64; 4], u: f64 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut b = B::plan(m, lot);
    b.m.soft.push("Leaf".into());
    b.spot = b.room(lot);
    b.piers();
    b.bays();
    b.roofs();
    b.beds();
    if let Some(p) = b.spot { let (roof, sh, cr) = (b.top as f64 * FL + 0.05, b.sh, b.cr); let crest = b.crown_h(2) * 1.12; if sh == 1 { lantern(b.m, lot, p, roof, cr, crest) } else { tanks(b.m, lot, p, roof, cr, crest) } }
    b.info.foot = crate::Foot { floors: b.b as u32, z: b.zb, each: FL };
    // (the street level of a step that stands on another is not seen)
    if !lot.raised { b.ground() }
    b.info
}

impl<'a> B<'a> {
    fn plan(m: &'a mut Mesh, lot: Lot) -> B<'a> {
        let (w, d, n) = (lot.w, lot.d, lot.floors.max(1) as i32);
        let (nx, ny) = (odd(w - 2.0 * MG, 3.2), odd(d - 2.0 * MG, 3.4));
        let (bx, by) = ((w - 2.0 * MG) / nx as f64, (d - 2.0 * MG) / ny as f64);
        let b = if n >= 8 { 3 } else if n >= 5 { 2 } else { 1 };
        let mut s = B {
            m, info: Info::default(), w, d, n, sh: lot.shape.clamp(1, 3), gr: lot.ground.clamp(1, 3), nx, ny, bx, by,
            x: (0..=nx).map(|i| -w / 2.0 + MG + bx * i as f64).collect(), y: (0..=ny).map(|j| -d / 2.0 + MG + by * j as f64).collect(),
            b, zb: b as f64 * FL, h: vec![], top: 0, cr: if n >= 60 { 1.3 } else if n >= 40 { 1.15 } else if n >= 24 { 1.0 } else if n >= 12 { 0.8 } else { 0.62 },
            runs: vec![], rank: HashMap::new(), tray: vec![vec![false; ny as usize]; nx as usize], much: 0, sheer: lot.under, step: lot.step(), spot: None,
        };
        s.h = s.hmap();
        s.top = s.h.iter().flatten().copied().max().unwrap_or(n);
        s.find_runs();
        s.much = s.runs.iter().map(|r| r.los.iter().map(|l| r.hh - l).sum::<i32>()).sum();
        s
    }
    fn fl(&self, t: f64, m: i32) -> i32 { self.n.min((self.b + 1 + m).max(round_even(self.n as f64 * t) as i32)) }
    /// Whole floors for every bay. Three bays across (lots of 13 to 16 m) are too few to step on both sides, five are
    /// too few to step twice: such a lot steps where it can, so that its top stays wide enough to stand on.
    fn hmap(&self) -> Vec<Vec<i32>> {
        let (nx, ny, n, b) = (self.nx, self.ny, self.n, self.b);
        let (tx, ty) = ((round_even(nx as f64 / 7.0) as i32).max(1), (round_even(ny as f64 / 9.0) as i32).max(1));
        let mut h = vec![vec![0; ny as usize]; nx as usize];
        if self.sheer { return vec![vec![n; ny as usize]; nx as usize] }
        for i in 0..nx {
            let ex = i.min(nx - 1 - i);
            let c = if nx >= 5 { 3.min(ex / tx) } else { 1 + ex } as usize;
            for j in 0..ny {
                let (r, q) = (j / ty, (ny - 1 - j) / ty);
                h[i as usize][j as usize] = match self.sh {
                    1 => {
                        // the middle bays run sheer from the street to the crown; on both sides of them the wings
                        // stop one after the other, lowest at the corners of the lot
                        let (l1, l2) = (self.fl(0.33, 0), self.fl(0.54, 0));
                        let l3 = if n > 9 && nx > 5 { (b + 1).max(self.fl(0.84, 0).min(n - 2)) } else { n };
                        if nx == 3 {
                            // three bays: the middle one is sheer between low corners; a long lot steps along its length instead
                            let up = if n > 9 { (b + 1).max(self.fl(0.84, 0).min(n - 2)) } else { n };
                            if ny < 7 { if r == 0 && ex == 0 { l1 } else { n } }
                            else if r == 0 { [l1, l1, l2][c] } else if q == 0 { l2 } else if r == 1 { up } else { n }
                        }
                        else if nx == 5 || ny == 3 { if r == 0 || q == 0 { [l1, if nx == 5 { n } else { l2 }, n, n][c] } else { [l2, l3, n, n][c] } }
                        else if r == 0 { [l1, l1, n, n][c] } else if r == 1 || q == 0 { [l1, l2, n, n][c] } else { [l2, l3, n, n][c] }
                    }
                    2 => {
                        let (a0, a1, b0, b1) = (self.fl(0.41, 0), self.fl(0.53, 0), self.fl(0.68, 0), self.fl(0.82, 0));
                        let lx = if nx == 3 { 2 } else if nx == 5 { 1 + ex.min(1) } else { ex / tx };
                        let e = if ny == 3 { 1 + j.min(1) } else if ny == 5 { j.min(2) } else { r.min(q) };
                        let ring = lx.min(e);
                        let cor = lx == e || (nx <= 5 && ex == 0);
                        if ring >= 2 { n } else if ring == 1 { if cor { b0 } else { b1 } } else if cor { a0 } else { a1 }
                    }
                    _ => {
                        // one sheer block: near the top it steps back a bay all round, at the corners a little sooner. Three bays
                        // across step at the front and the back only
                        let (cor, step) = (self.fl(0.70, 1), (b + 1).max(self.fl(0.85, 2).min(n - 2)));
                        let (side, end) = (nx > 3 && ex / tx == 0, ny > 3 && r.min(q) == 0);
                        if side && end { cor } else if side || end { step } else { n }
                    }
                };
            }
        }
        h
    }
    fn inside(&self, i: i32, j: i32) -> bool { i >= 0 && i < self.nx && j >= 0 && j < self.ny }
    fn ht(&self, i: i32, j: i32) -> i32 { if self.inside(i, j) { self.h[i as usize][j as usize] } else { self.b } }
    /// cell and outside neighbour of bay n on grid line l, side k
    fn edge(&self, k: usize, l: i32, n: i32) -> ((i32, i32), (i32, i32)) {
        match k { 0 => ((n, l), (n, l - 1)), 1 => ((l - 1, n), (l, n)), 2 => ((self.nx - 1 - n, l - 1), (self.nx - 1 - n, l)), _ => ((l, self.ny - 1 - n), (l - 1, self.ny - 1 - n)) }
    }
    fn find_runs(&mut self) {
        for k in 0..4usize {
            let (lines, bays) = if k % 2 == 0 { (self.ny, self.nx) } else { (self.nx, self.ny) };
            for l in 0..=lines {
                let mut open = false;
                for n in 0..bays {
                    let (a, o) = self.edge(k, l, n);
                    let ok = self.inside(a.0, a.1) && self.ht(o.0, o.1) < self.ht(a.0, a.1);
                    let (hh, lo) = (self.ht(a.0, a.1), self.ht(o.0, o.1));
                    if ok && open && self.runs.last().is_some_and(|r| r.hh == hh) { self.runs.last_mut().unwrap().los.push(lo) }
                    else if ok { self.runs.push(Run { k, l, n0: n, los: vec![lo], hh }) }
                    open = ok;
                }
            }
        }
        for r in &self.runs { for n in 0..r.cnt() { self.rank.insert((r.k, r.l, r.n0 + n), (kind(r, n), r.hh)); } }
    }
    fn wall(&self, k: usize, l: i32) -> Wall { Wall { k, pl: if k % 2 == 0 { self.y[l as usize] } else { self.x[l as usize] } } }
    /// the outer wall of side k: its number of bays, their width, its frame
    fn side(&self, k: usize) -> (i32, f64, Wall) {
        (if k % 2 == 0 { self.nx } else { self.ny }, if k % 2 == 0 { self.bx } else { self.by }, self.wall(k, match k { 0 | 3 => 0, 2 => self.ny, _ => self.nx }))
    }
    fn ustart(&self, k: usize) -> f64 { -(if k % 2 == 0 { self.bx * self.nx as f64 } else { self.by * self.ny as f64 }) / 2.0 }
    /// how high the crest stands over the roof. Round a lantern or a tank house it is a third lower in the middle, so that the
    /// tower is seen to go on up into it
    fn crown_h(&self, kind: i32) -> f64 { self.cr * match (kind, self.spot.is_some()) { (2, false) => 5.6, (1, false) => 4.3, (2, true) => 3.8, (1, true) => 3.4, _ => 3.0 } }

    // ------------------------------------------------------------ faces in a wall frame
    #[allow(clippy::too_many_arguments)]
    fn f(&mut self, w: Wall, m: &str, u0: f64, u1: f64, e: f64, z0: f64, z1: f64) {
        if u1 - u0 > 1e-3 && z1 - z0 > 1e-3 { self.m.quad_uv(m, w.p(u0, e, z0), w.p(u1, e, z0), w.p(u1, e, z1), w.p(u0, e, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2]) }
    }
    /// glass
    #[allow(clippy::too_many_arguments)]
    fn g(&mut self, w: Wall, m: &str, u0: f64, u1: f64, e: f64, z0: f64, z1: f64) {
        let l = u1 - u0;
        if l > 1e-3 && z1 - z0 > 1e-3 { self.m.quad_uv(m, w.p(u0, e, z0), w.p(u1, e, z0), w.p(u1, e, z1), w.p(u0, e, z1), [[0.0, z0], [l, z0], [l, z1], [0.0, z1]], [l, self.n as f64 * FL * 1.02]) }
    }
    #[allow(clippy::too_many_arguments)]
    fn bk(&mut self, w: Wall, m: &str, u0: f64, u1: f64, e: f64, z0: f64, z1: f64) { self.m.quad(m, w.p(u1, e, z0), w.p(u0, e, z0), w.p(u0, e, z1), w.p(u1, e, z1)) }
    #[allow(clippy::too_many_arguments)]
    fn r(&mut self, w: Wall, m: &str, u: f64, ei: f64, eo: f64, z0: f64, z1: f64) { self.m.quad(m, w.p(u, eo, z0), w.p(u, ei, z0), w.p(u, ei, z1), w.p(u, eo, z1)) }
    #[allow(clippy::too_many_arguments)]
    fn l(&mut self, w: Wall, m: &str, u: f64, ei: f64, eo: f64, z0: f64, z1: f64) { self.m.quad(m, w.p(u, ei, z0), w.p(u, eo, z0), w.p(u, eo, z1), w.p(u, ei, z1)) }
    #[allow(clippy::too_many_arguments)]
    fn t(&mut self, w: Wall, m: &str, u0: f64, u1: f64, ei: f64, eo: f64, z: f64) { self.m.quad(m, w.p(u0, eo, z), w.p(u1, eo, z), w.p(u1, ei, z), w.p(u0, ei, z)) }
    #[allow(clippy::too_many_arguments)]
    fn dn(&mut self, w: Wall, m: &str, u0: f64, u1: f64, ei: f64, eo: f64, z: f64) { self.m.quad(m, w.p(u0, ei, z), w.p(u1, ei, z), w.p(u1, eo, z), w.p(u0, eo, z)) }
    /// a box on the wall: leave out f front, k back, l r ends, t b. Thin ones leave by themselves at the coarser levels
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, w: Wall, m: &str, u0: f64, u1: f64, ei: f64, eo: f64, z0: f64, z1: f64, skip: &str) {
        let mut s = [(u1 - u0).abs(), (eo - ei).abs(), (z1 - z0).abs()];
        s.sort_by(|a, b| a.partial_cmp(b).unwrap());
        if s[1] < THIN[self.m.l as usize] { return }
        let was = self.m.fine;
        self.m.fine = was || (self.m.l == 0 && s[1] < FINE);
        let has = |c: char| !skip.contains(c);
        if has('f') { self.f(w, m, u0, u1, eo, z0, z1) }
        if has('k') { self.bk(w, m, u0, u1, ei, z0, z1) }
        if has('r') { self.r(w, m, u1, ei, eo, z0, z1) }
        if has('l') { self.l(w, m, u0, ei, eo, z0, z1) }
        if has('t') { self.t(w, m, u0, u1, ei, eo, z1) }
        if has('b') { self.dn(w, m, u0, u1, ei, eo, z0) }
        self.m.fine = was;
    }
    /// wall panel with an opening whose outline is a path of upright and level steps (left foot, over the head, right foot)
    #[allow(clippy::too_many_arguments)]
    fn opening(&mut self, w: Wall, m: &str, u0: f64, u1: f64, z0: f64, z1: f64, path: &[V2], e: f64, dep: f64) {
        let zm = path.iter().fold(0.0, |a: f64, q| a.max(q[1])); // further away the head is straight
        let plain = [path[0], [path[0][0], zm - 0.15], [path[path.len() - 1][0], zm - 0.15], path[path.len() - 1]];
        let path = if self.m.near() { path } else { &plain };
        self.f(w, m, u0, path[0][0], e, z0, z1);
        self.f(w, m, path[path.len() - 1][0], u1, e, z0, z1);
        for s in path.windows(2) {
            let ([a, p], [b, q]) = (s[0], s[1]);
            if (a - b).abs() < 1e-6 { if q > p { self.r(w, m, a, e - dep, e, p, q) } else { self.l(w, m, a, e - dep, e, q, p) } }
            else { self.f(w, m, a, b, e, p, z1); self.dn(w, m, a, b, e - dep, e, p) }
        }
    }
    /// walls round a section, always counter-clockwise so faces look out; `open`: the last wall is left out (it is inside the building)
    #[allow(clippy::too_many_arguments)]
    fn solid(&mut self, m: &str, s: &[V2], z0: f64, z1: f64, top: Option<&str>, open: bool, bot: Option<&str>) {
        let mut s = s.to_vec();
        if !open && signed(&s) < 0.0 { s.reverse() }
        let n = s.len();
        for k in 0..n - open as usize { let (a, b) = (s[k], s[(k + 1) % n]); self.m.quad(m, at(a, z0), at(b, z0), at(b, z1), at(a, z1)) }
        if let Some(t) = top { let p: Vec<V3> = s.iter().map(|q| at(*q, z1)).collect(); self.m.poly(t, &p) }
        if let Some(t) = bot { let p: Vec<V3> = s.iter().rev().map(|q| at(*q, z0)).collect(); self.m.poly(t, &p) }
    }

    // ------------------------------------------------------------ piers: stepped section, one at every grid point
    /// rank of the bays that meet at a grid point, for the height of its pier in the crown
    fn vrank(&self, i: i32, j: i32) -> Vec<i32> {
        let (nx, ny) = (self.nx, self.ny);
        let q = [(0, j, i - 1), (0, j, i), (2, j, nx - 1 - i), (2, j, nx - i), (1, i, j - 1), (1, i, j), (3, i, ny - 1 - j), (3, i, ny - j)];
        let ks: Vec<i32> = q.iter().filter_map(|q| self.rank.get(q)).filter(|r| r.1 == self.top).map(|r| r.0).collect();
        if ks.is_empty() { vec![0] } else { ks }
    }
    fn piers(&mut self) {
        for i in 0..=self.nx {
            for j in 0..=self.ny {
                // four cells round the point, counter-clockwise from the south west, with the two ways out of each
                let q: [((i32, i32), V2, V2); 4] = [((i - 1, j - 1), [1.0, 0.0], [0.0, 1.0]), ((i, j - 1), [0.0, 1.0], [-1.0, 0.0]), ((i, j), [-1.0, 0.0], [0.0, -1.0]), ((i - 1, j), [0.0, -1.0], [1.0, 0.0])];
                let hs: Vec<i32> = q.iter().map(|q| self.ht(q.0 .0, q.0 .1)).collect();
                let mut lv = hs.clone();
                lv.sort();
                lv.dedup();
                let p = [self.x[i as usize], self.y[j as usize]];
                for ab in lv.windows(2) {
                    let (a, b) = (ab[0], ab[1]);
                    let s: Vec<usize> = (0..4).filter(|t| hs[*t] >= b).collect();
                    let end = !s.iter().any(|t| hs[*t] > b);
                    let (z0, z1) = (a as f64 * FL, b as f64 * FL);
                    let fr = |t: usize| Frame { p, a: q[t].1, b: q[t].2 };
                    let mut l: Vec<(char, Frame)> = vec![];
                    if s.len() == 1 || (s.len() == 2 && s[1] - s[0] == 2) { for t in &s { l.push(('C', fr(*t))) } }
                    else if s.len() == 2 {
                        let t = if (s[0] + 1) % 4 == s[1] { s[0] } else { s[1] };
                        let o = [[0.0, 1.0], [-1.0, 0.0], [0.0, -1.0], [1.0, 0.0]][t];
                        l.push(('F', Frame { p, a: [-o[1], o[0]], b: o })); // t and t + 1 solid
                    } else if s.len() == 3 { let t = (0..4).find(|t| !s.contains(t)).unwrap(); l.push(('V', fr((t + 2) % 4))) }
                    for (ty, fr) in l {
                        let sec = fr.of(&match ty { 'F' => flat(self.m.l), 'C' => conv(self.m.l), _ => conc(self.m.l) });
                        if self.m.l == 2 && end {
                            // shaft and cap in one: the average height of the steps
                            let v = self.vrank(i, j);
                            let rk = *if ty == 'F' { v.iter().max() } else { v.iter().min() }.unwrap();
                            let t = if b == self.top { (self.crown_h(rk) + 0.55 * self.cr) * 0.94 } else { 1.55 };
                            self.solid("Stone", &sec, z0, z1 + t, Some("Trim"), false, None);
                            continue;
                        }
                        // where a step changes the section, the lower part needs its lid and the upper part its underside
                        self.solid("Stone", &sec, z0, z1, if end { None } else { Some("Stone") }, true, if a > self.b && self.m.near() { Some("Stone") } else { None });
                        if end { let v = self.vrank(i, j); let rk = if ty == 'F' { v.iter().max() } else { v.iter().min() }; self.cap(fr, ty, z1, b == self.top, *rk.unwrap()) }
                    }
                }
            }
        }
    }
    /// stepped head of a pier that ends: each plane of the pier stops a little higher than the one in front
    fn cap(&mut self, fr: Frame, ty: char, z: f64, crown: bool, rk: i32) {
        let mut cc = conv0(); cc.push([-BK, -BK]);
        let mut cv = conc0(); cv.push([-BK, -BK]);
        let p = PAR + 0.12;
        let s: Vec<(Vec<V2>, f64, f64)> = if !crown {
            match ty {
                'F' => vec![(flat0(), 0.0, p), (bxs(-PW + 0.19, -BK + 0.1, PW - 0.19, E2), p, 1.7)],
                'C' => vec![(cc, 0.0, p), (bxs(-PW + 0.1, -PW + 0.1, E1 + 0.1, E1 + 0.1), p, 1.95)],
                _ => vec![(cv, 0.0, p), (bxs(-0.34, -0.34, E2 - 0.06, E2 - 0.06), p, 1.75)],
            }
        } else {
            let (t, inn) = (self.crown_h(rk) + 0.55 * self.cr, 1.05);
            let mut f = flat0()[1..7].to_vec(); f.push([PW, -inn + 0.2]); f.push([-PW, -inn + 0.2]);
            match ty {
                'F' => vec![(f, 0.0, t * 0.89), (bxs(-PW + 0.19, -inn + 0.35, PW - 0.19, E2), t * 0.89, t * 0.99)],
                'C' => vec![(cc, 0.0, t * 0.80), (bxs(-PW + 0.1, -PW + 0.1, E1 + 0.14, E1 + 0.14), t * 0.80, t * 1.04)],
                _ => vec![(cv, 0.0, t * 0.72), (bxs(-0.34, -0.34, E2 - 0.06, E2 - 0.06), t * 0.72, t * 0.9)],
            }
        };
        for (i, (s, a, b)) in s.iter().enumerate().take(self.m.pick(2, 2, 1)) {
            let s = if i == 0 && self.m.l == 1 { match ty { 'F' => bxs(-0.5, s[s.len() - 1][1].min(-BK), 0.5, E2 - 0.03), 'C' => bxs(-PW, -PW, 0.3, 0.3), _ => bxs(-BK, -BK, 0.46, 0.46) } } else { s.clone() };
            self.solid("Stone", &fr.of(&s), z + a, z + b, Some("Trim"), false, None)
        }
    }

    // ------------------------------------------------------------ a bay: two windows, a metal mullion, pleated spandrels, a stepped crest
    /// upright flutes, highest in the middle
    #[allow(clippy::too_many_arguments)]
    fn crest(&mut self, w: Wall, u0: f64, u1: f64, z0: f64, z1: f64, rise: f64, e0: f64, n: i32) {
        if !self.m.near() { return self.bx(w, "CrestF", u0 + 0.1, u1 - 0.1, e0 - 0.14, e0 + 0.12, z0 - 0.2, z1 + rise * 0.5, "b") }
        let (f, mid) = ((u1 - u0 - 0.2) / n as f64, (n - 1) as f64 / 2.0);
        for i in 0..n {
            let (c, t) = (u0 + 0.1 + f * (i as f64 + 0.5), 1.0 - (i as f64 - mid).abs() / mid);
            let s = round_even(t * 2.0) / 2.0;
            self.bx(w, "Crest", c - f * 0.36, c + f * 0.36, e0 - 0.14, e0 + 0.10 + 0.08 * s, z0 - 0.45 * s, z1 + rise * s, "b");
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn bay(&mut self, w: Wall, u0: f64, u1: f64, lo: i32, hi: i32, crown: bool, rk: i32) {
        let (z0, z1) = (lo as f64 * FL, hi as f64 * FL);
        let (zs, c, mu) = (z0 + 0.85, (u0 + u1) / 2.0, 0.19);
        let head = self.head(lo, hi);
        let zp = z1 + if !crown { PAR } else { self.crown_h(rk) * 0.90 };
        if self.m.l == 2 { return self.bay_far(w, u0, u1, z0, z1, head, zp) }
        self.bx(w, "Stone", u0, u1, GE, 0.02, z0, zs, "bklr");
        self.g(w, "Glass", u0, u1, GE, zs, head);
        self.bx(w, "Metal", c - mu, c + mu, GE, -0.1, zs, head, "bkt");
        if self.folded() {
            for k in lo + 1..hi {
                let (za, zb) = (k as f64 * FL - 0.55, k as f64 * FL + 0.45);
                if zb > head - 0.35 { break }
                // folded once: one side catches the sun, the other is in shade
                for (a, b) in [(u0, c - mu), (c + mu, u1)] {
                    let h = (a + b) / 2.0;
                    for (a, b, e0, e1) in [(a, h, -0.36, -0.17), (h, b, -0.17, -0.36)] { self.m.quad("Spandrel", w.p(a, e0, za), w.p(b, e1, za), w.p(b, e1, zb), w.p(a, e0, zb)) }
                    if k < 11 { self.m.poly("Spandrel", &[w.p(a, GE, za), w.p(b, GE, za), w.p(b, -0.36, za), w.p(h, -0.17, za), w.p(a, -0.36, za)]) }
                }
                self.t(w, "Spandrel", u0, u1, GE, -0.17, zb);
            }
        }
        let pe = if !crown { -0.12 } else { -0.10 };
        self.dn(w, "Stone", u0, u1, GE, pe, head);
        self.f(w, "Stone", u0, u1, pe, head, zp);
        self.bk(w, "Stone", u0, u1, -BK, z1, zp);
        self.bx(w, "Trim", u0, u1, -BK - 0.05, pe + 0.12, zp, zp + 0.26, "");
        if crown && self.m.near() && zp - z1 > 2.0 { self.bx(w, "Trim", u0, u1, -BK - 0.12, -BK, z1 + 1.1, z1 + 1.35, "flr") }
        if crown { self.crest(w, u0, u1, head + 0.25, zp + 0.32, self.crown_h(rk) * 0.20, -0.04, 5) } else { self.crest(w, u0 + 0.12, u1 - 0.12, head + 0.2, zp + 0.02, 0.28, -0.07, 3) }
    }
    /// spandrels folded one by one, or (on a very big building, on a player's own steps, and further away) one band a floor
    fn folded(&self) -> bool { self.m.near() && self.much <= 260 && !self.step }
    /// top of the windows of a bay; a tall tower's crown swallows its top floor
    fn head(&self, lo: i32, hi: i32) -> f64 {
        hi as f64 * FL - if hi != self.top { 0.95 } else if self.n >= 40 && hi - lo > 4 { 1.15 + FL } else if self.n >= 12 { 1.15 } else { 0.9 }
    }
    /// the plain spandrels of a run: a band a floor that passes behind the piers, leaning back so that it catches the
    /// light a ledge would
    fn bands(&mut self, w: Wall, r: &Run, b: f64) {
        for k in r.los.iter().min().map_or(0, |l| l + 1)..r.hh {
            let (z, mut n) = (k as f64 * FL, 0);
            while n < r.cnt() {
                let is = |n: i32| n < r.cnt() && r.los[n as usize] < k && z < self.head(r.los[n as usize], r.hh) - 0.8;
                if !is(n) { n += 1; continue }
                let n0 = n;
                // (one bay at a time on a small plan, a whole run at a time on a big one)
                while is(n) && (n == n0 || self.much > 1300) { n += 1 }
                let us = self.ustart(r.k) + r.n0 as f64 * b;
                let (u0, u1) = (us + n0 as f64 * b + PW, us + n as f64 * b - PW);
                self.m.quad("Spandrel", w.p(u0, -0.16, z - 0.55), w.p(u1, -0.16, z - 0.55), w.p(u1, -0.41, z + 0.45), w.p(u0, -0.41, z + 0.45));
                if self.m.near() && k < 11 { self.dn(w, "Spandrel", u0, u1, GE, -0.16, z - 0.55) }
            }
        }
    }
    /// glass with one upright strip that holds the average of mullion and spandrels, a head, a coping
    #[allow(clippy::too_many_arguments)]
    fn bay_far(&mut self, w: Wall, u0: f64, u1: f64, z0: f64, z1: f64, head: f64, zp: f64) {
        let (c, s) = ((u0 + u1) / 2.0, (u1 - u0) * 0.21);
        self.g(w, "Glass", u0, u1, GE, z0, head);
        if z0 > self.zb + 0.1 { self.t(w, "Pave", u0, u1, GE, 0.0, z0 + 0.05) } // from the glass to the terrace's edge
        self.f(w, "StripF", c - s, c + s, GE + 0.2, z0 + 0.4, head);
        self.f(w, "HeadF", u0, u1, -0.05, head, zp + 0.3);
        self.t(w, "Trim", u0, u1, -BK - 0.05, -0.05, zp + 0.3);
        self.bk(w, "Stone", u0, u1, -BK - 0.05, z1, zp + 0.3);
    }
    fn bays(&mut self) {
        for r in std::mem::take(&mut self.runs) {
            let (w, b) = (self.wall(r.k, r.l), if r.k % 2 == 0 { self.bx } else { self.by });
            for n in 0..r.cnt() { let u = self.ustart(r.k) + (r.n0 + n) as f64 * b; self.bay(w, u + PW, u + b - PW, r.los[n as usize], r.hh, r.hh == self.top, kind(&r, n)) }
            if self.m.l < 2 && !self.folded() { self.bands(w, &r, b) }
            self.runs.push(r);
        }
    }

    // ------------------------------------------------------------ roofs, trays, planting
    /// the biggest rectangle of bays that all end at height hh: its area, first column and row, last column and row
    fn biggest(&self, hh: i32) -> (f64, [i32; 4]) {
        let (nx, ny) = (self.nx as usize, self.ny as usize);
        let mut s = vec![vec![0; ny + 1]; nx + 1];
        for i in 0..nx { for j in 0..ny { s[i + 1][j + 1] = s[i][j + 1] + s[i + 1][j] - s[i][j] + (self.h[i][j] == hh) as i32 } }
        let mut best = (0.0, [0; 4]);
        for i0 in 0..nx { for i1 in i0..nx { for j0 in 0..ny { for j1 in j0..ny {
            let k = ((i1 - i0 + 1) * (j1 - j0 + 1)) as i32;
            if s[i1 + 1][j1 + 1] - s[i0][j1 + 1] - s[i1 + 1][j0] + s[i0][j0] != k { break }
            let a = (i1 - i0 + 1) as f64 * self.bx * (j1 - j0 + 1) as f64 * self.by;
            if a > best.0 + 1e-6 { best = (a, [i0 as i32, j0 as i32, i1 as i32, j1 as i32]) }
        } } } }
        best
    }
    /// Where the lantern of the shoulders and the tank house of the wedding cake stand: none on a low building, on a narrow
    /// top or on a player's own steps.
    fn room(&self, lot: Lot) -> Option<Spot> {
        if lot.step() || self.n < 16 || self.sh > 2 { return None }
        let (_, [i0, j0, i1, j1]) = self.biggest(self.top);
        let r = [self.x[i0 as usize], self.y[j0 as usize], self.x[i1 as usize + 1], self.y[j1 as usize + 1]];
        let (lx, ly) = (r[2] - r[0], r[3] - r[1]);
        let least = lx.min(ly);
        if least < 9.0 { return None }
        let high = self.top as f64 * FL;
        let (w, u, long) = if self.sh == 1 { ((0.66 * least).min(0.16 * high), (0.60 * least).min(0.13 * high), 1.6) } else { let w = (0.68 * least).min(0.17 * high); (w, w, 1.45) };
        // (as many times longer than wide as the top is, up to `long`)
        let half = |l: f64| w / 2.0 * (l / least).min(long);
        let c = [(r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0];
        Some(Spot { r: [c[0] - half(lx), c[1] - half(ly), c[0] + half(lx), c[1] + half(ly)], u })
    }
    fn roofs(&mut self) {
        let mut lv: Vec<i32> = self.h.iter().flatten().copied().collect();
        lv.sort();
        lv.dedup();
        let mut cand: Vec<(f64, [i32; 4], i32)> = lv.iter().map(|q| { let (a, r) = self.biggest(*q); (a, r, *q) }).collect();
        cand.retain(|c| ((c.1[2] - c.1[0] + 1) as f64 * self.bx).min((c.1[3] - c.1[1] + 1) as f64 * self.by) > 7.0);
        cand.retain(|c| c.2 == self.top);
        for (_, [i0, j0, i1, j1], hh) in cand {
            let ins = if hh == self.top { 1.0 } else { 0.75 };
            let (free, z) = ([self.x[i0 as usize] + ins, self.y[j0 as usize] + ins, self.x[i1 as usize + 1] - ins, self.y[j1 as usize + 1] - ins], hh as f64 * FL + 0.05);
            match self.spot {
                None => self.info.trays.push(Tray { x0: free[0], y0: free[1], x1: free[2], y1: free[3], z }),
                // (beside what stands on this roof: what is left at its two ends, if that is of any use)
                Some(Spot { r: s, .. }) => {
                    let gap = 0.9;
                    let ends = if free[3] - free[1] >= free[2] - free[0] { [[free[0], free[1], free[2], s[1] - gap], [free[0], s[3] + gap, free[2], free[3]]] } else { [[free[0], free[1], s[0] - gap, free[3]], [s[2] + gap, free[1], free[2], free[3]]] };
                    for e in ends { if (e[2] - e[0]).min(e[3] - e[1]) >= 6.0 { self.info.trays.push(Tray { x0: e[0], y0: e[1], x1: e[2], y1: e[3], z }) } }
                    if self.info.trays.is_empty() { self.info.eaves = hh as f64 * FL }
                }
            }
            for i in i0..=i1 { for j in j0..=j1 { self.tray[i as usize][j as usize] = true } }
        }
        // paving, held back where a parapet stands
        for j in 0..self.ny {
            let mut i = 0;
            while i < self.nx {
                let v = self.ht(i, j);
                let a = |q: i32, s: f64| if q < v { s * 0.3 } else { 0.0 };
                let ys = |i: i32| (a(self.ht(i, j - 1), 1.0), a(self.ht(i, j + 1), -1.0));
                let i0 = i;
                while i + 1 < self.nx && self.ht(i + 1, j) == v && ys(i + 1) == ys(i0) { i += 1 }
                let (x0, x1) = (self.x[i0 as usize] + a(self.ht(i0 - 1, j), 1.0), self.x[i as usize + 1] + a(self.ht(i + 1, j), -1.0));
                let (y0, y1, z) = (self.y[j as usize] + ys(i0).0, self.y[j as usize + 1] + ys(i0).1, v as f64 * FL + 0.05);
                self.m.quad("Pave", [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
                i += 1;
            }
        }
        // a stepped lift house on a top that is not the player's tray
        if self.top as f64 * FL > 20.0 {
            let (_, [i0, j0, i1, j1]) = self.biggest(self.top);
            if !self.tray[i0 as usize][j0 as usize] && i1 > i0 && j1 > j0 {
                let (cx, cy) = ((self.x[i0 as usize] + self.x[i1 as usize + 1]) / 2.0, (self.y[j0 as usize] + self.y[j1 as usize + 1]) / 2.0);
                let (sx, sy) = (((i1 - i0 + 1) as f64 * self.bx / 2.0 - 2.0).min(3.2), ((j1 - j0 + 1) as f64 * self.by / 2.0 - 2.0).min(3.2));
                let (z, cr) = (self.top as f64 * FL + 0.05, self.cr);
                for (z0, g, t) in [(0.0, 0.0, 2.7), (2.7, 0.75, 3.9), (3.9, 1.5, 5.0)] {
                    if sx.min(sy) - g < 0.7 { break }
                    self.m.bx("Stone", cx - sx + g, cy - sy + g, z + z0 * cr, cx + sx - g, cy + sy - g, z + t * cr, "b");
                    self.m.bx("Trim", cx - sx + g - 0.06, cy - sy + g - 0.06, z + t * cr, cx + sx - g + 0.06, cy + sy - g + 0.06, z + t * cr + 0.14, "");
                    let (g, z) = (g + 0.25, z + t * cr + 0.18);
                    self.m.quad("Pave", [cx - sx + g, cy - sy + g, z], [cx + sx - g, cy - sy + g, z], [cx + sx - g, cy + sy - g, z], [cx - sx + g, cy + sy - g, z]);
                }
                for t in -2..3 {
                    let t = t as f64 * 0.36;
                    self.m.bx("Crest", cx + t * sx - 0.2, cy - sy - 0.1, z + 0.5, cx + t * sx + 0.2, cy - sy + 0.1, z + 2.3 * cr, "bk");
                    self.m.bx("Crest", cx + sx - 0.1, cy + t * sy - 0.2, z + 0.5, cx + sx + 0.1, cy + t * sy + 0.2, z + 2.3 * cr, "bl");
                }
            }
        }
    }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, hh: f64) {
        if self.m.l == 2 && r < 1.0 { return }
        if self.m.l > 0 { return self.m.prism("Leaf", &ngon(x, y, r * 0.85, self.m.pick(8, 5, 4), 0.5), z, z + hh * 0.85, Some("Leaf"), None) }
        let prof = [(r * 0.6, 0.0), (r, hh * 0.3), (r * 0.88, hh * 0.62), (r * 0.35, hh)];
        for s in prof.windows(2) { self.m.loft("Leaf", &ngon(x, y, s[0].0, 8, 0.5), &ngon(x, y, s[1].0, 8, 0.5), z + s[0].1, z + s[1].1) }
        let p: Vec<V3> = ngon(x, y, prof[3].0, 8, 0.5).iter().map(|q| at(*q, z + hh)).collect();
        self.m.poly("Leaf", &p);
    }
    fn beds(&mut self) {
        for r in std::mem::take(&mut self.runs) {
            let (w, b, k) = (self.wall(r.k, r.l), if r.k % 2 == 0 { self.bx } else { self.by }, r.k);
            let mut seg: Vec<[i32; 2]> = vec![];
            for n in 0..r.cnt() {
                let c = self.edge(k, r.l, r.n0 + n).0;
                if self.tray[c.0 as usize][c.1 as usize] || self.notch(c.0, c.1) { continue }
                match seg.last_mut() { Some(s) if s[1] == n => s[1] = n + 1, _ => seg.push([n, n + 1]) }
            }
            for [s0, s1] in seg {
                // what is beyond each end of the bed: open air, the same roof, a tray or a higher wall
                let d = [(1, 0), (0, 1), (-1, 0), (0, -1)][k];
                let ends: Vec<char> = [(s0, -1), (s1 - 1, 1)].iter().map(|(n, s)| {
                    let c = self.edge(k, r.l, r.n0 + n).0;
                    let o = (c.0 + d.0 * s, c.1 + d.1 * s);
                    let v = if self.inside(o.0, o.1) { self.ht(o.0, o.1) } else { 0 };
                    if v < r.hh { 'a' } else if v > r.hh { 'w' } else if self.tray[o.0 as usize][o.1 as usize] { 't' } else { 's' }
                }).collect();
                let (z, e1, e0) = (r.hh as f64 * FL + 0.05, -0.62, -1.35);
                let gap = |c: char| match c { 'a' => if k % 2 == 0 { 0.62 } else { 1.35 }, 'w' => 0.62, _ => 0.0 };
                let (a0, a1) = (self.ustart(k) + (r.n0 + s0) as f64 * b + gap(ends[0]), self.ustart(k) + (r.n0 + s1) as f64 * b - gap(ends[1]));
                if self.m.l == 2 { self.bx(w, "Green", a0, a1, e0, e1, z, z + 0.95, "b"); continue }
                self.bx(w, "Trim", a0, a1, e0, e1, z, z + 0.4, "b");
                self.bx(w, "Green", a0 + 0.1, a1 - 0.1, e0 + 0.1, e1 - 0.1, z + 0.4, z + 1.0, "b");
                for (t, a, s) in [(ends[0], a0, 1.0), (ends[1], a1, -1.0)] {
                    if t == 'a' && k % 2 == 0 { let q = w.p(a + s * 0.42, (e0 + e1) / 2.0, 0.0); self.bush(q[0], q[1], z + 0.4, 0.5, 1.7) }
                }
            }
            self.runs.push(r);
        }
        // a clipped tree in a stone tub wherever four bays of one open terrace meet: a deck two bays deep is not left bare
        let (_, [i0, _, i1, _]) = self.biggest(self.top);
        let lift = (self.x[i0 as usize] + self.x[i1 as usize + 1]) / 2.0;
        for i in 1..self.nx {
            for j in 1..self.ny {
                let q = [(i - 1, j - 1), (i, j - 1), (i - 1, j), (i, j)];
                let v = self.ht(i, j);
                if (v == self.top && (self.x[i as usize] - lift).abs() < 6.5) || q.iter().any(|q| self.ht(q.0, q.1) != v || self.tray[q.0 as usize][q.1 as usize]) { continue }
                let (x, y, z) = (self.x[i as usize], self.y[j as usize], v as f64 * FL + 0.05);
                self.m.bx("Trim", x - 0.7, y - 0.7, z, x + 0.7, y + 0.7, z + 0.7, "b");
                self.bush(x, y, z + 0.7, 1.15, 2.7);
            }
        }
        // a stepped stone block on every one bay corner: the building's own form once more, small
        for i in 0..self.nx {
            for j in 0..self.ny {
                if !self.notch(i, j) { continue }
                let (x, y, z) = ((self.x[i as usize] + self.x[i as usize + 1]) / 2.0, (self.y[j as usize] + self.y[j as usize + 1]) / 2.0, self.ht(i, j) as f64 * FL + 0.05);
                let (gx, gy) = (self.bx / 2.0 - 0.72, self.by / 2.0 - 0.72);
                for (g, za, zb) in [(0.0, 0.0, 1.9), (0.32, 1.9, 2.9)] {
                    self.m.bx("Stone", x - gx + g, y - gy + g, z + za, x + gx - g, y + gy - g, z + zb, "bt");
                    self.m.bx("Trim", x - gx + g - 0.06, y - gy + g - 0.06, z + zb, x + gx - g + 0.06, y + gy - g + 0.06, z + zb + 0.2, "");
                }
            }
        }
    }
    /// a bay that stands alone: its roof ends against a higher wall, and no neighbour is as high as it is
    fn notch(&self, i: i32, j: i32) -> bool {
        let a: Vec<i32> = [(1, 0), (0, 1), (-1, 0), (0, -1)].iter().map(|d| self.ht(i + d.0, j + d.1) - self.ht(i, j)).collect();
        // (three bays across, only the corners: a planted bay between two blocks reads better than three blocks)
        let mid = self.nx == 3 && (0..2).any(|q| a[q] < 0 && a[q + 2] < 0 || a[q] == a[q + 2]);
        !mid && a.iter().all(|v| *v != 0) && a.iter().any(|v| *v > 0) && a.iter().any(|v| *v < 0)
    }

    // ------------------------------------------------------------ the base
    fn ground(&mut self) {
        for k in 0..4 { if self.m.l == 2 { self.base_far(k) } else { match self.gr { 1 => self.base1(k), 2 => self.base2(k), _ => self.base3(k) } } }
        for (sx, sy) in [(-1, -1), (-1, 1), (1, -1), (1, 1)] {
            if self.gr == 2 { self.cjacket2(sx, sy) } else { self.cjacket(sx, sy, if self.gr == 3 { 0.66 } else { 0.5 }) }
        }
        self.tell();
        let (nx, ny) = (self.nx as usize, self.ny as usize);
        if self.gr == 3 {
            let (z, x0, x1, y0, y1) = (self.ha() + 0.32, self.x[0] + 0.3, self.x[nx] - 0.3, self.y[0] + 0.3, self.y[ny] - 0.3);
            self.m.quad("Trim", [x0, y1, z], [x1, y1, z], [x1, y0, z], [x0, y0, z]);
        }
        let (hw, hd) = (self.w / 2.0, self.d / 2.0);
        self.m.prism("Pave", &rect(-hw, -hd, hw, hd), 0.0, 0.05, Some("Pave"), None);
        let (gw, gd) = (self.w - 2.0 * MG, self.d - 2.0 * MG);
        let mut a = self.h.iter().flatten().sum::<i32>() as f64 * self.bx * self.by + self.b as f64 * ((gw + 1.0) * (gd + 1.0) - gw * gd);
        if self.gr == 3 { a -= if self.b < 2 { 1.0 } else { 2.0 } * (gw * gd - (gw - 2.0 * AR) * (gd - 2.0 * AR)) }
        self.info.area = a;
        self.info.pave = 0.05;
    }
    fn jacket(&mut self, w: Wall, u: f64, back: f64) {
        let z1 = self.zb - 0.45;
        self.bx(w, "Base", u - KW, u + KW, -back, KE, 0.0, z1, if back > 0.5 { "b" } else { "bk" });
        self.bx(w, "Base", u - KW + 0.12, u + KW - 0.12, -back, KE - 0.08, z1, z1 + 0.75, "bk");
        self.bx(w, "Black", u - KW - 0.07, u + KW + 0.07, -back - 0.07, KE + 0.07, 0.0, 0.75, "b");
    }
    fn corner(&self, ix: i32, iy: i32) -> Frame {
        let p = [if ix > 0 { self.x[self.nx as usize] } else { self.x[0] }, if iy > 0 { self.y[self.ny as usize] } else { self.y[0] }];
        let (a, b) = match (ix, iy) { (1, 1) => ([1.0, 0.0], [0.0, 1.0]), (-1, 1) => ([0.0, 1.0], [-1.0, 0.0]), (-1, -1) => ([-1.0, 0.0], [0.0, -1.0]), _ => ([0.0, -1.0], [1.0, 0.0]) };
        Frame { p, a, b }
    }
    /// corner jacket with the same notch as the pier above; ix, iy = +-1
    fn cjacket(&mut self, ix: i32, iy: i32, back: f64) {
        let (fr, z1) = (self.corner(ix, iy), self.zb - 0.45);
        if self.m.l == 2 { return self.solid("Base", &fr.of(&bxs(-back, -back, 0.45, 0.45)), 0.0, z1 + 0.6, Some("Trim"), false, None) }
        self.solid("Base", &fr.of(&csec(KW, KE, 0.05, back)), 0.0, z1, Some("Base"), false, None);
        self.solid("Base", &fr.of(&csec(KW - 0.12, KE - 0.08, 0.05, back)), z1, z1 + 0.75, Some("Trim"), false, None);
        self.solid("Black", &fr.of(&csec(KW + 0.07, KE + 0.07, 0.0, back)), 0.0, 0.75, Some("Black"), false, None);
    }
    /// tall bronze lamp on a bracket: foot, glowing body, two stepped caps
    fn lantern(&mut self, w: Wall, u: f64, e: f64, z: f64, s: f64, hh: f64) {
        self.bx(w, "Bronze", u - s * 0.35, u + s * 0.35, e - s * 0.35, e + s * 0.35, z, z + 0.18, "");
        self.bx(w, "Lamp", u - s * 0.4, u + s * 0.4, e - s * 0.4, e + s * 0.4, z + 0.18, z + hh * 0.8, "bt");
        self.bx(w, "Bronze", u - s * 0.55, u + s * 0.55, e - s * 0.55, e + s * 0.55, z + hh * 0.8, z + hh * 0.88, "");
        self.bx(w, "Bronze", u - s * 0.28, u + s * 0.28, e - s * 0.28, e + s * 0.28, z + hh * 0.88, z + hh, "b");
        for t in [-1.0, 1.0] { self.bx(w, "Bronze", u + t * s * 0.4 - 0.03, u + t * s * 0.4 + 0.03, e + s * 0.4 - 0.02, e + s * 0.44, z + 0.18, z + hh * 0.8, "bkt") }
        self.bx(w, "Bronze", u - 0.06, u + 0.06, e - s * 0.55 - 0.5, e - s * 0.3, z + 0.05, z + 0.16, "k");
    }
    /// n pairs of glazed bronze doors with frames, rails and pulls
    #[allow(clippy::too_many_arguments)]
    fn doors(&mut self, w: Wall, u0: f64, u1: f64, e: f64, z0: f64, hh: f64, n: i32) {
        self.g(w, "Lobby", u0, u1, e, z0, z0 + hh);
        let g = (u1 - u0) / n as f64;
        for i in 0..=n { let u = u0 + i as f64 * g; self.bx(w, "Bronze", u - 0.08, u + 0.08, e, e + 0.16, z0, z0 + hh, "bk") }
        self.bx(w, "Bronze", u0, u1, e, e + 0.18, z0 + hh - 0.14, z0 + hh + 0.06, "k");
        for i in 0..n {
            let (u, c) = (u0 + i as f64 * g, u0 + (i as f64 + 0.5) * g);
            self.bx(w, "Bronze", c - 0.05, c + 0.05, e, e + 0.1, z0, z0 + hh - 0.14, "bk");
            self.bx(w, "Bronze", u + 0.08, u + g - 0.08, e, e + 0.09, z0, z0 + 0.32, "bklr");
            for s in [-1.0, 1.0] { self.bx(w, "Metal", c + s * 0.14 - 0.025, c + s * 0.14 + 0.025, e + 0.1, e + 0.17, z0 + 0.85, z0 + 1.7, "k") }
        }
    }
    /// flat metal canopy with rounded front corners and two shadow lines
    fn canopy(&mut self, w: Wall, u0: f64, u1: f64, e0: f64, e1: f64, z: f64) {
        let (r, n, t) = (0.45, 5, 0.42);
        if !self.m.near() { return self.bx(w, "Canopy", u0, u1, e0, e1, z, z + t, if self.m.l == 1 { "k" } else { "kb" }) }
        let ring = |o: f64| -> Vec<V2> {
            let a: Vec<V2> = (0..=n).map(|q| { let f = PI / 2.0 * q as f64 / n as f64; [u1 - r + (r - o) * f.sin(), e1 - r + (r - o) * f.cos()] }).collect();
            let mut s = vec![[u1 - o, e0]];
            s.extend(a.iter().rev());
            s.extend(a.iter().map(|q| [u0 + u1 - q[0], q[1]]));
            s.push([u0 + o, e0]);
            s.iter().map(|q| { let p = w.p(q[0], q[1], 0.0); [p[0], p[1]] }).collect()
        };
        for (m, o, a, b, top, bot) in [("Canopy", 0.0, 0.0, t * 0.36, true, true), ("Bronze", 0.07, t * 0.36, t * 0.5, false, false), ("Canopy", 0.0, t * 0.5, t * 0.86, true, true), ("Canopy", 0.16, t * 0.86, t, true, false)] {
            self.solid(m, &ring(o), z + a, z + b, top.then_some(m), false, bot.then_some(m));
        }
        let k = (((u1 - u0) / 1.2) as i32).max(2);
        for i in 0..k { let c = u0 + (u1 - u0) * (i as f64 + 0.5) / k as f64; self.dn(w, "Lamp", c - 0.22, c + 0.22, (e0 + e1) / 2.0 - 0.05, (e0 + e1) / 2.0 + 0.4, z - 0.012) }
    }
    /// carved belt between two jackets, just under the first office floor
    fn belt(&mut self, w: Wall, u0: f64, u1: f64) {
        let (z, u0, u1) = (self.zb, u0 - 0.13, u1 + 0.13);
        self.f(w, "Base", u0, u1, 0.12, z - 1.0, z + 0.02);
        self.t(w, "Trim", u0, u1, GE, 0.12, z + 0.02);
        self.bx(w, "Trim", u0, u1, 0.12, 0.3, z - 0.24, z + 0.02, "klr");
        let g = (u1 - u0) / 4.0;
        if self.m.near() { for i in 0..4 { let c = u0 + (i as f64 + 0.5) * g; self.bx(w, "Crest", c - g * 0.32, c + g * 0.32, 0.12, 0.2, z - 0.9 + 0.2 * (i as f64 - 1.5).abs().floor(), z - 0.34, "k") } }
    }
    /// three storey stone frontispiece: three frames step inwards and back, bronze grille and doors in the last one
    fn portal(&mut self, w: Wall, ul: f64, ur: f64) {
        let zb = self.zb;
        let (c, a0) = ((ul + ur) / 2.0, (ur - ul) / 2.0 + KW);
        let small = a0 < 3.2;
        let k = if small { 0.55 } else { 1.0 };
        let (zt, o, dp) = (zb + 0.35, 0.72, 0.36); // outer face
        let a = [a0 - 1.15 * k, a0 - 1.65 * k, a0 - 2.15 * k];
        let hh = if self.b >= 2 { [zb - 1.35, zb - 1.95, zb - 2.55] } else { [zb - 0.4, zb - 0.6, zb - 0.8] };
        for i in 0..3 {
            let s = if i == 0 { a0 } else { a[i - 1] + 0.05 };
            self.opening(w, if i != 1 { "Base" } else { "Trim" }, c - s, c + s, 0.0, if i == 0 { zt } else { hh[i - 1] + 0.05 }, &ziggurat(c, a[i], 0.0, hh[i], 0.42 * k, 2), o - dp * i as f64, if i < 2 { dp } else { 0.75 });
        }
        self.l(w, "Base", c - a0, -0.5, o, 0.0, zt);
        self.r(w, "Base", c + a0, -0.5, o, 0.0, zt);
        self.t(w, "Trim", c - a0, c + a0, -0.5, o, zt);
        let (ai, hi, g, dz) = (a[2], hh[2], o - 2.0 * dp - 0.75, 0.16);
        self.bx(w, "Pave", c - a[0], c + a[0], g, o - 0.02, 0.0, dz, "bk");
        // doors, canopy, grille
        let dh = 2.75;
        self.doors(w, c - ai, c + ai, g + 0.02, dz, dh, (round_even(ai * 2.0 / 1.5) as i32).max(2));
        self.bx(w, "Bronze", c - ai, c + ai, g, g + 0.3, dz + dh, dz + dh + 0.5, "klr");
        let zg = dz + dh + 0.5;
        self.f(w, "Lamp", c - ai, c + ai, g + 0.02, zg, hi);
        let nb = 2 * ((ai * 2.0 / 0.62) as i32).div_euclid(2).max(4) + 1;
        for i in 1..nb { let u = c - ai + i as f64 * 2.0 * ai / nb as f64; self.bx(w, "Bronze", u - 0.055, u + 0.055, g + 0.02, g + 0.18, zg, hi, "bkt") }
        for q in 0..3 {
            let (s, zz) = (ai * (1.0 - 0.3 * q as f64), zg + (hi - zg) * (0.2 + 0.27 * q as f64));
            self.bx(w, "Bronze", c - s, c + s, g + 0.02, g + 0.26, zz, zz + 0.2, "k");
            for t in [-1.0, 1.0] { self.bx(w, "Bronze", c + t * s - 0.1, c + t * s + 0.1, g + 0.02, g + 0.28, zg, zz + 0.2, "bk") }
        }
        let cw = (a[0] + 0.35).min(a0 - 0.35);
        self.canopy(w, c - cw, c + cw, g + 0.3, 1.38, dz + dh + 0.12);
        // plinth, tall lamps, relief over the head, stepped top
        for t in [-1.0, 1.0] {
            let (p, q) = (c + t * (a[0] - 0.05), c + t * (a0 + 0.06));
            self.bx(w, "Black", p.min(q), p.max(q), -0.4, o + 0.06, 0.0, 0.95, "bk");
            self.lantern(w, c + t * (a0 - 0.55 * k), o + 0.26, if !small { dz + dh + 0.75 } else { 3.4 }, 0.42, 2.3);
        }
        let nw = (a[2] * 0.62).max(0.85);
        self.bx(w, "Trim", c - nw, c + nw, o, o + 0.1, hh[0] + 0.62, hh[0] + 1.24, "k");
        if self.m.near() && a[2] - nw > 0.5 { for t in [-1.0, 1.0] { for i in 0..3 {
            let (u, s) = (c + t * (nw + 0.3 + i as f64 * 0.42), 0.16 * i as f64);
            self.bx(w, "Crest", u - 0.13, u + 0.13, o, o + 0.1, hh[0] + 0.62 + s, hh[0] + 1.24, "k");
        } } }
        // its shoulders end on the piers and its middle fills the middle bay, so no window is cut
        let bw = (ur - ul) / 3.0;
        let steps: &[(f64, f64, f64)] = &[(a0 - 0.25, 0.0, 0.7), (bw / 2.0 + PW + 0.04, 0.7, 1.45), (bw / 2.0 - PW - 0.05, 1.45, 2.2)];
        for (q, (s, a, b)) in steps[..if ur - ul > 7.0 { 3 } else { 1 }].iter().enumerate() {
            let q = 0.06 * q as f64;
            self.bx(w, "Base", c - s, c + s, -0.42, o - 0.10 - q, zt + a, zt + b, "b");
            self.bx(w, "Trim", c - s - 0.04, c + s + 0.04, -0.42, o - 0.07 - q, zt + b, zt + b + 0.12, "");
        }
    }
    fn base1(&mut self, k: usize) {
        let ((n, b, w), us, zb) = (self.side(k), self.ustart(k), self.zb);
        let u = |i: i32| us + i as f64 * b;
        let ps = if n >= 5 { 3 } else { 1 };
        let (m, door) = ((n - ps) / 2, k < 2);
        for i in 1..n { if !(door && m <= i && i <= m + ps) { self.jacket(w, u(i), 0.5) } }
        for i in 0..n {
            if door && m <= i && i < m + ps { continue }
            let (a, c) = (u(i) + KW, u(i + 1) - KW);
            let (mid, hw) = ((a + c) / 2.0, (c - a) / 2.0);
            self.opening(w, "Base", a, c, 0.0, zb - 0.98, &ziggurat(mid, hw - 0.02, 0.95, zb - 1.25, 0.2, 2), 0.12, 0.55);
            self.bx(w, "Black", a, c, GE, 0.3, 0.0, 0.8, "bklr");
            self.bx(w, "Green", a + 0.12, c - 0.12, -0.34, 0.2, 0.8, 1.25, "b");
            self.g(w, "Lobby", a, c, GE + 0.02, 0.8, zb - 1.2);
            self.bx(w, "Bronze", mid - 0.1, mid + 0.1, GE, -0.12, 0.8, zb - 1.25, "bkt");
            for f in 1..self.b {
                let z = f as f64 * FL;
                self.bx(w, "Spandrel", a, c, GE, -0.2, z + 0.1, z + 0.95, "klr");
                for t in 0..4 { let q = a + (c - a) * (t as f64 + 0.5) / 4.0; self.bx(w, "Metal", q - 0.09, q + 0.09, -0.2, -0.12, z + 0.2, z + 0.85, "kb") }
            }
            self.belt(w, a, c);
        }
        if door { self.portal(w, u(m), u(m + ps)) }
    }
    /// rounded metal awning: a quarter barrel with closed cheeks
    #[allow(clippy::too_many_arguments)]
    fn awning(&mut self, w: Wall, u0: f64, u1: f64, z: f64, e0: f64, e1: f64, hh: f64) {
        let n = self.m.pick(6, 2, 1);
        let p: Vec<V2> = (0..=n).map(|i| { let f = PI / 2.0 * i as f64 / n as f64; [e0 + (e1 - e0) * f.sin(), z + hh * f.cos()] }).collect();
        for s in p.windows(2) { self.m.quad("Awning", w.p(u0, s[1][0], s[1][1]), w.p(u1, s[1][0], s[1][1]), w.p(u1, s[0][0], s[0][1]), w.p(u0, s[0][0], s[0][1])) }
        let mut a: Vec<V3> = p.iter().map(|q| w.p(u1, q[0], q[1])).collect(); a.push(w.p(u1, e0, z));
        let mut b: Vec<V3> = p.iter().rev().map(|q| w.p(u0, q[0], q[1])).collect(); b.push(w.p(u0, e0, z));
        self.m.poly("Awning", &a);
        self.m.poly("Awning", &b);
        self.bx(w, "Bronze", u0 - 0.02, u1 + 0.02, e1 - 0.06, e1 + 0.03, z - 0.16, z + 0.03, "");
        self.dn(w, "Awning", u0, u1, e0, e1 - 0.06, z);
    }
    fn base2(&mut self, k: usize) {
        let ((n, b, w), us, zb) = (self.side(k), self.ustart(k), self.zb);
        let u = |i: i32| us + i as f64 * b;
        let (l, m, two, kw, e) = (n as f64 * b / 2.0, n / 2, self.b > 1, SW, 0.52);
        for i in 1..n {
            // the stone comes down to the pavement between the shop windows, on the dark plinth of the other street levels
            self.bx(w, "Base", u(i) - kw, u(i) + kw, -0.9, KE - 0.14, 0.0, 3.45, "bk");
            self.bx(w, "Black", u(i) - kw - 0.05, u(i) + kw + 0.05, -0.9, KE - 0.07, 0.0, 0.6, "bk");
            if two {
                self.bx(w, "Base", u(i) - KW, u(i) + KW, -0.5, KE - 0.04, SF + 0.01, zb - 0.45, "bk");
                self.bx(w, "Base", u(i) - KW + 0.12, u(i) + KW - 0.12, -0.5, KE - 0.1, zb - 0.45, zb + 0.3, "bk");
            }
        }
        // the band over the shops, round the whole building
        self.bx(w, "Black", -l - e, l + e, -0.5, e, 3.45, SF, "klrt");
        self.dn(w, "Black", -l - e, l + e, -0.95, e, 3.45);
        for (zz, t) in [(3.45, 0.12), (SF - 0.14, 0.14)] { self.bx(w, "Metal", -l - e - 0.06, l + e + 0.06, e, e + 0.06, zz, zz + t, "klr") }
        self.t(w, "Metal", -l - e - 0.06, l + e + 0.06, -0.5, e + 0.06, SF);
        self.bx(w, "Trim", -l - 0.32, l + 0.32, -0.5, 0.32, SF, SF + 0.3, "klr");
        for i in 0..n {
            let (a, c) = (u(i) + kw, u(i + 1) - kw);
            let mid = (a + c) / 2.0;
            let ent = k < 2 && i == m;
            let dr = ent || (i % 3 == 1 && i < n - 1);
            self.bx(w, if !ent { "Sign" } else { "Trim" }, a + 0.02, c - 0.02, e, e + 0.1, 3.72, 4.3, "k");
            let ge = if !dr { 0.02 } else { SD };
            if dr {
                self.doors(w, a, c, ge, 0.1, 2.5, 1);
                self.g(w, "Lobby", a, c, ge, 2.58, 3.45);
                self.bx(w, "Pave", a, c, ge, 0.35, 0.0, 0.1, "bk");
            } else {
                self.bx(w, "Black", a, c, ge, ge + 0.24, 0.0, 0.55, "bklr");
                self.g(w, "Lobby", a, c, ge, 0.55, 3.45);
                self.bx(w, "Bronze", mid - 0.05, mid + 0.05, ge, ge + 0.12, 0.55, 3.45, "bkt");
                self.bx(w, "Bronze", a, c, ge, ge + 0.12, 2.55, 2.68, "klr");
                self.bx(w, "Bronze", a, c, ge, ge + 0.16, 0.55, 0.67, "klr");
            }
            if ent {
                self.canopy(w, mid - b / 2.0 - 0.22, mid + b / 2.0 + 0.22, 0.4, 1.38, 2.96);
                for t in [-1.0, 1.0] { self.lantern(w, mid + t * b / 2.0, KE + 0.16, 1.65, 0.3, 1.15) }
            } else {
                self.awning(w, a - 0.1, c + 0.1, 2.72, 0.5, 1.42, 0.66);
            }
            if two {
                // the office floors over the shops keep the stone base
                let (a, c, z0) = (u(i) + KW, u(i + 1) - KW, SF + 0.3);
                let mid = (a + c) / 2.0;
                self.opening(w, "Base", a, c, z0, zb - 0.98, &ziggurat(mid, (c - a) / 2.0 - 0.02, z0 + 0.35, zb - 1.25, 0.2, 2), 0.12, 0.55);
                self.bx(w, "Base", a, c, GE, 0.2, z0, z0 + 0.35, "bklr");
                self.g(w, "Glass", a, c, GE + 0.02, z0 + 0.35, zb - 1.2);
                self.bx(w, "Metal", mid - 0.15, mid + 0.15, GE, -0.12, z0 + 0.35, zb - 1.25, "bkt");
                for f in 2..self.b { let z = f as f64 * FL; self.bx(w, "Spandrel", a, c, GE, -0.2, z - 0.45, z + 0.4, "klr") }
                self.belt(w, a, c);
            }
        }
    }
    fn cjacket2(&mut self, ix: i32, iy: i32) {
        let (fr, r) = (self.corner(ix, iy), 0.55);
        if self.m.l == 2 { return self.solid("Base", &fr.of(&bxs(-0.5, -0.5, 0.45, 0.45)), SF, self.zb + 0.15, Some("Trim"), false, None) }
        for (mt, o, z1) in [("Base", KE - 0.14, 3.45), ("Black", KE - 0.07, 0.6)] {
            let q0 = -SW - (o - KE + 0.14);
            let mut s = vec![[q0, q0], [o, q0]];
            s.extend((0..6).map(|q| { let f = PI / 2.0 * q as f64 / 5.0; [o - r + r * f.cos(), o - r + r * f.sin()] }));
            s.push([q0, o]);
            self.solid(mt, &fr.of(&s), 0.0, z1, (z1 < 1.0).then_some(mt), false, None);
        }
        if self.b > 1 {
            let z = self.zb - 0.45;
            self.solid("Base", &fr.of(&csec(KW, KE - 0.04, 0.05, 0.5)), SF + 0.01, z, Some("Base"), false, None);
            self.solid("Base", &fr.of(&csec(KW - 0.12, KE - 0.1, 0.05, 0.5)), z, z + 0.75, Some("Trim"), false, None);
        }
    }
    /// head of the arcade's openings
    fn ha(&self) -> f64 { if self.b > 2 { 6.55 } else if self.b > 1 { 4.95 } else { 3.0 } }
    fn base3(&mut self, k: usize) {
        let ((n, b, w), us, zb) = (self.side(k), self.ustart(k), self.zb);
        let u = |i: i32| us + i as f64 * b;
        let (two, ha) = (self.b > 1, self.ha());
        let zc = ha + 0.32;
        // wide openings two or three bays long: a stout pier at each end, and the piers between them stand on the lintel
        let top = if two { zb - 0.98 } else { zb };
        let z2 = if self.b > 2 { ha + 0.9 } else { top };
        let (mut g0, st) = (0, 0.26);
        for g in arcade(n) {
            let g1 = g0 + g;
            let (a, c) = (u(g0) + KW, u(g1) - KW);
            if g1 < n { self.jacket(w, u(g1), 0.75) }
            self.opening(w, "Base", a, c, 0.0, z2, &ziggurat((a + c) / 2.0, (c - a) / 2.0 - 0.02, 0.0, ha, st, 2), 0.12, 0.62);
            self.bk(w, "Base", a, c, -0.5, ha, zc);
            for (x0, x1, q) in [(a, a + 0.28, 0.52), (c - 0.28, c, 0.52), (a, a + 0.54, 0.26), (c - 0.54, c, 0.26)] { self.bk(w, "Base", x0, x1, -0.5, ha - q, ha - q + st) }
            if two {
                for i in g0 + 1..g1 {
                    for (kw, e, z0, z1) in [(KW - 0.3, 0.28, z2 - 0.62, z2 - 0.28), (KW - 0.12, 0.44, z2 - 0.28, z2)] { self.bx(w, "Trim", u(i) - kw, u(i) + kw, 0.1, e, z0, z1, "k") }
                    self.bx(w, "Base", u(i) - KW, u(i) + KW, -0.5, KE, z2, zb - 0.45, "k");
                    self.bx(w, "Base", u(i) - KW + 0.12, u(i) + KW - 0.12, -0.5, KE - 0.08, zb - 0.45, zb + 0.3, "bk");
                }
            }
            g0 = g1;
        }
        for i in 0..n {
            let (a, c) = (u(i) + KW, u(i + 1) - KW);
            let mid = (a + c) / 2.0;
            if self.b > 2 {
                self.t(w, "Trim", a, c, GE, 0.12, z2);
                self.bx(w, "Trim", a, c, 0.12, 0.26, z2 - 0.2, z2 + 0.02, "klr");
                self.g(w, "Glass", a, c, GE + 0.02, z2, zb - 1.0);
                self.bx(w, "Metal", mid - 0.19, mid + 0.19, GE, -0.1, z2, zb - 1.0, "bkt");
                self.dn(w, "Base", a, c, GE, 0.12, zb - 1.0);
            }
            if two { self.belt(w, a, c) }
        }
        // the walk: inner wall one bay back, coffers between beams, a lamp in every coffer
        let (f0, ni, e, dh) = (us + AR, (n - 2).max(1), -AR, 2.7);
        let g = -2.0 * f0 / ni as f64;
        for i in 0..ni {
            let (a, c) = (f0 + i as f64 * g, f0 + (i + 1) as f64 * g);
            let mid = (a + c) / 2.0;
            self.bx(w, "Base", if i > 0 { a - 0.3 } else { a }, a + 0.3, e - 0.02, e + 0.22, 0.0, zc, "bkt");
            if i == ni - 1 { self.bx(w, "Base", c - 0.3, c, e - 0.02, e + 0.22, 0.0, zc, "bkt") }
            let (a, c) = (a + 0.3, c - 0.3);
            if i % 2 == (ni / 2) % 2 {
                self.doors(w, a, c, e + 0.02, 0.1, dh, 1);
                self.g(w, "Lobby", a, c, e + 0.02, 0.1 + dh, zc);
                self.bx(w, "Bronze", mid - 0.05, mid + 0.05, e, e + 0.12, dh + 0.1, zc, "bkt");
            } else {
                self.bx(w, "Black", a, c, e, e + 0.18, 0.0, 0.6, "bklr");
                self.g(w, "Lobby", a, c, e + 0.02, 0.6, zc);
                self.bx(w, "Bronze", mid - 0.05, mid + 0.05, e, e + 0.12, 0.6, zc, "bkt");
                self.bx(w, "Bronze", a, c, e, e + 0.12, dh, dh + 0.14, "klr");
            }
            self.bx(w, "Sign", a + 0.05, c - 0.05, e + 0.02, e + 0.16, dh + 0.35, dh + 0.95, "k");
        }
        for i in 0..=n {
            if 0 < i && i < n {
                let (z, a, c) = (zc - 0.29, u(i) - 0.24, u(i) + 0.24);
                self.dn(w, "Trim", a, c, -AR, -0.5, z);
                self.r(w, "Trim", c, -AR, -0.5, z, zc);
                self.l(w, "Trim", a, -AR, -0.5, z, zc);
            }
            if i < n {
                let q = (u(i) + u(i + 1)) / 2.0;
                if (q > f0 - 0.2 && q < -f0 + 0.2) || k % 2 == 0 {
                    let e = -AR / 2.0;
                    self.bx(w, "Bronze", q - 0.05, q + 0.05, e - 0.05, e + 0.05, zc - 1.0, zc, "bt");
                    self.bx(w, "Lamp", q - 0.24, q + 0.24, e - 0.24, e + 0.24, zc - 1.75, zc - 1.05, "");
                    self.bx(w, "Bronze", q - 0.3, q + 0.3, e - 0.3, e + 0.3, zc - 1.05, zc - 0.95, "");
                    self.bx(w, "Bronze", q - 0.3, q + 0.3, e - 0.3, e + 0.3, zc - 1.83, zc - 1.75, "");
                }
            }
        }
    }
    /// the whole base from afar: piers, glass, a head, and what each street level is known by
    fn base_far(&mut self, k: usize) {
        let ((n, b, w), us, zb, two) = (self.side(k), self.ustart(k), self.zb, self.b > 1);
        let u = |i: i32| us + i as f64 * b;
        let (l, m) = (n as f64 * b / 2.0, n / 2);
        let ps = if n >= 5 { 3 } else { 1 };
        let (p0, door) = ((n - ps) / 2, k < 2);
        let gr = self.gr;
        let gate = |i: i32| gr == 1 && door && p0 <= i && i < p0 + ps;
        let z0 = match self.gr { 1 => 0.0, 2 => SF, _ => self.ha() + 0.9 };
        let head = zb - 1.1;
        for i in 0..n {
            if gate(i) { continue }
            let (a, c) = (u(i) + KW, u(i + 1) - KW);
            if two || self.gr == 1 {
                self.g(w, if self.gr == 1 { "Lobby" } else { "Glass" }, a, c, GE, z0, head.max(z0));
                self.f(w, "StripF", (a + c) / 2.0 - 0.3, (a + c) / 2.0 + 0.3, GE + 0.2, z0, head);
                self.f(w, "Base", a, c, 0.12, head.max(z0), zb);
            }
            self.t(w, "Trim", a, c, GE, 0.12, zb);
            if i > 0 && !gate(i - 1) && (self.gr < 3 || two) { self.bx(w, "Base", u(i) - KW, u(i) + KW, -0.5, KE, if self.gr == 3 { self.ha() } else { z0 }, zb + 0.2, "bk") }
        }
        match self.gr {
            1 => if door {
                let (ul, ur) = (u(p0), u(p0 + ps));
                let (c, a0) = ((ul + ur) / 2.0, (ur - ul) / 2.0 + KW);
                let (ai, o) = (a0 - if a0 < 3.2 { 0.9 } else { 1.65 }, 0.72);
                self.bx(w, "Base", c - a0, c + a0, -0.5, o, 0.0, zb + 0.35, "bk");
                self.g(w, "Lobby", c - ai, c + ai, o + 0.05, 0.1, 3.0);
                self.bx(w, "Canopy", c - ai - 0.5, c + ai + 0.5, o, 1.38, 3.03, 3.45, "k");
                if two { self.f(w, "GateF", c - ai, c + ai, o + 0.05, 3.45, zb - 2.0) }
                if ur - ul > 7.0 { self.bx(w, "Base", c - b * 0.65, c + b * 0.65, -0.42, o - 0.1, zb + 0.35, zb + 1.9, "b") }
            },
            2 => {
                self.bx(w, "Base", -l - 0.46, l + 0.46, -0.5, 0.46, 0.0, 3.45, "bkt");
                self.bx(w, "ShopF", -l - 0.52, l + 0.52, -0.5, 0.52, 3.45, SF, "k");
                for i in 0..n {
                    let (a, c) = (u(i) + SW, u(i + 1) - SW);
                    self.g(w, "Lobby", a, c, 0.5, 0.3, 3.0);
                    if door && i == m { self.bx(w, "Canopy", a - 0.6, c + 0.6, 0.52, 1.38, 3.02, 3.44, "k") }
                    else {
                        self.m.quad("Awning", w.p(a - 0.12, 1.36, 2.56), w.p(c + 0.12, 1.36, 2.56), w.p(c + 0.12, 0.54, 3.4), w.p(a - 0.12, 0.54, 3.4));
                        self.f(w, "Sign", a, c, 0.6, 3.6, 4.34);
                    }
                }
            }
            _ => {
                let (ha, zc, f0) = (self.ha(), self.ha() + 0.32, us + AR);
                let mut g0 = 0;
                for g in arcade(n) {
                    let g1 = g0 + g;
                    let (a, c) = (u(g0) + KW, u(g1) - KW);
                    if g1 < n { self.bx(w, "Base", u(g1) - KW, u(g1) + KW, -0.75, KE, 0.0, zc, "b") }
                    self.bx(w, "Base", a, c, -0.5, 0.12, ha - 0.1, if two { z0 } else { zb }, "lr");
                    g0 = g1;
                }
                self.g(w, "Lobby", f0, -f0, -AR, 0.0, zc);
            }
        }
    }
    /// what the game wants to know: the doors on the two street sides, the main one first, and the boards for names
    fn tell(&mut self) {
        let face = |k: usize| [-PI / 2.0, 0.0, PI / 2.0, PI][k];
        let (mut main, mut more) = (vec![], vec![]);
        for k in 0..4usize {
            let ((n, b, w), us) = (self.side(k), self.ustart(k));
            let u = |i: i32| us + i as f64 * b;
            let plan = |u: f64, e: f64| { let p = w.p(u, e, 0.0); [p[0], p[1]] };
            let mut board = |u: f64, e: f64, z0: f64, z1: f64, wd: f64| {
                let p = w.p(u, e, (z0 + z1) / 2.0);
                if wd >= 1.6 { self.info.boards.push(Board { x: p[0], y: p[1], z: p[2], face: face(k), w: wd, h: z1 - z0 }) }
            };
            match self.gr {
                1 => if k < 2 {
                    let ps = if n >= 5 { 3 } else { 1 };
                    let a0 = ps as f64 * b / 2.0 + KW;
                    let a2 = a0 - 2.15 * if a0 < 3.2 { 0.55 } else { 1.0 };
                    main.push(plan(0.0, -0.6));
                    let z = if self.b >= 2 { self.zb - 1.35 } else { self.zb - 0.4 };
                    board(0.0, 0.82, z + 0.62, z + 1.24, 2.0 * (a2 * 0.62).max(0.85));
                },
                2 => for i in 0..n {
                    let c = (u(i) + u(i + 1)) / 2.0;
                    board(c, 0.62, 3.72, 4.30, b - 1.04);
                    if k < 2 && i == n / 2 { main.push(plan(c, SD + 0.05)) } else if k < 2 && i % 3 == 1 && i < n - 1 { more.push(plan(c, SD + 0.05)) }
                },
                _ => {
                    let (f0, ni) = (us + AR, (n - 2).max(1));
                    let g = -2.0 * f0 / ni as f64;
                    for i in 0..ni {
                        let c = f0 + (i as f64 + 0.5) * g;
                        board(c, -AR + 0.16, 3.05, 3.65, g - 0.7);
                        if k < 2 && i == ni / 2 { main.push(plan(c, -AR + 0.1)) } else if k < 2 && i % 2 == (ni / 2) % 2 { more.push(plan(c, -AR + 0.1)) }
                    }
                }
            }
        }
        main.extend(more);
        self.info.doors = main;
    }
}
/// the arcade's openings, in bays: two or three each, the middle one on the middle of the front
fn arcade(n: i32) -> Vec<i32> {
    if n == 3 { return vec![1; 3] }
    if n % 3 == 0 { return vec![3; n as usize / 3] }
    let c0 = if n % 4 == 3 { 3 } else { 1 };
    let s = vec![2; ((n - c0) / 4) as usize];
    [s.clone(), vec![c0], s].concat()
}
/// rank of a bay in its run: 2 in the middle third, 1 beside it, 0 at the ends
fn kind(r: &Run, n: i32) -> i32 { let e = n.min(r.cnt() - 1 - n); if e >= 2 { 2 } else if e == 1 || r.cnt() == 1 { 1 } else { 0 } }
fn csec(k: f64, e: f64, n: f64, back: f64) -> Vec<V2> { vec![[-back, -k], [e, -k], [e, -n], [n + 0.1, -n], [n + 0.1, n + 0.1], [-n, n + 0.1], [-n, e], [-k, e], [-k, -back], [-back, -back]] }

// ---------------------------------------------------------------- what stands on the highest roof
/// A rectangle with its corners cut, `c` along each side.
fn eight(r: [f64; 4], c: f64) -> Vec<V2> { let [x0, y0, x1, y1] = r; vec![[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] }
/// A wall of stone fins with tall narrow openings between them, `gap` wide, closed by glass or by a panel: `mat`.
#[allow(clippy::too_many_arguments)]
fn fins(k: &mut Kit, s: &Side, z: V2, open: V2, gap: f64, fin: f64, mat: &str) {
    let n = ((s.l - 2.0 * fin) / (gap + fin)).floor().max(0.0) as usize;
    if n == 0 { k.quad(s, "Stone", [0.0, s.l], z, 0.0); return }
    // (what is over goes to the two ends)
    let x0 = (s.l - n as f64 * gap - (n - 1) as f64 * fin) / 2.0;
    let us: Vec<V2> = (0..n).map(|i| { let a = x0 + i as f64 * (gap + fin); [a, a + gap] }).collect();
    let glass = mat == "Glass";
    if !k.m.near() {
        k.quad(s, "Stone", [0.0, s.l], z, 0.0);
        for u in &us { k.next(); if glass { k.pane(s, mat, *u, open, 0.05, 0.0) } else { k.quad(s, mat, *u, open, 0.05) } }
        return;
    }
    let deep = 0.30;
    let holes: Vec<Hole> = us.iter().map(|u| hole(*u, open[0], open[1])).collect();
    k.panel(s, "Stone", [0.0, s.l], z, 0.0, &holes);
    for u in &us {
        k.cheeks(s, "Stone", *u, [-deep, 0.0], open);
        k.strip(s, "Stone", Some(*u), -deep, 0.0, open[0], true);
        k.strip(s, "Stone", Some(*u), -deep, 0.0, open[1], false);
        if glass {
            let m = ((open[1] - open[0]) / 2.2).round().max(1.0) as usize;
            for i in 0..m { let y = |i: usize| open[0] + (open[1] - open[0]) * i as f64 / m as f64; k.next(); k.pane(s, mat, *u, [y(i), y(i + 1)], -deep, 0.0); if i > 0 { k.quad(s, "Metal", *u, [y(i) - 0.09, y(i) + 0.09], -deep + 0.05) } }
            let c = (u[0] + u[1]) / 2.0;
            k.quad(s, "Metal", [c - 0.05, c + 0.05], open, -deep + 0.06);
        } else {
            k.quad(s, mat, *u, open, -deep);
            // the blades of a grille
            let m = ((open[1] - open[0]) / 0.55).floor() as usize;
            for i in 1..m { let y = open[0] + (open[1] - open[0]) * i as f64 / m as f64; k.quad(s, "Metal", *u, [y - 0.05, y + 0.05], -deep + 0.06) }
        }
    }
    // a thin rib on every fin, from the foot to over its head
    for i in 0..=n { let c = if i == 0 { us[0][0] - fin / 2.0 } else { us[i - 1][1] + fin / 2.0 }; k.bx(s, "Stone", [c - fin * 0.27, c + fin * 0.27], [0.0, 0.16], [open[0] - 0.4, open[1] + 0.35], "b") }
}
/// how far inside its foot the last stage of the lantern stands, as a share of its width
const TOP: f64 = 0.165;
/// Shape 1: a lantern of three stages with cut corners, each smaller than the one under it, on stepped buttresses, and a low
/// stepped cap of metal (after 70 Pine Street and 20 Exchange Place). `z`: the roof; `cr`: how large the crown is; `crest`: how
/// high the crest round it stands.
fn lantern(m: &mut Mesh, lot: Lot, p: Spot, z: f64, cr: f64, crest: f64) {
    let mut k = Kit::new(m, lot, FL, FL);
    let Spot { r, u } = p;
    let w = (r[2] - r[0]).min(r[3] - r[1]);
    // the foot, solid, higher than the crest of the tower
    let za = z + 5.6 * cr + 0.16 * u;
    let stages = [(0.0, z, za, za - 0.06 * u, 0.52, "Spandrel"), (0.045, za, za + 0.56 * u, za + 0.50 * u, 0.68, "Glass"), (TOP, za + 0.56 * u, za + 0.86 * u, za + 0.80 * u, 0.55, "Glass")];
    let mut y = z;
    for (i, (ins, z0, z1, head, gap, mat)) in stages.into_iter().enumerate() {
        let q = grow(r, -ins * w);
        let s = (q[2] - q[0]).min(q[3] - q[1]);
        let c = s * 0.23;
        let (p, z0) = (eight(q, c), z0.min(y));
        let gap = (gap * w / 10.0).clamp(0.45, 1.2);
        let foot = if i == 0 { z + crest + 0.12 * (za - z - crest) } else { z0 + 0.075 * u };
        for (j, side) in sides(&p).iter().enumerate() {
            let fin = gap * if j % 2 == 0 { 0.62 } else { 0.5 };
            // (the buttresses stand before the slanting sides of the foot)
            if i == 0 && j % 2 == 1 { k.quad(side, "Stone", [0.0, side.l], [z0, z1], 0.0) } else { fins(&mut k, side, [z0, z1], [foot, head], gap, fin, mat) }
        }
        // a stone band and a thin edge of metal on it
        let t = 0.022 * w;
        y = k.ledge(&sides(&p), "Trim", z1, 0.0, &[[t.max(0.16), 0.10], [t.max(0.16), 0.20]]);
        k.m.poly("Pave", &p.iter().map(|q| at(*q, y)).collect::<Vec<_>>());
        // blocks on its corners stand up over the band (those of the foot are its buttresses)
        let b = (0.042 * w).max(0.22);
        if i > 0 && (k.m.mid() || i < 2) { for (j, v) in p.iter().enumerate() {
            let o = [(r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0];
            let v = [v[0] - (v[0] - o[0]).signum() * b * 0.8, v[1] - (v[1] - o[1]).signum() * b * 0.8];
            if k.m.l == 2 && j % 2 == 1 { continue }
            k.m.bx("Stone", v[0] - b, v[1] - b, z1 - 0.02, v[0] + b, v[1] + b, y + 0.065 * u, "b");
        } }
    }
    // on each of its four corners three blocks, one behind the other, that step up to the first stage
    let c = 0.23 * w;
    let steps = [(-0.02, 0.74, z + crest * 0.55 + (za - z) * 0.45), (0.20, 0.92, za + 0.05 * u), (0.42, 1.06, za + 0.21 * u)];
    for (x, v) in [(0, 1), (2, 1), (2, 3), (0, 3)] {
        let of = |a: f64, b: f64, i: usize| if i < 2 { [r[i] + a * c, r[i] + b * c] } else { [r[i] - b * c, r[i] - a * c] };
        for (j, (a, b, top)) in steps.into_iter().enumerate() {
            let (px, py) = (of(a, b, x), of(a, b, v));
            k.m.bx("Stone", px[0], py[0], if j == 0 { z } else { steps[j - 1].2 - 0.05 }, px[1], py[1], top, "b");
            if k.m.mid() { let e = 0.09; k.m.bx("Trim", px[0] - e, py[0] - e, top, px[1] + e, py[1] + e, top + 0.20, "") }
        }
    }
    // the cap: three steps of metal, the last one a low eight sided roof
    let q = grow(r, -TOP * w);
    let s = (q[2] - q[0]).min(q[3] - q[1]);
    for (i, (ins, h)) in [(0.045, 0.060), (0.095, 0.060), (0.145, 0.055)].into_iter().enumerate() {
        let p = eight(grow(q, -ins * w), s * 0.23);
        let e = eight(grow(q, -ins * w + k.m.pick(0.08, 0.0, 0.0)), s * 0.23);
        k.m.prism("Metal", &p, y - 0.02, y + h * u, None, None);
        k.m.poly("Crest", &e.iter().map(|q| at(*q, y + h * u)).collect::<Vec<_>>());
        if k.m.near() { k.m.prism("Crest", &e, y + h * u - 0.16, y + h * u, None, Some("Crest")) }
        y += h * u;
        if i == 2 { k.m.loft("Crest", &eight(grow(q, -0.160 * w), s * 0.2), &eight(grow(q, -s * 0.46), s * 0.02), y, y + 0.10 * u) }
    }
}
/// Shape 2: the brick house of the tanks and the lifts, in two plain boxes with buttresses on their corners, flat on top (after
/// 120 Wall Street).
fn tanks(m: &mut Mesh, lot: Lot, p: Spot, z: f64, cr: f64, crest: f64) {
    let mut k = Kit::new(m, lot, FL, FL);
    let r = p.r;
    let w = (r[2] - r[0]).min(r[3] - r[1]);
    let za = z + 5.9 * cr + 0.24 * w;
    let mut y = z;
    for (i, (ins, z1)) in [(0.0, za), (0.16, za + 0.30 * w)].into_iter().enumerate() {
        let q = grow(r, -ins * w);
        let s = (q[2] - q[0]).min(q[3] - q[1]);
        let (p, b) = (block(q, 0.0), s * if i == 0 { 0.17 } else { 0.19 });
        let open = [if i == 0 { z + crest + 0.10 * (za - z - crest) } else { y + 0.05 * w }, z1 - 0.075 * w];
        for side in sides(&p) {
            // the wall between two buttresses
            let mid = side.part(b, side.l - b);
            fins(&mut k, &mid, [y, z1], open, (0.15 * s * (1.0 - b / s * 2.0)).clamp(0.4, 1.4), (0.11 * s * (1.0 - b / s * 2.0)).clamp(0.35, 1.2), "Spandrel");
        }
        let h = 0.9f64.min(0.09 * w).max(0.6);
        // the buttresses, a step lower at their outer edge
        for (x, v) in [(0, 1), (2, 1), (2, 3), (0, 3)] {
            let o = 0.28;
            let (a, c) = (if x == 0 { [q[0] - o, q[0] + b] } else { [q[2] - b, q[2] + o] }, if v == 1 { [q[1] - o, q[1] + b] } else { [q[3] - b, q[3] + o] });
            k.m.bx("Stone", a[0], c[0], y, a[1], c[1], z1 + h * 0.55, "b");
            if k.m.mid() {
                let e = 0.07;
                k.m.bx("Trim", a[0] - e, c[0] - e, z1 + h * 0.55, a[1] + e, c[1] + e, z1 + h * 0.55 + 0.20, "");
                let g = b * 0.24;
                k.m.bx("Stone", a[0] + g, c[0] + g, z1 + h * 0.55 + 0.2, a[1] - g, c[1] - g, z1 + h * 0.55 + 0.2 + 0.05 * w, "b");
            }
        }
        // the parapet between them
        let t = 0.32;
        for side in sides(&p) {
            if k.m.l == 2 { k.bx(&side, "Trim", [b, side.l - b], [-t, 0.0], [z1, z1 + h + 0.2], "b"); continue }
            k.bx(&side, "Stone", [b, side.l - b], [-t, 0.0], [z1, z1 + h], "bt");
            k.bx(&side, "Trim", [b, side.l - b], [-t - 0.05, 0.10], [z1 + h, z1 + h + k.m.pick(0.18, 0.22, 0.0)], "");
        }
        k.m.poly("Pave", &p.iter().map(|q| at(*q, z1 + 0.05)).collect::<Vec<_>>());
        y = z1 + 0.05;
    }
}
