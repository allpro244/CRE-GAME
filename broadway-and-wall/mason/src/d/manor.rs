//! GARDEN BALCONIES, after Manhattan House, New York (Skidmore, Owings and Merrill with Mayer and Whittlesey, 1951): calm
//! walls of glazed brick, wide windows in ribbons, stacks of broad balconies that turn the corners, gardens between the
//! wings and on every lower roof, a pavilion under a curved roof on top. Everything stands on one grid of bays; a cell of
//! the grid is so many storeys high, and walls, corners, roofs and yards are read off that.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const GH: f64 = 4.2; // the ground floor
const PV: f64 = 0.1; // the top of the paving
const PAR: f64 = 0.85; // parapet
const TH: f64 = 0.3; // its thickness
const REC: f64 = 0.26; // how deep glass sits
const SILL: f64 = 0.8;
const HEAD: f64 = 2.85;
const MS: f64 = 1.15; // from the lot line to the wall: south, east, the two others
const ME: f64 = 0.95;
const MB: f64 = 0.4;
const DEP: f64 = 1.5; // a balcony's depth on the south, on the east
const DE2: f64 = 1.3;
type Rect4 = (i32, i32, i32, i32); // i0, i1, j0, j1
/// along, outward: south, east, north, west
const DIRS: [([i32; 2], [i32; 2]); 4] = [([1, 0], [0, -1]), ([0, 1], [1, 0]), ([-1, 0], [0, 1]), ([0, -1], [-1, 0])];
const BUSH: [V2; 3] = [[0.92, 0.0], [1.04, 0.42], [0.58, 0.88]];

/// Chance for one piece, seeded by where it stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
impl Dice {
    fn at(p: V3) -> Dice { let mut d = Dice(p.iter().fold(9, |h, v| (h ^ ((v * 50.0).round() as i64 as u64)).wrapping_mul(0x0000_0100_0000_01b3).rotate_left(23))); d.f(); d }
    fn f(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn u(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.f() }
    fn n(&mut self, k: usize) -> usize { ((self.f() * k as f64) as usize).min(k.max(1) - 1) }
    fn of<T: Copy>(&mut self, s: &[T]) -> T { s[self.n(s.len())] }
}
fn rnd(x: f64) -> i32 { round_even(x) as i32 }
/// The height of a floor's own level.
fn zf(f: i32) -> f64 { if f < 1 { PV } else { GH + FL * (f - 1) as f64 } }

/// A wall in its own measures: u along it, o out of it, z up.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall {
    fn at(&self, u: f64, o: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o, z] }
}
/// What a bay of wall is: a ribbon window, glass doors onto a balcony, a window over a coloured panel, one smaller window,
/// the blank brick of the stair with its strip of glass.
#[derive(Clone, Copy, PartialEq, Debug)]
enum K { Ribbon, Door, Panel, Single, Stair }
/// A straight stretch of wall: its cells in order, where each begins, from which floor to which it shows.
struct Run { di: usize, w: Wall, c: Vec<(i32, i32)>, us: Vec<f64>, lo: Vec<i32>, hi: Vec<i32>, k: Vec<K> }
/// A stack of balconies on a run, in its measures; `wrap`: how far it goes round the corner at its right end.
struct Stack { run: usize, a: f64, b: f64, lo: i32, hi: i32, wrap: f64, dep: f64, d2: f64, tone: usize }

struct B<'a> {
    m: &'a mut Mesh, info: Info, ways: Vec<(u8, V2)>, t: Dice,
    w: f64, d: f64, n: i32, sh: u8, gr: u8,
    xs: Vec<f64>, ys: Vec<f64>, nx: i32, ny: i32, h: Vec<i32>,
    runs: Vec<Run>, stacks: Vec<Stack>,
    tower: Option<Rect4>,
    /// 0 an ordinary building, 1 a big one, 2 a very big one: the more there is of it, the less each window gets
    busy: u8,
    /// where people go in: run, cell on it
    entry: Option<(usize, usize)>,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    for s in ["Green", "Green2", "Bloom", "GreenF"] { m.soft.push(s.into()) }
    let mut b = B {
        m, info: Info::default(), ways: vec![], t: Dice::at([lot.w, lot.d, lot.floors as f64]),
        w: lot.w, d: lot.d, n: lot.floors.max(1) as i32, sh: lot.shape, gr: lot.ground,
        xs: vec![], ys: vec![], nx: 0, ny: 0, h: vec![], runs: vec![], stacks: vec![], tower: None, busy: 0, entry: None,
    };
    b.mass();
    b.find_runs();
    b.choose();
    let bays: i32 = b.runs.iter().map(|r| (0..r.c.len()).map(|k| r.hi[k] - r.lo[k]).sum::<i32>()).sum();
    b.busy = if bays > 760 { 2 } else if bays > 330 { 1 } else { 0 };
    for r in 0..b.runs.len() { b.wall(r) }
    for s in 0..b.stacks.len() { b.stack(s) }
    b.roofs();
    b.ground();
    b.ways.sort_by_key(|w| w.0);
    b.info.doors = b.ways.iter().map(|w| w.1).collect();
    b.info.area = b.area();
    b.info.pave = PV;
    b.info
}

/// Bay lines: each piece of the length is cut into whole bays of its own.
fn lines(from: f64, seg: &[f64]) -> (Vec<f64>, Vec<i32>) {
    let (mut out, mut ends, mut x) = (vec![from], vec![0], from);
    for s in seg {
        let n = rnd(s / 3.9 - 0.06).max(1);
        for k in 1..=n { out.push(x + s * k as f64 / n as f64) }
        x += s;
        ends.push(out.len() as i32 - 1);
    }
    (out, ends)
}

impl B<'_> {
    // ---------------------------------------------------------------- the massing
    fn hh(&self, i: i32, j: i32) -> i32 { if i >= 0 && i < self.nx && j >= 0 && j < self.ny { self.h[(i * self.ny + j) as usize] } else { -1 } }
    fn raise(&mut self, q: Rect4, lv: i32) { for i in q.0.max(0)..q.1.min(self.nx) { for j in q.2.max(0)..q.3.min(self.ny) { let e = &mut self.h[(i * self.ny + j) as usize]; *e = (*e).max(lv) } } }
    fn grid(&mut self, sx: &[f64], sy: &[f64]) -> (Vec<i32>, Vec<i32>) {
        let (x, a) = lines(-self.w / 2.0 + MB, sx);
        let (y, b) = lines(-self.d / 2.0 + MS, sy);
        (self.nx, self.ny) = (x.len() as i32 - 1, y.len() as i32 - 1);
        (self.xs, self.ys) = (x, y);
        self.h = vec![0; (self.nx * self.ny) as usize];
        (a, b)
    }
    fn mass(&mut self) {
        let (lx, ly, n) = (self.w - MB - ME, self.d - MS - MB, self.n);
        match self.sh { 1 => self.wings(lx, ly, n), 2 => self.slabs(lx, ly, n), _ => self.terraces(lx, ly, n) }
        // shops fill the front of the lot: a garden behind the street line stands on their roof
        if self.gr == 2 && n > 2 {
            for q in self.rects(0) { if q.2 == 0 || q.1 == self.nx { self.raise(q, 1) } }
        }
    }
    /// A slab along the back, wings to the street, gardens between them. A long lot has wings behind the slab as well.
    fn wings(&mut self, lx: f64, ly: f64, n: i32) {
        let (west, big) = (self.t.f() < 0.65, self.t.f());
        let drop = if n < 3 { 0 } else if n < 9 { 1 } else if n < 16 { 2 } else { 3 };
        if lx < 11.5 && ly > 10.0 { // a narrow lot: the slab along its west side, the wings and gardens to the east street
            let k = rnd(ly / 15.0).max(1);
            let g = cl(ly * 0.28, 4.2, if k > 1 { 4.8 } else { 5.6 });
            let wing = (ly - g * k as f64) / (k + 1) as f64;
            let more = if k == 1 && wing > 4.0 { (big - 0.5) * 1.6 } else { 0.0 }; // the two are not always as wide
            let mut sy = vec![wing + more];
            for q in 0..k { sy.push(g); sy.push(if q == 0 { wing - more } else { wing }) }
            let (x, y) = self.grid(&[lx * 0.48, lx * 0.52], &sy);
            self.raise((0, x[1], 0, self.ny), n);
            for q in (0..sy.len()).step_by(2) { self.raise((x[1], x[2], y[q], y[q + 1]), n - drop) }
            return;
        }
        let sx: Vec<f64> = if lx < 11.5 { let g = lx * 0.42; if west { vec![lx - g, g] } else { vec![g, lx - g] } }
            else if lx < 28.0 { let g = cl(lx * 0.34, 4.5, 9.0); vec![(lx - g) / 2.0, g, (lx - g) / 2.0] }
            else { let g = cl(lx * 0.2, 5.6, 11.0); let k = (lx - 2.0 * g) / 3.0; vec![k, g, k, g, k] };
        let deep = ly > 34.0;
        let slab = if deep { cl(ly * 0.26, 10.0, 13.0) } else { cl(ly * 0.5, 4.2, 12.5) };
        let sy: Vec<f64> = if deep { vec![(ly - slab) * 0.54, slab, (ly - slab) * 0.46] } else { vec![ly - slab, slab] };
        let (x, y) = self.grid(&sx, &sy);
        self.raise((0, self.nx, y[1], y[2]), n);
        for k in 0..sx.len() {
            let wing = if sx.len() == 2 { (k == 0) == west } else { k % 2 == 0 };
            if wing { self.raise((x[k], x[k + 1], 0, y[1]), n - drop) }
            // behind, the wings of a narrow lot change sides
            if deep && wing != (sx.len() == 2) { self.raise((x[k], x[k + 1], y[2], self.ny), n - drop) }
        }
    }
    /// Two to four slabs that slide past each other, each higher than the one before it.
    fn slabs(&mut self, lx: f64, ly: f64, n: i32) {
        let deep = ly >= lx * 0.85;
        let (la, lb) = if deep { (ly, lx) } else { (lx, ly) };
        let k = rnd(la / 12.5).clamp(2, 4);
        let slip = cl(lb * 0.26, (lb * 0.3).min(2.3), 8.0);
        let sa: Vec<f64> = (0..k).map(|_| la / k as f64).collect();
        let sb = [slip, lb - 2.0 * slip, slip];
        let (x, y) = if deep { self.grid(&sb, &sa) } else { self.grid(&sa, &sb) };
        let all = if k == 2 { if n >= 7 { 2 + self.t.n(2) as i32 } else { (n - 1).min(2 - (n < 5) as i32) } } else { rnd(n as f64 * 0.45).min(3 * (k - 1)).max((n > 1) as i32) };
        for q in 0..k {
            let hi = n - rnd((all * (k - 1 - q)) as f64 / (k - 1) as f64);
            if deep { // the first one stands at the west: the garden before the second is at the south east corner
                let i = if q % 2 == 0 { (0, x[2]) } else { (x[1], x[3]) };
                self.raise((i.0, i.1, y[q as usize], y[q as usize + 1]), hi);
            } else { // the lowest is the east one, and stands back
                let j = if q % 2 == 0 { (y[1], y[3]) } else { (0, y[2]) };
                let p = (k - 1 - q) as usize;
                self.raise((x[p], x[p + 1], j.0, j.1), hi);
            }
        }
    }
    /// The south side climbs back in whole bays, the north side is straight, a brick stair tower stands up at the back.
    fn terraces(&mut self, lx: f64, ly: f64, n: i32) {
        self.grid(&[lx], &[ly]);
        if self.nx < 2 { let (a, b) = (self.xs[0], self.xs[1]); self.xs = vec![a, (a + b) / 2.0, b]; self.nx = 2 }
        if self.nx == 2 { self.xs[1] = self.xs[0] + (self.xs[2] - self.xs[0]) * 0.57 } // the stair tower takes the narrower one
        if self.ny < 2 { let (a, b) = (self.ys[0], self.ys[1]); self.ys = vec![a, a + (b - a) * 0.42, b]; self.ny = 2 }
        let (nx, ny) = (self.nx, self.ny);
        self.h = vec![0; (nx * ny) as usize];
        let back = if ny < 4 { 1 } else { rnd(ny as f64 * 0.35).max(2) };
        let room = ny - back;
        let most = (n - if n > 3 { 2 } else { 1 }).max(0);
        let rise = ((most as f64 / room as f64).round() as i32).clamp(1, 3);
        let st = room.min(most / rise);
        // on a wide front one part is a step behind the other
        let cut = if nx >= 4 && room > st && st > 0 { let c = nx / 2 + self.t.n(2) as i32 * (nx % 2); Some(if self.t.f() < 0.5 { (c, nx) } else { (0, c) }) } else { None };
        for i in 0..nx {
            let late = cut.is_some_and(|c| i >= c.0 && i < c.1) as i32;
            for j in 0..ny {
                let r = if st == 0 { 0 } else if room > st { ((j - late).max(0) * st / (room - cut.is_some() as i32).max(1)).min(st) } else { j.min(st) };
                self.raise((i, i + 1, j, j + 1), if j >= room { n } else { n - (st - r) * rise });
            }
        }
        let i = nx - 1;
        self.tower = Some((i, i + 1, ny - 1 - (back > 2) as i32, ny - (back > 2) as i32));
    }
    fn at_tower(&self, i: i32, j: i32) -> bool { self.tower.is_some_and(|q| i >= q.0 && i < q.1 && j >= q.2 && j < q.3) }
    /// The flat roofs (or yards) at this level as whole bay rectangles, the largest first.
    fn rects(&self, lv: i32) -> Vec<Rect4> {
        let (nx, ny) = (self.nx, self.ny);
        let mut used = vec![false; (nx * ny) as usize];
        let free = |used: &[bool], i: i32, j: i32| self.hh(i, j) == lv && !used[(i * ny + j) as usize] && !self.at_tower(i, j);
        let mut out = vec![];
        loop {
            let (mut best, mut most) = (None, 0.0);
            for i0 in 0..nx { for j0 in 0..ny {
                let mut j1 = ny;
                for i in i0..nx {
                    let mut j = j0;
                    while j < j1 && free(&used, i, j) { j += 1 }
                    j1 = j;
                    if j1 == j0 { break }
                    let a = (self.xs[i as usize + 1] - self.xs[i0 as usize]) * (self.ys[j1 as usize] - self.ys[j0 as usize]);
                    if a > most + 0.01 { most = a; best = Some((i0, i + 1, j0, j1)) }
                }
            } }
            let Some(q) = best else { return out };
            for i in q.0..q.1 { for j in q.2..q.3 { used[(i * ny + j) as usize] = true } }
            out.push(q);
        }
    }
    fn area(&self) -> f64 {
        let mut a = 0.0;
        for i in 0..self.nx { for j in 0..self.ny { a += (self.xs[i as usize + 1] - self.xs[i as usize]) * (self.ys[j as usize + 1] - self.ys[j as usize]) * self.hh(i, j) as f64 } }
        a
    }
    // ---------------------------------------------------------------- reading the walls
    fn seen(&self, di: usize, i: i32, j: i32, f: i32) -> bool { let o = DIRS[di].1; self.hh(i, j) > f && self.hh(i + o[0], j + o[1]) <= f }
    /// What a cell's wall meets at floor f, on its left (-1) or right (1): 0 it goes on, 1 an outer corner, -1 an inner one.
    fn end(&self, di: usize, (i, j): (i32, i32), s: i32, f: i32) -> i32 {
        let d = DIRS[di].0;
        let p = (i + d[0] * s, j + d[1] * s);
        if self.seen(di, p.0, p.1, f) { 0 } else if self.hh(p.0, p.1) > f { -1 } else { 1 }
    }
    fn find_runs(&mut self) {
        for (di, (d, o)) in DIRS.iter().enumerate() {
            let (n, m) = if d[0] != 0 { (self.nx, self.ny) } else { (self.ny, self.nx) };
            for line in 0..m {
                let mut r: Vec<(i32, i32)> = vec![];
                for t in 0..=n {
                    let s = if d[0] + d[1] > 0 { t } else { n - 1 - t };
                    let (i, j) = if d[0] != 0 { (s, line) } else { (line, s) };
                    if t < n && self.hh(i, j) > self.hh(i + o[0], j + o[1]).max(0) { r.push((i, j)); continue }
                    if r.is_empty() { continue }
                    let c = std::mem::take(&mut r);
                    let (i, j) = (c[0].0 as usize, c[0].1 as usize);
                    let a = match di { 0 => [self.xs[i], self.ys[j]], 1 => [self.xs[i + 1], self.ys[j]], 2 => [self.xs[i + 1], self.ys[j + 1]], _ => [self.xs[i], self.ys[j + 1]] };
                    let mut us = vec![0.0];
                    for q in &c { let l = if di % 2 == 0 { self.xs[q.0 as usize + 1] - self.xs[q.0 as usize] } else { self.ys[q.1 as usize + 1] - self.ys[q.1 as usize] }; us.push(us[us.len() - 1] + l) }
                    let lo = c.iter().map(|q| self.hh(q.0 + o[0], q.1 + o[1]).max(0)).collect();
                    let hi = c.iter().map(|q| self.hh(q.0, q.1)).collect();
                    self.runs.push(Run { di, w: Wall { a, d: [d[0] as f64, d[1] as f64], o: [o[0] as f64, o[1] as f64] }, k: vec![K::Ribbon; c.len()], c, us, lo, hi });
                }
            }
        }
    }
    fn run_of(&self, di: usize, c: (i32, i32)) -> Option<(usize, usize)> { self.runs.iter().enumerate().find_map(|(r, q)| if q.di == di { q.c.iter().position(|p| *p == c).map(|k| (r, k)) } else { None }) }
    /// Which bay is what, and where the balconies hang.
    fn choose(&mut self) {
        let first = if self.n >= 9 { 2 } else { 1 }; // a tall one has a floor of plain windows over its base
        let mut taken: Vec<(usize, usize)> = vec![];
        for r in 0..self.runs.len() {
            let di = self.runs[r].di;
            let m = self.runs[r].c.len();
            if di > 1 { // the two quiet sides: windows over coloured panels now and then, small windows for kitchens and baths
                let off = Dice::at([self.w, self.d, r as f64]).n(3);
                for k in 0..m { self.runs[r].k[k] = if self.runs[r].us[k + 1] - self.runs[r].us[k] < 2.9 { K::Single } else if m < 2 || k % 3 == off { K::Panel } else if k % 3 == (off + 1) % 3 { K::Ribbon } else { K::Single } }
                continue;
            }
            if di == 0 {
                // piece by piece, where a piece is as high all along
                let hi = self.runs[r].hi.clone();
                let mut s0 = 0;
                while s0 < m {
                    let s1 = (s0..m).take_while(|k| hi[*k] == hi[s0]).last().unwrap() + 1;
                    if let Some(t) = self.south(r, s0, s1, first) { taken.push(t) }
                    s0 = s1;
                }
            } else {
                let mut k = if taken.iter().any(|t| t.0 == r) { 3 } else if m > 2 { 1 } else { m as i32 - 1 };
                while k < m as i32 {
                    let c = self.runs[r].c[k as usize];
                    let inner = self.hh(c.0 + 1, c.1 + 1) > self.runs[r].lo[k as usize]; // that corner has the balconies of the wall to the south
                    if !inner && !self.at_tower(c.0, c.1) { self.hang(r, k as usize, first) }
                    k += 3;
                }
            }
        }
        if let Some(q) = self.tower { for di in 0..4 { for i in q.0..q.1 { for j in q.2..q.3 { if let Some((r, k)) = self.run_of(di, (i, j)) { self.runs[r].k[k] = K::Stair } } } } }
    }
    /// The balconies of a south wall between cells s0 and s1: the corner to the morning and midday sun, then every third bay.
    fn south(&mut self, r: usize, s0: usize, s1: usize, first: i32) -> Option<(usize, usize)> {
        let (k, m) = (s1 - 1, s1 - s0);
        let (c, hi, lo) = (self.runs[r].c[k], self.runs[r].hi[k], self.runs[r].lo[k]);
        let (e, mut free, mut out) = (self.end(0, c, 1, hi - 1), k as i32, None);
        if e == 1 && !self.at_tower(c.0, c.1) {
            let (r2, k2) = self.run_of(1, c).unwrap();
            let low = lo.max(self.runs[r2].lo[k2]).max(self.hh(c.0 + 1, c.1 - 1)).max(0) + 1;
            let low = if low == 1 { first } else { low };
            let (u0, u1, l2) = (self.runs[r].us[k], self.runs[r].us[k + 1], self.runs[r2].us[k2 + 1] - self.runs[r2].us[k2]);
            if low < hi {
                let a = if u1 - u0 > 4.4 && m == 1 { u0 + 0.6 } else { u0 + 0.35 };
                self.stacks.push(Stack { run: r, a, b: u1, lo: low, hi, wrap: (l2 - 0.5).min(4.2).max(l2 * 0.6), dep: DEP, d2: DE2, tone: 0 });
                self.runs[r].k[k] = K::Door; self.runs[r2].k[k2] = K::Door;
                out = Some((r2, k2));
                free = k as i32 - 3;
            } else if s1 < self.runs[r].c.len() { free = k as i32 - 2 } // the lower part beside it has the balconies
        } else if m > 2 { free = k as i32 - 1 }
        while free >= s0 as i32 {
            let q = free as usize;
            if !(q == s0 && m > 2 && self.end(0, self.runs[r].c[q], -1, hi - 1) == -1) { self.hang(r, q, first) }
            free -= 3;
        }
        out
    }
    /// A straight stack of balconies on one bay.
    fn hang(&mut self, r: usize, k: usize, first: i32) {
        let q = &self.runs[r];
        let lo = if q.lo[k] == 0 { first } else { q.lo[k] + 1 };
        let (a, b, hi, di) = (q.us[k] + 0.3, q.us[k + 1] - 0.3, q.hi[k], q.di);
        if lo >= hi || b - a < 1.8 || q.k[k] != K::Ribbon { return }
        let inner = di == 1 && q.c[k].0 + 1 < self.nx;
        let dep = if di == 0 { DEP - 0.15 } else if inner { 1.15 } else { DE2 };
        self.runs[r].k[k] = K::Door;
        self.stacks.push(Stack { run: r, a, b, lo, hi, wrap: 0.0, dep, d2: 0.0, tone: 1 });
    }
    // ---------------------------------------------------------------- drawing on a wall
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, w.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        if u1 - u0 < 1e-3 || z1 - z0 < 1e-3 { return }
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64, top: f64) {
        if u1 - u0 < 0.05 { return }
        let e = if z0 >= GH - 0.01 { GH } else { 0.0 };
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0 - e], [u1, z0 - e], [u1, z1 - e], [u0, z1 - e]], [self.w.max(self.d), (top - e).max(z1 - e)])
    }
    #[allow(clippy::too_many_arguments)]
    fn lid(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z: f64) { let p = [w.at(u0, o1, z), w.at(u1, o1, z), w.at(u1, o0, z), w.at(u0, o0, z)]; self.m.quad_uv(mat, p[0], p[1], p[2], p[3], p.map(|q| [q[0], q[1]]), [0.0; 2]) }
    /// Only the named faces of a box, whatever its size: front, left, right, top, bottom, and k the back. For the levels seen from afar.
    #[allow(clippy::too_many_arguments)]
    fn skin(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, faces: &str) {
        for f in faces.chars() {
            let p = match f {
                'f' => { self.q(w, mat, u0, u1, o1, z0, z1); continue }
                't' => { self.lid(w, mat, u0, u1, o0, o1, z1); continue }
                'k' => [w.at(u1, o0, z0), w.at(u0, o0, z0), w.at(u0, o0, z1), w.at(u1, o0, z1)],
                'l' => [w.at(u0, o0, z0), w.at(u0, o1, z0), w.at(u0, o1, z1), w.at(u0, o0, z1)],
                'b' => [w.at(u0, o0, z0), w.at(u1, o0, z0), w.at(u1, o1, z0), w.at(u0, o1, z0)],
                _ => [w.at(u1, o1, z0), w.at(u1, o0, z0), w.at(u1, o0, z1), w.at(u1, o1, z1)],
            };
            self.m.quad(mat, p[0], p[1], p[2], p[3]);
        }
    }
    /// The four inner sides of a pocket pushed `dp` into the wall between a and b.
    #[allow(clippy::too_many_arguments)]
    fn jamb(&mut self, w: &Wall, mat: &str, a: f64, b: f64, o: f64, dp: f64, z0: f64, z1: f64, sill: &str) {
        let (i, low) = (o - dp, self.m.l == 0 && self.busy < 2 || z0 < GH); // the soffit shows from below only
        let mut q = |m: &str, p: [V3; 4]| self.m.quad(m, p[0], p[1], p[2], p[3]);
        q(mat, [w.at(a, o, z0), w.at(a, i, z0), w.at(a, i, z1), w.at(a, o, z1)]);
        q(mat, [w.at(b, i, z0), w.at(b, o, z0), w.at(b, o, z1), w.at(b, i, z1)]);
        q(sill, [w.at(a, o, z0), w.at(b, o, z0), w.at(b, i, z0), w.at(a, i, z0)]);
        if low { q(mat, [w.at(a, i, z1), w.at(b, i, z1), w.at(b, o, z1), w.at(a, o, z1)]) }
    }
    /// The window of a bay at a floor: from, to, sill, head, whether each side runs on into the next one.
    fn opening(&self, r: usize, k: usize, f: i32) -> (f64, f64, f64, f64, bool, bool) {
        let q = &self.runs[r];
        let (u0, u1, z) = (q.us[k], q.us[k + 1], zf(f));
        let side = |s: i32| {
            let e = self.end(q.di, q.c[k], s, f);
            let n = k as i32 + s;
            let on = e == 0 && n >= 0 && (n as usize) < q.k.len() && q.k[k] != K::Single && !matches!(q.k[n as usize], K::Single | K::Stair);
            (match e { _ if on => 0.2, 0 => 0.4, 1 => 0.6, _ => 0.55 }, on)
        };
        let ((l, lon), (rt, ron)) = (side(-1), side(1));
        if q.k[k] == K::Single { let (c, h) = ((u0 + u1) / 2.0, cl((u1 - u0) / 2.0 - 0.65, 0.5, 0.95)); return (c - h, c + h, z + 1.05, z + HEAD, false, false) }
        (u0 + l, u1 - rt, z + if q.k[k] == K::Door || f == q.lo[k] { 0.12 } else { SILL }, z + HEAD, lon, ron)
    }
    // ---------------------------------------------------------------- the walls
    fn wall(&mut self, r: usize) {
        let (w, di, n) = (self.runs[r].w, self.runs[r].di, self.runs[r].c.len());
        for k in 0..n {
            let (u0, u1, lo, hi, kind, c) = { let q = &self.runs[r]; (q.us[k], q.us[k + 1], q.lo[k], q.hi[k], q.k[k], q.c[k]) };
            let zt = zf(hi) + PAR - 0.12;
            let z0 = if lo == 0 { GH - 0.5 } else { zf(lo) };
            if kind == K::Stair { self.stair(&w, u0, u1, if lo == 0 { PV } else { z0 }, zf(hi) + self.lift_h()); continue }
            if self.m.l == 2 {
                self.q(&w, "WallF", u0, u1, 0.0, z0, zt);
                for f in lo.max(1)..hi {
                    let (a, b, s, t, l, rr) = self.opening(r, k, f);
                    if !l || self.busy < 2 { // on a big one, one pane for all the bays that run on
                        let (mut e, mut on, mut q) = (b, rr && self.busy > 1, k);
                        while on { q += 1; let o = self.opening(r, q, f); (e, on) = (o.1, o.5) }
                        let g = if di > 1 { 0.23 } else { 0.21 };
                        let less = [0.09, 0.2, 0.32, 0.32][di] + if q == k { 0.0 } else if self.sh == 3 { 0.33 } else { 0.4 }; // for the piers between them
                        let near = |on: bool| if on && di < 2 { 0.13 } else { g }; // closer to the next one, where only a dark pier stands between
                        self.gl(&w, "Glass", a + near(l), e - near(rr && q == k), 0.05, s + g, t - g - less, zt);
                    }
                    if kind == K::Panel && f > lo { self.q(&w, "Accent", a, b, 0.06, zf(f) - 0.3, s) }
                }
            } else {
                let mut y = z0;
                for f in lo.max(1)..hi {
                    let (a, b, s, t, l, rr) = self.opening(r, k, f);
                    self.q(&w, "Wall", u0, u1, 0.0, y, s);
                    y = t;
                    for (p, q, on) in [(u0, a, l), (b, u1, rr)] { self.q(&w, if on { "Pier" } else { "Wall" }, p, q, 0.0, s, t) }
                    self.window(&w, a, b, s, t, zt, kind);
                    if kind == K::Panel && f > lo { if self.m.near() { self.bx(&w, "Accent", a, b, 0.0, 0.07, zf(f) - 0.3, s - 0.12, "k") } else { self.q(&w, "Accent", a, b, 0.05, zf(f) - 0.3, s - 0.1) } }
                }
                self.q(&w, "Wall", u0, u1, 0.0, y, zt);
            }
            if lo == 0 { // the string course over the ground floor
                let (p, q) = (u0 - if self.end(di, c, -1, 0) == 1 { 0.1 } else { 0.0 }, u1 + if self.end(di, c, 1, 0) == 1 { 0.1 } else { 0.0 });
                if self.m.near() { self.bx(&w, "Trim", p, q, 0.0, 0.1, GH - 0.58, GH - 0.36, "k") } else if self.m.l == 1 { self.skin(&w, "Trim", p, q, 0.0, 0.1, GH - 0.58, GH - 0.36, "ft") } else { self.q(&w, "Trim", p, q, 0.06, GH - 0.62, GH - 0.32) }
            }
            // the top of the wall, and its inner side
            let (e0, e1) = (self.end(di, c, -1, hi - 1), self.end(di, c, 1, hi - 1));
            // (a neighbour that shows here but is lower ends this parapet as a corner does)
            let over = |e: i32, s: i32| { let d = DIRS[di].0; let h = self.hh(c.0 + d[0] * s, c.1 + d[1] * s); if e != 0 { e } else if h < hi { 1 } else if h > hi { -1 } else { 0 } };
            let (e0, e1) = (over(e0, -1), over(e1, 1));
            let (p, q) = (u0 - if e0 == 1 { 0.05 } else { 0.0 }, u1 + if e1 == 1 { 0.05 } else { 0.0 });
            if self.m.near() { self.bx(&w, "Trim", p, q, -TH - 0.05, 0.05, zt, zt + 0.12, "") } else { self.lid(&w, "Trim", p, q, -TH - 0.05, 0.05, zt + 0.12); self.q(&w, "Trim", p, q, 0.05, zt - 0.06, zt + 0.12) }
            self.skin(&w, "Wall", u0, u1, -TH, 0.0, zf(hi), zt + if self.m.l == 0 { 0.0 } else { 0.12 }, "k");
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn window(&mut self, w: &Wall, a: f64, b: f64, s: f64, t: f64, top: f64, kind: K) {
        self.jamb(w, "Trim", a, b, 0.0, REC, s, t, "Trim");
        self.gl(w, "Glass", a, b, -REC, s, t, top);
        let l = b - a;
        if !self.m.near() || self.busy > 1 && s > GH { // the frames as two flat strips, the sill as one
            let e = if l < 1.9 { l * 0.5 } else { cl(l * 0.24, 0.6, 0.95) };
            let g = if self.m.l == 1 && (w.o[1] > 0.5 || w.o[0] < -0.5) { 0.14 } else { 0.075 }; // lit flat from behind, the thin frames count for more
            let at = if kind == K::Door { let n = rnd(l / 1.25).max(2); (1..n).map(|i| a + l * i as f64 / n as f64).collect() } else if l < 1.9 { vec![a + e] } else { vec![a + e, b - e] };
            for u in at { self.q(w, "Trim", u - g, u + g, -REC + 0.05, s, t) }
            if kind != K::Door { self.q(w, "Trim", a, b, 0.06, s - if g > 0.1 { 0.17 } else { 0.1 }, s + 0.03) } self.q(w, "Trim", a, b, -REC + 0.05, t - 0.15, t);
            return;
        }
        if kind != K::Door && s - t < -1.9 { self.bx(w, "Trim", a - 0.06, b + 0.06, 0.0, 0.1, s - 0.12, s, "k") }
        // frames: a broad fixed pane between two that open, doors in equal leaves
        let at: Vec<f64> = if kind == K::Door { let n = rnd(l / 1.25).max(2); (1..n).map(|i| a + l * i as f64 / n as f64).collect() } else if l < 1.9 { vec![a + l * 0.5] } else { let e = cl(l * 0.24, 0.6, 0.95); vec![a + e, b - e] };
        for u in at { self.bx(w, "Trim", u - 0.045, u + 0.045, -REC, -REC + 0.09, s, t, "kbt") }
        for (p, q, k) in [(a, a + 0.07, "kbtl"), (b - 0.07, b, "kbtr")] { self.bx(w, "Trim", p, q, -REC, -REC + 0.09, s, t, k) }
        self.bx(w, "Trim", a, b, -REC, -REC + 0.09, t - 0.08, t, "klrt");
        self.bx(w, "Trim", a, b, -REC, -REC + 0.09, s, s + 0.08, "klrb");
        if kind != K::Door && self.busy < 1 { let z = s + (t - s) * 0.3; for (p, q) in [(a, a + cl(l * 0.24, 0.6, 0.95)), (b - cl(l * 0.24, 0.6, 0.95), b)] { if l >= 1.9 { self.bx(w, "Trim", p, q, -REC, -REC + 0.07, z - 0.035, z + 0.035, "klr") } } }
    }
    /// The stair tower's wall: brick from the ground to above the roof, one strip of glass all the way.
    fn stair(&mut self, w: &Wall, u0: f64, u1: f64, z0: f64, z1: f64) {
        let (c, h) = ((u0 + u1) / 2.0, 0.55);
        let (s, t) = (z0 + 1.2 + if z0 < 1.0 { 3.0 } else { 0.0 }, z1 - 1.0);
        if t - s < 1.5 { self.q(w, "Tower", u0, u1, 0.0, z0, z1); return }
        if self.m.l == 2 { self.q(w, "Tower", u0, u1, 0.0, z0, z1); self.gl(w, "Glass", c - h * 0.7, c + h * 0.7, 0.05, s, t, z1); return }
        self.q(w, "Tower", u0, c - h, 0.0, z0, z1); self.q(w, "Tower", c + h, u1, 0.0, z0, z1);
        self.q(w, "Tower", c - h, c + h, 0.0, z0, s); self.q(w, "Tower", c - h, c + h, 0.0, t, z1);
        self.jamb(w, "Trim", c - h, c + h, 0.0, REC, s, t, "Trim");
        self.gl(w, "Glass", c - h, c + h, -REC, s, t, z1);
        let n = rnd((t - s) / 1.775).max(1);
        if !self.m.near() { for i in 0..=n { let z = s + (t - s) * i as f64 / n as f64; self.q(w, "Trim", c - h, c + h, -0.06, z - 0.12, z + 0.12) } return }
        for i in 0..=n { let z = s + (t - s) * i as f64 / n as f64; self.bx(w, "Trim", c - h, c + h, -REC, -0.06, z - 0.05, z + 0.05, "klr") }
    }
    // ---------------------------------------------------------------- balconies
    fn stack(&mut self, s: usize) {
        let (w, a, b, lo, hi, wrap, dep, d2, tone) = { let q = &self.stacks[s]; (self.runs[q.run].w, q.a, q.b, q.lo, q.hi, q.wrap, q.dep, q.d2, q.tone) };
        // most stacks are of one colour, some mix the two
        let mut t = Dice::at([a + w.a[0], w.a[1], 3.0]);
        let mixed = t.f() < 0.3;
        for f in lo..hi {
            let mat = if tone == 1 && (!mixed || (f - lo) % 2 == 0) || tone == 0 && mixed && (f - lo) % 3 == 2 { "Accent2" } else { "Accent" };
            self.tray(&w, a, b, dep, wrap, d2, zf(f), mat);
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn tray(&mut self, w: &Wall, a: f64, b: f64, dep: f64, wrap: f64, d2: f64, z: f64, mat: &'static str) {
        let e = if wrap > 0.0 { b + d2 } else { b };
        let (z0, z1, h0, h1) = (z - 0.16, z + 0.07, z + 0.16, z + 1.08);
        let mut t = Dice::at(w.at(a, 0.0, z));
        match self.m.l {
            0 => {
                self.bx(w, "Trim", a, e, 0.0, dep, z0, z1, "kt"); self.lid(w, "Deck", a, e, 0.0, dep, z1);
                if wrap > 0.0 { self.bx(w, "Trim", b, e, -wrap, 0.0, z0, z1, "ft"); self.lid(w, "Deck", b, e, -wrap, 0.0, z1) }
                self.bx(w, mat, a, e, dep - 0.09, dep - 0.02, h0, h1, "");
                self.bx(w, mat, a + 0.02, a + 0.09, 0.0, dep - 0.09, h0, h1, "fk");
                if wrap > 0.0 { self.bx(w, mat, e - 0.09, e - 0.02, -wrap, dep - 0.09, h0, h1, "f"); self.bx(w, mat, b, e - 0.09, -wrap + 0.02, -wrap + 0.09, h0, h1, "") } else { self.bx(w, mat, e - 0.09, e - 0.02, 0.0, dep - 0.09, h0, h1, "fk") }
                // the rail on top, the posts between the panels
                self.bx(w, "Metal", a, e, dep - 0.11, dep, h1 + 0.03, h1 + 0.1, ""); self.bx(w, "Metal", a, a + 0.11, 0.0, dep - 0.11, h1 + 0.03, h1 + 0.1, "fk");
                self.bx(w, "Metal", e - 0.11, e, if wrap > 0.0 { -wrap } else { 0.0 }, dep - 0.11, h1 + 0.03, h1 + 0.1, "f");
                let gap = [1.2, 1.7, 3.4][self.busy as usize];
                let n = rnd((e - a) / gap).max(1);
                self.m.fine = true;
                for i in 0..=n { let u = a + 0.04 + (e - a - 0.08) * i as f64 / n as f64; self.bx(w, "Metal", u - 0.025, u + 0.025, dep - 0.02, dep + 0.015, z0 + 0.1, h1 + 0.03, "kbt") }
                if wrap > 0.0 { let n = rnd((wrap + dep) / gap).max(1); for i in 1..=n { let o = dep - 0.02 - (wrap + dep - 0.04) * i as f64 / n as f64; self.bx(w, "Metal", e - 0.02, e + 0.015, o - 0.025, o + 0.025, z0 + 0.1, h1 + 0.03, "lbt") } }
                self.m.fine = false;
                self.living(w, a, e, dep, z1, &mut t);
            }
            1 => {
                self.skin(w, "Trim", a, e, 0.0, dep, z0, z1, "flr"); self.lid(w, "Deck", a, e, 0.0, dep, z1);
                self.q(w, mat, a, e, dep, h0, h1); self.skin(w, mat, a, e, dep - 0.004, dep, h0, h1, "k"); // a sheet with two sides
                self.skin(w, mat, a, e, 0.0, dep, h0, h1, "l"); self.skin(w, mat, a, a + 0.004, 0.0, dep, h0, h1, "r");
                let back = if wrap > 0.0 { -wrap } else { 0.0 };
                if wrap > 0.0 { self.skin(w, "Trim", b, e, -wrap, 0.0, z0, z1, "rk"); self.lid(w, "Deck", b, e, -wrap, 0.0, z1); self.skin(w, mat, b, e, -wrap, 0.0, h0, h1, "k"); self.q(w, mat, b, e, -wrap + 0.004, h0, h1) }
                self.skin(w, mat, a, e, back, dep, h0, h1, "r");
                self.m.quad(mat, w.at(e - 0.004, back, h0), w.at(e - 0.004, dep, h0), w.at(e - 0.004, dep, h1), w.at(e - 0.004, back, h1));
                self.lid(w, "Metal", a, e, dep - 0.11, dep, h1 + 0.1); self.lid(w, "Metal", e - 0.11, e, back, dep - 0.11, h1 + 0.1); // the rail
                self.q(w, "Metal", a, e, dep, h1, h1 + 0.1); self.skin(w, "Metal", a, e, back, dep, h1, h1 + 0.1, "r");
                self.living(w, a, e, dep, z1, &mut t);
            }
            _ => { // closed, its lid as dark as the floor in it
                let mat = if mat == "Accent" { "BalF" } else { "Bal2F" };
                self.q(w, mat, a, e, dep, z0, h1 - 0.1);
                self.skin(w, mat, a, e, if wrap > 0.0 { -wrap } else { 0.0 }, dep, z0, h1 - 0.1, "r"); self.skin(w, mat, a, e, 0.0, dep, z0, h1 - 0.1, "l");
                self.lid(w, "DeckF", a, e, 0.0, dep, h1 - 0.1);
                if wrap > 0.0 { self.lid(w, "DeckF", b, e, -wrap, 0.0, h1 - 0.1); self.skin(w, mat, b, e, -wrap, 0.0, z0, h1 - 0.1, "k") }
            }
        }
    }
    /// What people keep on a balcony: a trough of plants along the front, a table and chairs.
    fn living(&mut self, w: &Wall, a: f64, e: f64, dep: f64, z: f64, t: &mut Dice) {
        let (pots, set) = (t.f() < [0.5, 0.42, 0.25][self.busy as usize], t.f() < [0.6, 0.35, 0.0][self.busy as usize]);
        let l = (e - a) * t.u(0.35, 0.75);
        let u = a + 0.15 + (e - a - 0.3 - l) * t.f();
        let (hh, mat) = (t.u(0.4, 0.62), t.of(&["Green", "Green2", "Green2", "Bloom"]));
        if pots {
            if self.m.near() { self.bx(w, "Wood", u, u + l, dep - 0.42, dep - 0.12, z + 0.45, z + 0.85, "") } 
            self.drift(w.at(u + 0.05, dep - 0.27, z + 0.82), w.at(u + l - 0.05, dep - 0.27, z + 0.82), 0.21, hh, mat, true);
        }
        if set {
            let v = a + 0.7 + (e - a - 1.6) * t.f();
            if !self.m.near() { self.lid(w, "Trim", v - 0.3, v + 0.3, 0.3, 0.85, z + 0.73); return }
            self.m.fine = true;
            self.bx(w, "Trim", v - 0.3, v + 0.3, 0.3, 0.85, z + 0.68, z + 0.73, ""); self.bx(w, "Metal", v - 0.04, v + 0.04, 0.54, 0.62, z, z + 0.68, "bt");
            for s in [-0.62, 0.62] { self.bx(w, "Wood", v + s - 0.21, v + s + 0.21, 0.36, 0.78, z + 0.4, z + 0.46, ""); let k = v + s * 1.32; self.bx(w, "Wood", k - 0.03, k + 0.03, 0.36, 0.78, z, z + 0.85, "") }
            self.m.fine = false;
        }
    }
    // ---------------------------------------------------------------- planting and garden furniture
    fn flat(&mut self, mat: &str, a: f64, b: f64, c: f64, d: f64, z: f64) { if c - a > 0.02 && d - b > 0.02 { self.m.quad_uv(mat, [a, b, z], [c, b, z], [c, d, z], [a, d, z], [[a, b], [c, b], [c, d], [a, d]], [0.0; 2]) } }
    /// A shrub: three uneven rings of leaves.
    fn bush(&mut self, c: V3, r: f64, hh: f64, mat: &str) {
        let (n, mut t) = (self.m.pick(5, 4, 4), Dice::at(c));
        let rings: &[V2] = if self.m.near() { &BUSH } else { &[[1.0, 0.0], [0.74, 0.92]] };
        let ring: Vec<Vec<V3>> = rings.iter().enumerate().map(|(k, [f, q])| (0..n).map(|i| {
            let a = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.5;
            [c[0] + a.cos() * r * f * t.u(0.85, 1.15), c[1] + a.sin() * r * f * t.u(0.85, 1.15), c[2] + hh * q]
        }).collect()).collect();
        for p in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, p[0][i], p[0][j], p[1][j], p[1][i]) } }
        self.m.poly(mat, &ring[ring.len() - 1]);
    }
    /// A low mass of leaves along a line: a strip with an uneven back, soft at both ends. `r` half its width.
    fn drift(&mut self, a: V3, b: V3, r: f64, hh: f64, mat: &str, taper: bool) {
        let mut t = Dice::at(a);
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if l < 0.2 { return }
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        let n = ((l / self.m.pick([0.78, 1.0, 1.5][self.busy as usize], 1.9, 5.0)).round() as usize).max(self.m.pick(2, 1, 1));
        let ends = self.m.l == 0;
        let rows: Vec<[V3; 4]> = (0..=n).map(|k| {
            let end = ends && taper && (k == 0 || k == n);
            let (g, h) = (r * if end { 0.6 } else { t.u(0.86, 1.12) }, hh * if end { 0.62 } else if ends { t.u(0.72, 1.24) } else { 0.96 });
            let lean = t.u(-0.18, 0.18) * r;
            let p = lerp(a, b, k as f64 / n as f64);
            let at = |s: f64, z: f64| [p[0] - d[1] * s, p[1] + d[0] * s, p[2] + z];
            [at(-g, 0.0), at(-g * 0.72 + lean, h), at(g * 0.72 + lean, h * 0.94), at(g, 0.0)]
        }).collect();
        for p in rows.windows(2) { for k in 0..3 { self.m.quad(mat, p[0][k], p[1][k], p[1][k + 1], p[0][k + 1]) } }
        let q = rows[0]; self.m.quad(mat, q[0], q[1], q[2], q[3]);
        let q = rows[n]; self.m.quad(mat, q[3], q[2], q[1], q[0]);
    }
    /// A planted border: drifts of different leaves, some shrubs that stand up out of it.
    fn border(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64) {
        if c - a < 0.25 || d - b < 0.25 { return }
        let along = c - a > d - b;
        let (l, r) = ((c - a).max(d - b), (c - a).min(d - b) * 0.5);
        let at = |u: f64| if along { [a + u, (b + d) / 2.0, z] } else { [(a + c) / 2.0, b + u, z] };
        if self.m.l == 2 { self.m.bx("GreenF", a, b, z - 0.05, c, d, z + 0.46, "b"); return }
        let mut t = Dice::at([a + 0.37, b, z]);
        let (mut u, mut last) = (0.0, 9);
        while u < l - 0.05 {
            let mut e = u + t.u(2.4, 5.0);
            if l - e < 1.8 { e = l }
            let mut k = t.n(10);
            if k == last { k = (k + 4) % 10 }
            last = k;
            let (mat, hh) = match k { 0..=5 => ("Green", t.u(0.42, 0.62)), 6..=8 => ("Green2", t.u(0.36, 0.52)), _ => ("Bloom", t.u(0.28, 0.36)) };
            self.drift(at(u), at(e), r * 0.97, hh, mat, false);
            if t.f() < 0.55 { let (g, h, mat) = (t.u(0.5, 0.72).min(r * 1.25), t.u(0.8, 1.15), t.of(&["Green2", "Green", "Green"])); self.bush(at(u + (e - u) * t.u(0.35, 0.65)), g, h, mat) }
            u = e;
        }
    }
    /// A raised bed: a kerb with a border in it.
    fn bed(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64, hh: f64) {
        if c - a < 0.4 || d - b < 0.4 { return }
        if self.m.l < 2 { self.m.bx("Trim", a, b, z, c, d, z + hh, "b"); self.border(a + 0.1, b + 0.1, c - 0.1, d - 0.1, z + hh) }
        else { let g = ((c - a).min(d - b) * 0.1).min(0.08); self.m.bx("Trim", a, b, z, c, d, z + hh, "b"); if (c - a).min(d - b) - 2.0 * g < 0.56 { self.flat("GreenF", a + g, b + g, c - g, d - g, z + hh + 0.3) } else { self.m.bx("GreenF", a + g, b + g, z + hh, c - g, d - g, z + hh + 0.36, "b") } } // a box so slim would leave by itself
    }
    /// A small tree: a trunk and two uneven crowns.
    fn tree(&mut self, x: f64, y: f64, z: f64, s: f64) {
        let mut t = Dice::at([x, y, z]);
        let s = s.min(((self.w / 2.0 - x.abs()).min(self.d / 2.0 - y.abs()) + 1.05) / 1.7).max(0.55);
        let mat = t.of(&["Green", "Green", "Green2"]);
        if self.m.near() { self.m.bx("Wood", x - 0.09, y - 0.09, z, x + 0.09, y + 0.09, z + 1.5 * s, "b") }
        let (n, a) = (self.m.pick(7, 5, 4), t.u(0.0, 2.0 * PI));
        let rings: &[V2] = if self.m.l == 2 { &[[1.0, 0.16], [0.72, 0.9]] } else { &[[0.36, 0.0], [0.95, 0.24], [0.94, 0.6], [0.45, 0.95]] };
        for (dx, dy, r, up) in [(0.0, 0.0, 1.25, 1.2), (a.cos() * 0.8, a.sin() * 0.8, 0.82, 1.05)] {
            if self.m.l > 0 && dx != 0.0 { return }
            let g = r * s * if self.m.l > 0 { 1.12 } else { 1.0 };
            let ring: Vec<Vec<V3>> = rings.iter().enumerate().map(|(k, [f, q])| (0..n).map(|i| {
                let b = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.5 + a;
                [x + dx * s + b.cos() * g * f * t.u(0.88, 1.12), y + dy * s + b.sin() * g * f * t.u(0.88, 1.12), z + s * (up + 1.62 * r * q)]
            }).collect()).collect();
            for p in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, p[0][i], p[0][j], p[1][j], p[1][i]) } }
            self.m.poly(mat, &ring[ring.len() - 1]);
        }
    }
    /// Posts and beams, the slats across the short way.
    fn pergola(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64) {
        if c - a < 1.0 || d - b < 0.8 { return }
        let (h, o) = (2.55, 0.2);
        let long = d - b > c - a; // a slat lies east to west, one after the other to the north
        let (l0, l1, s0, s1) = if long { (b, d, a - o, c + o) } else { (a, c, b - o, d + o) };
        let slat = |x: f64, g: f64| if long { [s0, x - g, s1, x + g] } else { [x - g, s0, x + g, s1] };
        if self.m.l == 2 { let n = rnd((l1 - l0) / 1.6).max(2); for q in 0..n { let e = slat(l0 + (l1 - l0) * (q as f64 + 0.5) / n as f64, (l1 - l0) / n as f64 * 0.21); self.flat("Wood", e[0], e[1], e[2], e[3], z + h + o) } return }
        let n = (((l1 - l0) / 0.62) as i32).max(3);
        for i in 0..=n {
            let e = slat(l0 + (l1 - l0) * i as f64 / n as f64, 0.06);
            if self.m.near() { self.m.bx("Wood", e[0], e[1], z + h, e[2], e[3], z + h + o, "") } else { self.flat("Wood", e[0], e[1], e[2], e[3], z + h + o) }
        }
        let posts = if long { rnd((d - b) / 3.0).max(1) } else { 1 };
        for x in if long { [a, c] } else { [b, d] } {
            if long { self.m.bx("Wood", x - 0.09, b - o, z + h - 0.24, x + 0.09, d + o, z + h, "") } else { self.m.bx("Wood", a - o, x - 0.09, z + h - 0.24, c + o, x + 0.09, z + h, "") }
            for q in 0..=posts { let (u, v) = if long { (x, b + (d - b) * q as f64 / posts as f64) } else { (a + (c - a) * q as f64 / posts as f64, x) }; self.m.bx("Wood", u - 0.1, v - 0.1, z, u + 0.1, v + 0.1, z + h - 0.24, "b") }
        }
    }
    /// A round table with chairs under a parasol in the balconies' colour.
    fn parasol(&mut self, x: f64, y: f64, z: f64, mat: &str) {
        let n = self.m.pick(8, 8, 4);
        let mat = if self.m.l == 2 { "ParF" } else { mat };
        let (r, up, lo) = (1.25, z + 2.55, z + 2.05);
        let rim = ngon(x, y, r, n, 0.5);
        for i in 0..n { let j = (i + 1) % n; self.m.poly(if self.m.l < 2 && i % 2 == 1 { "Trim" } else { mat }, &[at(rim[i], lo), at(rim[j], lo), [x, y, up]]); if self.m.l == 0 { self.m.poly("Trim", &[at(rim[j], lo - 0.01), at(rim[i], lo - 0.01), [x, y, up - 0.05]]) } }
        if !self.m.near() { return }
        self.m.bx("Metal", x - 0.03, y - 0.03, z, x + 0.03, y + 0.03, up, "b");
        self.m.prism("Trim", &ngon(x, y, 0.5, 8, 0.5), z + 0.68, z + 0.74, Some("Trim"), Some("Trim"));
        for k in 0..3 { let q = 2.0 * PI * k as f64 / 3.0 + x; let (p, s) = (x + q.cos() * 0.85, y + q.sin() * 0.85); self.m.bx("Wood", p - 0.2, s - 0.2, z, p + 0.2, s + 0.2, z + 0.45, "b") }
    }
    /// Two deck chairs side by side.
    fn loungers(&mut self, x: f64, y: f64, z: f64) {
        if self.m.l == 2 { return }
        for s in [-0.5, 0.5] {
            self.m.bx("Wood", x + s - 0.32, y - 0.9, z + 0.2, x + s + 0.32, y + 0.45, z + 0.32, "");
            let p = |u: f64, v: f64, h: f64| [x + s + u, y + v, z + h];
            self.m.quad("Cloth", p(-0.3, 0.4, 0.33), p(0.3, 0.4, 0.33), p(0.3, 0.95, 0.85), p(-0.3, 0.95, 0.85)); self.m.quad("Wood", p(0.3, 0.42, 0.3), p(-0.3, 0.42, 0.3), p(-0.3, 0.98, 0.82), p(0.3, 0.98, 0.82));
        }
    }
    /// The laundry terrace: posts, lines, and what hangs on them.
    fn laundry(&mut self, a: f64, b: f64, c: f64, d: f64, z: f64) {
        if c - a < 1.8 || d - b < 1.4 { return }
        let mut t = Dice::at([a, b, z]);
        let n = rnd((d - b) / 1.5).clamp(1, 3);
        for k in 0..n {
            let y = b + (d - b) * (k as f64 + 0.5) / n as f64;
            for x in [a + 0.1, c - 0.1] { self.m.bx("Metal", x - 0.05, y - 0.05, z, x + 0.05, y + 0.05, z + 2.0, "b") }
            self.m.bx("Metal", a, y - 0.02, z + 1.95, c, y + 0.02, z + 1.99, "");
            let mut x = a + 0.3;
            while x < c - 0.7 {
                let l = t.u(0.6, 1.5).min(c - 0.25 - x);
                let (h, mat, on) = (t.u(0.8, 1.35), t.of(&["Cloth", "Cloth", "Cloth", "Accent2"]), t.f() < 0.8);
                if on { let g = if self.m.l == 0 { 0.02 } else { 0.1 }; if self.m.l < 2 { self.m.bx(mat, x, y - g, z + 1.95 - h, x + l, y + g, z + 1.95, "") } else { let q = [[x, y, z + 0.8], [x + l, y, z + 0.8], [x + l, y, z + 1.95], [x, y, z + 1.95]]; self.m.quad(mat, q[0], q[1], q[2], q[3]); self.m.quad(mat, q[1], q[0], q[3], q[2]) } }
                x += l + 0.15;
            }
        }
    }
    // ---------------------------------------------------------------- the roofs
    /// What lies along one side of a flat piece at level lv: 0 an edge, 1 a higher wall, 2 more of the same.
    fn beside(&self, q: Rect4, di: usize, lv: i32) -> i32 {
        let v: Vec<i32> = match di { 0 => (q.0..q.1).map(|i| self.hh(i, q.2 - 1)).collect(), 1 => (q.2..q.3).map(|j| self.hh(q.1, j)).collect(), 2 => (q.0..q.1).map(|i| self.hh(i, q.3)).collect(), _ => (q.2..q.3).map(|j| self.hh(q.0 - 1, j)).collect() };
        if v.iter().any(|h| *h < lv) { 0 } else if v.iter().any(|h| *h > lv) { 1 } else { 2 }
    }
    fn plan(&self, q: Rect4) -> [f64; 4] { [self.xs[q.0 as usize], self.ys[q.2 as usize], self.xs[q.1 as usize], self.ys[q.3 as usize]] }
    fn roofs(&mut self) {
        if let Some(q) = self.tower { self.lift(q) }
        for lv in 1..=self.n {
            for (k, q) in self.rects(lv).into_iter().enumerate() {
                let [mut a, mut b, mut c, mut d] = self.plan(q);
                self.flat("Roof", a, b, c, d, zf(lv));
                let s = [0, 1, 2, 3].map(|di| self.beside(q, di, lv));
                if s[0] == 0 { b += TH } if s[1] == 0 { c -= TH } if s[2] == 0 { d -= TH } if s[3] == 0 { a += TH }
                if lv == self.n && k == 0 { self.top([a, b, c, d], zf(lv)) } else { self.garden(q, [a, b, c, d], zf(lv), s) }
            }
        }
    }
    /// A roof garden on a lower part: beds along its open edges, a lawn or a terrace inside them; long ones have a piece for every flat.
    fn garden(&mut self, q: Rect4, [a, b, c, d]: [f64; 4], z: f64, s: [i32; 4]) {
        let mut t = Dice::at([a, b, z]);
        let (w, l) = (c - a, d - b);
        if w < 0.9 || l < 0.9 { return }
        let bw = cl(w.min(l) * 0.26, 0.6, 1.25);
        // the front bed
        let (mut a1, mut b1, mut c1, mut d1) = (a, b, c, d);
        if s[0] == 0 {
            self.bed(a, b, c, b + bw, z, 0.5); b1 += bw;
        }
        if s[1] == 0 && w > 2.6 { self.bed(c - bw * 0.8, b1, c, d, z, 0.5); c1 -= bw * 0.8 }
        if s[3] == 0 && w > 4.6 { self.bed(a, b1, a + bw * 0.7, d, z, 0.5); a1 += bw * 0.7 }
        if s[2] == 0 && l > 5.0 { self.bed(a1, d - bw * 0.7, c1, d, z, 0.5); d1 -= bw * 0.7 }
        if s[0] == 0 && w > 3.0 && l > 2.4 { self.tree(if t.f() < 0.5 { c - bw * 0.7 } else { a + bw * 0.8 }, b + bw * 0.55, z + 0.45, cl(l * 0.22, 0.65, 1.15)) }
        // one piece to every two or three bays, with a hedge between two of them
        let per = if l > 6.5 { 3 } else { 2 };
        let n = if l < w && q.1 - q.0 > per { (q.1 - q.0 + per - 1) / per } else { 1 };
        let mut last = 9;
        for k in 0..n {
            let x = |k: i32| if k == 0 { a1 } else if k == n { c1 } else { self.xs[(q.0 + per * k).min(q.1) as usize] };
            let (p, r) = (x(k), x(k + 1));
            if k > 0 { self.m.bx("GreenF", p - 0.22, b1, z, p + 0.22, d1 - 0.2, z + 1.05, "b") }
            let mut kind = t.n(4);
            if kind == last { kind = (kind + 1) % 4 }
            last = kind;
            self.place([p + if k > 0 { 0.4 } else { 0.0 }, b1, r - if k + 1 < n { 0.4 } else { 0.0 }, d1], z, kind, s[2] == 1, &mut t);
        }
    }
    /// One place to be on a roof: a lawn, a table, deck chairs, a pergola.
    fn place(&mut self, [a, b, c, d]: [f64; 4], z: f64, kind: usize, wall: bool, t: &mut Dice) {
        let (w, l) = (c - a, d - b);
        if w < 1.5 || l < 1.4 { return }
        let (x, y) = ((a + c) / 2.0, (b + d) / 2.0);
        // a long one is a row of places, with a planted tub between two of them
        let (long, short) = (w.max(l), w.min(l));
        if long > 7.6 && long > 1.7 * short {
            let n = rnd(long / cl(short * 1.5, 5.0, 12.0)).max(2);
            for k in 0..n {
                let (p, q) = (long * k as f64 / n as f64 + if k > 0 { 0.45 } else { 0.0 }, long * (k + 1) as f64 / n as f64 - if k + 1 < n { 0.45 } else { 0.0 });
                let kind = (kind + k as usize) % 4;
                if w > l { self.place([a + p, b, a + q, d], z, kind, wall, t); if k > 0 { self.bed(a + p - 0.8, b + 0.3, a + p - 0.1, d - 0.7, z, 0.45) } }
                else { self.place([a, b + p, c, b + q], z, kind, wall && k == n - 1, t); if k > 0 { self.bed(a + 0.3, b + p - 0.8, c - 0.9, b + p - 0.1, z, 0.45) } }
            }
            return;
        }
        if w > 3.4 && l > 3.4 { // a lawn with paving round it
            let g = if wall { 1.5 } else { 0.9 };
            self.m.bx("Lawn", a + 0.7, b + 0.5, z, c - 0.7, d - g, z + 0.1, "b");
            if w > 5.0 && l > 5.0 { let (u, v) = (a + w * t.u(0.25, 0.4), b + l * t.u(0.35, 0.55)); self.tree(u, v, z, t.u(1.0, 1.4)); 
                for k in 0..((w * l / 38.0) as i32 - 1).clamp(0, 4) { let (p, q) = (if k % 2 == 0 { t.u(0.7, 0.8) } else { t.u(0.2, 0.35) }, t.u(0.2, 0.8)); self.tree(a + w * p, b + 0.8 + (l - 2.8) * q, z, t.u(1.0, 1.4)) } }
            match kind { 0 | 1 if wall => self.pergola(a + 0.3, d - 2.2, a + 0.3 + (w * 0.55).min(4.5), d - 0.35, z), 2 => self.parasol(c - 1.6, d - 1.5, z, "Accent"), 3 => self.parasol(a + 1.7, d - 1.6, z, "Accent2"), _ => self.loungers(c - 1.9, d - g - 1.4, z + 0.1) }
            return;
        }
        match kind {
            0 if wall && w > 2.2 => self.pergola(a + 0.35, d - l.min(2.4) + 0.35, a + 0.35 + (w - 0.7).min(3.6), d - 0.3, z),
            1 => { self.parasol(if w > 4.0 { a + 1.5 } else { x }, y, z, "Accent"); if w > 6.0 { self.loungers(c - 1.4, y, z) } }
            2 => { self.loungers(x - if w > 4.0 { w * 0.2 } else { 0.0 }, y, z); if w > 4.0 { self.bed(c - 1.1, y - 0.5, c - 0.1, y + 0.5, z, 0.5); self.tree(c - 0.6, y, z + 0.4, 0.75) } }
            _ => { self.m.bx("Lawn", a + 0.35, b + 0.2, z, c - 0.35, d - if l > 2.4 { 1.0 } else { 0.4 }, z + 0.1, "b"); if w > 3.2 && t.f() < 0.4 { self.parasol(c - 1.4, y, z, "Accent2") } }
        }
    }
    /// The highest roof: the pavilion under its curved roof, a garden, the laundry; a large one leaves room for the game's own.
    fn top(&mut self, [a, b, c, d]: [f64; 4], z: f64) {
        let (w, l) = (c - a, d - b);
        let mut t = Dice::at([a, c, z]);
        let (side, back) = (w - 6.6 >= 9.6 && l >= 9.6, l - 5.4 >= 9.6 && w >= 9.6);
        if side || back {
            let beside = side && !(back && l > w);
            let [p, q, r, s] = if beside { [a, b, a + 6.4, d] } else { [a, d - 5.2, c, d] };
            self.info.trays.push(if beside { Tray { x0: r + 0.2, y0: b, x1: c, y1: d, z } } else { Tray { x0: a, y0: b, x1: c, y1: q - 0.2, z } });
            if beside {
                let h = cl((s - q) * 0.5, 4.6, 9.0);
                self.pavilion(p + 0.9, s - h, r - 0.6, s - 0.7, z);
                self.bed(p, q, r, q + 1.1, z, 0.5); self.laundry(p + 0.6, q + 1.7, r - 0.4, s - h - 1.0, z);
            } else {
                let h = cl((r - p) * 0.55, 5.0, 14.0);
                self.pavilion(p + 0.9, q + 0.6, p + 0.9 + h, s - 0.7, z);
                self.laundry(p + h + 2.4, q + 0.5, r - 0.6, s - 1.4, z); self.bed(p + h + 2.2, s - 1.0, r, s, z, 0.5);
            }
            return;
        }
        // the pavilion at the back, by the wall; the garden before it, to the sun
        if self.tower.is_some() && w < 5.6 { // the tower is enough of a house up here
            let bw = cl(l * 0.2, 0.6, 1.2);
            self.bed(a, b, c, b + bw, z, 0.5);
            self.pergola(a + 0.4, d - (l - bw - 0.8).min(2.8), c - 0.5, d - 0.4, z);
            if l > bw + 4.6 { self.place([a, b + bw, c, d - 3.0], z, 2, false, &mut t) }
            return;
        }
        let (pw, pd) = (cl(w * 0.6, (w - 1.0).min(3.0), if self.tower.is_some() { (w - 2.2).min(12.0) } else { 12.0 }), cl(l * 0.46, (l - 0.9).min(2.4), 4.8));
        let left = self.tower.is_none() && t.f() < 0.5 || self.tower.is_some();
        let (x0, x1) = if w - pw < 2.6 { (a + (w - pw) / 2.0, a + (w + pw) / 2.0) } else if left { (a + 0.7, a + 0.7 + pw) } else { (c - 0.7 - pw, c - 0.7) };
        let y0 = d - 0.55 - pd;
        self.pavilion(x0, y0, x1, d - 0.55, z);
        let (p, r) = if left { (x1 + 1.0, c - 0.3) } else { (a + 0.3, x0 - 1.0) };
        let (p, r) = if r - p > 8.0 { // the rest of a long roof: a lawn with trees
            let (q0, q1) = if left { (p + 7.5, r - 0.3) } else { (p + 0.3, r - 7.5) };
            self.place([q0, y0 + 0.2, q1, d - 0.2], z, 2, false, &mut t);
            if left { (p, p + 6.5) } else { (r - 6.5, r) }
        } else { (p, r) };
        self.laundry(p, y0 + 0.3, r, d - 0.4, z);
        // before it
        let y1 = y0 - 1.0;
        let bw = cl((y1 - b) * 0.32, 0.6, 1.3).min((w * 0.19).max(0.5));
        if y1 - b < 1.0 { if y0 - b > 0.9 { self.bed(a, b, c, b + 0.55, z, 0.5) } return }
        self.bed(a, b, c, b + bw, z, 0.5);
        if y1 - b > 2.8 { self.bed(c - bw, b + bw, c, y1, z, 0.5); if w > 5.0 { self.bed(a, b + bw, a + bw * 0.8, y1, z, 0.5) } }
        if w > 4.0 { self.tree(if left { c - bw * 0.7 } else { a + bw * 0.7 }, b + bw * 0.7, z + 0.4, cl(l * 0.12, 0.7, 1.2)) }
        let n = rnd((w - 2.0 * bw) / 6.0).max(1);
        for k in 0..n { let u = w - 1.9 * bw; let (p, r) = (a + 0.9 * bw + u * k as f64 / n as f64, a + 0.9 * bw + u * (k + 1) as f64 / n as f64); let kind = 1 + (t.n(3) + k as usize) % 3; self.place([p, b + bw, r, y1 + 0.4], z, kind, false, &mut t) }
    }
    /// The height of the curved roof over its springing, `s` from 0 to 1 along it: a row of small vaults, a long swoop, one arch.
    fn curve(&self, s: f64, w: f64) -> f64 {
        match self.sh {
            1 => { let n = rnd(w / 2.9).max(2) as f64; let e = (s * n).fract(); let e = if s >= 1.0 { 1.0 } else { e }; 0.12 + (0.26 * w / n).min(1.0) * (PI * e).sin() }
            2 => 0.1 + (0.2 * w).min(1.9) * (PI * s / 1.3).cos().powi(2),
            _ => 0.12 + (0.2 * w).min(1.6) * (PI * s).sin(),
        }
    }
    /// A thin curved shell in the measures of a wall: its section runs along u, it reaches from o0 to o1.
    #[allow(clippy::too_many_arguments)]
    fn shell(&mut self, w: &Wall, u0: f64, u1: f64, o0: f64, o1: f64, z: f64, th: f64, n: usize, rise: impl Fn(f64) -> f64) {
        let p: Vec<V2> = (0..=n).map(|i| { let s = i as f64 / n as f64; [u0 + (u1 - u0) * s, z + rise(s)] }).collect();
        for q in p.windows(2) {
            let ([a, c], [b, e]) = (q[0], q[1]);
            self.m.quad("Shell", w.at(a, o1, c + th), w.at(b, o1, e + th), w.at(b, o0, e + th), w.at(a, o0, c + th));
            self.m.quad("Trim", w.at(a, o1, c), w.at(b, o1, e), w.at(b, o1, e + th), w.at(a, o1, c + th));
            self.m.quad("Trim", w.at(b, o0, e), w.at(a, o0, c), w.at(a, o0, c + th), w.at(b, o0, e + th));
            self.m.quad("Trim", w.at(a, o0, c), w.at(b, o0, e), w.at(b, o1, e), w.at(a, o1, c));
        }
        for (k, side) in [(0, 'l'), (n, 'r')] { let [u, h] = p[k]; self.skin(w, "Trim", u, u, o0, o1, h, h + th, if side == 'l' { "l" } else { "r" }) }
    }
    fn pavilion(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        let (w, h, over) = (x1 - x0, 2.6, 0.75);
        let vaults = if self.sh == 1 { rnd((w + 2.0 * over) / 2.9).max(2) as usize } else { 2 };
        let n = vaults * if self.sh == 1 { self.m.pick(6, 4, 2) } else { self.m.pick(6, 4, 3) };
        let full = w + 2.0 * over;
        let s = Wall { a: [x0, y0], d: [1.0, 0.0], o: [0.0, -1.0] };
        // walls up to the curve
        let me = &*self;
        let line: Vec<V2> = { let mut u = vec![x0]; u.extend((0..=n).map(|i| x0 - over + full * i as f64 / n as f64).filter(|x| *x > x0 + 0.02 && *x < x1 - 0.02)); u.push(x1);
            let edge = |x: f64| { let t = (x - x0 + over) / full * n as f64; let i = (t.floor() as usize).min(n - 1); let (a, b) = (me.curve(i as f64 / n as f64, full), me.curve((i + 1) as f64 / n as f64, full)); a + (b - a) * (t - i as f64) };
            u.into_iter().map(|x| [x, z + h + edge(x) + 0.02]).collect() };
        for (y, front) in [(y0, true), (y1, false)] {
            let mut p: Vec<V3> = vec![[x0, y, z], [x1, y, z]];
            p.extend(line.iter().rev().map(|q| [q[0], y, q[1]]));
            if !front { p.reverse() }
            let uv: Vec<V2> = p.iter().map(|q| [q[0], q[2]]).collect();
            self.m.poly_uv("Wall", &p, &uv, [0.0; 2]);
        }
        let (l, r) = (line[0][1], line[line.len() - 1][1]);
        let (we, ea) = (Wall { a: [x0, y1], d: [0.0, -1.0], o: [-1.0, 0.0] }, Wall { a: [x1, y0], d: [0.0, 1.0], o: [1.0, 0.0] });
        self.q(&we, "Wall", 0.0, y1 - y0, 0.0, z, l); self.q(&ea, "Wall", 0.0, y1 - y0, 0.0, z, r);
        // glass to the garden and the morning
        let top = z + h + 0.4;
        let panes = |me: &mut Self, q: &Wall, a: f64, b: f64| {
            me.gl(q, "Glass", a, b, 0.05, z + 0.15, z + h - 0.1, top);
            if me.m.l > 0 { return }
            let n = rnd((b - a) / 1.15).max(1);
            for i in 0..=n { let u = a + (b - a) * i as f64 / n as f64; me.bx(q, "Trim", u - 0.05, u + 0.05, 0.0, 0.12, z, z + h - 0.02, "kb") }
            me.bx(q, "Trim", a, b, 0.0, 0.12, z + h - 0.1, z + h, "k"); me.bx(q, "Trim", a, b, 0.0, 0.12, z, z + 0.15, "kb");
        };
        panes(self, &s, 0.35, w - 0.35);
        panes(self, &ea, 0.35, (y1 - y0) * 0.6);
        if y1 - y0 > 3.0 { self.gl(&we, "Glass", (y1 - y0) * 0.35, (y1 - y0) * 0.65, 0.04, z + 1.3, z + 2.2, top) }
        let me2 = (self.sh, full);
        let wall = Wall { a: [0.0, 0.0], d: [1.0, 0.0], o: [0.0, -1.0] };
        let prof: Vec<f64> = (0..=n).map(|i| self.curve(i as f64 / n as f64, me2.1)).collect();
        self.shell(&wall, x0 - over, x1 + over, -(y1 + 0.3), -(y0 - 0.95), z + h, 0.2, n, |s| prof[(s * n as f64).round() as usize]);
        // the chimney of the boiler stands behind it
        let x = x0 + w * 0.3;
        self.m.bx("Wall", x - 0.55, y1 - 0.95, z + h, x + 0.55, y1 - 0.25, z + h + 2.4, "b"); self.m.bx("Trim", x - 0.62, y1 - 1.02, z + h + 2.4, x + 0.62, y1 - 0.18, z + h + 2.55, "b");
        self.flat("Metal", x - 0.35, y1 - 0.8, x + 0.35, y1 - 0.4, z + h + 2.58);
    }
    /// Whether the stair tower is the only house on the top roof, which has no room for a pavilion then.
    fn alone(&self) -> bool { self.rects(self.n).first().is_none_or(|q| { let [a, _, c, _] = self.plan(*q); let s = [self.beside(*q, 1, self.n), self.beside(*q, 3, self.n)]; c - a - s.iter().filter(|s| **s == 0).count() as f64 * TH < 5.6 }) }
    /// How far the stair tower's walls rise over the roof.
    fn lift_h(&self) -> f64 { if self.alone() { 2.7 } else { 4.7 } }
    /// The head of the stair tower: a plain brick upright with a stone coping; without a pavilion beside it, a curved lid.
    fn lift(&mut self, q: Rect4) {
        let [a, b, c, d] = self.plan(q);
        let (z0, z1) = (zf(self.n), zf(self.n) + self.lift_h());
        // the sides that stand above the roofs next to it
        for di in 0..4 { for i in q.0..q.1 { for j in q.2..q.3 {
            if self.run_of(di, (i, j)).is_some() { continue }
            let (o, d) = (DIRS[di].1, DIRS[di].0);
            if self.at_tower(i + o[0], j + o[1]) { continue }
            let p = match di { 0 => [self.xs[i as usize], self.ys[j as usize]], 1 => [self.xs[i as usize + 1], self.ys[j as usize]], 2 => [self.xs[i as usize + 1], self.ys[j as usize + 1]], _ => [self.xs[i as usize], self.ys[j as usize + 1]] };
            let l = if di % 2 == 0 { self.xs[i as usize + 1] - self.xs[i as usize] } else { self.ys[j as usize + 1] - self.ys[j as usize] };
            self.q(&Wall { a: p, d: [d[0] as f64, d[1] as f64], o: [o[0] as f64, o[1] as f64] }, "Tower", 0.0, l, 0.0, z0, z1);
        } } }
        if !self.alone() {
            let h = 0.4;
            self.flat("Roof", a, b, c, d, z1 - h);
            for (w, l) in [(Wall { a: [a, b], d: [1.0, 0.0], o: [0.0, -1.0] }, c - a), (Wall { a: [c, b], d: [0.0, 1.0], o: [1.0, 0.0] }, d - b), (Wall { a: [c, d], d: [-1.0, 0.0], o: [0.0, 1.0] }, c - a), (Wall { a: [a, d], d: [0.0, -1.0], o: [-1.0, 0.0] }, d - b)] {
                self.skin(&w, "Tower", 0.0, l, -TH, 0.0, z1 - h, z1, "k"); self.lid(&w, "Trim", -0.06, l + 0.06, -TH, 0.06, z1 + 0.16);
                self.skin(&w, "Trim", -0.06, l + 0.06, -TH, 0.06, z1, z1 + 0.16, "fk"); if self.m.near() { self.skin(&w, "Trim", -0.06, l + 0.06, 0.0, 0.06, z1, z1 + 0.16, "b") }
            }
            let (x, y) = ((a + c) / 2.0, (b + d) / 2.0);
            self.m.bx("Metal", x - (c - a) * 0.2, y - (d - b) * 0.2, z1 - h, x + (c - a) * 0.2, y + (d - b) * 0.2, z1 + 0.45, "b");
            return;
        }
        self.m.bx("Pier", a + 0.12, b + 0.12, z1, c - 0.12, d - 0.12, z1 + 0.75, "bt");
        self.flat("Tower", a, b, c, d, z1);
        let w = Wall { a: [0.0, 0.0], d: [1.0, 0.0], o: [0.0, -1.0] };
        let r = (c - a) * 0.17;
        self.shell(&w, a - 0.35, c + 0.35, -(d + 0.3), -(b - 0.35), z1 + 0.75, 0.2, self.m.pick(8, 5, 3), |s| r * (PI * s).sin());
        for y in [b + 0.12, d - 0.12] { let n = 6; let mut p: Vec<V3> = vec![[a + 0.12, y, z1 + 0.7], [c - 0.12, y, z1 + 0.7]]; p.extend((0..=n).rev().map(|i| { let s = i as f64 / n as f64; [a + 0.12 + (c - a - 0.24) * s, y, z1 + 0.77 + r * (PI * (0.07 + 0.86 * s)).sin()] })); if y > (b + d) / 2.0 { p.reverse() } self.m.poly("Pier", &p) }
    }
    // ---------------------------------------------------------------- the ground
    fn front(&self, r: usize) -> bool { let q = &self.runs[r]; q.di == 0 && q.c[0].1 == 0 || q.di == 1 && q.c[0].0 == self.nx - 1 }
    /// A yard that opens to the street in front of this bay, if there is one.
    fn yard_before(&self, c: (i32, i32)) -> bool { c.1 > 0 && (0..c.1).all(|j| self.hh(c.0, j) == 0) }
    fn ground(&mut self) {
        let (hw, hd) = (self.w / 2.0, self.d / 2.0);
        self.m.bx("Pave", -hw, -hd, 0.0, hw, hd, PV, "b");
        if self.gr == 2 { for r in 0..self.runs.len() { if self.front(r) { self.canopy(r) } } }
        // people go in at the end of the garden where there is one, else in the middle of the front
        let at = |me: &Self, yard: bool| (0..me.runs.len()).find_map(|r| {
            let q = &me.runs[r];
            if q.di != 0 { return None }
            let ks: Vec<usize> = (0..q.c.len()).filter(|k| q.lo[*k] == 0 && if yard { me.yard_before(q.c[*k]) } else { q.c[*k].1 == 0 }).collect();
            if ks.is_empty() { None } else { Some((r, if me.gr == 2 { ks[0] } else { ks[(ks.len() - 1) / 2] })) }
        });
        self.entry = if self.gr == 2 { at(self, false) } else { at(self, true).or_else(|| at(self, false)) };
        for r in 0..self.runs.len() {
            let mut shops = 0;
            for k in 0..self.runs[r].c.len() {
                if self.runs[r].lo[k] > 0 || self.runs[r].k[k] == K::Stair { continue }
                let (w, u0, u1, di, c) = { let q = &self.runs[r]; (q.w, q.us[k], q.us[k + 1], q.di, q.c[k]) };
                let front = self.front(r);
                if self.entry == Some((r, k)) { self.lobby(&w, u0, u1, front) }
                else if self.gr == 2 && front { shops += 1; self.shop(&w, u0, u1, shops + 2 * di, self.end(di, c, -1, 0) == 1, self.end(di, c, 1, 0) == 1) }
                else if self.gr == 3 && (front || di == 0) && u1 - u0 > 2.6 { self.flat_front(&w, u0, u1, (k + di) % 2 == 0, front, self.end(di, c, -1, 0) != 0, self.end(di, c, 1, 0) != 0) }
                else { self.plain(&w, r, k, front) }
            }
            if self.gr != 2 && self.front(r) { self.verge(r) }
        }
        for q in self.rects(0) { self.yard(q) }
    }
    /// The brick round an opening from `a` to `b`, s to t, at the ground floor.
    #[allow(clippy::too_many_arguments)]
    fn round(&mut self, w: &Wall, u0: f64, u1: f64, a: f64, b: f64, s: f64, t: f64) {
        self.q(w, "Stone", u0, u1, 0.0, t, GH - 0.5);
        self.q(w, "Stone", u0, a, 0.0, PV, t); self.q(w, "Stone", b, u1, 0.0, PV, t); self.q(w, "Stone", a, b, 0.0, PV, s);
    }
    /// A quiet bay: a window of a ground floor flat, high up, over a darker base; at the back also the service door.
    fn plain(&mut self, w: &Wall, r: usize, k: usize, front: bool) {
        let (u0, u1, di, c) = { let q = &self.runs[r]; (q.us[k], q.us[k + 1], q.di, q.c[k]) };
        let l = u1 - u0;
        let (e0, e1) = (self.end(di, c, -1, 0), self.end(di, c, 1, 0));
        let h = if front || di == 0 { cl(l / 2.0 - 0.6, 0.5, 2.0) } else { cl(l / 2.0 - 0.8, 0.45, 0.95) };
        let (m, s, t) = ((u0 + u1) / 2.0, if front || di == 0 { 1.35 } else { 1.7 }, 3.3);
        if di == 2 && k == 0 { // the way out at the back
            self.round(w, u0, u1, m, m, PV, 2.6);
            self.door(w, m, 0.02, 1.3, 2.3, "Pier", 1); self.bx(w, "Trim", m - 1.0, m + 1.0, 0.0, 0.38, 2.75, 2.88, "k");
            if self.m.near() { self.lamp(w, m + 1.05, 2.1) }
        } else if self.m.l == 2 { self.q(w, "Stone", u0, u1, 0.0, PV, GH - 0.5); self.gl(w, "Glass", m - h, m + h, 0.05, s, t, 4.0) }
        else { self.round(w, u0, u1, m - h, m + h, s, t); self.window(w, m - h, m + h, s, t, 4.0, K::Ribbon) }
        let (p, q) = (if e0 == 1 { u0 - 0.06 } else { u0 }, if e1 == 1 { u1 + 0.06 } else { u1 });
        if di == 2 && k == 0 { self.bx(w, "Base", p, m - 0.8, 0.0, 0.06, PV, 0.75, "k"); self.bx(w, "Base", m + 0.8, q, 0.0, 0.06, PV, 0.75, "k") } else { self.bx(w, "Base", p, q, 0.0, 0.06, PV, 0.75, "k") }
    }
    /// Beds along the street wall (1), low walls with hedges (3).
    fn verge(&mut self, r: usize) {
        let (w, us, di, lo) = { let q = &self.runs[r]; (q.w, q.us.clone(), q.di, q.lo.clone()) };
        let out = if di == 0 { MS } else { ME };
        let n = us.len() - 1;
        for k in 0..n {
            if lo[k] > 0 || self.entry == Some((r, k)) || self.runs[r].k[k] == K::Stair { continue }
            let c = self.runs[r].c[k];
            let door = self.gr == 3 && us[k + 1] - us[k] > 2.6;
            let (mut a, mut b) = (us[k], us[k + 1]);
            if k == 0 && di == 0 && self.end(di, c, -1, 0) == 1 && c.0 == 0 { a -= MB - 0.05 }
            if k == n - 1 && di == 0 && self.end(di, c, 1, 0) == 1 && c.0 == self.nx - 1 { b += ME - 0.05 }
            if self.gr == 1 { self.strip(&w, a, b, 0.12, out - 0.06, 0.38); continue }
            // the way to a flat's own door goes through the wall
            let gap = if door { let left = (k + di) % 2 == 0; let u = if left { us[k] + 1.2 } else { us[k + 1] - 1.2 }; Some((u - 0.65, u + 0.65)) } else { None };
            for (p, q) in match gap { Some((g, h)) => vec![(a, g), (h, b)], None => vec![(a, b)] } {
                if q - p < 0.35 { continue }
                self.bx(&w, "Stone", p, q, out - 0.27, out - 0.05, PV, 0.8, "b"); self.bx(&w, "Trim", p - 0.03, q + 0.03, out - 0.3, out - 0.02, 0.8, 0.88, "b");
                if self.m.l == 2 { self.bx(&w, "GreenF", p, q, 0.1, out - 0.27, PV, 1.0, "bk") } else { self.bx(&w, "GreenF", p + 0.04, q - 0.04, out - 0.72, out - 0.29, PV, 1.12, "b"); if q - p > 1.6 { self.drift(w.at(p + 0.2, 0.22, PV), w.at(q - 0.2, 0.22, PV), 0.16, 0.4, "Bloom", true) } }
            }
        }
    }
    /// A bed along a wall, between o0 and o1.
    fn strip(&mut self, w: &Wall, a: f64, b: f64, o0: f64, o1: f64, hh: f64) {
        let (p, q) = (w.at(a, o0, 0.0), w.at(b, o1, 0.0));
        self.bed(p[0].min(q[0]), p[1].min(q[1]), p[0].max(q[0]), p[1].max(q[1]), PV, hh)
    }
    #[allow(clippy::too_many_arguments)]
    fn door(&mut self, w: &Wall, u: f64, o: f64, wd: f64, hh: f64, mat: &str, leaves: i32) {
        let (h, z) = (wd / 2.0, PV);
        if !self.m.near() { self.q(w, mat, u - h, u + h, o + 0.06, z, z + hh); self.gl(w, "Glass", u - h + 0.2, u + h - 0.2, o + 0.12, z + 0.8, z + hh - 0.2, 4.0); return }
        for (p, q) in [(u - h - 0.1, u - h), (u + h, u + h + 0.1)] { self.bx(w, "Metal", p, q, o - 0.05, o + 0.14, z, z + hh + 0.1, "kb") }
        self.bx(w, "Metal", u - h, u + h, o - 0.05, o + 0.14, z + hh, z + hh + 0.1, "klr");
        for k in 0..leaves {
            let a = u - h + wd * k as f64 / leaves as f64 + 0.02;
            let b = a + wd / leaves as f64 - 0.04;
            self.bx(w, mat, a, b, o - 0.05, o + 0.05, z, z + 0.45, "kb"); self.bx(w, mat, a, b, o - 0.05, o + 0.05, z + hh - 0.14, z + hh, "kt");
            for q in [a, b - 0.14] { self.bx(w, mat, q, q + 0.14, o - 0.05, o + 0.05, z + 0.45, z + hh - 0.14, "kbt") }
            self.gl(w, "Glass", a + 0.14, b - 0.14, o, z + 0.45, z + hh - 0.14, 4.0);
            let (p, q) = if k == 0 { (b - 0.1, b - 0.05) } else { (a + 0.05, a + 0.1) };
            self.bx(w, "Trim", p, q, o + 0.05, o + 0.11, z + 0.9, z + 1.4, "k");
        }
    }
    fn lamp(&mut self, w: &Wall, u: f64, z: f64) { self.bx(w, "Metal", u - 0.05, u + 0.05, 0.0, 0.16, z + 0.28, z + 0.34, ""); self.bx(w, "Glow", u - 0.09, u + 0.09, 0.08, 0.26, z - 0.08, z + 0.28, "") }
    fn way_in(&mut self, w: &Wall, u: f64, o: f64, rank: u8) { let p = w.at(u, o, 0.0); self.ways.push((rank, [p[0], p[1]])) }
    /// The glazed lobby, lit, with the canopy that comes out over the path: thin, curved as the roof on top.
    fn lobby(&mut self, w: &Wall, u0: f64, u1: f64, front: bool) {
        let (a, b, t, dp) = (u0 + 0.45, u1 - 0.45, 3.2, 1.1);
        let m = (a + b) / 2.0;
        self.round(w, u0, u1, a, b, PV, t);
        self.jamb(w, "Trim", a, b, 0.0, dp, PV, t, "Path");
        self.q(w, "Lit", a, b, -dp, PV, t);
        self.way_in(w, m, 0.0, 0);
        self.door(w, m, -0.35, 1.8, 2.35, "Wood", 2);
        if self.m.l < 2 { self.gl(w, "Glass", m - 1.0, m + 1.0, -0.36, PV + 2.45, t, 4.0) }
        if self.m.near() {
            for (p, q) in [(a, m - 1.0), (m + 1.0, b)] {
                if q - p < 0.35 { continue }
                let n = rnd((q - p) / 1.3).max(1);
                for i in 0..=n { let u = cl(p + (q - p) * i as f64 / n as f64, p + 0.04, q - 0.04); self.bx(w, "Trim", u - 0.04, u + 0.04, -0.4, -0.28, PV, t, "bt") }
                self.bx(w, "Base", p, q, -0.45, -0.28, PV, PV + 0.35, "kb"); self.bx(w, "Trim", p, q, -0.4, -0.28, PV + 2.35, PV + 2.45, "klr");
                let c = (p + q) / 2.0; // a plant and a picture in the light
                if q - p > 0.7 { self.bx(w, "Base", c - 0.2, c + 0.2, -0.95, -0.6, PV, PV + 0.45, "b"); let p = w.at(c, -0.78, PV + 0.45); self.bush(p, 0.3, 1.2, "Green"); self.bx(w, "Accent", c - 0.35, c + 0.35, -dp, -dp + 0.05, 1.5, 2.4, "k") }
            }
        }
        // the canopy: as far as the street, but no further than people carry an umbrella for
        let deep = -w.at(0.0, 0.0, 0.0)[1]; let _ = deep;
        let to = if front { MS + 1.15 } else { (w.at(m, 0.0, 0.0)[1] + self.d / 2.0 + 0.6).min(9.0) };
        let h = if self.gr == 3 { 1.3 } else if front { cl((u1 - u0) / 2.0 + 0.2, 1.5, 2.6) } else { 1.45 };
        if self.gr == 3 && !front { // through the garden: a pergola
            let (p, y) = (w.at(m, 0.0, 0.0)[0], w.at(m, 0.0, 0.0)[1]);
            self.pergola(p - 1.05, y - to + 1.0, p + 1.05, y - 0.35, PV); return;
        }
        if self.gr == 2 { return }
        let r = if front { 0.36 } else { 0.42 };
        self.shell(w, m - h, m + h, 0.02, to, 2.95, 0.13, self.m.pick(8, 5, 3), |s| r * (PI * s).sin());
        let n = if front { 1 } else { rnd(to / 3.2).max(1) };
        for i in 1..=n { let o = if front { MS - 0.2 } else { to * i as f64 / n as f64 - 0.35 }; for s in [-1.0, 1.0] { let u = m + s * (h - 0.25); if self.m.near() { let p = w.at(u, o, 0.0); self.m.prism("Metal", &ngon(p[0], p[1], 0.07, 8, 0.0), PV, 3.0 + r * 0.3, None, None) } else if self.m.l == 1 { self.skin(w, "Metal", u - 0.06, u + 0.06, o - 0.06, o + 0.06, PV, 3.0, "flr") } } }
    }
    /// A shop: a lit window with goods in it, a door in a strong colour, a top light; its board stands over the canopy.
    fn shop(&mut self, w: &Wall, u0: f64, u1: f64, no: usize, c0: bool, c1: bool) {
        let (a, b, t, o) = (u0 + if c0 { 0.45 } else { 0.2 }, u1 - if c1 { 0.45 } else { 0.2 }, 2.8, -0.3);
        self.round(w, u0, u1, a, b, PV, t);
        for (p, q) in [(u0, a), (b, u1)] { self.bx(w, "Base", p, q, 0.0, 0.05, PV, 2.9, "kb") }
        let left = no % 2 == 0;
        let dw = 1.15f64.min((b - a) * 0.5);
        let m = if left { a + 0.1 + dw / 2.0 } else { b - 0.1 - dw / 2.0 };
        let (ga, gb) = if left { (m + dw / 2.0 + 0.12, b) } else { (a, m - dw / 2.0 - 0.12) };
        let (da, db) = if left { (a, ga) } else { (gb, b) };
        self.way_in(w, m, 0.0, 2 + no as u8);
        self.jamb(w, "Trim", da, db, 0.0, 0.8, PV, t, "Path");
        self.gl(w, "Shop", da, db, -0.8, PV, t, 4.0);
        self.door(w, m, -0.72, dw, 2.25, ["Door", "Sign", "Accent"][no % 3], 1);
        if self.m.l == 2 { self.gl(w, "Shop", ga, gb, 0.02, 0.55, t, 4.0); self.q(w, "Accent", ga, gb, 0.04, PV, 0.55) }
        else {
            self.bx(w, "Accent", ga, gb, o - 0.1, 0.02, PV, 0.55, "kblr");
            self.jamb(w, "Lit", ga, gb, 0.0, 1.0, 0.55, t, "Wood"); self.q(w, "Lit", ga, gb, -1.0, 0.55, t);
            if self.m.near() {
                let n = rnd((gb - ga) / 1.5).max(1);
                for i in 0..=n { let u = cl(ga + (gb - ga) * i as f64 / n as f64, ga + 0.04, gb - 0.04); self.bx(w, "Trim", u - 0.04, u + 0.04, -0.12, 0.0, 0.55, t, "kbt") }
                self.bx(w, "Trim", ga, gb, -0.12, 0.0, 2.3, 2.38, "klr");
                let wd = (gb - ga) / n as f64;
                for i in 0..n { self.goods(w, ga + wd * (i as f64 + 0.5), -0.45, 0.55, no + i as usize, wd) }
            }
        }
        // the blank board: the game writes the tenant's name on it
        let l = (u1 - u0 - 0.7).min(3.4);
        if l >= 1.6 {
            let c = (u0 + u1) / 2.0;
            let (z, h, o) = (3.52, 0.5, Self::reach(if w.o[1] < -0.5 { 0 } else { 1 }) - 0.05); // on the edge of the canopy
            if self.m.near() { self.bx(w, "Sign", c - l / 2.0, c + l / 2.0, o - 0.08, o, z - h / 2.0, z + h / 2.0, ""); for u in [c - l * 0.32, c + l * 0.32] { self.bx(w, "Metal", u - 0.04, u + 0.04, o - 0.07, o - 0.02, 3.15, z - h / 2.0, "bt") } }
            else { self.q(w, "Sign", c - l / 2.0, c + l / 2.0, o, z - h / 2.0, z + h / 2.0); self.skin(w, "Sign", c - l / 2.0, c + l / 2.0, o - 0.08, o, z - h / 2.0, z + h / 2.0, "kt") }
            let p = w.at(c, o, z);
            self.info.boards.push(Board { x: p[0], y: p[1], z, face: w.o[1].atan2(w.o[0]), w: l, h });
        }
    }
    /// What stands in a shop window: figures in clothes, shelves of goods, a table with a lamp.
    fn goods(&mut self, w: &Wall, u: f64, o: f64, z: f64, t: usize, wd: f64) {
        let it = |k: usize| ["Door", "Cloth", "Accent", "Wood"][k % 4];
        match t % 3 {
            0 => for (q, c) in [(-0.24, it(t)), (0.24, it(t + 1))] {
                let v = u + q;
                self.bx(w, c, v - 0.15, v + 0.15, o - 0.18, o, z + 0.12, z + 1.2, "kb"); self.bx(w, "Wood", v - 0.08, v + 0.08, o - 0.17, o - 0.02, z + 1.24, z + 1.46, "kb"); self.bx(w, "Metal", v - 0.12, v + 0.12, o - 0.22, o + 0.04, z, z + 0.12, "kb");
            },
            1 => for (i, y) in [0.0, 0.58, 1.16].into_iter().enumerate() {
                self.bx(w, "Wood", u - wd * 0.4, u + wd * 0.4, o - 0.35, o, z + y, z + y + 0.06, "k");
                for q in 0..3 { let (e, v) = (0.22 + 0.1 * ((t + q) % 3) as f64, u - wd * 0.32 + wd * 0.24 * q as f64); self.bx(w, it(t + q + i), v, v + 0.19, o - 0.3, o - 0.1, z + y + 0.06, z + y + 0.06 + e, "kb") }
            },
            _ => {
                self.bx(w, "Wood", u - wd * 0.36, u + wd * 0.36, o - 0.34, o, z + 0.5, z + 0.58, "k"); self.bx(w, "Metal", u - 0.06, u + 0.06, o - 0.22, o - 0.12, z, z + 0.5, "kbt");
                for (q, i) in [(-0.26, 1), (0.0, 0), (0.26, 2)] { self.bx(w, it(t + i), u + q - 0.1, u + q + 0.1, o - 0.26, o - 0.06, z + 0.58, z + 0.8 + if i == 0 { 0.15 } else { 0.0 }, "kb") }
                self.bx(w, "Glow", u - 0.2, u + 0.2, o - 0.3, o, z + 1.5, z + 1.68, "");
            }
        }
    }
    /// How far the canopy over the shops comes out of a wall to the south, to the east.
    fn reach(di: usize) -> f64 { if di == 0 { MS + 1.2 } else { ME + 1.1 } }
    /// The long flat canopy over the shops: a thin plate with a pale edge, a round hole with a pale rim in every bay.
    fn canopy(&mut self, r: usize) {
        let (w, di, us) = (self.runs[r].w, self.runs[r].di, self.runs[r].us.clone());
        let l = us[us.len() - 1];
        let (o1, side) = (Self::reach(di), Self::reach(1));
        let corner = di == 0 && self.end(0, *self.runs[r].c.last().unwrap(), 1, 0) == 1;
        let (z0, z1, end) = (2.96, 3.12, l + if corner { side } else { 0.0 });
        let (za, lip) = (z0 - 0.03, z1 + 0.07); // the edge stands up a little over the plate
        self.skin(&w, "Trim", 0.0, end, 0.0, o1, za, lip, if di == 0 { "flr" } else { "fr" });
        if corner { self.skin(&w, "Trim", l, end, 0.0, o1, za, lip, "k") }
        if self.m.l == 2 { self.lid(&w, "CanF", 0.0, end, 0.0, o1, lip); return }
        self.lid(&w, "Trim", 0.0, end, o1 - 0.16, o1, lip);
        if corner { self.lid(&w, "Trim", end - 0.16, end, 0.0, o1 - 0.16, lip); self.skin(&w, "Trim", end - 0.16, end, 0.0, o1 - 0.16, z1, lip, "l") }
        self.skin(&w, "Trim", 0.0, end, o1 - 0.16, o1, z1, lip, "k");
        self.skin(&w, "Trim", 0.0, end, o1 - 0.16, o1, za, za, "b"); self.skin(&w, "Trim", 0.0, end, o1 - 0.16, o1 - 0.16, za, z0, "k");
        let mut cells: Vec<(f64, f64)> = vec![];
        for p in us.windows(2) { cells.push((p[0], p[1])) }
        if corner { cells.push((l, end - 0.16)) }
        let ring = self.m.pick(5, 2, 1); // pieces to a quarter
        for (a, b) in cells {
            let (cx, cy) = ((a + b) / 2.0, o1 * 0.52);
            let rad = ((b - a) / 2.0 - 0.35).min(o1 * 0.31);
            let c = [[a, 0.0], [b, 0.0], [b, o1 - 0.16], [a, o1 - 0.16]];
            let mut p: Vec<V2> = vec![];
            for q in 0..4 { for s in 0..ring { p.push(lerp2(c[q], c[(q + 1) % 4], s as f64 / ring as f64)) } }
            let at = |rad: f64| -> Vec<V2> { p.iter().map(|q| { let (x, y) = (q[0] - cx, q[1] - cy); let t = rad / x.hypot(y); [cx + x * t, cy + y * t] }).collect() };
            let (hole, rim) = (at(rad), at(rad + 0.17));
            for s in 0..p.len() {
                let e = (s + 1) % p.len();
                let v = |q: V2, z: f64| w.at(q[0], q[1], z);
                // (o runs the other way than y: this order looks up)
                self.m.quad("Can", v(rim[s], z1), v(rim[e], z1), v(p[e], z1), v(p[s], z1));
                self.m.quad("Trim", v(p[s], z0), v(p[e], z0), v(hole[e], z0), v(hole[s], z0));
                self.m.quad("Trim", v(hole[s], z0), v(hole[e], z0), v(hole[e], lip), v(hole[s], lip));
                self.m.quad("Trim", v(hole[s], lip), v(hole[e], lip), v(rim[e], lip), v(rim[s], lip));
                self.m.quad("Trim", v(rim[e], z1), v(rim[s], z1), v(rim[s], lip), v(rim[e], lip));
            }
        }
        if !self.m.near() { return }
        // a slim post on every bay line, inside the lot
        let o = if di == 0 { MS } else { ME } - 0.15;
        for (k, u) in us.iter().enumerate() {
            let u = if k == 0 { if di == 1 { continue } u + 0.25 } else if k == us.len() - 1 { if corner { *u } else { u - 0.25 } } else { *u };
            let q = w.at(u, o, 0.0);
            self.m.prism("Metal", &ngon(q[0], q[1], 0.07, 8, 0.0), PV, z0, None, None)
        }
    }
    /// A flat with its own door: a small porch, a wide window.
    #[allow(clippy::too_many_arguments)]
    fn flat_front(&mut self, w: &Wall, u0: f64, u1: f64, left: bool, front: bool, c0: bool, c1: bool) {
        let m = if left { u0 + 1.2 } else { u1 - 1.2 };
        let (a, b) = if left { (m + 0.85, u1 - 0.45) } else { (u0 + 0.45, m - 0.85) };
        let (da, db, dt) = (m - 0.65, m + 0.65, 2.65);
        let mat = ["Door", "Sign", "Accent"][(Dice::at(w.at(u0, 0.0, 0.0)).f() * 2.99) as usize];
        self.way_in(w, m, 0.0, if front { 2 } else { 4 });
        // brick: over the door, beside it, round the window
        self.q(w, "Stone", u0, u1, 0.0, 3.0, GH - 0.5);
        self.q(w, "Stone", da, db, 0.0, dt, 3.0);
        let (p, q) = if left { (u0, da) } else { (db, u1) };
        self.q(w, "Stone", p, q, 0.0, PV, 3.0);
        let (p, q) = if left { (db, u1) } else { (u0, da) };
        self.jamb(w, "Trim", da, db, 0.0, 0.5, PV, dt, "Path"); self.q(w, "Pier", da, db, -0.5, PV, dt);
        self.door(w, m, -0.42, 1.05, 2.3, mat, 1);
        if b - a > 0.7 {
            self.q(w, "Stone", p, a, 0.0, PV, 3.0); self.q(w, "Stone", b, q, 0.0, PV, 3.0); self.q(w, "Stone", a, b, 0.0, PV, 0.95);
            if self.m.l == 2 { self.q(w, "Stone", a, b, 0.0, 0.95, 3.0); self.gl(w, "Glass", a, b, 0.05, 0.95, 3.0, 4.0) } else { self.window(w, a, b, 0.95, 3.0, 4.0, K::Ribbon) }
        } else { self.q(w, "Stone", p, q, 0.0, PV, 3.0) }
        let (p, q) = if left { (u0 + if c0 { 0.15 } else { 0.0 }, m + 1.0) } else { (m - 1.0, u1 - if c1 { 0.15 } else { 0.0 }) };
        self.bx(w, "Trim", p, q, 0.0, 0.95, 2.76, 2.94, "k");
        if self.m.near() { self.lamp(w, m + if left { -0.85 } else { 0.85 }, 2.0) }
    }
    /// The garden on the ground: before the lobby, in front of the flats, or behind the building.
    fn yard(&mut self, q: Rect4) {
        let [mut a, mut b, mut c, mut d] = self.plan(q);
        let s = [0, 1, 2, 3].map(|di| self.beside(q, di, 0));
        if q.2 == 0 { b = -self.d / 2.0 } if q.1 == self.nx { c = self.w / 2.0 } if q.3 == self.ny { d = self.d / 2.0 } if q.0 == 0 { a = -self.w / 2.0 }
        let mut t = Dice::at([a, d, 0.5]);
        // the path to the door comes through here
        let way = self.entry.and_then(|(r, k)| { let e = &self.runs[r]; let (i, j) = e.c[k]; if i >= q.0 && i < q.1 && j == q.3 { Some(e.w.at((e.us[k] + e.us[k + 1]) / 2.0, 0.0, 0.0)[0]) } else { None } });
        let wall = |di: usize| if s[di] == 1 { 0.75 } else { 0.12 };
        let (x0, x1, y0, y1) = (a + wall(3), c - wall(1), b + 0.12, d - wall(2) - if s[2] == 1 { 0.6 } else { 0.0 });
        let parts: Vec<(f64, f64)> = match way { Some(x) => { self.flat("Path", x - 1.15, b, x + 1.15, d, PV + 0.02); vec![(x0, x - 1.45), (x + 1.45, x1)] } None => vec![(x0, x1)] };
        for (p, r) in parts {
            if r - p < 0.6 || y1 - y0 < 0.6 { continue }
            if r - p < 2.4 || y1 - y0 < 2.0 { // a bed with trees in a row
                self.bed(p, y0, r, y1, PV, 0.42);
                if r - p > 1.1 { let n = rnd((y1 - y0) / 4.2).max(1); for i in 0..n { self.tree((p + r) / 2.0, y0 + (y1 - y0) * (i as f64 + 0.5) / n as f64, 0.4, cl((r - p) * 0.55, 0.8, 1.25)) } }
                continue;
            }
            // a lawn between beds, trees where the sun is
            let bw = cl((r - p) * 0.2, 0.6, 1.2);
            self.m.bx("Lawn", p + bw, y0 + bw, PV, r - bw, y1 - bw * 0.6, PV + 0.14, "b");
            self.bed(p, y0, r, y0 + bw, PV, 0.42); self.bed(p, y0 + bw, p + bw, y1, PV, 0.42); if r - p > 4.0 { self.bed(r - bw, y0 + bw, r, y1, PV, 0.42) }
            let n = rnd((y1 - y0) / 5.0).max(1);
            for i in 0..n { let y = y0 + bw + (y1 - y0 - bw) * (i as f64 + 0.35) / n as f64; let u = p + (r - p) * if i % 2 == 0 { t.u(0.25, 0.4) } else { t.u(0.6, 0.75) }; self.tree(u, y, PV, t.u(1.25, 1.6).min((r - p) * 0.35)); }
            if r - p > 7.0 { self.tree(r - 1.8, y0 + 2.0, PV, 1.4); if y1 - y0 > 6.0 { self.parasol(p + (r - p) * 0.55, y1 - 2.2, PV + 0.14, "Accent") } }
        }
    }
}
