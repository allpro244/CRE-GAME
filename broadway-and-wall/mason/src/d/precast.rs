//! DEEP PRECAST, after the Weaver Building in Washington (1968).
//! Folded window boxes on one bay grid, lifted on sculpted legs, crowned by a leaning attic of the same boxes, with a board
//! marked stair shaft at one corner. Always one block: a tower over an open floor on its base, a sheer one with a deep
//! crown and the shaft in its front, or one whose front steps back.
//!
//! HOW IT IS PUT TOGETHER. The plan is a set of grid cells for every floor (`occ`). `runs` walks round a set and gives
//! its straight walls; everything on a wall is drawn in the wall's own measures: u along it, w out of it, z up. So a
//! step, a notch and a leg always fall on the bay lines.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// How far the folded piers stand out, the square pier in an inside corner, parapet height, the slot between block and shaft.
const RIDGE: f64 = 0.30;
const PIER: f64 = 1.10;
const PAR: f64 = 1.15;
const SL: f64 = 0.60;
/// How much higher than a floor the open storey is: its shadow has to read from the player's camera.
const OPEN: f64 = 1.5;

type C = (i32, i32);
/// Chance for one piece, by where it stands: a piece that a level of detail leaves out never moves another.
struct Dice(u64);
impl Dice {
    fn at(x: f64, y: f64, z: f64) -> Dice { let q = |v: f64| (v * 100.0).round() as i64 as u64; Dice(q(x).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ q(y).wrapping_mul(0xc2b2_ae3d_27d4_eb4f) ^ q(z).wrapping_mul(0x1656_67b1_9e37_79f9)) }
    fn f(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn u(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.f() }
    fn of<T: Copy>(&mut self, s: &[T]) -> T { s[((self.f() * s.len() as f64) as usize).min(s.len() - 1)] }
}
fn rnd(v: f64) -> i32 { round_even(v) as i32 }
// ---------------------------------------------------------------------- sets of grid cells: one word of rows a column
#[derive(Clone, Copy, PartialEq)]
struct Set([u64; 64]);
const NONE: Set = Set([0; 64]);
impl Set {
    fn cells(i0: i32, j0: i32, i1: i32, j1: i32) -> Set {
        let mut s = NONE;
        for i in i0.max(0)..i1.min(64) { for j in j0.max(0)..j1.min(64) { s.0[i as usize] |= 1 << j } }
        s
    }
    fn has(&self, c: C) -> bool { (0..64).contains(&c.0) && (0..64).contains(&c.1) && self.0[c.0 as usize] >> c.1 & 1 == 1 }
    fn with(&self, o: &Set) -> Set { Set(std::array::from_fn(|i| self.0[i] | o.0[i])) }
    fn less(&self, o: &Set) -> Set { Set(std::array::from_fn(|i| self.0[i] & !o.0[i])) }
    fn both(&self, o: &Set) -> Set { Set(std::array::from_fn(|i| self.0[i] & o.0[i])) }
    fn empty(&self) -> bool { self.0.iter().all(|c| *c == 0) }
    fn len(&self) -> usize { self.0.iter().map(|c| c.count_ones() as usize).sum() }
    fn list(&self) -> Vec<C> { (0..64).flat_map(|i| (0..64).filter(move |j| self.0[i as usize] >> j & 1 == 1).map(move |j| (i, j))).collect() }
    fn bbox(&self) -> [i32; 4] {
        self.list().iter().fold([64, 64, 0, 0], |b, c| [b[0].min(c.0), b[1].min(c.1), b[2].max(c.0 + 1), b[3].max(c.1 + 1)])
    }
}
// ---------------------------------------------------------------------- walls
const DI: [(C, C); 4] = [((1, 0), (0, -1)), ((0, 1), (1, 0)), ((-1, 0), (0, 1)), ((0, -1), (-1, 0))];
const ST: [C; 4] = [(0, 0), (1, 0), (1, 1), (0, 1)];
/// One straight wall: its first cell, which way it looks (k: 0 south, 1 east, 2 north, 3 west), its bays, and what its
/// ends are: 1 an outside corner, -1 an inside one, 0 it goes on. `tw`: that inside corner is the shaft's.
#[derive(Clone, Copy)]
struct Run { c: C, k: usize, n: i32, ts: i32, te: i32, d: V2, o: V2, a: V2, b: f64, l: f64, tw: [bool; 2] }
impl Run {
    fn p(&self, u: f64, w: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * w, self.a[1] + self.d[1] * u + self.o[1] * w, z] }
    fn p2(&self, u: f64, w: f64) -> V2 { let p = self.p(u, w, 0.0); [p[0], p[1]] }
    fn cell(&self, q: i32) -> C { (self.c.0 + DI[self.k].0 .0 * q, self.c.1 + DI[self.k].0 .1 * q) }
    /// a free wall between two plan points, outside on the right hand
    fn wall(a: V2, b: V2) -> Run {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        Run { c: (0, 0), k: 0, n: 1, ts: 1, te: 1, d, o: [d[1], -d[0]], a, b: l, l, tw: [false; 2] }
    }
}
/// The leg lines of a wall: every two or three bays.
fn spans(r: &Run) -> Vec<i32> { let k = rnd(r.n as f64 / 2.5).max(1); (0..=k).map(|q| rnd((q * r.n) as f64 / k as f64)).collect() }
/// Window groups in floors, growing as they climb: never a squat single row where two floors can share a box.
fn part(n: i32) -> Vec<i32> {
    match n {
        i32::MIN..=0 => vec![],
        1..=3 => vec![n], 4 => vec![2, 2], 5 => vec![2, 3], 6 => vec![3, 3], 7 => vec![2, 2, 3],
        _ => { let mut p = part(n - 3); p.push(3); p }
    }
}
/// The raised block has the giant order: boxes up to four floors high.
fn giant(n: i32) -> Vec<i32> {
    match n { i32::MIN..=0 => vec![], 1..=4 => vec![n], 5 => vec![2, 3], 6 => vec![3, 3], 7 => vec![3, 4], _ => { let mut p = giant(n - 4); p.push(4); p } }
}
#[derive(Clone, Copy)]
enum Ends { Mitre, Trim(f64, f64), Lap, Far([bool; 2]) }
/// One window box: how deep, how its cheeks and sill lean.
#[derive(Clone, Copy)]
struct Cell { ridge: f64, lean: f64, rim: f64, bot: f64, top: f64, dep: f64, wide: f64, slim: f64, sill: f64, head: f64, attic: bool, mull: bool }
const CELL: Cell = Cell { ridge: RIDGE, lean: 0.0, rim: 0.36, bot: 0.30, top: 0.28, dep: 0.85, wide: 0.55, slim: 0.14, sill: 0.5, head: 0.10, attic: false, mull: true };
/// A row of window boxes: its cells, floors from and to, its number from the bottom, the crown or not, the base or not.
#[derive(Clone, Copy)]
struct Row { c: Set, f0: i32, f1: i32, idx: i32, attic: bool, base: bool }
impl Row {
    /// The window box of this row in a full bay, or in a squeezed one; t how high up the row is (0 to 1).
    fn cell(&self, big: bool, t: f64) -> Cell {
        let of = |a: f64, b: f64| if big { a } else { b };
        if self.attic { Cell { ridge: 0.5, lean: 0.45, rim: of(0.44, 0.3), bot: 0.42, top: 1.45, dep: 0.50, wide: of(0.34, 0.18), sill: 0.32, head: 0.10, attic: true, ..CELL } }
        else { if self.f1 - self.f0 == 1 { Cell { dep: 0.55, wide: of(0.45, 0.30), sill: 0.32, ..CELL } } // one floor: shallow, or its glass hides behind its sill
        else { Cell { dep: of(0.75 + 0.15 * t, 0.65), wide: of(0.55, 0.34), ..CELL } } }
    }
}
/// The box between two legs in the floors over the street.
const WIDE: Cell = Cell { rim: 0.52, bot: 0.50, top: 0.35, dep: 0.9, wide: 0.42, slim: 0.42, sill: 0.55, mull: false, ..CELL };
/// The same in a single floor: shallower, so that its glass is seen from above.
const WIDE1: Cell = Cell { bot: 0.42, dep: 0.60, sill: 0.32, ..WIDE };
/// The entrance: which wall, where along it, the leg it takes out, the legs left and right of it, half its canopy.
#[derive(Clone, Copy)]
struct Ent { r: usize, c: f64, skip: Option<(C, usize, i32)>, l0: f64, l1: f64, hood: f64 }

struct B<'a> {
    m: &'a mut Mesh, w: f64, d: f64, n: i32, sh: u8, gr: u8,
    nx: i32, ny: i32, px: f64, py: f64, x: f64, y: f64,
    /// floors in the ground storey and in the attic; depth of the sloped belly under a lifted mass; extra height of a low ground storey
    g: i32, att: i32, bel: f64, ex: f64,
    tow: Set, occ: Vec<Set>, rows: Vec<Row>, gaps: Vec<(Set, i32)>, piers: Vec<V3>, area: f64, doors: Vec<V2>, boards: Vec<Board>,
    /// another step of a player's own building stands on this one, which has no shaft then
    under: bool,
    /// a building so big that its small parts are drawn with fewer faces, and one so big that its window boxes are too
    vast: bool, huge: bool,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    m.soft = vec!["Green".into(), "Green2".into()];
    let ins = 1.15;
    let (x, y, n) = (lot.w / 2.0 - ins, lot.d / 2.0 - ins, lot.floors.max(1) as i32);
    let (nx, ny) = (rnd(2.0 * x / 3.1).clamp(3, 60), rnd(2.0 * y / 3.1).clamp(3, 60));
    let g = if n >= 8 { 2 } else { 1 };
    let mut b = B {
        m, w: lot.w, d: lot.d, n, sh: lot.shape.clamp(1, 3), gr: lot.ground.clamp(1, 3),
        nx, ny, px: 2.0 * x / nx as f64, py: 2.0 * y / ny as f64, x, y,
        g, att: if n < 15 { 1 } else { 2 }, bel: if g == 2 { 0.80 } else { 0.5 }, ex: if g == 1 { 1.95 } else { 0.0 },
        under: lot.under, tow: NONE, occ: vec![NONE; n as usize + 8], rows: vec![], gaps: vec![], piers: vec![], area: 0.0, doors: vec![], boards: vec![],
        vast: 2 * (nx + ny) * n > 900 || lot.w * lot.d > 2600.0, huge: 2 * (nx + ny) * n > 4500,
    };
    b.all()
}

impl B<'_> {
    fn gx(&self, i: i32) -> f64 { -self.x + i as f64 * self.px }
    fn gy(&self, j: i32) -> f64 { -self.y + j as f64 * self.py }
    /// height of a floor
    fn fz(&self, f: i32) -> f64 { f as f64 * FL + if f > 0 { self.ex } else { 0.0 } + if self.gaps.iter().any(|g| f > g.1) { OPEN } else { 0.0 } }
    fn zg(&self) -> f64 { self.fz(self.g) }
    /// underside of the lifted mass over the street
    fn zs(&self) -> f64 { self.zg() - self.bel }
    fn occ(&self, f: i32) -> Set { if f < 0 { NONE } else { self.occ.get(f as usize).copied().unwrap_or(NONE) } }
    fn standing(&self, f: i32) -> Set { self.occ(f).with(&self.tow) }
    /// All straight walls round the cells `own`; `s` is everything standing at this height.
    fn runs(&self, s: &Set, own: &Set) -> Vec<Run> {
        let mut out = vec![];
        let add = |a: C, b: C, q: i32| (a.0 + b.0 * q, a.1 + b.1 * q);
        let edge = |c: C, k: usize| own.has(c) && !s.has(add(c, DI[k].1, 1));
        let typ = |c: C, k: usize, sg: i32| { let e = add(c, DI[k].0, sg); if !s.has(e) { 1 } else if s.has(add(e, DI[k].1, 1)) { -1 } else { 0 } };
        for c in own.list() {
            for k in 0..4 {
                let (d, o) = DI[k];
                if !edge(c, k) || edge(add(c, d, -1), k) { continue }
                let mut n = 1;
                while edge(add(c, d, n), k) { n += 1 }
                let e = add(c, d, n - 1);
                let (ts, te) = (typ(c, k, -1), typ(e, k, 1));
                let b = if k % 2 == 0 { self.px } else { self.py };
                let v = (c.0 + ST[k].0, c.1 + ST[k].1);
                out.push(Run {
                    c, k, n, ts, te, d: [d.0 as f64, d.1 as f64], o: [o.0 as f64, o.1 as f64], a: [self.gx(v.0), self.gy(v.1)], b, l: b * n as f64,
                    tw: [ts < 0 && self.tow.has(add(add(c, d, -1), o, 1)), te < 0 && self.tow.has(add(add(e, d, 1), o, 1))],
                });
            }
        }
        out
    }
    // ------------------------------------------------------------------ pieces of a wall
    /// Two points of a section, drawn from u0 to u1.
    fn on(&mut self, r: &Run, m: &str, u: [f64; 4], w0: f64, z0: f64, w1: f64, z1: f64) { self.m.quad(m, r.p(u[0], w0, z0), r.p(u[1], w0, z0), r.p(u[2], w1, z1), r.p(u[3], w1, z1)) }
    /// A moulding along a whole wall. prof: (out, up, paint of the piece that ends here), up the outside, over, down inside.
    fn strip(&mut self, r: &Run, prof: &[(f64, f64, &str)], cap: [bool; 2], ends: Ends) {
        let (ts, te) = (r.ts as f64, r.te as f64);
        let s = |w: f64| match ends {
            Ends::Mitre => -ts * w,
            Ends::Far(tw) => if tw[0] { SL } else { -ts * w },
            Ends::Trim(t, _) => if r.ts >= 0 { -ts * w } else { t },
            Ends::Lap => if r.tw[0] { w.min(0.0) - 0.35 } else if r.ts > 0 { -w } else if r.ts < 0 { w.min(0.0) } else { 0.0 },
        };
        let e = |w: f64| match ends {
            Ends::Mitre => r.l + te * w,
            Ends::Far(tw) => if tw[1] { r.l - SL } else { r.l + te * w },
            Ends::Trim(_, t) => if r.te >= 0 { r.l + te * w } else { r.l - t },
            Ends::Lap => if r.tw[1] { r.l - w.min(0.0) + 0.35 } else if r.te > 0 { r.l + w } else if r.te < 0 { r.l - w.min(0.0) } else { r.l },
        };
        for q in prof.windows(2) {
            let ((w0, z0, _), (w1, z1, m)) = (q[0], q[1]);
            if !m.is_empty() { self.on(r, m, [s(w0), e(w0), e(w1), s(w1)], w0, z0, w1, z1) }
        }
        if cap[0] { let p: Vec<V3> = prof.iter().map(|q| r.p(s(q.0), q.0, q.1)).collect(); self.m.poly(prof[1].2, &p) }
        if cap[1] { let p: Vec<V3> = prof.iter().rev().map(|q| r.p(e(q.0), q.0, q.1)).collect(); self.m.poly(prof[1].2, &p) }
    }
    /// A box on a wall. `f`: n no ends, u also its underside, k also its back.
    #[allow(clippy::too_many_arguments)]
    fn slab(&mut self, r: &Run, m: &str, u0: f64, u1: f64, w0: f64, w1: f64, z0: f64, z1: f64, f: &str) {
        let mut s = [(u1 - u0).abs(), (w1 - w0).abs(), (z1 - z0).abs()];
        s.sort_by(|a, b| a.partial_cmp(b).unwrap());
        if s[1] < THIN[self.m.l as usize] { return }
        let was = self.m.fine;
        self.m.fine = was || (self.m.l == 0 && s[1] < FINE);
        let q = &mut self.m;
        q.quad(m, r.p(u0, w1, z0), r.p(u1, w1, z0), r.p(u1, w1, z1), r.p(u0, w1, z1));
        q.quad(m, r.p(u0, w1, z1), r.p(u1, w1, z1), r.p(u1, w0, z1), r.p(u0, w0, z1));
        if !f.contains('n') {
            q.quad(m, r.p(u1, w1, z0), r.p(u1, w0, z0), r.p(u1, w0, z1), r.p(u1, w1, z1));
            q.quad(m, r.p(u0, w0, z0), r.p(u0, w1, z0), r.p(u0, w1, z1), r.p(u0, w0, z1));
        }
        if f.contains('u') { q.quad(m, r.p(u0, w0, z0), r.p(u1, w0, z0), r.p(u1, w1, z0), r.p(u0, w1, z0)) }
        if f.contains('k') { q.quad(m, r.p(u1, w0, z0), r.p(u0, w0, z0), r.p(u0, w0, z1), r.p(u1, w0, z1)) }
        q.fine = was;
    }
    #[allow(clippy::too_many_arguments)]
    fn pane(&mut self, r: &Run, m: &str, u0: f64, u1: f64, w: f64, z0: f64, z1: f64) {
        self.m.quad_uv(m, r.p(u0, w, z0), r.p(u1, w, z0), r.p(u1, w, z1), r.p(u0, w, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [r.l, self.n as f64 * FL]);
    }
    /// The glass of a window box, [u from, u to, z from, z to], and how wide its two cheeks are.
    #[allow(clippy::too_many_arguments)]
    fn opening(u0: f64, u1: f64, tl: f64, tr: f64, z0: f64, z1: f64, flip: bool, s: &Cell) -> ([f64; 4], [f64; 2]) {
        let (mut al, mut ar) = if flip { (s.wide, s.slim) } else { (s.slim, s.wide) };
        if s.attic { al = s.wide; ar = s.wide }
        // at a corner both boxes splay away from it, so they never meet inside
        if tl > 0.0 { al = al.max(s.wide) }
        if tr > 0.0 { ar = ar.max(s.wide) }
        let (a, b) = (u0 + s.rim, u1 - s.rim);
        if b - a - al - ar < 0.62 { let q = ((b - a - 0.62) / (al + ar)).max(0.1); al *= q; ar *= q }
        ([a + al, b - ar, z0 + s.bot + s.sill, z1 - s.top - s.head], [al, ar])
    }
    /// One window box between u0 and u1: a folded frame, splayed cheeks, a sloped sill, small dark glass. tl, tr: 1 where
    /// the box turns an outside corner; k floors high; `flip` puts the wide cheek on the other side.
    #[allow(clippy::too_many_arguments)]
    fn boxcell(&mut self, r: &Run, u0: f64, u1: f64, tl: f64, tr: f64, z0: f64, z1: f64, k: i32, flip: bool, s: Cell) {
        let wz = |w: f64, z: f64| w + s.lean * (z - z0) / (z1 - z0);
        let (a, b, c, d) = (u0 + s.rim, u1 - s.rim, z0 + s.bot, z1 - s.top);
        let ([e, f, g, h], [al, ar]) = Self::opening(u0, u1, tl, tr, z0, z1, flip, &s);
        // (in a very narrow bay the boxes on both sides of a corner are shallower, or they would cross)
        let mut s = s;
        if tl > 0.0 { s.dep = s.dep.min(e - u0) }
        if tr > 0.0 { s.dep = s.dep.min(u1 - f) }
        let o = |t: f64, u: f64, z: f64| r.p(u - t * wz(s.ridge, z), wz(s.ridge, z), z);
        let t = [o(tl, u0, z0), o(-tr, u1, z0), o(-tr, u1, z1), o(tl, u0, z1)];
        let i = [r.p(a, wz(0.0, c), c), r.p(b, wz(0.0, c), c), r.p(b, wz(0.0, d), d), r.p(a, wz(0.0, d), d)];
        let v = [r.p(e, -s.dep, g), r.p(f, -s.dep, g), r.p(f, -s.dep, h), r.p(e, -s.dep, h)];
        if (self.m.l > 0 || self.huge) && !s.attic { // fold and cheek in one (in the crown that would cut through its parapet)
            let side = |corner: f64, broad: bool| if corner > 0.0 { "Cast" } else if broad { "Splay~" } else { "Slim~" };
            let paint = ["Cast", side(tr, !flip), "Cast", side(tl, flip)];
            for q in 0..4 { let j = (q + 1) % 4; self.m.quad(paint[q], t[q], t[j], v[j], v[q]) }
        } else {
            for q in 0..4 { let j = (q + 1) % 4; self.m.quad("Cast", t[q], t[j], i[j], i[q]); self.m.quad(if q % 2 == 1 { "Splay" } else { "Cast" }, i[q], i[j], v[j], v[q]) }
        }
        self.pane(r, "Glass", e, f, -s.dep, g, h);
        if s.attic { return }
        let m = (e + f) / 2.0;
        if self.huge && z0 > 40.0 {} // its glazing bars and the flanks of its piers are left out high up
        else if s.mull && f - e > 0.7 && self.vast { if self.m.l == 0 { self.on(r, "Frame", [m - 0.05, m + 0.05, m + 0.05, m - 0.05], -s.dep + 0.07, g, -s.dep + 0.07, h) } }
        else if s.mull && f - e > 0.7 { self.slab(r, "Frame", m - 0.05, m + 0.05, -s.dep, -s.dep + 0.12, g - 0.09, h, "u") }
        for q in 1..k {
            // a sloped sill panel at each floor inside a tall box, as wide as the splay leaves it
            let zf = z0 + (z1 - z0) * q as f64 / k as f64;
            let out = if self.sh == 1 { 0.24 } else { 0.36 }; // the raised block's fins run past its panels
            let w1 = -s.dep + out;
            let (ea, fa) = (e - al * (out / s.dep), f + ar * (out / s.dep));
            if self.m.l > 0 || self.vast { self.on(r, "Cast", [ea, fa, f, e], w1, zf - 0.30, -s.dep + 0.02, zf + 0.45); continue }
            self.on(r, "Cast", [ea, fa, fa, ea], w1, zf - 0.38, w1, zf + 0.2);
            self.on(r, "Cast", [ea, fa, f, e], w1, zf + 0.2, -s.dep + 0.02, zf + 0.45);
            self.on(r, "Cast", [e, f, fa, ea], -s.dep, zf - 0.38, w1, zf - 0.38);
        }
    }
    /// A square pier that fills an inside corner (two walls ask for it, one gets it).
    fn pierbox(&mut self, r: &Run, end: bool, z0: f64, z1: f64, back: bool) {
        let v = r.p(if end { r.l } else { 0.0 }, 0.0, z0);
        if self.piers.iter().any(|p| (0..3).all(|k| (p[k] - v[k]).abs() < 0.005)) { return }
        self.piers.push(v);
        let (u0, u1) = if end { (r.l - PIER, r.l) } else { (0.0, PIER) };
        self.slab(r, "Cast", u0, u1, -0.05, PIER, z0, z1, if back { "uk" } else { "u" });
    }
    /// Block and shaft part here: a tall dark slot, with the last window box closed by its own cheek.
    #[allow(clippy::too_many_arguments)]
    fn slot(&mut self, r: &Run, end: bool, z0: f64, z1: f64, zt: f64, attic: bool, rid: f64, foot: bool) {
        let (ua, ub) = if end { (r.l - SL, r.l) } else { (0.0, SL) };
        let (uc, us) = if end { (ua, ub) } else { (ub, ua) };
        let (zg, dd) = (if attic { zt - 0.4 } else { z1 }, -0.6);
        self.pane(r, "Glass", ua, ub, dd, z0, zg);
        self.endcheek(r, uc, end, z0, z1, zt, attic, rid, dd);
        let mut q = [r.p(us, dd, z0), r.p(us, 0.0, z0), r.p(us, 0.0, zg), r.p(us, dd, zg)];
        if !end { q.reverse() }
        self.m.poly("Board", &q);
        if self.m.l > 0 { if attic { self.slab(r, "Cast", ua, ub, dd, 0.30, zt - 0.4, zt + 0.02, "n") } return }
        if foot { self.slab(r, "Cast", ua, ub, dd, 0.28, z0 - 0.02, z0 + 0.2, "n") }
        for f in 1..self.n {
            let z = self.fz(f);
            if z0 + 0.5 < z && z < zg - 0.5 { self.slab(r, "Frame", ua, ub, dd, dd + 0.14, z - 0.13, z + 0.13, "nu") }
        }
        if attic { self.slab(r, "Cast", ua, ub, dd, 0.30, zt - 0.4, zt + 0.02, "nu"); self.rail(r, ua, ub, zt) }
    }
    fn rail(&mut self, r: &Run, ua: f64, ub: f64, zt: f64) { self.slab(r, "Frame", ua, ub, 0.40, 0.46, zt - 0.05, zt + 1.12, "uk") }
    #[allow(clippy::too_many_arguments)]
    fn endcheek(&mut self, r: &Run, uc: f64, end: bool, z0: f64, z1: f64, zt: f64, attic: bool, rid: f64, dd: f64) {
        let mut p = if !attic { vec![(dd, z0), (rid, z0), (rid, z1), (dd, z1)] }
            else { vec![(dd, z0), (0.5, z0), (0.95, z1), (1.06, z1), (1.06, z1 + 0.22), (0.30, z1 + 0.22), (0.30, zt), (dd, zt)] };
        if end { p.reverse() }
        let p: Vec<V3> = p.iter().map(|q| r.p(uc, q.0, q.1)).collect();
        self.m.poly("Cast", &p);
    }
    /// One box as wide as the span between two legs, with slim blades on the bay lines inside it.
    #[allow(clippy::too_many_arguments)]
    fn widecell(&mut self, r: &Run, q0: i32, q1: i32, tl: f64, tr: f64, z0: f64, z1: f64, k: i32, u0: f64, u1: f64) {
        let c = if k == 1 { WIDE1 } else { WIDE };
        let e = c.dep;
        self.boxcell(r, u0, u1, tl, tr, z0, z1, k, false, c);
        let (a0, a1) = (z0 + 0.56, z1 - 0.35);
        for q in q0..q1 {
            if q < q1 - 1 {
                let u = (q + 1) as f64 * r.b;
                let (a, b, c, d) = (u - 0.21, u + 0.21, u - 0.12, u + 0.12);
                if self.m.l > 0 { self.on(r, "Cast", [c, d, d, c], -0.12, a0, -0.12, a1); self.m.quad("Splay", r.p(d, -0.12, a0), r.p(b, -e, a0), r.p(b, -e, a1), r.p(d, -0.12, a1)); self.m.quad("Splay", r.p(a, -e, a0), r.p(c, -0.12, a0), r.p(c, -0.12, a1), r.p(a, -e, a1)); continue }
                self.on(r, "Cast", [c, d, d, c], -0.12, a0, -0.12, a1);
                self.m.quad("Splay", r.p(a, -e, a0), r.p(c, -0.12, a0), r.p(c, -0.12, a1), r.p(a, -e, a1));
                self.m.quad("Splay", r.p(d, -0.12, a0), r.p(b, -e, a0), r.p(b, -e, a1), r.p(d, -0.12, a1));
            }
            let m = (q as f64 + 0.5) * r.b;
            self.slab(r, "Frame", m - 0.05, m + 0.05, -e, 0.14 - e, z0 + c.bot + c.sill, z1 - 0.47, "");
        }
    }
    /// A row of window boxes round the cells of `w`; `s` is everything standing at this height, t how high up it is (0 to 1).
    fn wallrow(&mut self, s: &Set, w: &Row, t: f64) {
        let zt = self.fz(w.f1);
        let (z0, z1, k) = (self.fz(w.f0), zt + if w.attic { PAR } else { 0.0 }, w.f1 - w.f0);
        let under = self.occ(w.f0 - 1);
        if self.m.l == 2 { self.farrow(s, w, t); return }
        for r in self.runs(s, &w.c) {
            let foot = w.f0 == self.g || !under.has(r.cell(0));
            let e0 = if r.tw[0] { SL } else if r.ts < 0 { PIER } else { 0.0 };
            let e1 = if r.tw[1] { SL } else if r.te < 0 { PIER } else { 0.0 };
            for (end, e) in [(false, e0), (true, e1)] {
                if r.tw[end as usize] { self.slot(&r, end, z0, z1, zt, w.attic, RIDGE, foot) }
                else if e > 0.0 {
                    self.pierbox(&r, end, z0, if w.attic { z1 } else { zt }, w.attic);
                    if w.attic { // the coping is carried over it
                        let (a, b) = if end { (r.l - PIER, r.l) } else { (0.0, PIER) };
                        self.slab(&r, "Cast", a, b, -0.10, 1.06, z1, z1 + 0.22, "uk");
                    }
                }
            }
            for (end, t, q) in [(false, r.ts, -1), (true, r.te, r.n)] {
                if t == 0 && self.tow.has(r.cell(q)) { self.endcheek(&r, if end { r.l } else { 0.0 }, end, z0, z1, zt, w.attic, RIDGE, -1.05); let (a, b) = if end { (r.l, r.l + 0.26) } else { (-0.26, 0.0) }; self.on(&r, "Groove", [a, b, b, a], -0.28, z0, -0.28, z1) }
            }
            let tl = |q: i32| if q == 0 && e0 == 0.0 { r.ts as f64 } else { 0.0 };
            let tr = |q: i32| if q == r.n && e1 == 0.0 { r.te as f64 } else { 0.0 };
            let (at, post) = (spans(&r), self.post(&r, w, z0, z1, foot));
            if (w.f0 == self.g || w.base) && !w.attic && r.n > 1 {
                for q in at.windows(2) {
                    let (a, b) = (q[0], q[1]);
                    self.widecell(&r, a, b, tl(a), tr(b), z0, z1, k, a as f64 * r.b + if a == 0 { e0 } else { 0.0 }, b as f64 * r.b - if b == r.n { e1 } else { 0.0 });
                }
                continue;
            }
            for q in 0..r.n {
                let (u0, u1) = (q as f64 * r.b + if q == 0 { e0 } else { 0.0 }, (q + 1) as f64 * r.b - if q == r.n - 1 { e1 } else { 0.0 });
                let big = u1 - u0 > 2.3;
                let s = w.cell(big, t);
                self.boxcell(&r, u0, u1, tl(q), tr(q + 1), z0, z1, if w.attic { 1 } else { k }, !w.attic && (w.idx + r.k as i32 % 2) % 2 == 1, s);
            }
            // a stronger pier on every leg line: it starts over the leg and dies under the coping
            for q in at[1..at.len() - 1].iter().filter(|q| !post.contains(q)) {
                let (u, h) = (*q as f64 * r.b, 0.24);
                if self.m.l > 0 || self.huge && z0 > 40.0 { // folded to an edge
                    let (w, o) = if w.attic { ([0.15, 0.6], [0.7, 1.0]) } else { ([0.0; 2], [0.5, 0.6]) };
                    let [a, b, c] = [(u - h, w), (u, o), (u + h, w)].map(|(u, w)| [r.p(u, w[0], z0), r.p(u, w[1], z1)]);
                    self.m.quad("Cast", a[0], b[0], b[1], a[1]);
                    self.m.quad("Cast", b[0], c[0], c[1], b[1]);
                    continue;
                }
                let a = if !w.attic { [(0.29, z0), (0.60, z0 + 0.7), (0.60, z1), (0.0, z1)] } else { [(0.60, z0 - 0.02), (0.80, z0 + 0.5), (1.0, z1 - 0.05), (1.0, z1 + 0.01)] };
                let a = &a[..if w.attic { 4 } else { 3 }];
                for p in a.windows(2) { self.on(&r, "Cast", [u - h, u + h, u + h, u - h], p[0].0, p[0].1, p[1].0, p[1].1) }
                let mut b = vec![(0.0, z0)];
                b.extend(a);
                if w.attic { b.extend([(0.45, z1 + 0.01), (0.45, zt - 0.1), (0.0, zt - 0.1)]) } else { b.push((0.0, z1)) }
                let side: Vec<V3> = b.iter().rev().map(|p| r.p(u + h, p.0, p.1)).collect();
                self.m.poly("Cast", &side);
                let side: Vec<V3> = b.iter().map(|p| r.p(u - h, p.0, p.1)).collect();
                self.m.poly("Cast", &side);
                if foot { self.on(&r, "Cast", [u - h, u + h, u + h, u - h], 0.0, z0, 0.29, z0) }
            }
            if w.attic {
                self.strip(&r, &[(0.05, z0, ""), (0.5, z0, "Cast")], [false; 2], Ends::Trim(e0, e1));
                self.strip(&r, &[(0.90, z1, ""), (1.06, z1, "Cast"), (1.06, z1 + 0.22, "Cast"), (0.30, z1 + 0.22, "Cast"), (0.30, zt, "Cast")], [false; 2], Ends::Trim(e0, e1));
            }
        }
    }
    /// The leg lines where a very long front has a board marked pier, like the shaft, in place of the leg: they part it in
    /// three or five. (The sides of a stepped block have no line in common.)
    fn posts(&self, r: &Run) -> Vec<i32> {
        let t: &[f64] = if r.l < 62.0 || self.sh == 3 && r.k % 2 == 1 { &[] } else if r.l < 110.0 { &[0.3] } else { &[0.17, 0.37] };
        let (at, n) = (spans(r), spans(r).len() - 1);
        t.iter().map(|t| rnd(t * n as f64) as usize).flat_map(|q| [at[q], at[n - q]]).collect()
    }
    /// The piece of those piers in one row, from the ground under it up to the coping or over the planted edge above it.
    fn post(&mut self, r: &Run, w: &Row, z0: f64, z1: f64, foot: bool) -> Vec<i32> {
        let l = self.posts(r);
        let z = if w.f0 == self.g { 0.0 } else if foot { self.fz(w.f0 - 1) } else { z0 };
        let (out, up, f) = if w.attic { (1.25, 0.2, "") } else if self.standing(w.f1).has(r.cell(0)) { (0.95, 0.0, "") } else { (0.95, 1.2, "k") };
        let mat = if self.m.l == 2 { "Board~" } else { "Board" };
        for q in &l {
            let (u0, u1) = (*q as f64 * r.b - 0.7, *q as f64 * r.b + 0.7);
            if self.m.l == 0 { for g in [u0 + 0.46, u0 + 0.94] { self.on(r, "Groove", [g - 0.05, g + 0.05, g + 0.05, g - 0.05], out + 0.015, z, out + 0.015, z1) } }
            if !w.attic { self.slab(r, mat, u0, u1, if up > 1.0 { -0.7 } else { -1.0 }, out, z, z1 + up, f); continue }
            let zr = self.fz(w.f1) - 0.1; // over the roof it stays inside the parapet and ends under the coping, unseen from behind
            self.slab(r, mat, u0, u1, -1.0, out, z, zr, "");
            self.slab(r, mat, u0, u1, 0.32, out, zr, z1 + up, "");
        }
        l
    }
    /// The same row from afar: every window box as three upright faces from ridge to ridge (cheek, dark glass, cheek) with one
    /// sloped sill running through behind the ridges, so it shows as a bright triangle at the foot of every box.
    fn farrow(&mut self, s: &Set, w: &Row, t: f64) {
        let zt = self.fz(w.f1);
        let (z0, z1) = (self.fz(w.f0), zt + if w.attic { PAR } else { 0.0 });
        for r in self.runs(s, &w.c) {
            let ends = Ends::Far(r.tw);
            self.post(&r, w, z0, z1, w.f0 == self.g || !self.occ(w.f0 - 1).has(r.cell(0)));
            let wide = !w.attic && r.n > 1 && (w.f0 == self.g || w.base);
            let tall = w.f1 - w.f0 > 1 && !w.attic;
            // the crown opens outward: its ridge at the foot and what it gains to the top
            let (o0, o1) = if w.attic { (0.42, 0.88) } else { (0.17, 0.17) };
            if w.attic { self.strip(&r, &[(0.90, z1, ""), (1.06, z1 + 0.22, "Cast"), (0.30, z1 + 0.22, "Cast"), (0.30, zt, "Cast")], [false; 2], ends) }
            let c = if wide { if w.f1 - w.f0 == 1 { WIDE1 } else { WIDE } } else { w.cell(r.b > 2.3, t) };
            for (end, u, q) in [(false, SL, 0.0), (true, r.l - SL, r.l)] { // the slot beside the shaft, or a cheek against it
                if [r.ts, r.te][end as usize] == 0 && self.tow.has(r.cell(if end { r.n } else { -1 })) { self.endcheek(&r, q, end, z0, z1, zt, w.attic, 0.17, -c.dep); self.on(&r, "Groove", if end { [q, q + 0.26, q + 0.26, q] } else { [q - 0.26, q, q, q - 0.26] }, -0.28, z0, -0.28, z1) }
                if r.tw[end as usize] { self.endcheek(&r, u, end, z0, z1, zt, w.attic, 0.17, -c.dep); let (a, b) = (u.min(q), u.max(q)); self.on(&r, "Groove", [a, b, b, a], -0.6, z0, -0.6, if w.attic { zt } else { z1 });
                    let mut p = [r.p(q, -0.6, z0), r.p(q, 0.0, z0), r.p(q, 0.0, z1), r.p(q, -0.6, z1)];
                    if !end { p.reverse() }
                    self.m.poly("Groove", &p);
                }
            }
            let at = if wide { spans(&r) } else { (0..=r.n).collect() };
            self.strip(&r, &[(o0, z0, ""), (-c.dep, z0 + c.bot + if wide { 0.12 } else { c.sill * 0.85 }, "Cast")], [false; 2], ends);
            if wide { self.strip(&r, &[(0.17, z1 - 0.45, ""), (0.17, z1, "Cast")], [false; 2], ends) }
            // the sill panels inside a tall box, one run through behind the cheeks
            if tall { for f in w.f0 + 1..w.f1 { let z = self.fz(f); self.strip(&r, &[(-c.dep + 0.30, z - 0.34, ""), (-c.dep + 0.02, z + 0.45, "Cast")], [false; 2], ends) } }
            for q in at.windows(2) {
                let (q0, q1) = (q[0], q[1]);
                for i in q0 + 1..q1 { // the fins between the bays, folded to an edge
                    let u = i as f64 * r.b;
                    self.m.quad("Splay~", r.p(u, -0.12, z0), r.p(u + 0.3, -c.dep, z0), r.p(u + 0.3, -c.dep, z1), r.p(u, -0.12, z1));
                    self.m.quad("Slim~", r.p(u - 0.3, -c.dep, z0), r.p(u, -0.12, z0), r.p(u, -0.12, z1), r.p(u - 0.3, -c.dep, z1));
                }
                let flip = !w.attic && !wide && (w.idx + r.k as i32 % 2) % 2 == 1;
                // where the ridges stand: on the bay lines, at a corner on the corner itself, beside the shaft on its face
                let edge = |q: i32, w: f64| if q == 0 { if r.tw[0] { SL } else { -r.ts as f64 * w } } else if q == r.n { if r.tw[1] { r.l - SL } else { r.l + r.te as f64 * w } } else { q as f64 * r.b };
                let (tl, tr) = ((q0 == 0 && r.ts > 0) as i32 as f64, (q1 == r.n && r.te > 0) as i32 as f64);
                let ([e, f, _, _], _) = Self::opening(q0 as f64 * r.b, q1 as f64 * r.b, tl, tr, z0, z1, flip, &c);
                let (e, f, d0) = (if q0 == 0 && r.tw[0] { e.max(SL + 0.2) } else { e + 0.12 }, if q1 == r.n && r.tw[1] { f.min(r.l - SL - 0.2) } else { f - 0.12 }, -c.dep);
                let d1 = if w.attic { d0 + (0.33 - d0) * (z1 - z0) / (zt - z0) } else { d0 }; // clear of the inside of the parapet
                let (a0, a1, b0, b1) = (edge(q0, o0), edge(q0, o1), edge(q1, o0), edge(q1, o1));
                self.m.quad(if tl > 0.0 { "Cast" } else if flip { "Splay~" } else { "Slim~" }, r.p(a0, o0, z0), r.p(e, d0, z0), r.p(e, d1, z1), r.p(a1, o1, z1));
                self.m.quad(if tall { "Tall~" } else if wide { "Wide~" } else { "Shade~" }, r.p(e, d0, z0), r.p(f, d0, z0), r.p(f, d1, z1), r.p(e, d1, z1));
                self.m.quad(if tr > 0.0 { "Cast" } else if flip || w.attic { "Slim~" } else { "Splay~" }, r.p(f, d0, z0), r.p(b0, o0, z0), r.p(b1, o1, z1), r.p(f, d1, z1));
            }
        }
    }
    // ------------------------------------------------------------------ floors and undersides
    /// A flat floor over the cells `own`, in as few rectangles as the outline allows; it reaches `grow` past the cells of `s`.
    fn plate(&mut self, s: &Set, z: f64, m: &str, grow: f64, up: bool, own: &Set) {
        for j in 0..64 {
            let mut i = 0;
            while i < 64 {
                if !own.has((i, j)) { i += 1; continue }
                let like = |a: i32| (s.has((a, j - 1)), s.has((a, j + 1)));
                let mut e = i;
                while own.has((e + 1, j)) && like(e + 1) == like(i) { e += 1 }
                let g = |c: C| if s.has(c) { 0.0 } else { grow };
                let (x0, x1) = (self.gx(i) - g((i - 1, j)), self.gx(e + 1) + g((e + 1, j)));
                let (y0, y1) = (self.gy(j) - g((i, j - 1)), self.gy(j + 1) + g((i, j + 1)));
                let mut p = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
                if !up { p.reverse() }
                self.m.quad_uv(m, at(p[0], z), at(p[1], z), at(p[2], z), at(p[3], z), p, [0.0; 2]);
                i = e + 1;
            }
        }
    }
    /// The sloped underside of a lifted mass, its ceiling with warm lights and precast ribs from column to column.
    fn belly(&mut self, s: &Set, own: &Set, f: i32) {
        let (z, bel) = (self.fz(f), self.bel);
        if self.m.l == 2 { for r in self.runs(s, own) { self.strip(&r, &[(-0.75, z - bel, ""), (0.16, z, "Cast")], [false; 2], Ends::Lap) } self.plate(s, z - bel, "Soffit", -0.75, false, own); return }
        for r in self.runs(s, own) { // and closed behind the shaft
            for (end, u) in [(false, -0.25), (true, r.l + 0.25)] {
                if !r.tw[end as usize] { continue }
                let (p, q) = (r.p2(u, -0.8), r.p2(u, 0.0));
                let v = if end { Run::wall(p, q) } else { Run::wall(q, p) };
                self.on(&v, "Cast", [0.0, v.l, v.l, 0.0], 0.0, z - bel, 0.0, z);
            }
        }
        for r in self.runs(s, own) { self.strip(&r, &[(-0.75, z - bel, ""), (0.12, z - 0.16, "Cast"), (RIDGE, z, "Cast")], [false; 2], Ends::Lap) }
        self.plate(s, z - bel, "Soffit", -0.75, false, own);
        if self.gr == 2 || f > self.g || self.m.l > 0 { return }
        let h = z - bel;
        for (i, j) in own.list() {
            let edge = [(1, 0), (-1, 0), (0, 1), (0, -1)].iter().any(|d| !own.has((i + d.0, j + d.1)));
            if !edge && (i + j) % 2 == 0 { continue }
            let (x, y, e) = (self.gx(i) + self.px / 2.0, self.gy(j) + self.py / 2.0, if edge { 0.45 } else { 0.3 });
            self.m.quad("Glow", [x - e, y + e, h - 0.03], [x + e, y + e, h - 0.03], [x + e, y - e, h - 0.03], [x - e, y - e, h - 0.03]);
        }
        for ax in 0..2 {
            let (n, k) = if ax == 0 { (self.nx, self.ny) } else { (self.ny, self.nx) };
            let has = |i: i32, j: i32| if ax == 0 { own.has((i, j)) && own.has((i - 1, j)) } else { own.has((j, i)) && own.has((j, i - 1)) };
            for i in 1..n {
                let mut j = 0;
                while j < k {
                    if !has(i, j) { j += 1; continue }
                    let mut e = j;
                    while e + 1 < k && has(i, e + 1) { e += 1 }
                    if ax == 0 { self.m.bx("Cast", self.gx(i) - 0.17, self.gy(j) + 0.78, h - 0.34, self.gx(i) + 0.17, self.gy(e + 1) - 0.78, h, "t") }
                    else { self.m.bx("Cast", self.gx(j) + 0.78, self.gy(i) - 0.17, h - 0.30, self.gx(e + 1) - 0.78, self.gy(i) + 0.17, h, "t") }
                    j = e + 1;
                }
            }
        }
    }
    /// Raking end wall of a terrace: low at the trough, high where it meets the storey behind.
    fn cheek(&mut self, r: &Run, z: f64) {
        let h = 2.35;
        let (lo, hi, s) = if r.k == 1 { (0.0, r.l, 1.0) } else { (r.l, 0.0, -1.0) };
        let (w0, w1, a, b) = (-0.30, RIDGE, lo - s * RIDGE, hi + s * 0.02);
        let l = [(a, z), (b, z), (b, z + h), (a + s * 0.75, z + 1.0), (a, z + 1.0)];
        for (w, rv) in [(w1, s < 0.0), (w0, s > 0.0)] {
            let mut p = l.map(|q| r.p(q.0, w, q.1));
            if rv { p.reverse() }
            self.m.poly("Cast", &p);
        }
        for (p, q) in [(l[2], l[3]), (l[3], l[4]), (l[4], l[0])] {
            let mut p = [r.p(p.0, w1, p.1), r.p(q.0, w1, q.1), r.p(q.0, w0, q.1), r.p(p.0, w0, p.1)];
            if s > 0.0 { p.reverse() }
            self.m.poly("Cast", &p);
        }
    }
    // ------------------------------------------------------------------ planting
    #[allow(clippy::too_many_arguments)]
    fn lathe(&mut self, m: &str, x: f64, y: f64, z: f64, prof: &[V2], n: usize, t: f64, under: bool) {
        let n = if self.vast && self.m.l == 0 && n > 4 { (n * 2 / 3).max(4) } else { n };
        if under { let p: Vec<V3> = ngon(x, y, prof[0][0], n, t).iter().rev().map(|q| at(*q, z + prof[0][1])).collect(); self.m.poly(m, &p) }
        for q in prof.windows(2) { let (a, b) = (ngon(x, y, q[0][0], n, t), ngon(x, y, q[1][0], n, t)); self.m.loft(m, &a, &b, z + q[0][1], z + q[1][1]) }
        let e = prof[prof.len() - 1];
        let p: Vec<V3> = ngon(x, y, e[0], n, t).iter().map(|q| at(*q, z + e[1])).collect();
        self.m.poly(m, &p);
    }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) {
        if self.m.l == 2 { return }
        let mut q = Dice::at(x, y, z);
        let j = q.u(0.85, 1.15) * if self.w * self.d < 2500.0 { 1.0 } else { 1.3 };
        let g = if q.f() < 0.62 { "Green" } else { "Green2" };
        let (k, t) = (q.u(0.9, 1.1), q.f());
        if self.m.l == 1 { // four leaves to a point
            let (c, tip) = (ngon(x, y, r * j * 1.25, 4, t), [x, y, z + h * k * 1.05]);
            let z = z + h * k * 0.35;
            let g = if g == "Green2" { "Green" } else { "Leaf" };
            for i in 0..4 { self.m.poly(g, &[at(c[i], z), at(c[(i + 1) % 4], z), tip]) }
            return;
        }
        if self.vast { self.lathe(g, x, y, z, &[[r * 0.95 * j, 0.0], [r * 0.6 * j, h * k]], 4, t, false); return }
        self.lathe(g, x, y, z, &[[r * 0.8 * j, 0.0], [r * j, h * 0.45], [r * 0.55 * j, h * k]], 5, t, false);
    }
    /// A bed of leaves as one low box: planting from afar.
    fn hedge(&mut self, b: [f64; 4], z: f64, h: f64) {
        if self.m.l < 2 { return self.m.bx("Leaf", b[0], b[1], z, b[2], b[3], z + h, "b") }
        self.flat("Leaf~", b, z + h * 0.6);
    }
    fn roomy(&self, a: f64, b: f64) -> f64 { if self.vast { b * 1.25 } else if self.w * self.d < 2500.0 { a } else { b } }
    /// A planted precast trough on a terrace edge, leaning out like the attic.
    fn trough(&mut self, r: &Run, z: f64) {
        if self.m.l == 2 { return self.strip(r, &[(0.44, z, ""), (0.62, z + 1.0, "Cast"), (0.42, z + 1.05, "Cast"), (0.0, z + 1.5, "Leaf~"), (-0.5, z + 1.0, "Leaf~"), (-0.5, z, "Cast")], [false; 2], Ends::Far([false; 2])) }
        self.strip(r, &[(RIDGE, z, ""), (0.62, z + 0.35, "Cast"), (0.62, z + 1.0, "Cast"), (0.40, z + 1.0, "Cast"), (0.40, z + 0.80, "Cast"), (-0.42, z + 0.80, "Soil"), (-0.42, z + 1.0, "Cast"), (-0.62, z + 1.0, "Cast"), (-0.62, z, "Cast")], [r.ts == 0, r.te == 0], Ends::Mitre);
        let m = rnd(r.l / self.roomy(1.05, 1.3)).max(2);
        for q in 0..m {
            let p = r.p2((q as f64 + 0.5) * r.l / m as f64, 0.0);
            let mut d = Dice::at(p[0], p[1], z);
            let (e, h, k) = (d.u(-0.15, 0.15), d.u(0.55, 1.05), d.u(0.42, 0.58));
            self.bush(p[0] + r.d[0] * e, p[1] + r.d[1] * e, z + 0.72, k, h);
        }
    }
}

// ---------------------------------------------------------------------- legs
/// A ring of eight round a leg: half width hd along the wall, half depth ho, corners cut by the share ch.
fn legring(c: V2, d: V2, o: V2, hd: f64, ho: f64, ch: f64) -> Vec<V2> {
    [(-hd + ch * hd, -ho), (hd - ch * hd, -ho), (hd, -ho + ch * ho), (hd, ho - ch * ho), (hd - ch * hd, ho), (-hd + ch * hd, ho), (-hd, ho - ch * ho), (-hd, -ho + ch * ho)]
        .iter().map(|(a, b)| [c[0] + d[0] * a - o[0] * b, c[1] + d[1] * a - o[1] * b]).collect()
}
/// The legs' own shape: height, half width, inner and outer face, cut. One clean trumpet: a foot, a waist, then a flare that
/// ends square and flush under the edge of the wall it carries.
fn legrings(g: i32, z0: f64, zs: f64, zg: f64, gap: bool) -> [[f64; 5]; 6] {
    let h = zs - z0;
    let (foot, waist, top) = if gap { (0.46, 0.38, 1.10) } else if g == 1 { (0.52, 0.42, 1.10) } else { (0.66, 0.50, 1.50) };
    let y = |t: f64| waist + (top - waist) * t;
    [[z0, foot, -1.0, -0.02, 0.3], [z0 + 0.38 * h, waist, -0.92, -0.10, 0.3], [z0 + 0.66 * h, y(0.16), -0.94, -0.06, 0.3], [z0 + 0.86 * h, y(0.46), -1.0, 0.02, 0.26], [zs + 0.1, y(0.80), -1.06, 0.12, 0.18], [zg - 0.01, top, -0.9, 0.29, 0.04]]
}
/// A corner leg flares along both its walls: height, how far in its middle stands, half width, cut.
fn cornerrings(g: i32, z0: f64, zs: f64, zg: f64, gap: bool) -> [[f64; 4]; 6] {
    let h = zs - z0;
    let (foot, waist, top) = if gap { (0.46, 0.38, 0.80) } else if g == 1 { (0.52, 0.42, 0.82) } else { (0.62, 0.48, 1.05) };
    let q = |z: f64, t: f64, out: f64, c: f64| { let v = waist + (top - waist) * t; [z, out - v, v, c] };
    [[z0, -0.5, foot, 0.3], [z0 + 0.38 * h, -0.5, waist, 0.3], q(z0 + 0.66 * h, 0.16, 0.0, 0.3), q(z0 + 0.86 * h, 0.46, 0.06, 0.26), q(zs + 0.1, 0.80, 0.15, 0.18), q(zg - 0.01, 1.0, 0.29, 0.04)]
}
impl B<'_> {
    #[allow(clippy::too_many_arguments)]
    fn leg(&mut self, r: &Run, u: f64, z0: f64, zs: f64, zg: f64, corner: bool, gap: bool) {
        let (lr, cr) = (legrings(self.g, z0, zs, zg, gap), cornerrings(self.g, z0, zs, zg, gap));
        if self.m.l > 0 { // square, with fewer steps
            let far = self.m.l == 2;
            let keep: &[usize] = if far { &[1, 5] } else { &[1, 3, 5] };
            let k = 0.92;
            let ring: Vec<(f64, Vec<V2>)> = keep.iter().map(|i| if corner { let q = cr[*i]; (q[0], r.p2(-q[1], q[1]), q[2] * k, q[2] * k) } else { let q = lr[*i]; (q[0], r.p2(u, (q[2] + q[3]) / 2.0), q[1] * k, (q[3] - q[2]) / 2.0) })
                .enumerate().map(|(i, (z, c, a, b))| (if i == 0 { z0 } else { z }, [(-a, -b), (a, -b), (a, b), (-a, b)].iter().map(|(a, b)| [c[0] + r.d[0] * a - r.o[0] * b, c[1] + r.d[1] * a - r.o[1] * b]).collect())).collect();
            for q in ring.windows(2) { self.m.loft("Cast", &q[0].1, &q[1].1, q[0].0, q[1].0) }
            { let e = &ring[ring.len() - 1]; let p: Vec<V3> = e.1.iter().map(|q| at(*q, e.0)).collect(); self.m.poly("Cast", &p) }
            return;
        }
        let l: Vec<(f64, Vec<V2>)> = if corner { cr.iter().map(|q| (q[0], legring(r.p2(-q[1], q[1]), r.d, r.o, q[2], q[2], q[3]))).collect() }
            else { lr.iter().map(|q| (q[0], legring(r.p2(u, (q[2] + q[3]) / 2.0), r.d, r.o, q[1], (q[3] - q[2]) / 2.0, q[4]))).collect() };
        if !gap {
            let (q, h) = (lr[0], cr[0][2]);
            let p = if corner { legring(r.p2(0.5, -0.5), r.d, r.o, h + 0.13, h + 0.13, 0.3) } else { legring(r.p2(u, (q[2] + q[3]) / 2.0), r.d, r.o, q[1] + 0.13, (q[3] - q[2]) / 2.0 + 0.13, 0.3) };
            self.m.prism("Cast", &p, z0, z0 + 0.18, Some("Cast"), None);
        }
        let l: Vec<_> = if self.vast { [0, 1, 3, 5].map(|i| l[i].clone()).to_vec() } else { l };
        for q in l.windows(2) { self.m.loft("Cast", &q[0].1, &q[1].1, q[0].0, q[1].0) }
        let e = &l[l.len() - 1];
        let p: Vec<V3> = e.1.iter().map(|q| at(*q, e.0)).collect();
        self.m.poly("Cast", &p);
    }
    fn legs(&mut self, s: &Set, own: &Set, z0: f64, zg: f64, gap: bool, skip: Option<(C, usize, i32)>) {
        let zs = zg - self.bel;
        for r in self.runs(s, own) {
            for q in spans(&r) {
                if q == 0 && r.ts != 1 || q == r.n { continue } // the next wall draws the far corner
                if skip == Some((r.c, r.k, q)) || self.posts(&r).contains(&q) { continue }
                let u = q as f64 * r.b;
                if q > 0 && (r.ts < 0 && u < 2.1 || r.te < 0 && r.l - u < 2.1) { continue } // never crowd the shaft
                self.leg(&r, u, z0, zs, zg, q == 0, gap);
            }
        }
    }
    // ------------------------------------------------------------------ the board marked stair shaft
    #[allow(clippy::too_many_arguments)]
    fn plinth(&mut self, w: &Run, a: f64, b: f64, ca: f64, cb: f64) {
        let (o, g, h) = (0.10, 0.34, 0.6);
        self.on(w, "Cast", [a - o * ca, b + o * cb, b + o * cb, a - o * ca], o, 0.0, o, h);
        self.on(w, "Cast", [a - o * ca, b + o * cb, b - g * cb, a + g * ca], o, h, -g, h);
        if ca == 0.0 { self.m.quad("Cast", w.p(a, 0.0, 0.0), w.p(a, o, 0.0), w.p(a, o, h), w.p(a, 0.0, h)) }
        if cb == 0.0 { self.m.quad("Cast", w.p(b, o, 0.0), w.p(b, 0.0, 0.0), w.p(b, 0.0, h), w.p(b, o, h)) }
    }
    /// Deep ribs, one glazed stair slot with a landing at each floor, joints on the wall's own floor bands, a plinth, a
    /// set back lit doorway and a sloped top.
    #[allow(clippy::too_many_arguments)]
    fn tower(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z1: f64, slitside: usize, rise: f64, joints: &[f64]) {
        let ring = rect(x0, y0, x1, y1);
        let zt = |y: f64| z1 + rise * (y - y0) / (y1 - y0);
        let up = if self.m.l == 2 { 0.3 } else { -0.02 };
        let (g, gw) = (0.35, 0.18);
        for i in 0..4 {
            let w = Run::wall(ring[i], ring[(i + 1) % 4]);
            let top = |z: Option<f64>, u: f64| z.unwrap_or_else(|| zt(w.p(u, 0.0, 0.0)[1]) + up);
            let low = top(None, 0.0).min(top(None, w.l));
            let (sl, c0, hs, dh, dz0, tz) = (i == slitside, w.l / 2.0, 0.40, ((w.l - 1.3) / 2.0).min(1.0), 3.05, 3.45);
            // one upright strip from (ua, wa) to (ub, wb), up to a height or (None) the sloped top
            macro_rules! f { ($m:expr, $ua:expr, $wa:expr, $ub:expr, $wb:expr, $z0:expr, $z1:expr) => {{ let (ua, ub, z0, z1): (f64, f64, f64, Option<f64>) = ($ua, $ub, $z0, $z1); self.m.quad($m, w.p(ua, $wa, z0), w.p(ub, $wb, z0), w.p(ub, $wb, top(z1, ub)), w.p(ua, $wa, top(z1, ua))) }} }
            if self.m.l > 0 { // flat boards with the grooves painted on
                let far = self.m.l == 2;
                f!(if far { "Board~" } else { "Board" }, 0.0, 0.0, w.l, 0.0, 0.0, None);
                for (ua, ub) in if sl { vec![(0.0, c0 - hs), (c0 + hs, w.l)] } else { vec![(0.0, w.l)] } {
                    let n = if far { 0 } else { rnd((ub - ua) / 0.9).max(1) };
                    for q in 1..n { let u = ua + q as f64 * (ub - ua) / n as f64; f!("Groove", u - gw, 0.04, u + gw, 0.04, 0.6, None) }
                }
                if !far { self.plinth(&w, 0.0, w.l, 1.0, 1.0) }
                if sl {
                    self.on(&w, "Slit~", [c0 - hs, c0 + hs, c0 + hs, c0 - hs], 0.06, tz, 0.06, low - 1.5);
                    if !far {
                        self.pane(&w, "Glass", c0 - hs, c0 + 0.1, 0.10, tz, low - 1.5);
                        for t in 1..self.n + 2 { let z = self.fz(t); if tz + 0.6 < z && z < low - 2.0 { self.on(&w, "Cast", [c0 - hs, c0 + hs, c0 + hs, c0 - hs], 0.14, z - 0.15, 0.14, z + 0.15) } }
                    }
                    if !far { self.on(&w, "Slit~", [c0 - dh, c0 + dh, c0 + dh, c0 - dh], 0.12, 0.0, 0.12, dz0); self.slab(&w, "Cast", c0 - dh - 0.4, c0 + dh + 0.4, 0.0, 0.24, dz0, tz, "") }
                    self.doors.push(w.p2(c0, 0.1));
                }
                continue;
            }
            let mut cut = vec![];
            for (ua, ub) in if sl { vec![(0.0, c0 - hs), (c0 + hs, w.l)] } else { vec![(0.0, w.l)] } {
                let n = rnd((ub - ua) / 0.9).max(1);
                let b = (ub - ua) / n as f64;
                for q in 0..n {
                    let a = ua + q as f64 * b + if q > 0 { gw } else { 0.0 };
                    let c = ua + (q + 1) as f64 * b - if q < n - 1 { gw } else { 0.0 };
                    let mut dz = 0.0;
                    if sl && c > c0 - dh - 0.12 && a < c0 + dh + 0.12 { dz = tz; cut.extend([a, c]) }
                    let (ca, cb) = (a == 0.0, (c - w.l).abs() < 1e-6);
                    let mut zz = vec![Some(dz)];
                    for z in joints.iter().filter(|z| dz + 1.5 < **z && **z < low - 1.5) { zz.extend([Some(z - 0.17), Some(z + 0.17)]) }
                    zz.push(None);
                    for e in (0..zz.len()).step_by(2) {
                        let (za, zb) = (zz[e].unwrap(), zz[e + 1]);
                        f!("Board", a, 0.0, c, 0.0, za, zb);
                        if q > 0 { f!("Board", a, -g, a, 0.0, za, zb) } else if !ca { f!("Splay", a, -0.45, a, 0.0, za, zb) }
                        if q < n - 1 { f!("Board", c, 0.0, c, -g, za, zb) } else if !cb { f!("Splay", c, 0.0, c, -0.45, za, zb) }
                        if let Some(zb) = zb { // the shadow joint above it
                            let (jw, zc) = (0.2, zz[e + 2].unwrap());
                            let (a_, c_) = (a + if ca { jw } else { 0.0 }, c - if cb { jw } else { 0.0 });
                            self.on(&w, "Groove", [a_, c_, c_, a_], -jw, zb, -jw, zc);
                            self.on(&w, "Board", [a, c, c_, a_], 0.0, zb, -jw, zb);
                            self.on(&w, "Board", [a_, c_, c, a], -jw, zc, 0.0, zc);
                            if !ca { f!("Board", a, -g, a, -jw, zb, Some(zc)) }
                            if !cb { f!("Board", c, -jw, c, -g, zb, Some(zc)) }
                        }
                    }
                    if q < n - 1 { f!("Groove", c, -g, c + 2.0 * gw, -g, 0.0, None) }
                }
            }
            if !sl { self.plinth(&w, 0.0, w.l, 1.0, 1.0); continue }
            let (a, c, e, zz) = (c0 - hs, c0 + hs, 0.45, low - 1.5);
            f!("Board", a, 0.0, c, 0.0, zz, None);
            self.on(&w, "Splay", [a, c, c, a], -e, zz, 0.0, zz);
            self.pane(&w, "Glass", a, c, -e, tz - 0.05, zz);
            for t in 1..self.n + 2 { let z = self.fz(t); if tz + 0.6 < z && z < zz - 0.5 { self.slab(&w, "Cast", a, c, -e, -0.12, z - 0.15, z + 0.15, "nu") } }
            // the doorway: 2 m wide, set back in the plinth, with a light in its ceiling
            let u0 = cut.iter().copied().fold(c0 - dh - 0.12, f64::min);
            let u1 = cut.iter().copied().fold(c0 + dh + 0.12, f64::max);
            let (dl, dr, dd) = (c0 - dh, c0 + dh, -0.95);
            f!("Board", u0, 0.0, dl, 0.0, 0.0, Some(dz0));
            f!("Board", dr, 0.0, u1, 0.0, 0.0, Some(dz0));
            f!("Board", u0, -g, u0, 0.0, 0.0, Some(tz));
            f!("Board", u1, 0.0, u1, -g, 0.0, Some(tz));
            f!("Splay", dl, 0.0, dl, dd, 0.0, Some(dz0));
            f!("Splay", dr, dd, dr, 0.0, 0.0, Some(dz0));
            self.slab(&w, "Cast", u0 - 0.10, u1 + 0.10, dd, 0.24, dz0, tz, "u");
            self.m.quad("Glow", w.p(dl + 0.25, dd + 0.15, dz0 - 0.03), w.p(dr - 0.25, dd + 0.15, dz0 - 0.03), w.p(dr - 0.25, -0.12, dz0 - 0.03), w.p(dl + 0.25, -0.12, dz0 - 0.03));
            self.slab(&w, "Pave", dl, dr, dd, 0.10, 0.0, 0.15, "n");
            self.doors.push(w.p2(c0, 0.1));
            self.pane(&w, "Shop", dl, dr, dd + 0.02, 0.15, dz0);
            for u in [dl + 0.06, c0, dr - 0.06] { self.slab(&w, "Frame", u - 0.06, u + 0.06, dd, dd + 0.12, 0.15, dz0, "") }
            self.slab(&w, "Frame", dl, dr, dd, dd + 0.13, 2.35, 2.5, "nu");
            for s in [-0.2, 0.2] { self.slab(&w, "Glow", c0 + s - 0.035, c0 + s + 0.035, dd + 0.14, dd + 0.22, 0.95, 1.75, "u") }
            self.plinth(&w, 0.0, dl, 1.0, 0.0);
            self.plinth(&w, dr, w.l, 0.0, 1.0);
        }
        // a coping that leans out; inside it the boards run up the slope
        let (e, lip) = if (x1 - x0).min(y1 - y0) < 3.8 { (0.18, 0.28) } else { (0.26, 0.42) };
        let (out, inn, wall) = (rect(x0 - e, y0 - e, x1 + e, y1 + e), rect(x0 + lip, y0 + lip, x1 - lip, y1 - lip), rect(x0 + g + 0.02, y0 + g + 0.02, x1 - g - 0.02, y1 - g - 0.02));
        let z = |q: V2, h: f64| at(q, zt(q[1]) + h);
        for i in 0..4 {
            let j = (i + 1) % 4;
            for (i0, (u, v, hu, hv)) in [(&wall, &out, -0.35, 0.10), (&out, &out, 0.10, 0.62), (&out, &inn, 0.62, 0.62), (&inn, &inn, 0.62, 0.1)].into_iter().enumerate() { if self.m.l == 2 && i0 % 3 == 0 { continue } self.m.quad("Cast", z(u[i], hu), z(u[j], hu), z(v[j], hv), z(v[i], hv)) }
        }
        let l = self.m.l;
        let p: Vec<V3> = inn.iter().map(|q| z(*q, [0.12, 0.12, 0.60][l as usize])).collect();
        self.m.poly(["Board", "Groove", "Board~"][l as usize], &p);
        if l == 2 { return }
        let k = rnd((x1 - x0 - 2.0 * lip) / 1.0).max(2);
        let b = (x1 - x0 - 2.0 * lip) / k as f64;
        for q in 0..k {
            let e = if self.m.l == 0 { 0.2 } else { 0.08 };
            let (a, b) = (x0 + lip + q as f64 * b + e, x0 + lip + (q + 1) as f64 * b - e);
            let (ya, yb) = (y0 + lip, y1 - lip);
            let (l, t) = (rect(a, ya, b, yb), rect(a + 0.08, ya + 0.1, b - 0.08, yb - 0.02));
            if self.m.l == 0 { for i in 0..4 { let j = (i + 1) % 4; self.m.quad("Board", z(l[i], 0.12), z(l[j], 0.12), z(t[j], 0.42), z(t[i], 0.42)) } }
            let p: Vec<V3> = t.iter().map(|q| z(*q, 0.42)).collect();
            self.m.poly("Board", &p);
        }
    }
    // ------------------------------------------------------------------ the three shapes, as sets of cells with rows of windows
    fn mass(&mut self, c: Set, f0: i32, rows: &[i32], attic: i32, idx: i32, base: bool) -> i32 {
        let mut f = f0;
        let all: Vec<(i32, bool)> = rows.iter().map(|k| (*k, false)).chain((attic > 0).then_some((attic, true))).collect();
        for (i, (k, at)) in all.iter().enumerate() {
            for q in f..f + k { if let Some(o) = self.occ.get_mut(q.max(0) as usize) { *o = o.with(&c) } }
            self.rows.push(Row { c, f0: f, f1: f + k, idx: idx + i as i32, attic: *at, base });
            f += k;
        }
        f
    }
    fn portal(&mut self, r: &Run, u: f64, z: f64, w0: f64, w1: f64, h: f64) {
        if self.m.l == 2 { return }
        for (a, b) in [(u - 1.2, u - 0.9), (u + 0.9, u + 1.2)] { self.slab(r, "Cast", a, b, w0, w1, z, z + h, "") }
        self.slab(r, "Cast", u - 1.2, u + 1.2, w0, w1, z + h, z + h + 0.3, "u");
        self.pane(r, if z > 3.0 { "Glass" } else { "Shop" }, u - 0.9, u + 0.9, w1 - 0.32, z, z + h);
        self.on(r, "Pave", [u - 0.9, u + 0.9, u + 0.9, u - 0.9], w1, z + 0.06, w1 - 0.32, z + 0.06);
        for a in [u - 0.84, u, u + 0.84] { self.slab(r, "Frame", a - 0.06, a + 0.06, w1 - 0.32, w1 - 0.2, z, z + h, "") }
        for a in [u - 0.17, u + 0.17] { self.slab(r, "Glow", a - 0.03, a + 0.03, w1 - 0.2, w1 - 0.13, z + 0.9, z + 1.6, "u") }
    }
    fn all(&mut self) -> Info {
        let (nx, ny, n, g, att) = (self.nx, self.ny, self.n, self.g, self.att);
        let all = Set::cells(0, 0, nx, ny);
        if self.sh == 1 { // a low base, an open floor, and the rest over it on the same lines
            self.tow = Set::cells(nx - 1, if ny > 4 { ny - 2 } else { ny - 1 }, nx, ny);
            let base = if n >= 8 { 2 } else if n >= 5 { 1 } else { 0 } + (n >= 17) as i32;
            let low = all.less(&self.tow);
            let mut f = g;
            if base > 0 { f = self.mass(low, g, &part(base), 0, 0, true); self.gaps.push((low, f)); f += 1 }
            self.mass(low, f, &giant(n - att - f), att, 1, false);
        } else if self.sh == 2 { // sheer, under a deep crown, the shaft at the left end of its front
            if !self.under { self.tow = Set::cells(0, 0, if nx >= 12 { 2 } else { 1 }, if ny > 4 { 2 } else { 1 }) }
            let att = if n < 8 { 1 } else if n < 20 { 2 } else { 3 };
            self.mass(all.less(&self.tow), g, &part(n - att - g), att, 0, false);
        } else { // half its height sheer, then up to three steps back
            self.tow = Set::cells(nx - 1, ny - 2, nx, ny);
            let low = ((n + 1) / 2 - g).max(1);
            let up = n - g - low;
            let m = 3.min((ny as f64 * 0.38) as i32).min((up / 2).max(up.min(1)));
            let s = if m * 2 <= (ny as f64 * 0.38) as i32 { 2 } else { 1 };
            let mut f = g;
            for q in 0..=m {
                let h = if q == 0 { low } else { up / m + (q <= up % m) as i32 };
                let a = if q < m { 0 } else { att.min(h - 1).max(1) };
                f = self.mass(Set::cells(0, q * s, nx, ny).less(&self.tow), f, &part(h - a), a, q, false);
            }
        }
        // ---------------------------------------------------------------- the masses
        let nr = self.rows.iter().map(|r| r.idx).max().unwrap_or(1).max(1) as f64;
        for w in self.rows.clone() { let s = self.standing(w.f0); self.wallrow(&s, &w, w.idx as f64 / nr) }
        for f in g..n + 1 {
            let below = if f > g { self.occ(f - 1) } else { NONE };
            let above = if f < n { self.occ(f) } else { NONE };
            let up = above.less(&below);
            if !up.empty() { self.belly(&up.with(&self.tow.clone()), &up, f) }
            let dn = below.less(&above);
            if dn.empty() { continue }
            let att = self.crown(f).both(&dn);
            let ter = dn.less(&att);
            let z = self.fz(f);
            if !att.empty() { self.plate(&att.with(&above).with(&below), z + 0.02, "Pave", 0.30, true, &att) }
            if ter.empty() { continue }
            self.plate(&below, z + 0.02, "Pave", 0.0, true, &ter);
            for mut r in self.runs(&below.with(&self.tow), &ter) {
                let (d, o) = DI[r.k];
                if r.ts < 0 && !ter.has((r.c.0 - d.0 + o.0, r.c.1 - d.1 + o.1)) { r.ts = 0 }
                if r.te < 0 && !ter.has((r.c.0 + d.0 * r.n + o.0, r.c.1 + d.1 * r.n + o.1)) { r.te = 0 }
                // (a trough ends square against the pier of the low wing's parapet)
                let own = |c: C| att.has(c) && !self.tow.has(c);
                if r.ts == 0 && own((r.c.0 - d.0 + o.0, r.c.1 - d.1 + o.1)) { r.a = r.p2(PIER, 0.0); r.l -= PIER }
                if r.te == 0 && own((r.c.0 + d.0 * r.n + o.0, r.c.1 + d.1 * r.n + o.1)) { r.l -= PIER }
                if r.l < 0.8 { continue }
                if self.sh == 3 && r.k % 2 == 1 { self.cheek(&r, z) } else { self.trough(&r, z) }
            }
        }
        // ---------------------------------------------------------------- open storeys: tapered piers, a glazed pavilion
        self.area = ((g..n).map(|f| self.occ(f).len()).sum::<usize>() as f64 + self.tow.len() as f64 * n as f64) * self.px * self.py;
        for (c, f) in self.gaps.clone() {
            let (z0, z1) = (self.fz(f), self.fz(f + 1));
            self.legs(&c.with(&self.tow), &c, z0 + 0.02, z1, true, None);
            let [i0, j0, i1, j1] = c.bbox();
            let q = 0.5; // the glass stands close behind the legs
            let (x0, y0, x1, y1) = (self.gx(i0) + q * self.px, self.gy(j0) + q * self.py, self.gx(i1) - q * self.px, self.gy(j1) - q * self.py);
            let p = rect(x0, y0, x1, y1);
            self.area += (x1 - x0) * (y1 - y0);
            for i in 0..4 {
                let w = Run::wall(p[i], p[(i + 1) % 4]);
                let mut k = rnd(w.l / 1.8).max(1);
                if k % 2 == 0 && i == 0 { k += 1 }
                let zt = z1 - self.bel;
                self.pane(&w, "Glass", 0.0, w.l, 0.0, z0, zt);
                for e in 0..=k { let u = (e as f64 * w.l / k as f64).max(0.06).min(w.l - 0.06); self.slab(&w, "Frame", u - 0.06, u + 0.06, -0.02, 0.12, z0, zt, "") }
                self.slab(&w, "Frame", 0.0, w.l, -0.02, 0.10, z0, z0 + 0.25, "n");
                if i == 0 && w.l > 3.0 { self.portal(&w, w.l / 2.0, z0 + 0.02, -0.1, 0.45, 2.5) }
            }
        }
        // ---------------------------------------------------------------- the shaft
        let [i0, j0, i1, j1] = self.tow.bbox();
        let (tx0, ty0, tx1, ty1) = (self.gx(i0) - 0.03, self.gy(j0) - 0.03, self.gx(i1) + 0.03, self.gy(j1) + 0.03);
        // its joints lie on the floor bands of the wall, three floors or more apart
        let mut bands: Vec<i32> = self.rows.iter().map(|r| r.f0).filter(|f| *f > g).chain(self.gaps.iter().map(|q| q.1)).collect();
        bands.sort();
        let mut js: Vec<i32> = vec![];
        for b in bands { if b - js.last().copied().unwrap_or(g - 1) >= 3 { js.push(b) } }
        let js: Vec<f64> = js.iter().map(|b| self.fz(*b)).collect();
        let zt = self.fz(n) + PAR + 0.2; // level with the coping: it is a part of the block
        // it stands proud of the front it shows its stair to
        if self.tow.empty() {} else if self.sh == 2 { self.tower(tx0 - 0.6, ty0 - 1.05, tx1, ty1, zt, 0, 0.0, &js) } else { self.tower(tx0, ty0, tx1 + 1.05, ty1 + 0.6, zt, 1, 0.0, &js) }
        self.street();
        let trays = self.tops();
        Info { area: self.area, trays, pave: 0.05, doors: std::mem::take(&mut self.doors), boards: std::mem::take(&mut self.boards), foot: crate::Foot { floors: g as u32, z: self.zg(), each: FL }, ..Info::default() }
    }
    /// The cells whose crown ends at floor f.
    fn crown(&self, f: i32) -> Set { self.rows.iter().filter(|r| r.attic && r.f1 == f).fold(NONE, |s, r| s.with(&r.c)) }
}
/// The first of the largest, as Python's max.
fn first_max<T: Copy>(v: &[T], key: impl Fn(&T) -> f64) -> Option<T> { v.iter().fold(None, |b: Option<(f64, T)>, q| { let k = key(q); if b.is_some_and(|b| b.0 >= k) { b } else { Some((k, *q)) } }).map(|b| b.1) }

// ---------------------------------------------------------------------- the ground storey
const GOODS: [&str; 6] = ["Awn", "Sign", "Green", "Splay", "Soffit", "Lit"];
impl B<'_> {
    #[allow(clippy::too_many_arguments)]
    fn planter(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, h: f64, tall: f64) {
        if (x1 - x0).min(y1 - y0) < 0.5 { return } // no room beside the shaft
        if self.m.l == 2 { self.hedge([x0, y0, x1, y1], z, h + tall * 0.6); return }
        self.m.bx("Cast", x0, y0, z, x1, y1, z + h, "b");
        self.flat("Soil", [x0 + 0.12, y0 + 0.12, x1 - 0.12, y1 - 0.12], z + h + 0.01);
        let (dx, dy) = (x1 - x0, y1 - y0);
        let (l, b) = (dx.max(dy), dx.min(dy));
        let (k, n) = (rnd(l / self.roomy(0.95, 1.25)).max(1), rnd((b - 0.3) / 0.95).max(1));
        for q in 0..k { for e in 0..n {
            let t = (q as f64 + 0.5) / k as f64;
            let c = if n == 1 { 0.5 } else { 0.5 + ((e as f64 + 0.5) / n as f64 - 0.5) * (1.0 - 0.35 / b) };
            let (x, y) = (x0 + dx * if dx >= dy { t } else { c }, y0 + dy * if dy > dx { t } else { c });
            let v = tall * Dice::at(x, y, z + 7.0).u(0.7, 1.2);
            self.bush(x, y, z + h - 0.05, 0.46, v);
        } }
    }
    fn flat(&mut self, m: &str, b: [f64; 4], z: f64) { self.m.quad_uv(m, [b[0], b[1], z], [b[2], b[1], z], [b[2], b[3], z], [b[0], b[3], z], [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]], [0.0; 2]) }
    /// A pair of glazed doors in a deep bronze frame, with a thin canopy.
    fn door(&mut self, r: &Run, c: f64, w: f64, z: f64, hood: bool) {
        if self.m.l > 0 { if hood && self.m.l == 1 { self.slab(r, "Frame", c - 1.6, c + 1.6, w, w + 1.5, z + 2.95, z + 3.12, "") } return }
        for s in [-1.0, 1.0] {
            self.slab(r, "Frame", c + s - 0.08, c + s + 0.08, w, w + 0.35, z, z + 2.75, "");
            self.slab(r, "Glow", c + s * 0.14 - 0.03, c + s * 0.14 + 0.03, w + 0.16, w + 0.24, z + 0.8, z + 1.7, "u");
        }
        self.slab(r, "Frame", c - 0.05, c + 0.05, w, w + 0.14, z, z + 2.6, "");
        self.slab(r, "Frame", c - 1.08, c + 1.08, w, w + 0.35, z + 2.6, z + 2.8, "u");
        if hood { self.slab(r, "Frame", c - 1.6, c + 1.6, w, w + 1.5, z + 2.95, z + 3.12, "u") }
    }
    /// A precast seat with a timber top.
    fn bench(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        if self.m.l == 2 { return self.flat("Soffit", [x0, y0, x1, y1], z + 0.46) }
        self.m.bx("Cast", x0 + 0.15, y0 + 0.06, z, x1 - 0.15, y1 - 0.06, z + 0.34, "b");
        self.m.bx("Soffit", x0, y0, z + 0.34, x1, y1, z + 0.46, "");
    }
    /// a clipped bush in a precast pot
    fn tub(&mut self, x: f64, y: f64, z: f64) {
        if self.m.l == 0 { self.lathe("Cast", x, y, z, &[[0.44, 0.0], [0.55, 0.62]], 8, 0.5, false) } else if self.m.l == 1 { self.m.bx("Cast", x - 0.45, y - 0.45, z, x + 0.45, y + 0.45, z + 0.62, "b") }
        self.bush(x, y, z + 0.6, 0.5, 0.8);
    }
    /// A shallow lit room behind an opening from a to b: back, cheeks, ceiling, floor. `back`: where its back wall ends when
    /// the room is cut back at a corner.
    #[allow(clippy::too_many_arguments)]
    fn litroom(&mut self, r: &Run, a: f64, b: f64, w: f64, dep: f64, z: f64, zc: f64, floor: &str, back: Option<(f64, f64)>) {
        let d = w - dep;
        let (p, q) = back.unwrap_or((a, b));
        self.on(r, "Lit", [p, q, q, p], d, z, d, zc);
        self.m.quad("Lit", r.p(a, w, z), r.p(p, d, z), r.p(p, d, zc), r.p(a, w, zc));
        self.m.quad("Lit", r.p(q, d, z), r.p(b, w, z), r.p(b, w, zc), r.p(q, d, zc));
        self.on(r, "Glow", [p, q, b, a], d, zc, w, zc);
        self.on(r, floor, [a, b, q, p], w, z + 0.02, d, z + 0.02);
    }
    /// A folded precast plate over the entrance.
    fn canopy(&mut self, r: &Run, c: f64, hw: f64, w0: f64, w1: f64, z: f64) {
        let t = 0.26;
        for q in 0..4 {
            let (a, b) = (c - hw + hw * q as f64 / 2.0, c - hw + hw * (q + 1) as f64 / 2.0);
            let (za, zb) = if q % 2 == 0 { (z, z + 0.5) } else { (z + 0.5, z) };
            self.m.quad("Cast", r.p(a, w1, za + t), r.p(b, w1, zb + t), r.p(b, w0, zb + t), r.p(a, w0, za + t));
            self.m.quad("Soffit", r.p(a, w0, za), r.p(b, w0, zb), r.p(b, w1, zb), r.p(a, w1, za));
            self.m.quad("Cast", r.p(a, w1, za), r.p(b, w1, zb), r.p(b, w1, zb + t), r.p(a, w1, za + t));
            self.m.quad("Cast", r.p(b, w0, zb), r.p(a, w0, za), r.p(a, w0, za + t), r.p(b, w0, zb + t));
        }
        for (a, b) in [(c - hw - 0.16, c - hw + 0.02), (c + hw - 0.02, c + hw + 0.16)] { self.slab(r, "Cast", a, b, w0, w1 + 0.02, z - 0.12, z + t + 0.06, "uk") }
    }
    /// The one entrance of the lobby: a double bay on a long front, else the middle bay.
    fn entrance(&self, rs: &[Run]) -> Option<Ent> {
        let mut l: Vec<usize> = (0..rs.len()).filter(|i| rs[*i].k < 2 && rs[*i].n >= 2 && rs[*i].l > 5.0).collect();
        if l.is_empty() { l = (0..rs.len()).collect() }
        let i = first_max(&l, |i| { let r = &rs[*i]; (r.k == 0 && r.n >= 3) as i32 as f64 * 1e6 + r.n as f64 * 10.0 - r.k as f64 })?;
        let r = &rs[i];
        let at = spans(r);
        let n = at.len() - 1;
        let u = |q: usize| at[q] as f64 * r.b;
        if n >= 4 { let q = n / 2; return Some(Ent { r: i, c: u(q), skip: Some((r.c, r.k, at[q])), l0: u(q - 1), l1: u(q + 1), hood: 0.0 }) }
        // never through the glass of the next side
        let q = (n - 1) / 2;
        let least = rs.iter().filter(|v| v.n > 1 || v.ts == 1 && v.te == 1).map(|v| v.l).fold(f64::INFINITY, f64::min);
        let e = if least.is_finite() { 2.9f64.min(least * 0.30) + 0.15 } else { 1.0 };
        let lo = (u(q) + 0.95).max(if q == 0 && r.ts == 1 { e } else { 0.0 });
        let hi = (u(q + 1) - 0.95).min(if q == n - 1 && r.te == 1 { r.l - e } else { r.l });
        Some(Ent { r: i, c: (lo + hi) / 2.0, skip: None, l0: lo - 0.95, l1: hi + 0.95, hood: 0.0 })
    }
    /// GROUND 1: a lobby behind the legs on three broad steps.
    fn lobby(&mut self, rs: &[Run], own: &Set, ent: &mut Option<Ent>, flr: f64) {
        let zs = self.zs();
        if self.m.l == 2 { for r in rs { self.strip(r, &[(1.04, 0.05, ""), (1.04, 0.15, "Cast"), (0.24, 0.45, "Cast"), (0.0, 0.45, "Cast")], [false; 2], Ends::Mitre) } }
        else { for (w, z) in [(0.28, 0.45), (0.66, 0.30), (1.04, 0.15)] { for r in rs { self.strip(r, &[(w, 0.0, ""), (w, z, "Cast"), ((w - 0.42).max(0.0), z, "Cast")], [false; 2], Ends::Mitre) } } }
        self.plate(&own.with(&self.tow), flr, "Pave", 0.0, true, own);
        // a wing one bay wide has glass on both its sides too
        let least = rs.iter().filter(|r| r.n > 1 || r.ts == 1 && r.te == 1).map(|r| r.l).fold(f64::INFINITY, f64::min);
        let rec = 2.9f64.min(least * 0.30);
        for (i, r) in rs.iter().enumerate() {
            let (a, b) = (if r.tw[0] { -0.25 } else { rec * r.ts as f64 }, if r.tw[1] { r.l + 0.25 } else { r.l - rec * r.te as f64 }); // it meets the next side's glass
            for (end, u) in [(false, a), (true, b)] { // beside the shaft it turns in to the shaft's flank
                if !r.tw[end as usize] { continue }
                let (p, q) = (r.p2(u, -rec), r.p2(u, 0.0));
                let v = if end { Run::wall(p, q) } else { Run::wall(q, p) };
                self.pane(&v, "Shop", 0.0, v.l, 0.0, flr, zs);
                self.slab(&v, "Frame", 0.0, v.l, 0.0, 0.10, flr, flr + 0.3, "n");
                self.slab(&v, "Frame", 0.0, v.l, 0.0, 0.18, flr + 3.1, flr + 3.3, "nu");
                self.slab(&v, "Frame", v.l / 2.0 - 0.055, v.l / 2.0 + 0.055, -0.02, 0.14, flr, zs, "");
            }
            let mut parts = vec![(a, b)];
            let mine = ent.filter(|e| e.r == i);
            if let Some(mut e) = mine {
                let c = e.c;
                let hw = ((e.l1 - e.l0) / 2.0 - 0.95).min(3.6);
                parts = vec![(a, c - hw), (c + hw, b)];
                let zc = (zs - 0.45).min(flr + 4.0);
                self.doors.insert(0, r.p2(c, -rec + 0.3));
                e.hood = ((e.l1 - e.l0) / 2.0 - 1.15).min(3.3);
                *ent = Some(e);
                let zh = (flr + 3.35).min(zs - 0.85);
                if self.m.l > 0 {
                    self.pane(r, "Shop", c - hw, c + hw, -rec, zc, zs);
                    self.on(r, "Lit~", [c - hw, c + hw, c + hw, c - hw], -rec, flr, -rec, zc);
                    if self.m.l == 1 { self.canopy(r, c, e.hood, -rec + 0.1, 1.62, zh) } else { self.slab(r, "Cast", c - e.hood, c + e.hood, -rec + 0.1, 1.62, zh, zh + 0.6, "") }
                }
                if self.m.l == 0 {
                let depth = if r.k == 0 { self.ny as f64 * self.py } else { self.nx as f64 * self.px };
                let dp = 1.7f64.min(depth / 2.0 - rec - 0.5).max(0.8);
                self.litroom(r, c - hw, c + hw, -rec, dp, flr, zc, "Pave", None);
                self.pane(r, "Shop", c - hw, c + hw, -rec, zc, zs);
                self.slab(r, "Soffit", c - hw * 0.55, c + hw * 0.55, -rec - dp, -rec - dp + 0.1, flr, zc - 0.5, "");
                self.slab(r, "Cast", c - 1.3, c + 1.3, -rec - dp + 0.35, -rec - dp + 0.95, flr, flr + 1.1, "");
                for q in -1..2 {
                    let u = c + q as f64 * hw * 0.6;
                    let p = r.p2(u, -rec - dp * 0.5);
                    self.lathe("Glow", p[0], p[1], zc - 0.9, &[[0.10, 0.0], [0.22, 0.12], [0.10, 0.4]], 6, 0.0, true);
                    self.slab(r, "Frame", u - 0.02, u + 0.02, -rec - dp * 0.5 - 0.02, -rec - dp * 0.5 + 0.02, zc - 0.5, zc, "");
                }
                let k = 2 * rnd(hw / 1.5).max(1);
                for e in 0..=k { let u = c - hw + e as f64 * 2.0 * hw / k as f64; if (u - c).abs() > 0.9 { self.slab(r, "Frame", u - 0.07, u + 0.07, -rec - 0.06, -rec + 0.16, flr, zs, "k") } }
                self.slab(r, "Frame", c - hw, c + hw, -rec - 0.04, -rec + 0.18, zc - 0.1, zc + 0.1, "nu");
                self.door(r, c, -rec, flr, false);
                self.canopy(r, c, e.hood, -rec + 0.1, 1.62, zh);
                }
            }
            for (a, b) in parts {
                if b - a < 0.1 { continue }
                let k = rnd((b - a) / 1.55).max(1);
                self.pane(r, "Shop", a, b, -rec, flr, zs);
                for e in 0..=k { let u = (a + e as f64 * (b - a) / k as f64).max(a + 0.06).min(b - 0.06); self.slab(r, "Frame", u - 0.055, u + 0.055, -rec - 0.02, -rec + 0.14, flr, zs, "") }
                self.slab(r, "Frame", a, b, -rec, -rec + 0.10, flr, flr + 0.3, "n");
                self.slab(r, "Frame", a, b, -rec, -rec + 0.18, flr + 3.1, flr + 3.3, "nu");
            }
            if mine.is_none() && r.k < 2 && r.n >= 3 { let at = spans(r); let q = (at.len() - 2) / 2; let u = (at[q] + at[q + 1]) as f64 / 2.0 * r.b; self.doors.push(r.p2(u, -rec + 0.5)); self.door(r, u, -rec + 0.1, flr, true) }
        }
        self.area += (own.len() as f64 * self.px * self.py - rs.iter().map(|r| r.l).sum::<f64>() * rec).max(0.0) * self.g as f64;
    }
    /// A real shop: stall riser, large panes, a set back doorway, a lit room with shelves or a counter, a sign board, an
    /// awning on two bays in three.
    fn shop(&mut self, r: &Run, a: f64, b: f64, kk: i32) {
        let (w, hd, wd, z, zs) = (-0.75, 3.4, b - a, 0.05, self.zs());
        let (ma, mb) = if kk % 2 == 1 { ("Awn", "Sign") } else { ("Sign", "Awn") };
        let (big, c) = (wd >= 2.3, (a + b) / 2.0);
        let dc = if wd > 5.6 && kk % 3 == 1 { c } else if kk % 2 == 1 { a + 0.72 } else { b - 0.72 };
        if big && r.k < 2 { self.doors.push(r.p2(dc, w + 0.1)) }
        // the sign band, with a raised board on it for the tenant's name
        let q = (wd * 0.32).min(1.8);
        if self.m.l == 2 {
            self.on(r, ma, [a, b, b, a], w + 0.30, hd + 0.10, w + 0.30, hd + 0.92);
            self.on(r, mb, [c - q, c + q, c + q, c - q], w + 0.36, hd + 0.26, w + 0.36, hd + 0.76);
            self.on(r, ma, [a, b, b, a], w + 0.30, hd + 0.92, w, hd + 0.92);
        } else {
        self.slab(r, ma, a, b, w, w + 0.30, hd + 0.10, hd + 0.92, "u");
        self.slab(r, mb, c - q, c + q, w + 0.30, w + 0.40, hd + 0.26, hd + 0.76, "u");
        }
        if q >= 0.8 { let p = r.p2(c, w + 0.40); self.boards.push(Board { x: p[0], y: p[1], z: hd + 0.51, face: r.o[1].atan2(r.o[0]), w: 2.0 * q, h: 0.5 }) }
        if self.m.l > 0 {
            if self.m.l == 1 { self.on(r, "Cast", [a, b, b, a], w + 0.08, z, w + 0.08, 0.5); self.on(r, "Cast", [a, b, b, a], w + 0.08, 0.5, w, 0.5); if big { self.on(r, "Frame", [dc - 0.6, dc + 0.6, dc + 0.6, dc - 0.6], w + 0.14, z, w + 0.14, 2.5) }
                self.on(r, "Frame", [a, b, b, a], w + 0.12, hd - 0.5, w + 0.12, hd + 0.1);
            }
            self.on(r, "Shop~", [a, b, b, a], w, if self.m.l == 1 { 0.5 } else { z }, w, hd + 0.1);
            self.pane(r, if zs - hd > 1.2 { "Shop" } else { "Lit~" }, a, b, w, hd + 0.92, zs);
            if kk % 3 != 2 { self.awning(r, a + 0.02, b - 0.02, ma) }
            return;
        }
        let mut dice = { let p = r.p2(a, 0.0); Dice::at(p[0], p[1], kk as f64) };
        let mut dep = 1.5;
        let (mut a_, mut b_) = (if r.ts == 1 { a.max(2.28) } else { a }, if r.te == 1 { b.min(r.l - 2.28) } else { b });
        if b_ - a_ < 1.0 { dep = 0.5; a_ = a; b_ = b }
        let rd = 0.9f64.min(dep - 0.03);
        self.litroom(r, a, b, w, dep, z, hd, "Soffit", Some((a_, b_)));
        if big {
            for u in [dc - 0.56, dc + 0.56] { self.slab(r, "Splay", u - 0.05, u + 0.05, w - rd, w, z, 2.5, ""); self.slab(r, "Frame", u - 0.06, u + 0.06, w, w + 0.10, z, 2.56, "k") }
            self.slab(r, "Frame", dc - 0.62, dc + 0.62, w - rd, w + 0.10, 2.44, 2.60, "u");
            self.on(r, "Lit", [dc - 0.5, dc + 0.5, dc + 0.5, dc - 0.5], w - rd + 0.02, 0.85, w - rd + 0.02, 2.44);
            self.slab(r, "Soffit", dc - 0.5, dc + 0.5, w - rd + 0.02, w - rd + 0.07, z, 0.85, "n");
            self.slab(r, "Glow", dc + 0.28, dc + 0.35, w - rd + 0.04, w - rd + 0.12, 0.95, 1.7, "u");
            self.slab(r, "Cast", dc - 0.5, dc + 0.5, w - rd + 0.02, w + 0.12, z, 0.13, "n");
            for u in [dc - 0.44, dc + 0.44] { self.slab(r, "Frame", u - 0.06, u + 0.06, w - rd + 0.02, w - rd + 0.1, z, 2.44, "") }
        }
        for (p, q) in if big { vec![(a, dc - 0.62), (dc + 0.62, b)] } else { vec![(a, b)] } {
            if q - p < 0.25 { continue }
            self.slab(r, "Cast", p, q, w - 0.16, w + 0.08, z, 0.50, "");
            self.slab(r, "Frame", p, q, w - 0.18, w + 0.12, 0.50, 0.58, "n");
            let k = rnd((q - p) / 2.1).max(1);
            for e in 0..=k { let u = (p + (q - p) * e as f64 / k as f64).max(p + 0.05).min(q - 0.05); self.slab(r, "Frame", u - 0.05, u + 0.05, w - 0.05, w + 0.07, 0.58, hd, "k") }
            let n = (((q - p) / 1.1) as i32).max(1);
            for e in 0..n { // the window display
                if self.vast && e % if self.huge { 4 } else { 2 } != 0 { continue }
                let u = p + (q - p) * (e as f64 + 0.5) / n as f64;
                let (h, g) = (dice.u(0.35, 0.95), dice.of(&GOODS));
                self.slab(r, g, u - 0.27, u + 0.27, w - 0.62f64.min(dep - 0.05), w - 0.2, 0.5, 0.5 + h, "");
            }
            self.slab(r, "Soffit", p, q, w - 0.7f64.min(dep - 0.03), w - 0.16, 0.40, 0.5, "n");
        }
        let (d, deep) = (w - dep, dep > 1.0);
        if kk % 2 == 1 || wd < 3.0 || !deep {
            for zz in [1.0, 1.75, 2.5] {
                self.slab(r, "Soffit", a_ + 0.1, b_ - 0.1, d, d + if deep { 0.36 } else { 0.2 }, zz, zz + 0.07, "nu");
                let n = (((b_ - a_ - 0.2) / 0.8) as i32).max(1);
                for e in 0..n {
                    if dice.f() >= 0.85 || self.vast && e % if self.huge { 4 } else { 2 } != 0 { continue }
                    let u = a_ + 0.1 + (b_ - a_ - 0.2) * (e as f64 + 0.5) / n as f64;
                    let (h, g) = (dice.u(0.28, 0.55), dice.of(&GOODS));
                    self.slab(r, g, u - 0.28, u + 0.28, d, d + if deep { 0.3 } else { 0.16 }, zz + 0.07, zz + h, "");
                }
            }
        } else {
            self.slab(r, "Soffit", a_ + 0.3, b_ - 0.3, d, d + 0.12, 0.05, 2.6, "");
            self.slab(r, "Cast", a_ + 0.5, b_ - 0.5, d + 0.3, d + 0.8, 0.05, 1.15, "");
            for e in 0..3 { let p = r.p2(a_ + (b_ - a_) * (e + 1) as f64 / 4.0, d + 0.62); self.lathe("Glow", p[0], p[1], 2.35, &[[0.08, 0.0], [0.2, 0.1], [0.08, 0.34]], 6, 0.0, true) }
        }
        self.slab(r, "Frame", a, b, w - 0.05, w + 0.14, hd - 0.08, hd + 0.08, "nu");
        if zs - hd > 1.2 {
            self.pane(r, "Shop", a, b, w, hd + 0.92, zs);
            let k = rnd(wd / 1.6).max(1);
            for e in 0..=k { let u = (a + wd * e as f64 / k as f64).max(a + 0.06).min(b - 0.06); self.slab(r, "Frame", u - 0.055, u + 0.055, w, w + 0.14, hd + 0.92, zs, "") }
        } else { self.pane(r, "Lit", a, b, w, hd + 0.92, zs) }
        if kk % 3 != 2 { self.awning(r, a + 0.02, b - 0.02, ma) }
        else if wd > 1.4 { // no awning here: a hanging sign, and two lamps over the board
            let u = if big { dc + if dc < c { 0.95 } else { -0.95 } } else { c };
            self.slab(r, "Frame", u - 0.03, u + 0.03, w + 0.3, w + 1.35, hd + 0.02, hd + 0.08, "uk");
            self.slab(r, ma, u - 0.05, u + 0.05, w + 0.5, w + 1.3, hd - 0.72, hd - 0.02, "uk");
            for e in [-0.25, 0.25] {
                self.slab(r, "Frame", c + e * wd - 0.03, c + e * wd + 0.03, w + 0.3, w + 0.75, hd + 1.0, hd + 1.05, "uk");
                self.slab(r, "Glow", c + e * wd - 0.12, c + e * wd + 0.12, w + 0.6, w + 0.8, hd + 0.9, hd + 1.0, "uk");
            }
        }
    }
    fn awning(&mut self, r: &Run, a: f64, b: f64, m: &str) {
        let w = -0.75;
        let (zh, zl, wa, wb) = (3.42, 2.93, w + 0.10, w + 1.2);
        self.on(r, m, [a, b, b, a], wb, zl, wa, zh);
        self.on(r, m, [a, b, b, a], wb, zl - 0.26, wb, zl);
        if self.m.l == 0 {
            self.on(r, m, [a, b, b, a], wa, zh - 0.06, wb, zl - 0.06);
            self.on(r, m, [b, a, a, b], wb - 0.03, zl - 0.26, wb - 0.03, zl - 0.05);
        }
        for (u, rv) in &[(b, false), (a, true), (b - 0.03, true), (a + 0.03, false)][..[4, 2, 0][self.m.l as usize]] {
            let (u, rv) = (*u, *rv);
            let mut q = [r.p(u, wb, zl - 0.26), r.p(u, wa, zl + 0.1), r.p(u, wa, zh), r.p(u, wb, zl)];
            if rv { q.reverse() }
            self.m.poly(m, &q);
        }
    }
    /// GROUND 2: shops between the legs.
    fn shops(&mut self, rs: &[Run], own: &Set) {
        let (mut kk, zs) = (0, self.zs());
        for r in rs {
            let at: Vec<f64> = spans(r).iter().map(|q| *q as f64 * r.b).collect();
            let n = at.len() - 1;
            let mut prev = if r.ts == 1 { 0.75 } else if r.ts == 0 { 0.0 } else if r.tw[0] { -1.6 } else { -0.76 };
            for q in 0..n {
                let mut a = at[q] + if q > 0 { 0.95 } else if r.ts == 1 { 1.3 } else { 0.12 };
                let mut b = at[q + 1] - if q < n - 1 { 0.95 } else if r.te == 1 { 1.3 } else { 0.12 };
                if self.g == 2 && r.te >= 0 && r.ts >= 0 { a += 0.05; b -= 0.05 }
                if b - a < 1.0 { continue }
                self.on(r, "Cast", [prev, a, a, prev], -0.75, 0.0, -0.75, zs);
                prev = b;
                self.shop(r, a, b, kk);
                kk += 1;
            }
            let e = if r.te == 1 { r.l - 0.75 } else if r.te == 0 { r.l } else { r.l + if r.tw[1] { 1.6 } else { 0.76 } };
            self.on(r, "Cast", [prev, e, e, prev], -0.75, 0.0, -0.75, zs);
            for (end, u) in [(false, -0.25), (true, r.l + 0.25)] { // the slot behind the shaft is closed
                if !r.tw[end as usize] { continue }
                let (p, q) = (r.p2(u, -0.75), r.p2(u, 0.0));
                let v = if end { Run::wall(p, q) } else { Run::wall(q, p) };
                self.on(&v, "Cast", [0.0, v.l, v.l, 0.0], 0.0, 0.0, 0.0, zs);
            }
        }
        self.area += (own.len() as f64 * self.px * self.py - rs.iter().map(|r| r.l).sum::<f64>() * 0.75) * self.g as f64;
    }
    /// The bright lobby of the open plaza: a lit room behind bronze bars, timber above.
    fn plazalobby(&mut self, p: &[V2], z: f64, zt: f64) {
        let zc = z + 3.3;
        for i in 0..4 {
            let w = Run::wall(p[i], p[(i + 1) % 4]);
            let (k, dn, front) = (rnd(w.l / 1.6).max(2), 1f64.min(w.l * 0.3), i < 2);
            if front && w.l > 3.6 { let at = i.min(self.doors.len()); self.doors.insert(at, w.p2(w.l / 2.0, 0.3)) }
            if self.m.l > 0 {
                self.on(&w, "Lit~", [0.0, w.l, w.l, 0.0], 0.0, z, 0.0, zc);
                self.on(&w, "Soffit", [0.0, w.l, w.l, 0.0], 0.0, zc, 0.0, zt);
                self.slab(&w, "Frame", -0.1, w.l + 0.1, -0.02, 0.22, zc - 0.1, zc + 0.2, "");
                if front && w.l > 3.6 { self.door(&w, w.l / 2.0, 0.10, z, true) }
                continue;
            }
            self.on(&w, "Lit", [dn, w.l - dn, w.l - dn, dn], -dn, z, -dn, zc);
            self.on(&w, "Glow", [dn, w.l - dn, w.l, 0.0], -dn, zc, 0.0, zc);
            self.pane(&w, "Soffit", 0.0, w.l, 0.0, zc, zt);
            let m = rnd(w.l / 0.8).max(1);
            for e in 1..m { let u = e as f64 * w.l / m as f64; self.slab(&w, "Splay", u - 0.05, u + 0.05, 0.0, 0.07, zc + 0.2, zt, "") }
            for e in 0..=k { let u = (e as f64 * w.l / k as f64).max(0.07).min(w.l - 0.07); self.slab(&w, "Frame", u - 0.055, u + 0.055, -0.08, 0.14, z, zc, "k") }
            self.slab(&w, "Frame", 0.0, w.l, -0.06, 0.10, z, z + 0.3, "nk");
            self.slab(&w, "Frame", -0.1, w.l + 0.1, -0.02, 0.18, zc - 0.1, zc + 0.2, "u");
            if front && w.l > 3.6 { self.door(&w, w.l / 2.0, 0.10, z, true) }
            let q = rnd(w.l / 3.2).max(1);
            for e in 0..q {
                if q % 2 == 1 && e == q / 2 && front { continue }
                let u = (e as f64 + 0.5) * w.l / q as f64;
                self.slab(&w, "Soffit", u - 0.8, u + 0.8, -dn, -dn + 0.06, z + 0.9, z + 2.5, "");
            }
        }
    }
    /// Still water in a precast rim, with two folded blades standing in it.
    fn sculpture(&mut self, x: f64, y: f64, s: f64) {
        let q = 1.55 * s;
        let i = q - 0.28;
        self.m.bx("Cast", x - q, y - q, 0.05, x + q, y + q, 0.45, "bt");
        for b in [[-q, -q, q, -i], [-q, i, q, q], [-q, -i, -i, i], [i, -i, q, i]] { self.m.quad("Cast", [x + b[0], y + b[1], 0.45], [x + b[2], y + b[1], 0.45], [x + b[2], y + b[3], 0.45], [x + b[0], y + b[3], 0.45]) }
        for (a, b) in [((-i, i), (i, i)), ((-i, -i), (-i, i)), ((i, -i), (-i, -i)), ((i, i), (i, -i))] { self.m.quad("Cast", [x + a.0, y + a.1, 0.3], [x + b.0, y + b.1, 0.3], [x + b.0, y + b.1, 0.45], [x + a.0, y + a.1, 0.45]) }
        self.flat("Water", [x - i, y - i, x + i, y + i], 0.33);
        if self.m.l == 2 { return }
        for (dx, dy, h, t) in [(-0.35, 0.1, 3.3 * s, 0.4), (0.4, -0.15, 2.3 * s, 2.2)] {
            let ring = |k: f64, r: f64, t: f64| -> Vec<V2> { (0..3).map(|e| { let v: f64 = t + 2.0 * PI * e as f64 / 3.0; [x + dx * k + r * s * v.cos(), y + dy * k + r * s * v.sin()] }).collect() };
            let (a, b, c) = (ring(1.0, 0.42, t), ring(0.6, 0.75, t + 0.7), ring(0.3, 0.16, t + 1.3));
            self.m.loft("Awn", &a, &b, 0.33, 0.33 + h * 0.45);
            self.m.loft("Awn", &b, &c, 0.33 + h * 0.45, 0.33 + h);
            let p: Vec<V3> = c.iter().map(|e| at(*e, 0.33 + h)).collect();
            self.m.poly("Awn", &p);
        }
    }
    fn street(&mut self) {
        let (zg, zs, own) = (self.zg(), self.zs(), self.occ(self.g));
        let s0 = own.with(&self.tow);
        let rs = self.runs(&s0, &own);
        let flr = if self.gr == 1 { 0.45 } else { 0.05 };
        let (hw, hd) = (self.w / 2.0, self.d / 2.0);
        self.m.prism("Pave", &rect(-hw, -hd, hw, hd), 0.0, 0.05, Some("Pave"), None);
        let mut ent = if self.gr == 1 { self.entrance(&rs) } else { None };
        self.legs(&s0, &own, flr, zg, false, ent.and_then(|e| e.skip));
        match self.gr {
            1 => self.lobby(&rs, &own, &mut ent, flr),
            2 => self.shops(&rs, &own),
            _ => { // open plaza: a small bright lobby round the core, water and a sculpture in the open corner bay
                let [i0, j0, i1, j1] = own.bbox();
                let q = 1.9f64.min(((i1 - i0).min(j1 - j0) as f64 - 0.9) / 2.0);
                let l = [self.gx(i0) + q * self.px, self.gy(j0) + q * self.py, self.gx(i1) - q * self.px, self.gy(j1) - q * self.py];
                self.plazalobby(&rect(l[0], l[1], l[2], l[3]), 0.05, zs);
                self.area += (l[2] - l[0]) * (l[3] - l[1]) * self.g as f64;
                let (x, y) = ((l[2] + self.gx(i1) - 1.35) / 2.0, (l[1] + self.gy(j0) + 1.35) / 2.0);
                let e = ((self.gx(i1) - 1.35 - l[2]) / 2.0).min((l[1] - self.gy(j0) - 1.35) / 2.0);
                if e > 1.0 { self.sculpture(x, y, ((e + 0.35) / 1.55).min(1.0)) }
            }
        }
        if self.gr != 1 && self.m.l < 2 { // joints in the paving on the bay lines
            for i in 0..=self.nx { let x = self.gx(i); self.flat("Gravel", [x - 0.07, -hd, x + 0.07, hd], 0.06) }
            for j in 0..=self.ny { let y = self.gy(j); self.flat("Gravel", [-hw, y - 0.07, hw, y + 0.07], 0.075) }
        }
        if self.gr == 2 { return }
        for (i, r) in rs.iter().enumerate() { // beds and seats between the legs
            let at = spans(r);
            for q in 0..at.len() - 1 {
                let (a, b) = (at[q] as f64 * r.b, at[q + 1] as f64 * r.b);
                let c = (a + b) / 2.0;
                let mid = q == (at.len() - 2) / 2 && r.k < 2;
                if self.gr == 1 && (ent.is_some_and(|e| e.r == i && (c - e.c).abs() < e.hood + 1.6) || mid && at.len() < 6) || r.ts == -1 && a < 0.1 || b - a < 4.0 { continue }
                let bx = |u0: f64, u1: f64, w0: f64, w1: f64| { let (p, q) = (r.p2(u0, w0), r.p2(u1, w1)); [p[0].min(q[0]), p[1].min(q[1]), p[0].max(q[0]), p[1].max(q[1])] };
                if self.gr == 1 { let b = bx(c - 1.2, c + 1.2, -0.95, -0.05); self.planter(b[0], b[1], b[2], b[3], flr, 0.45, 0.7) }
                else if (q + r.k) % 2 == 0 {
                    let b = bx(c - 1.3, c + 1.3, -1.5, -0.1);
                    self.planter(b[0], b[1], b[2], b[3], 0.05, 0.5, 0.8);
                } else { let b = bx(c - 1.3, c + 1.3, -1.1, -0.5); self.bench(b[0], b[1], b[2], b[3], 0.05) }
            }
        }
    }
    // ------------------------------------------------------------------ terraces and the roof
    /// A terrace is a paved walk behind its planted edge, with a seat or a clipped bush now and then; the whole roof beside
    /// the shaft is free for the player's rooftop.
    fn tops(&mut self) -> Vec<Tray> {
        let n = self.n;
        for f in self.g + 1..n {
            let open = self.occ(f - 1).less(&self.occ(f)).less(&self.crown(f));
            for (i, j) in open.list() {
                if (f..n).any(|q| self.occ(q).has((i, j))) { continue }
                let (x, y, z) = (self.gx(i) + self.px / 2.0, self.gy(j) + self.py / 2.0 + 0.3, self.fz(f) + 0.02);
                match (i + 2 * j) % 6 { 1 => self.bench(x - 1.0, y, x + 1.0, y + 0.5, z), 4 => self.tub(x, y, z), _ => {} }
            }
        }
        let ([i0, j0, i1, j1], [ti0, tj0, ti1, tj1], g) = (self.crown(n).with(&self.tow).bbox(), self.tow.bbox(), 0.28);
        let c = [self.gx(i0) - g, self.gy(j0) - g, self.gx(i1) + g, self.gy(j1) + g];
        if self.tow.empty() { return vec![Tray { x0: c[0], y0: c[1], x1: c[2], y1: c[3], z: self.fz(n) + 0.02 }] }
        // the larger of the two rectangles the shaft in the corner leaves
        let a = if ti0 == i0 { [self.gx(ti1) + 0.1, c[1], c[2], c[3]] } else { [c[0], c[1], self.gx(ti0) - 0.1, c[3]] };
        let b = if tj0 == j0 { [c[0], self.gy(tj1) + 0.1, c[2], c[3]] } else { [c[0], c[1], c[2], self.gy(tj0) - 0.1] };
        let of = |q: &[f64; 4]| (q[2] - q[0]) * (q[3] - q[1]);
        let q = if of(&b) > of(&a) { b } else { a };
        if (q[2] - q[0]).min(q[3] - q[1]) < 2.9 { return vec![] }
        vec![Tray { x0: q[0], y0: q[1], x1: q[2], y1: q[3], z: self.fz(n) + 0.02 }]
    }
}
