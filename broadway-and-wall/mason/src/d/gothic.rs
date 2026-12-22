//! GOTHIC OFFICE BLOCK, the everyday cousin of the American Radiator Building (Hood and Fouilhoux, New York, 1924) and the
//! Woolworth Building (Gilbert, 1912): stone piers run from the pavement to pinnacles, windows and dark metal spandrels
//! lie sunk between them. The plan is a grid of whole bays with a floor count each, so every step, terrace and court is
//! whole bays wide and ends in the same pointed arch and gable.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// the wall line lies this far inside the lot; piers stand in front of it
const IN: f64 = 1.15;
/// half width of a pier, how far it stands out, depth of the glass
const HW: f64 = 0.62;
const PO: f64 = 0.62;
const GB: f64 = -0.60;
/// the two lowest floors are one stage
const A1: f64 = 2.0 * FL;
/// the cloister: depth of the walk behind the wall line, springing and rise of its arches
const CD: f64 = 3.7;
const CSP: f64 = 3.3;
const CRI: f64 = 2.75;

fn or<T>(c: bool, a: T, b: T) -> T { if c { a } else { b } }
fn rnd(x: f64) -> i32 { round_even(x) as i32 }
/// Chance between a and b, seeded by where a piece stands: what one level of detail leaves out never moves another piece.
fn some(x: f64, y: f64, k: u64, a: f64, b: f64) -> f64 {
    let mut v = (((x * 16.0).round() as i64 as u64) ^ ((y * 16.0).round() as i64 as u64).rotate_left(29) ^ k.rotate_left(51)).wrapping_add(0x9e37_79b9_7f4a_7c15);
    v = (v ^ (v >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    a + (b - a) * ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
}

/// A wall seen from outside: u along it from `a`, w out of it, z up.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall {
    fn p(self, u: f64, w: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * w, self.a[1] + self.d[1] * u + self.o[1] * w, z] }
}
/// A pier's own frame: where its section's two measures run.
#[derive(Clone, Copy)]
struct Frame { x: f64, y: f64, a: V2, b: V2 }
impl Frame {
    fn at(self, q: V2) -> V2 { [self.x + self.a[0] * q[0] + self.b[0] * q[1], self.y + self.a[1] * q[0] + self.b[1] * q[1]] }
}
/// direction along a front and outwards
fn side(s: char) -> (V2, V2) {
    match s { 'S' => ([1.0, 0.0], [0.0, -1.0]), 'E' => ([0.0, 1.0], [1.0, 0.0]), 'N' => ([-1.0, 0.0], [0.0, 1.0]), _ => ([0.0, -1.0], [-1.0, 0.0]) }
}
/// A pointed arch, left springer to right springer: two arcs, or a flattened Tudor curve when it is low.
fn parc(c: f64, r: f64, sp: f64, rise: f64, n: usize) -> Vec<V2> {
    let k = n as f64;
    let mut l: Vec<V2> = if rise >= r * 1.02 {
        let q = (rise * rise + r * r) / (2.0 * r);
        let t1 = rise.atan2(r - q);
        (0..=n).map(|i| { let t = PI + (t1 - PI) * i as f64 / k; [c - r + q + q * t.cos(), sp + q * t.sin()] }).collect()
    } else { (0..=n).map(|i| { let i = i as f64; [c - r + r * i / k, sp + rise * (0.5 * i / k + 0.5 * (1.0 - (1.0 - i / k).powi(3)))] }).collect() };
    l[n] = [c, sp + rise];
    for i in (0..n).rev() { l.push([2.0 * c - l[i][0], l[i][1]]) }
    l
}
fn ring(c: f64, zc: f64, r: f64, n: usize, k: f64, way: f64) -> Vec<V2> {
    (0..n).map(|i| { let t = way * 2.0 * PI * i as f64 / n as f64 + k; [c + r * t.cos(), zc + r * t.sin()] }).collect()
}
fn sq(x: f64, y: f64, k: f64, d: V2) -> [V2; 4] {
    let o = [-d[1], d[0]];
    [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0f64]].map(|[a, b]| [x + (d[0] * a + o[0] * b) * k / 2.0, y + (d[1] * a + o[1] * b) * k / 2.0])
}
fn flat_s(hw: f64, po: f64) -> Vec<V2> { vec![[-hw, GB], [-hw, 0.12], [-hw * 0.6, 0.30], [-hw * 0.6, po], [hw * 0.6, po], [hw * 0.6, 0.30], [hw, 0.12], [hw, GB]] }
fn corn_s(hw: f64, po: f64) -> Vec<V2> { let n = po * 0.62; vec![[-hw, GB], [-hw, po], [po - n, po], [po - n, po - n], [po, po - n], [po, -hw], [GB, -hw]] }
const FM: [&str; 7] = ["Reveal", "Reveal", "Reveal", "Pier", "Reveal", "Reveal", "Reveal"];
const CM: [&str; 6] = ["Reveal", "Pier", "Reveal", "Reveal", "Pier", "Reveal"];
/// Shop rhythm of a front, symmetrical: (first bay, how many bays, is it the entrance).
fn bays(n: i32) -> Vec<(i32, i32, bool)> {
    let m = or(n % 2 == 1, 1, 2);
    let hf = (n - m) / 2;
    let mut l = vec![2; (hf / 2) as usize];
    if hf % 2 == 1 { l.push(1) }
    let all = l.iter().map(|q| (*q, false)).chain([(m, true)]).chain(l.iter().rev().map(|q| (*q, false)));
    let mut k = 0;
    all.map(|(q, e)| { k += q; (k - q, q, e) }).collect()
}

struct G {
    m: Mesh, info: Info, w: f64, d: f64, n: i32, h: f64, sh: u8, gr: u8,
    nx: i32, ny: i32, px: f64, py: f64, gx: Vec<f64>, gy: Vec<f64>,
    /// floors of the base, and its top
    bf: i32, zb: f64,
    /// floors of each cell [i][j]; cells under a copper roof, and which way it runs
    ht: Vec<Vec<i32>>, pitch: Vec<(i32, i32, char)>,
    lev: Vec<i32>, core: [i32; 4],
    /// shape 1: bays of a corner step; 2: floors of the block; 3: bays of a wing, bays the court is deep, floors of a wing
    c: i32, s1: i32, wg: i32, fr: i32, ew: i32,
    /// shape 1 on a narrow lot: a flat roof in place of the copper ones
    level: bool,
    /// a big building: its many bays are drawn with fewer pieces each
    lite: bool,
    /// piers left out at the ground by wide shops
    skip: Vec<(i32, i32)>,
    /// doors met so far: the main ones have the lowest number
    ways: Vec<(u8, V2)>,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut g = G::plan(std::mem::take(m), lot);
    g.m.soft = vec!["Green".into()];
    if g.gr == 1 { g.portal('S'); g.portal('E') }
    if g.gr == 3 { g.walk() }
    let (w2, d2) = (g.w / 2.0, g.d / 2.0);
    if g.gr != 3 { g.m.prism("Pave", &rect(-w2, -d2, w2, d2), 0.0, 0.05, Some("Pave"), None) }
    else { let (yi, xi) = (IN - d2 + CD, w2 - IN - CD); g.m.prism("Pave", &rect(-w2, yi, xi, d2), 0.0, 0.05, Some("Pave"), None) }
    for i in 0..g.nx { for j in 0..g.ny { for s in "SENW".chars() { g.strip(i, j, s) } } }
    for i in 0..=g.nx { for j in 0..=g.ny { g.pier(i, j) } }
    g.roofs();
    g.tell();
    *m = g.m;
    g.info
}

impl G {
    // ------------------------------------------------------------------ the grid of bays and the floors of each cell
    fn plan(m: Mesh, lot: Lot) -> G {
        let (w, d, n, sh, gr) = (lot.w, lot.d, lot.floors.max(1) as i32, lot.shape, lot.ground);
        let (x, y) = (w / 2.0 - IN, d / 2.0 - IN);
        let odd = |l: f64| { let n = rnd(l / 4.45).max(3); if n % 2 == 1 { n } else if l / (n + 1) as f64 >= 3.9 || l / (n - 1) as f64 > 4.9 { n + 1 } else { n - 1 } };
        let (mut nx, mut ny) = (odd(2.0 * x), odd(2.0 * y));
        if sh == 3 {
            // wings of two bays; of one on a lot too narrow for that
            nx = if 2.0 * x < 14.0 { 3 } else if 2.0 * x < 18.4 { 4 } else { (2 * rnd(2.0 * x / or(2.0 * x < 27.0, 7.6, 8.4))).max(6) };
            ny = rnd(2.0 * y / 4.45).max(3);
        }
        let (px, py) = (2.0 * x / nx as f64, 2.0 * y / ny as f64);
        let mut bf = if n >= 20 { 4 } else if n >= 11 { 3 } else { 2 };
        if sh == 3 && bf == 4 { bf = 3 }
        let f = |t: f64| rnd(n as f64 * t);
        let mut ht = vec![vec![n; ny as usize]; nx as usize];
        let mut pitch = vec![];
        let (mut c, mut s1, mut wg, mut fr, mut ew) = (0, 0, 0, 0, 0);
        let mut level = false;
        let (core, mut lev);
        if sh == 1 {
            let k = nx.min(ny);
            c = rnd(k as f64 / 6.0).min(((k - 1) / 4).max(1)).max(1);
            let two = k - 4 * c >= 1;
            s1 = f(0.59).max(bf + 1);
            let mut s2 = or(two, f(0.79).max(s1 + 1), n);
            if n < 10 { s1 = (n - 3).max(bf); s2 = (n - 1).max(s1 + 1) }
            for i in 0..nx { for j in 0..ny {
                let (a, b) = (i.min(nx - 1 - i), j.min(ny - 1 - j));
                if a < c && b < c { ht[i as usize][j as usize] = s1 }
                else if two && ((a < 2 * c && b < c) || (a < c && b < 2 * c)) { ht[i as usize][j as usize] = s2 }
                else if a < c { pitch.push((i, j, 'x')) }
                else if b < c { pitch.push((i, j, 'y')) }
            } }
            level = ((nx - 2 * c) as f64 * px).min((ny - 2 * c) as f64 * py) < 7.0;
            if level { pitch.clear() }
            core = [c, c, nx - 1 - c, ny - 1 - c];
            lev = vec![bf, s1, s2, n];
        } else if sh == 2 {
            s1 = f(0.385).min(f(0.27).max(12)).max(bf + 1);
            let (mm, ff) = (rnd(nx as f64 * 0.2).max(1), rnd(ny as f64 * 0.29).max(1));
            // three bays only: the tower keeps to the west side, or takes the whole width when it is tall
            let (l, r) = if nx > 3 { (mm, mm) } else if n > 20 { (0, 0) } else { (0, 1) };
            core = [l, ff, nx - 1 - r, ny - 1];
            for i in 0..nx { for j in 0..ny { if !(core[0] <= i && i <= core[2] && core[1] <= j && j <= core[3]) { ht[i as usize][j as usize] = s1 } } }
            lev = vec![bf, s1, n - rnd((n - s1) as f64 * 0.34).min(7).max(2), n];
        } else {
            wg = nx / 3;
            let back = rnd(ny as f64 * 0.42).max(2);
            fr = ny - back;
            ew = n - or(n > 12, f(0.14).max(2), 2);
            for i in 0..nx { for j in 0..fr {
                if wg <= i && i < nx - wg { ht[i as usize][j as usize] = bf } else { ht[i as usize][j as usize] = ew; pitch.push((i, j, 'w')) }
            } }
            core = [0, fr, nx - 1, ny - 1];
            lev = if n > 12 { vec![bf, bf + rnd((ew - bf) as f64 * 0.58), ew, n] } else { vec![bf, ew, n] };
        }
        lev.sort();
        lev.dedup();
        // no shaft runs on for more than some eighteen floors without a row of arches
        for q in lev.clone().windows(2) { let k = q[1] - q[0]; if k > 18 { let p = rnd(k as f64 / 15.5).max(2); lev.extend((1..p).map(|t| q[0] + rnd((k * t) as f64 / p as f64))) } }
        lev.sort();
        let mut g = G { m, info: Info::default(), w, d, n, h: n as f64 * FL, sh, gr, nx, ny, px, py,
            gx: (0..=nx).map(|i| -x + i as f64 * px).collect(), gy: (0..=ny).map(|j| -y + j as f64 * py).collect(),
            bf, zb: bf as f64 * FL, ht, pitch, lev, core, c, s1, wg, fr, ew, level, lite: 2 * (nx + ny) >= 28, skip: vec![], ways: vec![] };
        if gr == 2 {
            for (k, q, _) in bays(nx) { if q == 2 { g.skip.extend([(k + 1, 0), (k + 1, ny)]) } }
            for (k, q, _) in bays(ny) { if q == 2 { g.skip.extend([(0, k + 1), (nx, k + 1)]) } }
        }
        g
    }
    fn fl(&self, i: i32, j: i32) -> i32 { if i >= 0 && i < self.nx && j >= 0 && j < self.ny { self.ht[i as usize][j as usize] } else { 0 } }
    fn x(&self, i: i32) -> f64 { self.gx[i as usize] }
    fn y(&self, j: i32) -> f64 { self.gy[j as usize] }
    /// a bay under the great gables of the tall block behind a court
    fn crowned(&self, i: i32) -> bool { self.sh == 3 && self.nx > 3 && (i == self.nx / 2 - 1 || i == self.nx / 2) }
    fn pit(&self, i: i32, j: i32) -> Option<char> { self.pitch.iter().find(|p| p.0 == i && p.1 == j).map(|p| p.2) }
    /// the bays under the great portal of a front of n bays
    fn under(n: i32, k: i32) -> bool { let m = n / 2; k == m || (n % 2 == 0 && k == m - 1) }
    /// does the great portal stand in front of this pier?
    fn covered(&self, i: i32, j: i32) -> bool {
        let q = |n: i32, k: i32| { let m = n / 2; k == m || (n % 2 == 1 && k == m + 1) };
        self.gr == 1 && ((j == 0 && q(self.nx, i)) || (i == self.nx && q(self.ny, j)))
    }

    // ------------------------------------------------------------------ pieces on a wall
    fn face(&mut self, wl: Wall, m: &str, u0: f64, u1: f64, w: f64, z0: f64, z1: f64) { self.m.quad(m, wl.p(u0, w, z0), wl.p(u1, w, z0), wl.p(u1, w, z1), wl.p(u0, w, z1)) }
    fn back(&mut self, wl: Wall, m: &str, u0: f64, u1: f64, w: f64, z0: f64, z1: f64) { self.m.quad(m, wl.p(u1, w, z0), wl.p(u0, w, z0), wl.p(u0, w, z1), wl.p(u1, w, z1)) }
    /// A block on the wall: always its face and top; `k`: e both ends, u underside, b back; its top rises by `slope` to the wall.
    #[allow(clippy::too_many_arguments)]
    fn slab(&mut self, wl: Wall, m: &str, u0: f64, u1: f64, w0: f64, w1: f64, z0: f64, z1: f64, slope: f64, k: &str) {
        let mut q = [(u1 - u0).abs(), w1 - w0, z1 - z0];
        q.sort_by(f64::total_cmp);
        if q[1] < THIN[self.m.l as usize] { return }
        let was = self.m.fine;
        self.m.fine |= self.m.near() && q[1] < FINE;
        self.face(wl, m, u0, u1, w1, z0, z1);
        self.m.quad(m, wl.p(u0, w1, z1), wl.p(u1, w1, z1), wl.p(u1, w0, z1 + slope), wl.p(u0, w0, z1 + slope));
        if k.contains('e') {
            self.m.quad(m, wl.p(u1, w1, z0), wl.p(u1, w0, z0), wl.p(u1, w0, z1 + slope), wl.p(u1, w1, z1));
            self.m.quad(m, wl.p(u0, w0, z0), wl.p(u0, w1, z0), wl.p(u0, w1, z1), wl.p(u0, w0, z1 + slope));
        }
        if k.contains('u') && self.m.near() { self.m.quad(m, wl.p(u0, w0, z0), wl.p(u1, w0, z0), wl.p(u1, w1, z0), wl.p(u0, w1, z0)) }
        if k.contains('b') { self.back(wl, m, u0, u1, w0, z0, z1 + slope) }
        self.m.fine = was;
    }
    fn glass(&mut self, wl: Wall, m: &str, u0: f64, u1: f64, w: f64, z0: f64, z1: f64) {
        self.m.quad_uv(m, wl.p(u0, w, z0), wl.p(u1, w, z0), wl.p(u1, w, z1), wl.p(u0, w, z1), [[0.0, z0], [u1 - u0, z0], [u1 - u0, z1], [0.0, z1]], [u1 - u0, self.h * 1.03]);
    }
    fn flat(&mut self, wl: Wall, m: &str, pts: &[V2], w: f64) { let p: Vec<V3> = pts.iter().map(|q| wl.p(q[0], w, q[1])).collect(); self.m.poly_uv(m, &p, pts, [0.0; 2]) }
    fn flat_back(&mut self, wl: Wall, m: &str, pts: &[V2], w: f64) { let r: Vec<V2> = pts.iter().rev().copied().collect(); self.flat(wl, m, &r, w) }
    /// Solid over an arch up to zt, with the arch's soffit; z0: also the jambs down to there.
    #[allow(clippy::too_many_arguments)]
    fn panel(&mut self, wl: Wall, m: &str, p: &[V2], u0: f64, u1: f64, zt: f64, w: f64, dep: f64, back: bool, z0: Option<f64>) {
        let (f, l) = (p[0], p[p.len() - 1]);
        let zf = z0.unwrap_or(f[1]);
        for k in p.windows(2) {
            let (a, b) = (k[0], k[1]);
            let q = [a, b, [b[0], zt], [a[0], zt]];
            self.flat(wl, m, &q, w);
            // (on the upper floors the underside of an arch is seen by nobody)
            if back || zt < 40.0 || !self.lite && (wl.o[0] > 0.5 || wl.o[1] < -0.5) { self.m.quad(m, wl.p(a[0], w - dep, a[1]), wl.p(b[0], w - dep, b[1]), wl.p(b[0], w, b[1]), wl.p(a[0], w, a[1])) }
            if back { self.flat_back(wl, m, &q, w - dep) }
        }
        for (a, b) in [(u0, f[0]), (l[0], u1)] { if b - a > 0.02 { self.face(wl, m, a, b, w, zf, zt); if back { self.back(wl, m, a, b, w - dep, zf, zt) } } }
        if z0.is_some() && f[1] - zf > 0.02 {
            self.m.quad(m, wl.p(f[0], w, zf), wl.p(f[0], w - dep, zf), wl.p(f[0], w - dep, f[1]), wl.p(f[0], w, f[1]));
            self.m.quad(m, wl.p(l[0], w - dep, zf), wl.p(l[0], w, zf), wl.p(l[0], w, l[1]), wl.p(l[0], w - dep, l[1]));
        }
    }
    /// A moulding of width t on the inner side of a curve, standing from w0 out to w1.
    #[allow(clippy::too_many_arguments)]
    fn ribbon(&mut self, wl: Wall, m: &str, p: &[V2], t: f64, w0: f64, w1: f64, closed: bool) { self.rib(wl, m, p, t, w0, w1, closed, true) }
    /// `under`: with the side that looks into the opening, which nobody sees high over the street.
    #[allow(clippy::too_many_arguments)]
    fn rib(&mut self, wl: Wall, m: &str, p: &[V2], t: f64, w0: f64, w1: f64, closed: bool, under: bool) {
        if !self.m.near() { return }
        let mut p = p.to_vec();
        if t < 0.0 { p.reverse() }
        let (t, n) = (t.abs(), p.len());
        let q: Vec<V2> = (0..n).map(|i| {
            let (a, b) = if closed { (p[(i + n - 1) % n], p[(i + 1) % n]) } else { (p[i.saturating_sub(1)], p[(i + 1).min(n - 1)]) };
            let l = (b[0] - a[0]).hypot(b[1] - a[1]);
            let l = or(l == 0.0, 1.0, l);
            [p[i][0] + (b[1] - a[1]) / l * t, p[i][1] - (b[0] - a[0]) / l * t]
        }).collect();
        for i in 0..or(closed, n, n - 1) {
            let j = (i + 1) % n;
            self.m.quad(m, wl.p(q[i][0], w1, q[i][1]), wl.p(q[j][0], w1, q[j][1]), wl.p(p[j][0], w1, p[j][1]), wl.p(p[i][0], w1, p[i][1]));
            if !under && (self.lite || !(wl.o[0] > 0.5 || wl.o[1] < -0.5)) { continue }
            if under { self.m.quad(m, wl.p(q[i][0], w0, q[i][1]), wl.p(q[j][0], w0, q[j][1]), wl.p(q[j][0], w1, q[j][1]), wl.p(q[i][0], w1, q[i][1])) }
            self.m.quad(m, wl.p(p[j][0], w0, p[j][1]), wl.p(p[i][0], w0, p[i][1]), wl.p(p[i][0], w1, p[i][1]), wl.p(p[j][0], w1, p[j][1]));
        }
    }
    /// A sloping coping from a to b (a left of b), t thick upwards.
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, wl: Wall, m: &str, a: V2, b: V2, w0: f64, w1: f64, t: f64) {
        let p = |q: V2, w: f64, t: f64| wl.p(q[0], w, q[1] + t);
        if self.m.mid() || t > 0.1 { self.m.quad(m, p(a, w1, 0.0), p(b, w1, 0.0), p(b, w1, t), p(a, w1, t)) }
        self.m.quad(m, p(a, w1, t), p(b, w1, t), p(b, w0, t), p(a, w0, t));
        if !self.m.near() { return }
        self.m.quad(m, p(b, w0, 0.0), p(a, w0, 0.0), p(a, w0, t), p(b, w0, t));
        if !self.lite { self.m.quad(m, p(a, w0, 0.0), p(b, w0, 0.0), p(b, w1, 0.0), p(a, w1, 0.0)) }
        if a[1] <= b[1] { self.m.quad(m, p(a, w0, 0.0), p(a, w1, 0.0), p(a, w1, t), p(a, w0, t)) }
        if b[1] <= a[1] { self.m.quad(m, p(b, w1, 0.0), p(b, w0, 0.0), p(b, w0, t), p(b, w1, t)) }
    }
    /// A square shaft of (width, height) steps.
    fn stack(&mut self, m: &str, x: f64, y: f64, z: f64, l: &[V2], d: V2) {
        for k in l.windows(2) { self.m.loft(m, &sq(x, y, k[0][0], d), &sq(x, y, k[1][0], d), z + k[0][1], z + k[1][1]) }
    }
    fn lid(&mut self, m: &str, x: f64, y: f64, z: f64, k: f64, d: V2, up: bool) {
        let mut q = sq(x, y, k, d).map(|q| at(q, z));
        if !up { q.reverse() }
        self.m.poly(m, &q);
    }
    /// A square shaft with four little gables, a crocketed stone spire and a copper finial.
    fn pinnacle(&mut self, x: f64, y: f64, z: f64, hh: f64, w: f64, d: V2) {
        let a = hh * 0.30;
        if self.m.l == 2 { if hh > 5.0 { self.stack("Trim", x, y, z, &[[w * 1.2, 0.0], [w * 0.8, hh * 0.45], [0.1, hh]], d) } else { let q = sq(x, y, w * 1.35, d); for i in 0..4 { self.m.poly("Trim", &[at(q[i], z), at(q[(i + 1) % 4], z), [x, y, z + hh]]) } } return }
        if !self.m.near() {
            self.stack("Trim", x, y, z, &[[w * 1.06, 0.0], [w * 1.06, a + 0.14], [w * 0.16, hh * 0.92]], d);
            self.stack("Copper", x, y, z, &[[w * 0.4, hh * 0.89], [0.03, hh * 1.04]], d);
            return;
        }
        self.stack("Trim", x, y, z, &[[w, 0.0], [w, a]], d);
        let big = hh > 5.0;
        // the crocketed ring half way up only on the large ones
        if big { self.stack("Trim", x, y, z, &[[w * 1.14, a], [w * 1.14, a + 0.14], [w * 0.80, a + 0.24], [w * 0.52, hh * 0.60], [w * 0.68, hh * 0.62], [w * 0.44, hh * 0.67], [w * 0.16, hh * 0.90]], d) }
        else { self.stack("Trim", x, y, z, &[[w * 1.14, a], [w * 1.14, a + 0.14], [w * 0.74, a + 0.26], [w * 0.16, hh * 0.90]], d) }
        self.lid("Trim", x, y, z + a, w * 1.14, d, false);
        self.stack("Copper", x, y, z, &[[w * 0.16, hh * 0.88], [w * 0.36, hh * 0.915], [0.03, hh * 1.04]], d);
        if self.lite && !big { return }
        let r = w * 0.5;
        for (e, t) in [(d, [-d[1], d[0]]), ([-d[0], -d[1]], [d[1], -d[0]]), ([-d[1], d[0]], [-d[0], -d[1]]), ([d[1], -d[0]], d)] {
            let g = |u: f64, k: f64, zz: f64| [x + e[0] * k + t[0] * u, y + e[1] * k + t[1] * u, z + zz];
            let (k, lo, hi) = (r * 1.18, a + 0.1, a + 0.1 + w * 0.95);
            self.m.poly("Trim", &[g(-r, k, lo), g(r, k, lo), g(0.0, k, hi)]);
            self.m.poly("Trim", &[g(r, k, lo), g(0.0, r * 0.2, hi), g(0.0, k, hi)]);
            self.m.poly("Trim", &[g(-r, k, lo), g(0.0, k, hi), g(0.0, r * 0.2, hi)]);
            self.m.poly("Spandrel", &[g(-w * 0.17, r + 0.02, 0.12), g(w * 0.17, r + 0.02, 0.12), g(w * 0.17, r + 0.02, a * 0.55), g(0.0, r + 0.02, a * 0.88), g(-w * 0.17, r + 0.02, a * 0.55)]);
        }
    }
    /// The head of a corner turret: a belfry with a tall opening in each face under a steep copper spire.
    fn turret(&mut self, x: f64, y: f64, z: f64, w: f64, k: f64) {
        let d = [1.0, 0.0];
        let (hb, hs) = (3.3 * k, 6.4 * k);
        let (a, b) = (w * 0.86, w * 1.14);
        if self.m.l == 2 { self.stack("Trim", x, y, z, &[[a, 0.0], [a, hb]], d); self.lid("Trim", x, y, z, w, d, true) }
        else {
            self.lid("Trim", x, y, z, b, d, false);
            self.stack("Trim", x, y, z, &[[b, 0.0], [b, 0.22], [a, 0.42], [a, hb - 0.25], [b, hb], [b, hb + 0.3]], d);
        }
        self.lid("Copper", x, y, z + hb + or(self.m.l == 2, 0.0, 0.3), b, d, true);
        let zs = or(self.m.l == 2, hb, hb + 0.3);
        self.stack("Copper", x, y, z, &[[w * 1.02, zs], [w * 0.52, zs + hs * 0.42], [0.05, zs + hs]], d);
        let (r, p) = (w * 0.21, a / 2.0 + 0.03);
        for (e, t) in [([1.0, 0.0], [0.0, 1.0]), ([-1.0, 0.0], [0.0, -1.0]), ([0.0, 1.0], [-1.0, 0.0]), ([0.0, -1.0], [1.0, 0.0])] {
            let g = |u: f64, zz: f64| [x + e[0] * p + t[0] * u, y + e[1] * p + t[1] * u, z + zz];
            self.m.poly("Spandrel", &[g(-r, 0.6), g(r, 0.6), g(r, hb - 0.45 - r * 1.6), g(0.0, hb - 0.45), g(-r, hb - 0.45 - r * 1.6)]);
        }
        if self.m.near() { self.stack("Copper", x, y, z, &[[0.05, zs + hs - 0.35], [0.4 * k, zs + hs + 0.1], [0.03, zs + hs + 0.9 * k]], d) }
    }
    fn finial(&mut self, x: f64, y: f64, z: f64, k: f64) {
        let l = [[0.16 * k, -0.2], [0.16 * k, 0.25 * k], [0.44 * k, 0.55 * k], [0.04, 1.5 * k]];
        let l = if self.lite || z > 40.0 { &[[0.22 * k, -0.2], [0.44 * k, 0.55 * k], [0.04, 1.5 * k]][..] } else { &l[..] };
        match self.m.l { 0 => self.stack("Copper", x, y, z, l, [1.0, 0.0]), 1 => self.stack("Copper", x, y, z, &[[0.34 * k, -0.2], [0.04, 1.4 * k]], [1.0, 0.0]), _ => {} }
    }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, hh: f64, n: usize) {
        let j = some(x, y, 1, 0.0, 1.0);
        let l: &[(f64, f64)] = self.m.pick(&[(0.7, 0.0), (1.05, 0.42), (0.36, 1.0)][..], &[(0.7, 0.0), (1.0, 0.4), (0.3, 1.0)], &[(1.0, 0.2), (0.3, 1.0)]);
        // (a tree has one ring more)
        let l = if self.m.near() && n > 6 { &[(0.6, 0.0), (1.05, 0.33), (0.85, 0.7), (0.3, 1.0)] } else { l };
        let n = self.m.pick(n, 5, 4);
        let p: Vec<Vec<V2>> = l.iter().map(|q| ngon(x, y, r * q.0, n, j)).collect();
        for k in 0..l.len() - 1 { self.m.loft("Green", &p[k], &p[k + 1], z + hh * l[k].1, z + hh * l[k + 1].1) }
        let top: Vec<V3> = p[l.len() - 1].iter().map(|q| at(*q, z + hh)).collect();
        self.m.poly("Green", &top);
    }
    /// A stone trough of clipped bushes; from further off, a box of leaves.
    #[allow(clippy::too_many_arguments)]
    fn bed(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, hh: f64, every: f64, tall: f64) {
        let (a, b) = (x1 - x0, y1 - y0);
        if a.min(b) < 0.3 { return }
        if !self.m.near() {
            if self.m.l == 1 { self.m.bx("Trim", x0, y0, z, x1, y1, z + hh, "b") } else if a.max(b) * a.min(b) < 1.8 { return }
            self.m.bx("Green", x0 + 0.1, y0 + 0.1, z + or(self.m.l == 1, hh, 0.0), x1 - 0.1, y1 - 0.1, z + hh + tall * 0.62, or(self.m.l == 1, "b", or(self.lite, "blkrf", "blk")));
            return;
        }
        self.m.bx("Trim", x0, y0, z, x1, y1, z + hh, "b");
        self.m.bx("Green", x0 + 0.14, y0 + 0.14, z + hh, x1 - 0.14, y1 - 0.14, z + hh + 0.22, "b");
        let k = ((a.max(b) / every / or(self.lite, or(z > 40.0, 1.7, 1.25), 1.0)) as i32).max(1);
        let r = (a.min(b) * 0.52).min(a.max(b) * 0.5);
        for i in 0..k {
            let t = (i as f64 + 0.5) / k as f64;
            let (x, y) = (x0 + a * or(a > b, t, 0.5), y0 + b * or(b >= a, t, 0.5));
            let q = some(x, y, 2, 0.8, 1.15);
            self.bush(x, y, z + hh + 0.05, r * q, tall * q * 1.15, or(self.lite, 5, 6));
        }
    }
    /// A lantern; `arm`: its bracket back to the wall.
    #[allow(clippy::too_many_arguments)]
    fn lamp(&mut self, wl: Wall, u: f64, w: f64, z: f64, hh: f64, k: f64, arm: Option<f64>) {
        if !self.m.near() { return }
        let (d, p) = (wl.d, wl.p(u, w, 0.0));
        let (x, y) = (p[0], p[1]);
        self.lid("Bronze", x, y, z + hh * 0.22, k, d, true);
        if let Some(a) = arm { self.slab(wl, "Bronze", u - 0.045, u + 0.045, a, w + 0.02, z - 0.1, z + 0.02, 0.0, "eu") }
        self.lid("Bronze", x, y, z, k * 0.4, d, false);
        self.stack("Bronze", x, y, z, &[[k * 0.4, 0.0], [k, hh * 0.16], [k, hh * 0.22]], d);
        self.stack("Glow", x, y, z, &[[k * 0.8, hh * 0.22], [k * 0.8, hh * 0.68]], d);
        self.stack("Bronze", x, y, z, &[[k * 1.15, hh * 0.68], [k * 1.15, hh * 0.75], [k * 0.35, hh * 0.98], [0.04, hh * 1.2]], d);
        self.lid("Bronze", x, y, z + hh * 0.68, k * 1.15, d, false);
    }

    // ------------------------------------------------------------------ piers
    fn run(&mut self, f: Frame, a: &[V2], b: &[V2], z0: f64, z1: f64, mt: &[&'static str]) {
        for i in 0..a.len() - 1 { self.m.quad(mt[i % mt.len()], at(f.at(a[i]), z0), at(f.at(a[i + 1]), z0), at(f.at(b[i + 1]), z1), at(f.at(b[i]), z1)) }
    }
    /// A shaft of one section in the same lengths as the rows of arches beside it.
    fn shaft(&mut self, f: Frame, s: &[V2], z0: f64, z1: f64, mt: &[&'static str]) {
        let mut z = vec![z0];
        if self.m.near() { z.extend(self.lev.iter().map(|q| *q as f64 * FL).filter(|q| *q > z0 + 1.0 && *q < z1 - 1.0)) }
        z.push(z1);
        for q in z.windows(2) { self.run(f, s, s, q[0], q[1], mt) }
    }
    /// A small free gable in front of a pier.
    fn gablet(&mut self, wl: Wall, u: f64, w: f64, z: f64, r: f64, hh: f64) {
        let (a, b, t) = ([u - r, z], [u + r, z], [u, z + hh]);
        self.flat(wl, "Trim", &[a, b, t], w);
        self.bar(wl, "Copper", a, t, w - 0.5, w + 0.07, 0.12);
        self.bar(wl, "Copper", t, b, w - 0.5, w + 0.07, 0.12);
    }
    /// A slim blind lancet: a dark sunk panel in a raised pale frame.
    fn blind(&mut self, wl: Wall, u: f64, w: f64, z0: f64, z1: f64, r: f64) {
        if self.m.l == 2 { return }
        let mut p = vec![[u - r, z0]];
        p.extend(parc(u, r, z1 - r * 1.9, r * 1.9, self.m.pick(3, 1, 1)));
        p.push([u + r, z0]);
        self.flat_back(wl, "Reveal", &p, w + 0.015);
        self.ribbon(wl, "Trim", &p, -0.1, w, w + 0.09, false);
        self.slab(wl, "Trim", u - r - 0.12, u + r + 0.12, w, w + 0.12, z0 - 0.14, z0, 0.0, "eu");
    }
    fn basetrim(&mut self, x: f64, y: f64, k: &[V2]) {
        if self.m.l == 2 { return }
        if k.len() == 2 {
            let o = if k[0][1] == k[1][1] { [0.0, -k[0][1]] } else { [-k[0][0], 0.0] };
            self.gablet(Wall { a: [x, y], d: [-o[1], o[0]], o }, 0.0, PO + 0.34, self.zb - 0.25, 0.5, 1.15);
            return;
        }
        for s in [[0.0, -k[0][1]], [-k[0][0], 0.0]] {
            let d = [-s[1], s[0]];
            let wl = Wall { a: [x, y], d, o: s };
            let e = or(d[0] * -k[0][0] + d[1] * -k[0][1] > 0.0, 1.0, -1.0); // which way along the wall the corner lies
            let (u, w) = (-e * 0.42, PO + 0.33);
            for (a, b) in [(1.7, A1 - 0.7), (A1 + 0.5, self.zb - 0.75)] { if b - a > 1.6 { self.blind(wl, u, w, a, b, 0.3) } }
            self.gablet(wl, u, w + 0.01, self.zb - 0.25, 0.62, 1.45);
        }
    }
    fn pier(&mut self, i: i32, j: i32) {
        let (x, y) = (self.x(i), self.y(j));
        let c: [(i32, V2); 4] = [(self.fl(i - 1, j - 1), [-1.0, -1.0]), (self.fl(i, j - 1), [1.0, -1.0]), (self.fl(i, j), [1.0, 1.0]), (self.fl(i - 1, j), [-1.0, 1.0])];
        let mut zs: Vec<i32> = c.iter().map(|q| q.0).chain([0]).collect();
        zs.sort();
        zs.dedup();
        let plan = (i == 0 || i == self.nx) && (j == 0 || j == self.ny);
        for ab in zs.windows(2) {
            let (a, b) = (ab[0], ab[1]);
            let k: Vec<V2> = c.iter().filter(|q| q.0 > a).map(|q| q.1).collect();
            let nxt = c.iter().any(|q| q.0 > b);
            let n = k.len();
            if n == 4 { continue }
            let (mut z0, z1) = (a as f64 * FL, b as f64 * FL);
            if n == 3 {
                let q = c.iter().map(|q| q.1).find(|q| !k.contains(q)).unwrap();
                let (sx, sy) = (q[0], q[1]);
                // where two gables meet in an inner corner: a post, and a pinnacle unless a taller part stands on it
                let (b0, zt) = (0.5, z1 + 0.85);
                let mut p = [[x + sx * HW, y - sy * b0], [x + sx * HW, y + sy * HW], [x - sx * b0, y + sy * HW]];
                if sx * sy < 0.0 { p.reverse() }
                for t in 0..2 { self.m.quad("Reveal", at(p[t], z0), at(p[t + 1], z0), at(p[t + 1], zt), at(p[t], zt)) }
                let i_ = [x - sx * b0, y - sy * b0];
                for (a, b) in [(p[2], i_), (i_, p[0])] { self.m.quad("Trim", at(a, z1), at(b, z1), at(b, zt), at(a, zt)) }
                self.m.poly("Trim", &[at(p[0], zt), at(p[1], zt), at(p[2], zt), at(i_, zt)]);
                if !nxt { self.pinnacle(x + sx * 0.06, y + sy * 0.06, zt, 3.3, 0.8, [1.0, 0.0]) }
                continue;
            }
            let (f, hw, d);
            if n == 2 {
                let o = if k[0][1] == k[1][1] { [0.0, -k[0][1]] } else { [-k[0][0], 0.0] };
                d = [-o[1], o[0]];
                hw = HW;
                f = Frame { x, y, a: d, b: o };
            } else {
                let (sx, sy) = (-k[0][0], -k[0][1]);
                hw = or(plan, 0.95, HW);
                d = [1.0, 0.0];
                let mut q = Frame { x, y, a: [0.0, sy], b: [sx, 0.0] };
                if sx * sy < 0.0 { std::mem::swap(&mut q.a, &mut q.b) }
                // keep the faces outward for every quadrant
                let p: Vec<V2> = corn_s(hw, PO).iter().map(|s| q.at(*s)).collect();
                if (0..p.len()).map(|t| { let (a, b) = (p[t], p[(t + 1) % p.len()]); a[0] * b[1] - b[0] * a[1] }).sum::<f64>() < 0.0 { std::mem::swap(&mut q.a, &mut q.b) }
                f = q;
            }
            let lv = self.m.l;
            let s = |e: f64| {
                let (h, p) = (hw + e * 0.12, PO + e * 0.33);
                match (n, lv) {
                    (2, 0) => flat_s(h, p),
                    (2, 1) => vec![[-h, GB], [-h, 0.12], [-h * 0.6, p], [h * 0.6, p], [h, 0.12], [h, GB]],
                    (2, _) => vec![[-h, GB], [-h * 0.62, p], [h * 0.62, p], [h, GB]],
                    (_, 2) => vec![[-h, GB], [-h, p], [p, p], [p, -h], [GB, -h]],
                    _ => corn_s(h, p),
                }
            };
            let mt: &[&str] = match (n, lv) { (2, 0) => &FM, (2, 1) => &["Reveal", "Reveal", "Pier", "Reveal", "Reveal"], (2, _) => &["Reveal", "Pier", "Reveal"], (_, 2) => &["Reveal", "Pier", "Pier", "Reveal"], _ => &CM };
            if a == 0 {
                let zb = self.zb;
                if lv > 0 {
                    // (a pier that stands on the arch of a wide shop starts over it)
                    let z = if self.skip.contains(&(i, j)) { A1 - 0.8 } else { 0.0 };
                    if !self.covered(i, j) { self.run(f, &s(1.0), &s(or(lv == 1, 1.0, 0.0)), z, or(lv == 1, zb - 0.2, zb + 1.3), &["Base"]) }
                } else if self.skip.contains(&(i, j)) {
                    let h = HW * 0.55;
                    let c0 = [[-h, GB], [-h, 0.13], [-h * 0.6, 0.135], [-h * 0.6, 0.14], [h * 0.6, 0.14], [h * 0.6, 0.135], [h, 0.13], [h, GB]];
                    let h = HW * 0.8;
                    let c1 = [[-h, GB], [-h, 0.24], [-h * 0.6, 0.3], [-h * 0.6, 0.44], [h * 0.6, 0.44], [h * 0.6, 0.3], [h, 0.24], [h, GB]];
                    self.run(f, &c0, &c1, A1 - 1.0, A1 - 0.62, &["Trim"]);
                    self.run(f, &c1, &s(1.0), A1 - 0.62, A1 - 0.36, &["Trim"]);
                    self.run(f, &s(1.0), &s(1.0), A1 - 0.36, zb - 0.2, &["Base"]);
                } else if !self.covered(i, j) {
                    self.run(f, &s(1.55), &s(1.55), 0.0, 0.95, &["Base"]);
                    self.run(f, &s(1.55), &s(1.0), 0.95, 1.45, &["Base"]);
                    self.run(f, &s(1.0), &s(1.0), 1.45, zb - 0.2, &["Base"]);
                }
                if lv < 2 || self.covered(i, j) { self.run(f, &s(1.0), &s(0.0), zb - 0.2, zb + 1.3, &["Trim"]) }
                z0 = zb + 1.3;
                if !self.covered(i, j) { self.basetrim(x, y, &k) }
                if self.gr == 3 && lv < 2 { // the side of the pier that faces the walk
                    let q: Vec<V2> = if n == 2 { vec![[HW, -0.83], [-HW, -0.83]] } else { vec![[-0.83, -hw], [-0.83, -0.83], [-hw, -0.83]] };
                    for t in q.windows(2) { self.m.quad("Base", at(f.at(t[0]), 0.0), at(f.at(t[1]), 0.0), at(f.at(t[1]), A1 - 0.3), at(f.at(t[0]), A1 - 0.3)) }
                }
            }
            let sec = s(0.0);
            // the tower's four corners grow into turrets beside the uppermost row of arches
            if self.sh == 2 && n == 1 && b == self.n {
                let k = cl(self.h / 95.0, or(self.core[2] - self.core[0] > 2, 0.82, 0.62), 1.15);
                let (po, zc) = (PO + 0.5 * k.min(1.0), self.lev[self.lev.len() - 2].max(a.max(self.bf)) as f64 * FL + or(self.lev[self.lev.len() - 2] <= a.max(self.bf), 1.4, 0.0));
                let big = if lv == 2 { vec![[-hw, GB], [-hw, po], [po, po], [po, -hw], [GB, -hw]] } else { corn_s(hw, po) };
                let (z2, zt) = (zc + 1.3 * k, z1 + 2.4 * k);
                if zc > z0 { self.shaft(f, &sec, z0, zc, mt) }
                self.run(f, &sec, &big, zc.max(z0), z2.max(z0 + 0.8), &["Trim"]);
                self.shaft(f, &big, z2.max(z0 + 0.8), zt, mt);
                let l = big.len() - 1;
                for (a, b) in [(big[l], [GB, GB]), ([GB, GB], big[0])] { self.m.quad("Pier", at(f.at(a), z1), at(f.at(b), z1), at(f.at(b), zt), at(f.at(a), zt)) }
                let q = f.at([(po - hw) / 2.0; 2]);
                self.turret(q[0], q[1], zt, po + hw, k);
                continue;
            }
            // a pier that a wing's great gable swallows
            let stop = !nxt && self.sh == 3 && j == 0 && b == self.ew && ((i > 0 && i < self.wg) || (i > self.nx - self.wg && i < self.nx))
                || !nxt && self.crowned(i) && i == self.nx / 2 && b == self.n && (j == self.fr || j == self.ny);
            let up = if n == 2 { 1.5 } else if plan || self.sh == 2 { 2.6 } else { 2.2 };
            if lv == 2 && !stop {
                let zt = or(nxt, z1, z1 + up);
                self.shaft(f, &sec, z0, zt, mt);
                if n == 2 { self.m.quad("Pier", at(f.at(sec[3]), z1), at(f.at(sec[0]), z1), at(f.at(sec[0]), zt), at(f.at(sec[3]), zt)) }
                else { let i = [GB, GB]; for (a, b) in [(sec[4], i), (i, sec[0])] { self.m.quad("Pier", at(f.at(a), z1), at(f.at(b), z1), at(f.at(b), zt), at(f.at(a), zt)) } }
                let mut l: Vec<V3> = sec.iter().map(|q| at(f.at(*q), zt)).collect();
                if n == 1 { l.push(at(f.at([GB, GB]), zt)) }
                self.m.poly("Trim", &l);
                if !nxt { let q = f.at(or(n == 2, [0.0, 0.05], [-0.02, -0.02])); self.pinnacle(q[0], q[1], zt, or(n == 2, 3.5, 5.6), or(n == 2, 0.92, 1.12), d) }
                continue;
            }
            self.shaft(f, &sec, z0, z1 - or(stop, 0.6, 0.0), mt);
            if !stop && nxt { let p: Vec<V3> = sec.iter().map(|q| at(f.at(*q), z1)).collect(); self.m.poly("Reveal", &p) }
            if nxt { continue }
            if stop { let t: Vec<V2> = sec.iter().map(|q| [q[0], q[1].min(0.1)]).collect(); self.run(f, &sec, &t, z1 - 0.6, z1 + 0.5, &["Trim"]); continue }
            let t: Vec<V2> = sec.iter().map(|q| if n == 2 { [q[0], q[1].max(-0.5)] } else { *q }).collect();
            self.run(f, &t, &t, z1, z1 + up, mt);
            let mut r = t.clone();
            if n == 1 { r.push([GB, GB]) }
            for q in t.len() - 1..r.len() { let (a, b) = (r[q], r[(q + 1) % r.len()]); self.m.quad("Pier", at(f.at(a), z1), at(f.at(b), z1), at(f.at(b), z1 + up), at(f.at(a), z1 + up)) }
            let p: Vec<V3> = r.iter().map(|q| at(f.at(*q), z1 + up)).collect();
            self.m.poly("Trim", &p);
            if n == 2 { let q = f.at([0.0, 0.05]); self.pinnacle(q[0], q[1], z1 + up, 3.5, 0.92, d) }
            else { let q = f.at([-0.02, -0.02]); self.pinnacle(q[0], q[1], z1 + up, 5.6, 1.12, [1.0, 0.0]) }
        }
    }

    // ------------------------------------------------------------------ the bays: several floors under one pointed arch
    #[allow(clippy::too_many_arguments)]
    fn group(&mut self, wl: Wall, s0: f64, s1: f64, fa: i32, fb: i32, m: &str, w: f64, rise: Option<f64>, z0: Option<f64>) {
        let (c, r) = ((s0 + s1) / 2.0, (s1 - s0) / 2.0 - 0.018);
        let z0 = z0.unwrap_or(fa as f64 * FL);
        let z1 = fb as f64 * FL;
        let rise = rise.unwrap_or(1.95 * r).min((z1 - z0) * 0.6);
        let sp = z1 - 0.55 - rise;
        let e = self.m.pick(0.0, 0.0, 0.12);
        if self.m.mid() { self.slab(wl, "Base", s0 - e, s1 + e, GB, w, z0, z0 + 0.55, 0.12, "") }
        if self.m.l == 2 {
            let zm = sp + rise * 0.55;
            // (the arch head and the sill of the next row over it)
            self.face(wl, m, s0 - e, s1 + e, w, zm, z1 + 0.6);
            return;
        }
        let near = self.m.near();
        let back = !(wl.o[0] > 0.5 || wl.o[1] < -0.5);
        // high over the street the tracery is seen from above only: fewer pieces, no undersides
        let high = z0 > or(wl.o[0] > 0.5 || wl.o[1] < -0.5, 9.0, 0.0);
        self.glass(wl, "Glass", s0 - 0.1, s1 + 0.1, GB, z0, z1);
        let p = parc(c, r, sp, rise, or(near, or(high, or(self.lite || z0 > 40.0 || back, 3, 4), 5), 2));
        self.panel(wl, m, &p, s0, s1, z1, w, 0.55, false, None);
        for fl in fa + 1..fb {
            let z = fl as f64 * FL;
            if z + 0.4 > sp + rise * 0.5 { continue }
            if near && !(high && (self.lite || back || z0 > 40.0)) { self.slab(wl, "Spandrel", s0, s1, GB, -0.44, z - 0.2, z + 0.95, 0.0, "") }
            else if near { self.face(wl, "Spandrel", s0, s1, -0.50, z - 0.2, z + 0.95) } else { self.face(wl, "Spandrel", s0, s1, -0.44, z - 0.2, z + 0.95) }
        }
        self.slab(wl, "Trim", c - 0.17, c + 0.17, GB, -0.22, z0, sp, 0.0, or(!near && self.lite, "", "e"));
        if !near { self.flat_back(wl, "TraceM", &p, -0.30); return }
        for t in [-1.0, 1.0] { self.rib(wl, "Trim", &parc(c + t * r / 2.0, r / 2.0, sp, rise * 0.52, or(high, 2, 3)), 0.17, GB, -0.24, false, !high) }
        self.rib(wl, "Trim", &ring(c, sp + rise * 0.60, r * 0.27, or(high, or(self.lite && z0 > 40.0, 4, 6), 8), 0.0, -1.0), 0.13, GB, -0.24, true, !high);
        
    }
    /// A traceried gable that closes a bay above the roof line.
    fn gable(&mut self, wl: Wall, s0: f64, s1: f64, z: f64) {
        let (c, r, base) = ((s0 + s1) / 2.0, (s1 - s0) / 2.0, 0.75);
        let hh = r * 1.75;
        let (w0, w1) = (-0.48, -0.08);
        let (a, b, t) = ([s0, z + base], [s1, z + base], [c, z + base + hh]);
        let p = [[s0, z], [s1, z], b, t, a];
        let tri = self.m.l == 2;
        let p = if tri { &[p[0], p[1], t][..] } else { &p[..] };
        // (the coping of a far gable lies on the very edge of it: nothing to look through)
        let (a, b, tk) = (or(tri, p[0], a), or(tri, p[1], b), self.m.pick(0.2, 0.2, 0.04));
        self.flat(wl, "Trim", p, w1);
        self.flat_back(wl, "Trim", p, w0);
        if self.m.near() { self.m.quad("Trim", wl.p(s1, w1, z), wl.p(s1, w0, z), wl.p(s1, w0, z + base), wl.p(s1, w1, z + base));
        self.m.quad("Trim", wl.p(s0, w0, z), wl.p(s0, w1, z), wl.p(s0, w1, z + base), wl.p(s0, w0, z + base)) }
        self.bar(wl, "Copper", a, t, w0 - 0.08, w1 + 0.14, tk);
        self.bar(wl, "Copper", t, b, w0 - 0.08, w1 + 0.14, tk);
        let q = wl.p(c, (w0 + w1) / 2.0, 0.0);
        self.finial(q[0], q[1], z + base + hh + 0.15, 0.8);
        if self.m.l == 2 { return }
        let o = ring(c, z + base + hh * 0.34, r * 0.30, self.m.pick(8, 4, 4), 0.0, 1.0);
        self.flat(wl, "Spandrel", &o, w1 + 0.03);
        self.flat_back(wl, "Spandrel", &o, w0 - 0.03);
    }
    /// A straight pierced parapet with a copper coping.
    fn parapet(&mut self, wl: Wall, s0: f64, s1: f64, z: f64, hh: f64) {
        self.slab(wl, "Trim", s0, s1, -0.48, -0.08, z, z + hh, 0.0, "b");
        self.slab(wl, "Copper", s0, s1, -0.56, 0.04, z + hh, z + hh + 0.16, 0.0, "ub");
        if !self.m.near() { return }
        let k = rnd((s1 - s0) / 0.95).max(2);
        let b = (s1 - s0) / k as f64;
        for i in 0..k { let u = s0 + (i as f64 + 0.5) * b; self.flat(wl, "Spandrel", &[[u - b * 0.28, z + 0.2], [u + b * 0.28, z + 0.2], [u + b * 0.28, z + 0.62], [u, z + 0.98], [u - b * 0.28, z + 0.62]], -0.05) }
    }
    fn strip(&mut self, i: i32, j: i32, s: char) {
        let (d, o) = side(s);
        let (mut lo, hi) = (self.fl(i + o[0] as i32, j + o[1] as i32), self.fl(i, j));
        if hi <= lo { return }
        let n: [(i32, i32); 2] = match s { 'S' => [(i, j), (i + 1, j)], 'E' => [(i + 1, j), (i + 1, j + 1)], 'N' => [(i + 1, j + 1), (i, j + 1)], _ => [(i, j + 1), (i, j)] };
        let wl = Wall { a: [self.x(n[0].0), self.y(n[0].1)], d, o };
        let b = or(s == 'S' || s == 'N', self.px, self.py);
        let half = n.map(|q| or((q.0 == 0 || q.0 == self.nx) && (q.1 == 0 || q.1 == self.ny), 0.95, HW));
        let (s0, s1) = (half[0], b - half[1]);
        if lo == 0 { self.ground(wl, s0, s1, s, or(s == 'S' || s == 'N', i, j), b); lo = self.bf }
        if hi > lo {
            let mut g = vec![lo];
            g.extend(self.lev.iter().filter(|q| lo < **q && **q < hi));
            g.push(hi);
            // from far off one strip of glass and spandrels behind all the arches
            // and one long mullion in front of it
            if self.m.l == 2 {
                let (c, a, b) = ((s0 + s1) / 2.0, lo as f64 * FL, hi as f64 * FL);
                self.face(wl, "BayF", s0 - 0.1, s1 + 0.1, -0.44, a, b);
                self.face(wl, "Trim", c - 0.19, c + 0.19, -0.2, a, b - 1.0);
            }
            for q in g.windows(2) { self.group(wl, s0, s1, q[0], q[1], "Trim", -0.08, None, None) }
        }
        let z = hi as f64 * FL;
        if self.pit(i, j) == Some('w') { if s == 'E' || s == 'W' { self.parapet(wl, s0, s1, z, 0.9) } return }
        if self.crowned(i) && hi == self.n && (s == 'S' || s == 'N') { return }
        self.gable(wl, s0, s1, z);
    }

    // ------------------------------------------------------------------ roofs, terraces and copper roofs
    /// Hedge beds along every open side of a terrace cell.
    fn terrace(&mut self, i: i32, j: i32) {
        let q = self.fl(i, j);
        let z = q as f64 * FL;
        let (x0, y0, x1, y1) = (self.x(i), self.y(j), self.x(i + 1), self.y(j + 1));
        let near = [self.fl(i - 1, j), self.fl(i + 1, j), self.fl(i, j - 1), self.fl(i, j + 1)];
        let [l, r, b, t] = near.map(|k| k < q);
        let w = near.map(|k| or(k > q, 0.75, 0.0));
        let (t0, t1) = (0.75, 1.75);
        let (a, e) = (x0 + or(l, t0, w[0]), x1 - or(r, t0, w[1]));
        if b { self.bed(a, y0 + t0, e, y0 + t1, z, 0.6, 2.0, 1.0) }
        if t { self.bed(a, y1 - t1, e, y1 - t0, z, 0.6, 2.0, 1.0) }
        let (a, e) = (y0 + or(b, t1, w[2]), y1 - or(t, t1, w[3]));
        if l { self.bed(x0 + t0, a, x0 + t1, e, z, 0.6, 2.0, 1.0) }
        if r { self.bed(x1 - t1, a, x1 - t0, e, z, 0.6, 2.0, 1.0) }
    }
    fn tree(&mut self, x: f64, y: f64, z: f64, r: f64, hh: f64) {
        if self.m.near() { self.m.loft("Bronze", &sq(x, y, 0.22, [1.0, 0.0]), &sq(x, y, 0.16, [1.0, 0.0]), z, z + hh * 0.5) }
        self.bush(x, y, z + hh * 0.36, r, hh * 0.64, 7);
    }
    /// A raised lawn with a stone edge, k small trees and a bench on its sunny side.
    fn lawn(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, k: i32) {
        self.m.bx("Trim", x0, y0, z, x1, y1, z + 0.42, "b");
        self.m.bx("Green", x0 + 0.22, y0 + 0.22, z + 0.42, x1 - 0.22, y1 - 0.22, z + 0.50, "b");
        let (a, b) = (x1 - x0, y1 - y0);
        let lx = a >= b;
        for i in 0..k {
            let t = (i as f64 + 0.5) / k as f64;
            let (x, y) = (x0 + a * or(lx, t, 0.5), y0 + b * or(lx, 0.5, t));
            let hh = 3.3 * some(x, y, 3, 0.9, 1.1);
            self.tree(x, y, z + 0.48, (a.min(b) * 0.42).min(1.15), hh);
        }
        if lx { let c = (x0 + x1) / 2.0; self.m.bx("Bronze", c - 1.0, y0 - 0.62, z, c + 1.0, y0 - 0.14, z + 0.46, "b") }
    }
    /// A copper saddle roof running back `l` from a gable on a wall, between u0 and u1.
    #[allow(clippy::too_many_arguments)]
    fn proof(&mut self, wl: Wall, u0: f64, u1: f64, l: f64, z0: f64, rise: f64, seam: f64) {
        let (c, s) = ((u0 + u1) / 2.0, -0.45);
        let zt = z0 + rise;
        self.m.quad("Copper", wl.p(u1, s, z0), wl.p(u1, -l, z0), wl.p(c, -l, zt), wl.p(c, s, zt));
        self.m.quad("Copper", wl.p(u0, -l, z0), wl.p(u0, s, z0), wl.p(c, s, zt), wl.p(c, -l, zt));
        self.m.poly("Trim", &[wl.p(u1, -l, z0), wl.p(u0, -l, z0), wl.p(c, -l, zt)]);
        self.m.poly("Copper", &[wl.p(u0, s, z0), wl.p(u1, s, z0), wl.p(c, s, zt)]);
        let k = or(seam > 50.0, 1, rnd((l + s) / seam).max(2));
        let len = (c - u0).hypot(rise);
        for q in 1..k {
            let w = s - (l + s) * q as f64 / k as f64;
            for (e0, sg) in [(u0, -1.0), (u1, 1.0)] {
                let (a, b) = (wl.p(e0, w, z0), wl.p(c, w, zt));
                let out = norm([wl.d[0] * sg * rise, wl.d[1] * sg * rise, (c - u0).abs()]);
                let up = norm(sub(b, a));
                self.m.obox("Seam", add(a, mul(out, -0.02)), cross(up, out), mul(out, -1.0), up, 0.09, 0.16, len, "btk");
            }
        }
        self.slab(wl, "Seam", c - 0.11, c + 0.11, -l, s, zt - 0.06, zt + 0.16, 0.0, "e");
    }
    /// A flying buttress from the block's outer pier at a to the tower at b.
    fn flyer(&mut self, a: V2, b: V2, zb: f64) {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if l < 1.0 { return } // (a tower that fills its block's width)
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        let wl = Wall { a, d, o: [d[1], -d[0]] };
        let (u0, u1, za, zc, n, t) = (-0.1, l - 0.3, zb + 2.3, zb + 7.4, self.m.pick(6, 3, 2), 0.42);
        let top = |u: f64| za + (zc - za) * (u - u0) / (u1 - u0);
        let lo = |u: f64| zb + 0.9 + (zc - 1.7 - zb - 0.9) * (1.0 - ((u1 - u) / (u1 - u0)).max(0.0).powf(1.6));
        for q in 0..n {
            let (a, b) = (u0 + (u1 - u0) * q as f64 / n as f64, u0 + (u1 - u0) * (q + 1) as f64 / n as f64);
            let k = [[a, lo(a)], [b, lo(b)], [b, top(b)], [a, top(a)]];
            self.flat(wl, "Trim", &k, t);
            self.flat_back(wl, "Trim", &k, -t);
            self.m.quad("Trim", wl.p(a, -t, lo(a)), wl.p(b, -t, lo(b)), wl.p(b, t, lo(b)), wl.p(a, t, lo(a)));
        }
        self.m.quad("Trim", wl.p(u0, -t, lo(u0)), wl.p(u0, t, lo(u0)), wl.p(u0, t, za), wl.p(u0, -t, za));
        self.bar(wl, "Base", [u0, za], [u1, zc], -t - 0.12, t + 0.12, 0.22);
    }
    /// A great gable over two bays (one on the narrowest wings), w wide: a pointed window under a steep copper coping.
    fn great(&mut self, wl: Wall, w: f64, z: f64, rise: f64) {
        let (c, r) = (w / 2.0, w / 2.0 - 0.62);
        let (a, b, t) = ([0.62, z + 1.0], [w - 0.62, z + 1.0], [c, z + 1.6 + rise]);
        let p = [[0.62, z], [w - 0.62, z], b, t, a];
        self.flat(wl, "Trim", &p, -0.02);
        self.flat_back(wl, "Trim", &p, -0.5);
        self.bar(wl, "Copper", a, t, -0.6, 0.16, 0.26);
        self.bar(wl, "Copper", t, b, -0.6, 0.16, 0.26);
        let q = wl.p(c, -0.26, 0.0);
        self.finial(q[0], q[1], z + 1.8 + rise, 1.3);
        // (the arch keeps clear of the coping)
        let ra = r * 0.52;
        let ri = (ra * 1.75).min(rise - 0.9);
        if self.m.l == 2 { self.flat_back(wl, "BayF", &parc(c, ra, z + 0.8, ri, 1), 0.02); return }
        let mut q = vec![[c - ra, z + 0.55]];
        q.extend(parc(c, ra, z + 1.0, ri, self.m.pick(5, 2, 2)));
        q.push([c + ra, z + 0.55]);
        let g: Vec<V3> = q.iter().rev().map(|k| wl.p(k[0], 0.0, k[1])).collect();
        let uv: Vec<V2> = q.iter().rev().map(|k| [k[0] - c + ra, k[1]]).collect();
        self.m.poly_uv("Glass", &g, &uv, [2.0 * ra, self.h * 1.03]);
        self.ribbon(wl, "Trim", &q, -0.28, -0.02, 0.2, false);
        self.slab(wl, "Base", c - ra - 0.3, c + ra + 0.3, -0.02, 0.28, z + 0.3, z + 0.6, 0.0, "eu");
        for t in [-1.0, 1.0] { let u = c + t * ra * 0.36; self.slab(wl, "Trim", u - 0.08, u + 0.08, 0.0, 0.14, z + 0.6, z + 1.0 + ri * 0.72, 0.0, "e") }
    }
    fn roofs(&mut self) {
        let (nx, ny) = (self.nx, self.ny);
        for j in 0..ny {
            let mut i = 0;
            while i < nx {
                let q = self.fl(i, j);
                let z = q as f64 * FL;
                let e = |k: i32| if k < q { self.m.pick(0.42, 0.42, 0.1) } else if k > q { -0.15 } else { 0.0 };
                // from further off a row of like cells is one face
                let mut i1 = i;
                if !self.m.near() { while i1 + 1 < nx && self.fl(i1 + 1, j) == q && e(self.fl(i1 + 1, j - 1)) == e(self.fl(i, j - 1)) && e(self.fl(i1 + 1, j + 1)) == e(self.fl(i, j + 1)) { i1 += 1 } }
                let a = [self.x(i) + e(self.fl(i - 1, j)), self.y(j) + e(self.fl(i, j - 1)), self.x(i1 + 1) - e(self.fl(i1 + 1, j)), self.y(j + 1) - e(self.fl(i, j + 1))];
                self.m.quad("Pave", [a[0], a[1], z], [a[2], a[1], z], [a[2], a[3], z], [a[0], a[3], z]);
                i = i1 + 1;
            }
        }
        let k = self.core;
        let tray = |a: i32, b: i32, c: i32, d: i32| Tray { x0: self.x(a) + 0.72, y0: self.y(b) + 0.72, x1: self.x(c + 1) - 0.72, y1: self.y(d + 1) - 0.72, z: self.h + 0.02 };
        let mut t = tray(k[0], k[1], k[2], k[3]);
        if self.level {
            // a cross of flat roof: the larger of its two arms is free, the ends of the other are planted
            let (a, b) = (tray(k[0], 0, k[2], ny - 1), tray(0, k[1], nx - 1, k[3]));
            let up = a.area() >= b.area();
            t = or(up, a, b);
            for i in 0..nx { for j in 0..ny {
                let (cx, cy) = (i >= k[0] && i <= k[2], j >= k[1] && j <= k[3]);
                if (up && cy && !cx) || (!up && cx && !cy) { self.terrace(i, j) }
            } }
        }
        self.info.trays.push(t);
        if self.sh == 1 {
            for (i, j, k) in self.pitch.clone() {
                if !((k == 'x' && (i == 0 || i == nx - 1)) || (k == 'y' && (j == 0 || j == ny - 1))) { continue }
                let s = if k == 'x' { or(i == 0, 'W', 'E') } else { or(j == 0, 'S', 'N') };
                let (d, o) = side(s);
                let n = match s { 'S' => (i, j), 'E' => (i + 1, j), 'N' => (i + 1, j + 1), _ => (i, j + 1) };
                let wl = Wall { a: [self.x(n.0), self.y(n.1)], d, o };
                let b = or(k == 'y', self.px, self.py);
                let l = or(k == 'x', self.px, self.py) * self.c as f64;
                let h = self.h;
                // blocks of several bays: one long roof with a gable over each bay
                let (q, run) = or(k == 'x', (j, ny), (i, nx));
                let q0 = (1..run).find(|t| or(k == 'x', self.pit(i, *t), self.pit(*t, j)) == Some(k)).unwrap_or(q);
                let (cells, l2) = (run - 2 * q0, (l / 2.0 - 0.45) * 1.9);
                if self.c == 1 && cells > 1 {
                    self.proof(wl, 0.5, b - 0.5, l * 0.5, h + 0.55, ((b / 2.0 - 0.5) * 1.75 + 0.2).min(l2 - 0.3), 99.0);
                    if q == q0 {
                        let w = if k == 'x' { Wall { a: [or(i == 0, self.gx[0], self.x(nx - 1)), self.y(q0)], d: [1.0, 0.0], o: [0.0, -1.0] } } else { Wall { a: [self.x(nx - q0), or(j == 0, self.gy[0], self.y(ny - 1))], d: [0.0, 1.0], o: [1.0, 0.0] } };
                        self.proof(w, 0.45, l - 0.2, cells as f64 * or(k == 'x', self.py, self.px) - 0.45, h + 0.55, l2, 1.4);
                    }
                } else { self.proof(wl, 0.5, b - 0.5, l - 0.1, h + 0.55, (b / 2.0 - 0.5) * 1.75 + 0.2, 1.4) }
                self.slab(wl, "Trim", 0.1, b - 0.1, -l - 0.42, -l - 0.1, h, h + 1.05, 0.0, "be");
                self.slab(wl, "Copper", 0.1, b - 0.1, -l - 0.5, -l - 0.02, h + 1.05, h + 1.2, 0.0, "beu");
            }
            for i in 0..nx { for j in 0..ny { if self.fl(i, j) < self.n { self.terrace(i, j) } } }
            // a step two bays wide has room for a lawn inside its hedges
            let c = self.c;
            if c > 1 { for a in 0..nx / c + 1 { for b in 0..ny / c + 1 {
                // (blocks of c by c cells counted in from each corner)
                for (i, j) in [(a * c, b * c), (nx - (a + 1) * c, b * c), (a * c, ny - (b + 1) * c), (nx - (a + 1) * c, ny - (b + 1) * c)] {
                    if a + b > 1 || self.fl(i, j) >= self.n { continue }
                    let q = self.fl(i, j);
                    let e = |k: i32| if k < q { 2.35 } else if k > q { 1.5 } else { 0.5 };
                    let r = [self.x(i) + e(self.fl(i - 1, j)), self.y(j) + e(self.fl(i, j - 1)), self.x(i + c) - e(self.fl(i + c, j)), self.y(j + c) - e(self.fl(i, j + c))];
                    if r[2] - r[0] > 1.6 && r[3] - r[1] > 1.6 { self.lawn(r[0], r[1], r[2], r[3], q as f64 * FL, (((r[2] - r[0]).max(r[3] - r[1]) / 2.6) as i32).max(1)) }
                }
            } } }
        } else if self.sh == 2 {
            for i in 0..nx { for j in 0..ny { if self.fl(i, j) < self.n { self.terrace(i, j) } } }
            let zb = self.s1 as f64 * FL;
            if k[1] as f64 * self.py > 6.0 { // two lawns either side of a path on the axis of the door
                let (xa, xb, ya, yb) = (self.gx[0] + 2.9, self.x(nx) - 2.9, self.gy[0] + 3.0, self.y(k[1]) - 1.9);
                if xb - xa > 7.0 { let q = (((xb - xa) / 2.0 / 2.6) as i32).max(1); for (a, b) in [(xa, -1.0), (1.0, xb)] { self.lawn(a, ya, b, yb, zb, q) } }
                else { // a narrow block: one behind the other
                    let (n, g) = ((((yb - ya) / 6.0) as i32).max(1), 1.5);
                    let l = (yb - ya + g) / n as f64;
                    for i in 0..n { let y = ya + l * i as f64; self.lawn(xa, y, xb, y + l - g, zb, ((l / 2.6) as i32).max(1)) }
                }
            }
            // beside the tower: a tree in its own lawn between every two buttresses, where there is room
            for j in k[1]..=k[3] {
                let (ya, yb) = (self.y(j) + 0.9, self.y(j + 1) - or(j == ny - 1, 2.35, 0.9));
                for (xa, xb) in [(self.gx[0] + 2.35, self.x(k[0]) - 1.5), (self.x(k[2] + 1) + 1.5, self.x(nx) - 2.35)] {
                    if xb - xa > 1.7 && yb - ya > 1.5 { self.lawn(xa, ya, xb, yb, zb, (((xb - xa).max(yb - ya) / 3.4) as i32).max(1)) }
                }
            }
            for j in k[1] + 1..=k[3] {
                let y = self.y(j);
                self.flyer([self.gx[0], y], [self.x(k[0]), y], zb);
                self.flyer([self.x(nx), y], [self.x(k[2] + 1), y], zb);
            }
        } else {
            let (wg, fr) = (self.wg, self.fr);
            let (ze, zb) = (self.ew as f64 * FL, self.zb);
            for i in wg..nx - wg { for j in 0..fr { self.terrace(i, j) } }
            // the court is a small garden: two lawns with a path between
            let (xa, xb, ya, yb) = (self.x(wg) + 1.75, self.x(nx - wg) - 1.75, self.gy[0] + 3.1, self.y(fr) - 1.9);
            if xb - xa > 1.6 && yb - ya > 5.0 {
                let (ym, k) = ((ya + yb) / 2.0, (((yb - ya) / 2.0 / 2.8) as i32).max(1));
                for (a, b) in [(ya, ym - 0.8), (ym + 0.8, yb)] { self.lawn(xa, a, xb, b, zb, k) }
            } else if xb - xa > 5.0 && yb - ya > 1.3 {
                let (xm, k) = ((xa + xb) / 2.0, (((xb - xa) / 2.0 / 2.8) as i32).max(1));
                for (a, b) in [(xa, xm - 1.0), (xm + 1.0, xb)] { self.lawn(a, ya, b, yb, zb, k) }
            }
            for x0 in [self.gx[0], self.x(nx - wg)] {
                let w = wg as f64 * self.px;
                let wl = Wall { a: [x0, self.gy[0]], d: [1.0, 0.0], o: [0.0, -1.0] };
                let rise = (2.0 * FL + 1.0).min(w * 1.05);
                self.proof(wl, 0.55, w - 0.55, fr as f64 * self.py - 0.1, ze + 0.15, rise, 1.3);
                self.great(wl, w, ze, rise);
            }
            // and one on the axis of the court, over the two middle bays of the tall block, front and back
            if nx > 3 {
                let (w, h) = (2.0 * self.px, self.h);
                let up = w * or(nx > 6, 0.8, 0.62);
                self.great(Wall { a: [self.x(nx / 2 - 1), self.y(fr)], d: [1.0, 0.0], o: [0.0, -1.0] }, w, h, up);
                self.great(Wall { a: [self.x(nx / 2 + 1), self.y(ny)], d: [-1.0, 0.0], o: [0.0, 1.0] }, w, h, up);
                // (their backs, seen from the roof garden, carry the round panel of the small gables)
                if self.m.mid() { for (y, o) in [(self.y(fr), -1.0), (self.y(ny), 1.0)] { let wl = Wall { a: [self.x(nx / 2) + o * self.px, y], d: [-o, 0.0], o: [0.0, o] }; self.flat_back(wl, "Spandrel", &ring(w / 2.0, h + 1.0 + up * 0.36, w * 0.12, self.m.pick(8, 4, 4), 0.0, 1.0), -0.53) } }
            }
        }
    }
    fn tell(&mut self) {
        let cells: i32 = self.ht.iter().flatten().sum();
        self.info.area = cells as f64 * self.px * self.py;
        // the walk is open to the street and two floors high
        if self.gr == 3 { self.info.area -= 2.0 * CD * (self.w + self.d - 4.0 * IN - CD) }
        self.info.pave = or(self.gr == 3, 0.16, 0.05);
        self.ways.sort_by_key(|q| q.0);
        self.info.doors = self.ways.iter().map(|q| q.1).collect();
    }

    // ------------------------------------------------------------------ the two lowest floors and the base above them
    fn awning(&mut self, wl: Wall, s0: f64, s1: f64, z: f64, w0: f64, w1: f64) {
        let (d, m) = (0.95, "Canvas");
        self.m.quad(m, wl.p(s0, w1, z), wl.p(s1, w1, z), wl.p(s1, w0, z + d), wl.p(s0, w0, z + d));
        if self.m.l == 2 { return }
        self.face(wl, m, s0, s1, w1, z - 0.28, z);
        if !self.m.near() { return }
        self.m.quad(m, wl.p(s0, w0, z + d - 0.05), wl.p(s1, w0, z + d - 0.05), wl.p(s1, w1, z - 0.05), wl.p(s0, w1, z - 0.05));
        self.back(wl, m, s0, s1, w1 - 0.03, z - 0.28, z - 0.05);
        for (u, g) in [(s1, true), (s0, false)] {
            let mut q = [wl.p(u, w1, z - 0.28), wl.p(u, w1 - 0.03, z - 0.28), wl.p(u, w1 - 0.03, z), wl.p(u, w1, z)];
            if !g { q.reverse() }
            self.m.poly(m, &q);
        }
        self.m.poly(m, &[wl.p(s1, w1, z), wl.p(s1, w0, z), wl.p(s1, w0, z + d)]);
        self.m.poly(m, &[wl.p(s0, w0, z), wl.p(s0, w1, z), wl.p(s0, w0, z + d)]);
    }
    /// n leaves between c-r and c+r with frames, kick plates and pulls.
    #[allow(clippy::too_many_arguments)]
    fn doors(&mut self, wl: Wall, c: f64, r: f64, w: f64, z: f64, ht: f64, n: i32, first: bool) {
        self.way(wl, c, w, first);
        if !self.m.near() { self.face(wl, "Bronze", c - r, c + r, w + 0.1, z, z + 0.45); self.slab(wl, "Bronze", c - r, c + r, w, w + 0.3, ht, ht + 0.4, 0.0, ""); return }
        let b = 2.0 * r / n as f64;
        self.slab(wl, "Bronze", c - r, c + r, w, w + 0.3, ht, ht + 0.4, 0.0, "u");
        for q in 0..=n { let u = c - r + q as f64 * b; self.slab(wl, "Bronze", u - 0.09, u + 0.09, w, w + 0.24, z, ht, 0.0, "e") }
        for q in 0..n {
            let u = c - r + q as f64 * b;
            self.slab(wl, "Bronze", u + 0.09, u + b - 0.09, w, w + 0.12, z, z + 0.4, 0.0, "");
            self.slab(wl, "Bronze", u + 0.09, u + b - 0.09, w, w + 0.12, z + 1.15, z + 1.25, 0.0, "u");
            let s = or(q % 2 == 0, u + b - 0.28, u + 0.28);
            self.slab(wl, "Brass", s - 0.03, s + 0.03, w + 0.12, w + 0.20, z + 0.75, z + 1.5, 0.0, "eu");
        }
    }
    /// Tells the game of a door on one of the two street fronts.
    fn way(&mut self, wl: Wall, c: f64, w: f64, first: bool) {
        let (south, east) = (wl.o[1] < -0.5, wl.o[0] > 0.5);
        if south || east { let p = wl.p(c, w, 0.0); self.ways.push((or(first, 0, 2) + east as u8, [p[0], p[1]])) }
    }
    /// Base stage: a wide window under a pointed arch, two floors tall (one on lower buildings).
    fn upper(&mut self, wl: Wall, s0: f64, s1: f64) {
        if self.bf > 2 && self.m.l == 2 { self.face(wl, "BayF", s0 - 0.1, s1 + 0.1, -0.44, A1, self.zb) }
        if self.bf > 2 { self.group(wl, s0, s1, 2, self.bf, "Base", 0.12, Some((s1 - s0) * or(self.bf > 3, 0.8, 0.5)), Some(A1 + 0.1)) }
        // both courses run into the piers at either end
        let (a, b) = (s0 - 0.2, s1 + 0.2);
        if self.m.mid() { self.slab(wl, "Base", a, b, GB, 0.42, A1 - 0.35, A1 + 0.12, 0.0, "u") }
        self.slab(wl, "Base", a, b, GB, 0.55, self.zb - 0.42, self.zb + 0.14, 0.12, "u");
    }
    /// Tall lobby window: dado, two lancets, bronze transom, planter.
    fn plainwin(&mut self, wl: Wall, s0: f64, s1: f64) {
        let (c, r, w) = ((s0 + s1) / 2.0, (s1 - s0) / 2.0 - 0.16, 0.12);
        let rise = r * 1.7;
        let sp = A1 - 0.75 - rise;
        if self.m.l == 2 { self.face(wl, "GroundF", s0 - 0.15, s1 + 0.15, 0.0, 0.0, A1 + 0.12); return }
        let few = self.lite || !(wl.o[0] > 0.5 || wl.o[1] < -0.5);
        let p = parc(c, r, sp, rise, self.m.pick(or(few, 4, 5), 2, 2));
        self.panel(wl, "Base", &p, s0, s1, A1 - 0.3, w, 0.68, false, Some(0.95));
        if !self.m.near() { self.flat_back(wl, "TraceM", &p, -0.35) }
        self.glass(wl, "Lobby", s0, s1, -0.6, 0.9, A1 - 0.3);
        self.slab(wl, "Base", s0, s1, -0.6, w, 0.0, 0.95, 0.0, "");
        self.slab(wl, "Base", s0, s1, w - 0.1, w + 0.14, 0.85, 1.05, 0.0, "u");
        self.slab(wl, "Base", c - 0.13, c + 0.13, -0.6, -0.28, 0.95, sp, 0.0, "e");
        self.slab(wl, "Bronze", s0, s1, -0.6, -0.5, 3.3, 3.62, 0.0, "u");
        for t in [-1.0, 1.0] {
            let u = c + t * r / 2.0;
            self.ribbon(wl, "Base", &parc(u, r / 2.0, sp, rise * 0.52, or(few, 2, 3)), 0.14, -0.6, -0.3, false);
            self.slab(wl, "Bronze", u - 0.05, u + 0.05, -0.6, -0.58, 0.95, sp, 0.0, "e");
        }
        self.ribbon(wl, "Base", &ring(c, sp + rise * 0.6, r * 0.27, or(few, 6, 8), 0.0, -1.0), 0.11, -0.6, -0.3, true);
        let (a, b) = (wl.p(s0 + 0.12, 0.28, 0.0), wl.p(s1 - 0.12, 0.98, 0.0));
        self.bed(a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1]), 0.05, 0.55, 1.0, 0.75);
    }
    /// Everyday front door: one bay, a pointed arch in two orders, copper canopy, a pair of bronze doors.
    fn entry(&mut self, wl: Wall, s0: f64, s1: f64) {
        let (c, r, w) = ((s0 + s1) / 2.0, (s1 - s0) / 2.0 - 0.17, 0.12);
        let rise = r * 1.6;
        let sp = A1 - 0.8 - rise;
        let r2 = r - 0.28;
        if self.m.l == 2 { self.face(wl, "ShopF", s0 - 0.15, s1 + 0.15, 0.0, 0.0, A1 + 0.12); self.way(wl, c, w - 0.98, true); return }
        let k = self.m.pick(5, 2, 2);
        self.panel(wl, "Base", &parc(c, r, sp, rise, k), s0, s1, A1 - 0.3, w, 0.5, false, Some(0.12));
        self.panel(wl, "Base", &parc(c, r2, sp, rise * r2 / r, k), c - r - 0.05, c + r + 0.05, sp + rise + 0.05, w - 0.4, 0.6, false, Some(0.12));
        let g = w - 0.98;
        self.glass(wl, "Glow", c - r2 - 0.1, c + r2 + 0.1, g, 3.2, sp + rise);
        self.glass(wl, "Lobby", c - r2 - 0.1, c + r2 + 0.1, g, 0.12, 3.2);
        self.doors(wl, c, r2, g, 0.12, 2.75, 2, true);
        self.slab(wl, "Bronze", c - 0.07, c + 0.07, g, g + 0.2, 3.1, sp + rise * 0.8, 0.0, "e");
        for t in [-1.0, 1.0] { self.ribbon(wl, "Bronze", &parc(c + t * r2 / 2.0, r2 / 2.0, sp - 0.3, rise * 0.5, 3), 0.1, g, g + 0.18, false) }
        self.slab(wl, "Bronze", c - r2, c + r2, g, 1.45, 3.3, 3.48, 0.0, "eu");
        self.slab(wl, "Copper", c - r2 - 0.06, c + r2 + 0.06, 1.45, 1.52, 3.2, 3.62, 0.0, "eub");
        self.slab(wl, "Pave", c - r, c + r, g, 1.08, 0.05, 0.12, 0.0, "e");
        for t in [-1.0, 1.0] { self.lamp(wl, c + t * (r + 0.72), PO + 0.68, 3.0, 1.2, 0.36, Some(PO + 0.2)) }
    }
    /// One bay: flattened arch, stall riser, glass, sign board, awning; the door changes side from shop to shop.
    fn shop(&mut self, wl: Wall, s0: f64, s1: f64, k: bool) {
        let (c, r, w, g) = ((s0 + s1) / 2.0, (s1 - s0) / 2.0 - 0.15, 0.12, -0.55);
        let dw = 1.05;
        let ds = or(k, c - r + dw / 2.0 + 0.05, c + r - dw / 2.0 - 0.05);
        if self.m.l == 2 {
            self.face(wl, "ShopF", s0 - 0.15, s1 + 0.15, 0.0, 0.0, A1 + 0.12);
            self.awning(wl, c - r + 0.03, c + r - 0.03, 2.65, 0.0, 1.3);
            self.board(wl, c - r + 0.03, c + r - 0.03, g);
            self.way(wl, ds, g, false);
            return;
        }
        let p = parc(c, r, 4.3, (r * 1.3).min(2.3), self.m.pick(5, 2, 2));
        self.panel(wl, "Base", &p, s0, s1, A1 - 0.3, w, 0.66, false, Some(0.0));
        self.ribbon(wl, "Trim", &p, -0.16, w, w + 0.1, false);
        self.glass(wl, "Lobby", s0, s1, g, 0.0, 6.7);
        let (a, b) = or(k, (ds + dw / 2.0, c + r), (c - r, ds - dw / 2.0));
        self.slab(wl, "Bronze", a, b, g, g + 0.28, 0.0, 0.62, 0.0, "");
        self.doors(wl, ds, dw / 2.0, g, 0.06, 2.45, 1, false);
        for q in 0..3 { let u = a + (b - a) * q as f64 / 2.0; self.slab(wl, "Bronze", u - 0.05, u + 0.05, g, g + 0.2, 0.6, 3.2, 0.0, "e") }
        for q in 1..3 { let u = c - r + 2.0 * r * q as f64 / 3.0; self.slab(wl, "Bronze", u - 0.05, u + 0.05, g, g + 0.16, 4.3, 4.4 + 1.2, 0.0, "e") }
        self.board(wl, c - r + 0.03, c + r - 0.03, g);
        self.awning(wl, c - r + 0.03, c + r - 0.03, 2.65, -0.24, 1.3);
    }
    /// A sign board: a plain face between two bronze mouldings. The game writes the name on it.
    fn board(&mut self, wl: Wall, a: f64, b: f64, g: f64) {
        let (z0, z1, w) = (3.5, 4.25, -0.06);
        if b - a >= 1.6 { let p = wl.p((a + b) / 2.0, w, (z0 + z1) / 2.0); self.info.boards.push(Board { x: p[0], y: p[1], z: p[2], face: wl.o[1].atan2(wl.o[0]), w: b - a, h: z1 - z0 }) }
        if self.m.l == 2 { return }
        self.slab(wl, "Bronze", a - 0.02, b + 0.02, g, g + 0.34, 3.1, z0, 0.0, "eu");
        self.slab(wl, "Sign", a, b, g + 0.1, w, z0, z1, 0.0, "e");
        self.slab(wl, "Bronze", a - 0.02, b + 0.02, g + 0.1, w + 0.05, z0 - 0.07, z0, 0.0, "eu");
        self.slab(wl, "Bronze", a - 0.02, b + 0.02, g + 0.1, w + 0.05, z1, z1 + 0.07, 0.0, "eu");
    }
    /// Broad flattened arch over two bays: a pair of doors on the axis, a big window and an awning on either side, a sign across.
    fn wideshop(&mut self, wl: Wall, s0: f64, s1: f64, door: bool) {
        let (c, r, w, g) = ((s0 + s1) / 2.0, (s1 - s0) / 2.0 - 0.16, 0.12, -0.55);
        let (sp, ri) = (3.6, 2.35);
        let dw = or(door, 1.7, 1.0);
        if self.m.l == 2 {
            self.face(wl, "ShopF", s0 - 0.15, s1 + 0.15, 0.0, 0.0, A1 + 0.12);
            if door { self.way(wl, c, g, true); return }
            for t in [-1.0, 1.0] { let (a, b) = (c + t * (dw + 0.12), c + t * r); self.awning(wl, a.min(b), a.max(b), 2.65, 0.0, 1.35) }
            self.board(wl, c - r * 0.80, c + r * 0.80, g);
            self.way(wl, c, g, false);
            return;
        }
        let p = parc(c, r, sp, ri, self.m.pick(8, 3, 3));
        self.panel(wl, "Base", &p, s0, s1, A1 - 0.3, w, 0.66, false, Some(0.0));
        self.ribbon(wl, "Trim", &p, -0.24, w, w + 0.13, false);
        let top = |u: f64| { let k = (u - c).abs() / r; sp + ri * (0.5 * (1.0 - k) + 0.5 * (1.0 - k.powi(3))) };
        self.glass(wl, or(door, "Glow", "Lobby"), s0, s1, g, 3.2, sp + ri + 0.1);
        self.glass(wl, "Lobby", s0, s1, g, 0.0, 3.2);
        self.doors(wl, c, dw, g, 0.06, 2.5, or(door, 4, 2), door);
        for t in [-1.0, 1.0] {
            let (a, b) = (c + t * (dw + 0.12), c + t * r);
            let (a, b) = (a.min(b), a.max(b));
            self.slab(wl, "Bronze", a, b, g, g + 0.28, 0.0, 0.62, 0.0, "e");
            for q in 0..3 { let u = a + (b - a) * q as f64 / 2.0; self.slab(wl, "Bronze", u - 0.05, u + 0.05, g, g + 0.2, 0.6, 3.12, 0.0, "e") }
            if !door { self.awning(wl, a + 0.02, b - 0.03, 2.65, -0.24, 1.35) } else { self.lamp(wl, c + t * (r + 0.42), 0.50, 3.1, 1.3, 0.36, Some(0.1)) }
        }
        if door {
            self.slab(wl, "Bronze", c - r, c + r, g, g + 0.3, 3.0, 3.5, 0.0, "u");
            self.slab(wl, "Bronze", c - dw - 0.4, c + dw + 0.4, g, 1.0, 3.34, 3.52, 0.0, "eu");
            self.slab(wl, "Copper", c - dw - 0.46, c + dw + 0.46, 1.0, 1.07, 3.24, 3.66, 0.0, "eub");
        } else { self.board(wl, c - r * 0.80, c + r * 0.80, g); self.slab(wl, "Bronze", c - r, c + r, g, g + 0.26, 3.12, 3.42, 0.0, "u") }
        for q in 1..6 { let u = c - r + 2.0 * r * q as f64 / 6.0; self.slab(wl, "Bronze", u - 0.05, u + 0.05, g, g + 0.16, or(door, 3.5, 4.25), top(u) + 0.03, 0.0, "e") }
    }
    /// One rib vault over a rectangle: four pointed webs and two diagonal ribs.
    fn vault(&mut self, p: V2, q: V2) {
        let (x0, y0, x1, y1) = (p[0].min(q[0]), p[1].min(q[1]), p[0].max(q[0]), p[1].max(q[1]));
        let (mx, my, hx, hy) = ((x0 + x1) / 2.0, (y0 + y1) / 2.0, (x1 - x0) / 2.0, (y1 - y0) / 2.0);
        if !self.m.near() { return }
        let (z0, n) = (CSP, or(self.lite, 3, 4));
        let a: Vec<V2> = parc(0.0, 1.0, 0.0, 1.0001 * 1.05, n)[..=n].iter().map(|k| [1.0 + k[0], k[1] / 1.05 * CRI]).collect(); // from the springer (0,0) to the crown (1,rise)
        for (ex, ey) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
            let pt = |t: f64| [mx + ex * hx * (1.0 - t), my + ey * hy * (1.0 - t)];
            for k in a.windows(2) {
                let ((p, za), (q, zb)) = ((pt(k[0][0]), z0 + k[0][1]), (pt(k[1][0]), z0 + k[1][1]));
                let (bx, by) = (mx + ex * hx, my + ey * hy);
                let turn = |g: &mut G, m: &str, mut f: [V3; 4], out: V3| { if dot(cross(sub(f[1], f[0]), sub(f[2], f[1])), out) < 0.0 { f.reverse() } g.m.poly(m, &f) };
                let down = [0.0, 0.0, -1.0];
                turn(self, "Trim", [[p[0], by, za], [q[0], by, zb], at(q, zb), at(p, za)], down);
                turn(self, "Trim", [[bx, p[1], za], [bx, q[1], zb], at(q, zb), at(p, za)], down);
                let t = norm([q[0] - p[0], q[1] - p[1], 0.0]);
                let o = [t[1] * 0.09, -t[0] * 0.09];
                let of = |a: V2, s: f64, z: f64| [a[0] + s * o[0], a[1] + s * o[1], z];
                turn(self, "Base", [of(p, 1.0, za - 0.14), of(p, -1.0, za - 0.14), of(q, -1.0, zb - 0.14), of(q, 1.0, zb - 0.14)], down);
                for s in [1.0, -1.0] { turn(self, "Base", [of(p, s, za - 0.14), of(q, s, zb - 0.14), of(q, s, zb + 0.16), of(p, s, za + 0.16)], [s * o[0], s * o[1], 0.0]) }
            }
        }
    }
    fn cloister(&mut self, wl: Wall, s0: f64, s1: f64) {
        let j = 0.19;
        if self.m.l == 2 { self.face(wl, "WalkF", s0 - 0.15, s1 + 0.15, -0.1, 0.1, A1 + 0.12); return }
        let p = parc((s0 + s1) / 2.0, (s1 - s0) / 2.0 - j, CSP, CRI, self.m.pick(or(self.lite, 4, 5), 2, 2));
        self.panel(wl, "Base", &p, s0, s1, A1 - 0.3, 0.12, 0.95, true, Some(0.0));
        self.ribbon(wl, "Trim", &p, -0.22, 0.12, 0.24, false);
        for (a, b) in [(s0, s0 + j + 0.13), (s1 - j - 0.13, s1)] { self.slab(wl, "Trim", a, b, -0.86, 0.24, CSP - 0.26, CSP, 0.0, "eu") }
    }
    fn ground(&mut self, wl: Wall, s0: f64, s1: f64, s: char, k: i32, b: f64) {
        let n = or(s == 'S' || s == 'N', self.nx, self.ny);
        let front = s == 'S' || s == 'E';
        if self.gr == 1 && front && G::under(n, k) { return }
        self.upper(wl, s0, s1);
        if self.gr == 1 { self.plainwin(wl, s0, s1); return }
        if self.gr == 2 {
            let ku = or(front, k, n - 1 - k); // the k-th bay seen from the street
            for (a, q, e) in bays(n) {
                if !(a <= ku && ku < a + q) { continue }
                if q == 1 { if e && front { self.entry(wl, s0, s1) } else { self.shop(wl, s0, s1, 2 * ku >= n) } }
                else if ku == a { self.wideshop(wl, s0, 2.0 * b - or(a + 2 == n, 0.95, HW), e && front) }
            }
            return;
        }
        if front || (s == 'N' && k == self.nx - 1) || (s == 'W' && k == 0) { self.cloister(wl, s0, s1) } else { self.plainwin(wl, s0, s1) }
    }
    /// The great door: a pointed arch in four stepped orders under a steep gable, bronze doors, lit tracery, lanterns, steps.
    fn portal(&mut self, s: char) {
        let (d, o) = side(s);
        let (n, b) = or(s == 'S', (self.nx, self.px), (self.ny, self.py));
        let wl = Wall { a: [or(s == 'S', self.gx[0], self.x(self.nx)), self.gy[0]], d, o };
        let c = n as f64 * b / 2.0;
        let hw = or(n % 2 == 1, b / 2.0 + HW + 0.14, (b - HW - 0.02).min(3.4));
        let (f, zt, r) = (1.0, self.zb - 0.15, hw - 0.72);
        let rise = r * 1.75;
        let sp = zt - 1.1 - rise;
        let (st, dp, fl) = (0.32, 0.55, 0.36);
        let (lv, np) = (self.m.l, self.m.pick(6, 3, 2));
        let q = (rise * rise + r * r) / (2.0 * r); // the orders share the outer arch's centres
        let order = |e: f64| { let k = q - e; parc(c, r - e, sp, (k * k - (q - r).powi(2)).max(0.01).sqrt(), np) };
        if lv == 2 {
            self.face(wl, "Trim", c - hw, c + hw, f, 0.0, zt);
            let mut p = vec![[c - r, 0.1]];
            p.extend(order(0.0));
            p.push([c + r, 0.1]);
            self.flat_back(wl, "DoorF", &p, f + 0.04);
        } else { self.panel(wl, "Trim", &order(0.0), c - hw, c + hw, zt, f, dp * self.m.pick(1.0, 2.0, 2.0), false, Some(0.0)) }
        if lv == 1 { self.panel(wl, "Trim", &order(2.0 * st), c - r + st - 0.03, c + r - st + 0.03, sp + rise + 0.02, f - 2.0 * dp, 2.0 * dp, false, Some(0.0)) }
        if lv == 0 { for k in 1..4 { let e = k as f64 * st; self.panel(wl, or(k % 2 == 1, "Base", "Trim"), &order(e), c - r + e - st - 0.03, c + r - e + st + 0.03, sp + rise + 0.02, f - k as f64 * dp, dp, false, Some(0.0)) } }
        for k in 0..4 { let w = f - k as f64 * dp; self.ribbon(wl, or(k == 0, "Copper", "Trim"), &order(k as f64 * st), or(k == 0, -0.2, -0.13), w, w + 0.12, false) }
        let e = 3.0 * st;
        let (ri, g, pi, dh) = (r - e, f - 4.0 * dp, order(e), 3.0);
        let top = pi[pi.len() / 2][1];
        if lv < 2 {
        self.glass(wl, "Glow", c - ri - 0.05, c + ri + 0.05, g, dh, top + 0.05);
        self.glass(wl, "Lobby", c - ri - 0.05, c + ri + 0.05, g, 0.0, dh);
        // three steps up inside the porch: nothing stands on the city's pavement
        for k in 0..3 {
            let (w, z) = (f - 0.32 * k as f64, fl * k as f64 / 3.0);
            self.slab(wl, "Pave", c - r, c + r, or(k == 2, g, w - 0.32), w, z, z + fl / 3.0, 0.0, "");
        }
        self.doors(wl, c, ri, g, fl, fl + 2.45, 4, true);
        for t in [-0.5, 0.0, 0.5] { let u = c + t * ri; self.slab(wl, "Bronze", u - 0.06, u + 0.06, g, g + 0.2, dh + 0.2, sp + (top - sp) * or(t == 0.0, 0.98, 0.55), 0.0, "e") }
        for t in [-1.0, 1.0] { self.ribbon(wl, "Bronze", &parc(c + t * ri / 2.0, ri / 2.0, sp - 0.4, (top - sp) * 0.6, 3), 0.1, g, g + 0.2, false) }
        self.slab(wl, "Bronze", c - ri, c + ri, g, g + 0.2, (dh + sp) / 2.0, (dh + sp) / 2.0 + 0.14, 0.0, "u");
        } else { self.way(wl, c, g, true) }
        // sides and the gable above, standing free of the shaft
        self.m.quad("Trim", wl.p(c + hw, f, 0.0), wl.p(c + hw, -0.8, 0.0), wl.p(c + hw, -0.8, zt), wl.p(c + hw, f, zt));
        self.m.quad("Trim", wl.p(c - hw, -0.8, 0.0), wl.p(c - hw, f, 0.0), wl.p(c - hw, f, zt), wl.p(c - hw, -0.8, zt));
        self.m.quad("Trim", wl.p(c - hw, f, zt), wl.p(c + hw, f, zt), wl.p(c + hw, GB, zt), wl.p(c - hw, GB, zt));
        let gh = hw * 1.55;
        let t = [[c - hw + 0.45, zt], [c + hw - 0.45, zt], [c, zt + gh]];
        self.flat(wl, "Trim", &t, f - 0.02);
        self.flat_back(wl, "Trim", &t, f - 0.5);
        self.bar(wl, "Copper", t[0], t[2], f - 0.6, f + 0.21, 0.24);
        self.bar(wl, "Copper", t[2], t[1], f - 0.6, f + 0.21, 0.24);
        let p = wl.p(c, f - 0.25, 0.0);
        self.finial(p[0], p[1], zt + gh + 0.2, 1.1);
        let (zc, qq) = (zt + gh * 0.30, hw * 0.24);
        if lv < 2 { self.flat(wl, "Glow", &ring(c, zc, qq, 8, PI / 8.0, 1.0), f) }
        self.ribbon(wl, "Trim", &ring(c, zc, qq * 1.02, 8, PI / 8.0, -1.0), -0.18, f - 0.02, f + 0.14, true);
        for t in 0..4 { let a = PI / 4.0 + PI / 2.0 * t as f64; self.ribbon(wl, "Bronze", &[[c, zc], [c + qq * a.cos() * 0.98, zc + qq * a.sin() * 0.98]], 0.09, f, f + 0.08, false) }
        for t in [-1.0, 1.0] {
            let u = c + t * (hw - 0.36);
            self.slab(wl, "Trim", u - or(t > 0.0, 0.33, 0.40), u + or(t > 0.0, 0.40, 0.33), 0.2, f + 0.06, 0.0, zt + 0.9, 0.0, "eb");
            self.slab(wl, "Base", u - 0.44, u + 0.44, 0.2, f + 0.15, 0.0, 1.0, 0.0, "e");
            let p = wl.p(u, f - 0.32, 0.0);
            self.pinnacle(p[0], p[1], zt + 0.9, 3.4, 0.78, d);
            self.lamp(wl, u, f + 0.36, 3.4, 1.5, 0.44, None);
            self.slab(wl, "Bronze", u - 0.05, u + 0.05, f + 0.1, f + 0.4, 3.3, 3.42, 0.0, "eu");
        }
    }
    /// The covered walk: floor, vaults with their lanterns, inner wall of glass and stone.
    fn walk(&mut self) {
        let (nx, ny, x, y) = (self.nx, self.ny, self.w / 2.0 - IN, self.d / 2.0 - IN);
        let (yi, xi, zc) = (-y + CD, x - CD, CSP + CRI);
        self.m.prism("Pave", &rect(-self.w / 2.0, -self.d / 2.0, self.w / 2.0, yi), 0.0, 0.16, Some("Pave"), None);
        self.m.prism("Pave", &rect(xi, yi, self.w / 2.0, self.d / 2.0), 0.0, 0.16, Some("Pave"), None);
        if self.m.l == 2 { self.way(Wall { a: [0.0, yi], d: [1.0, 0.0], o: [0.0, -1.0] }, 0.0, 0.0, true); return }
        // a ceiling over the vaults: no light between them and the arches
        for (a, b, c, d) in [(-x, -y, x, yi), (xi, yi, x, y)] { self.m.poly("Reveal", &rect(a, b, c, d).iter().rev().map(|q| at(*q, zc + 0.06)).collect::<Vec<_>>()) }
        for i in 0..nx {
            let (mut x0, mut x1) = (self.x(i), self.x(i + 1));
            if i == nx - 1 { x0 = xi; x1 = x - 0.8 } else if i == nx - 2 { x1 = xi }
            if i == 0 { x0 = -x + 0.8 }
            self.vault([x0, -y + 0.8], [x1, yi]);
            self.hang((x0 + x1) / 2.0, (-y + 0.8 + yi) / 2.0);
        }
        for j in 1..ny {
            let (y0, y1) = (or(j == 1, yi, self.y(j)), or(j == ny - 1, y - 0.8, self.y(j + 1)));
            self.vault([xi, y0], [x - 0.8, y1]);
            self.hang((xi + x - 0.8) / 2.0, (y0 + y1) / 2.0);
        }
        let mut u = vec![0.0];
        u.extend((1..nx - 1).map(|i| self.x(i) + x - 0.8));
        u.push(xi + x - 0.8);
        self.inner(Wall { a: [-x + 0.8, yi], d: [1.0, 0.0], o: [0.0, -1.0] }, &u, (nx - 1) / 2, zc);
        let mut u = vec![0.0];
        u.extend((2..ny).map(|j| self.y(j) - yi));
        u.push(y - 0.8 - yi);
        self.inner(Wall { a: [xi, yi], d: [0.0, 1.0], o: [1.0, 0.0] }, &u, (ny - 1) / 2, zc);
    }
    fn hang(&mut self, x: f64, y: f64) {
        if !self.m.near() { return }
        self.lamp(Wall { a: [x, y], d: [1.0, 0.0], o: [0.0, -1.0] }, 0.0, 0.0, 3.35, 1.25, 0.46, None);
        self.stack("Bronze", x, y, 4.6, &[[0.05, 0.0], [0.05, CSP + CRI - 4.55]], [1.0, 0.0]);
    }
    fn inner(&mut self, wl: Wall, us: &[f64], door: i32, zc: f64) {
        let n = us.len() - 1;
        let l = us[n];
        self.glass(wl, "Lobby", 0.38, l - 0.38, -0.5, 0.1, zc + 0.3);
        for u in us {
            self.slab(wl, "Base", (u - 0.4).max(0.0), (u + 0.4).min(l), -0.5, 0.12, 0.0, CSP, 0.0, "e");
            self.slab(wl, "Trim", (u - 0.5).max(0.0), (u + 0.5).min(l), -0.5, 0.22, CSP - 0.3, CSP, 0.0, "eu");
        }
        for q in 0..n {
            let (u0, u1) = (us[q] + 0.4, us[q + 1] - 0.4);
            let (c, r) = ((u0 + u1) / 2.0, (u1 - u0) / 2.0);
            self.panel(wl, "Base", &parc(c, r, CSP, CRI * 0.9, self.m.pick(5, 2, 2)), us[q], us[q + 1], zc + 0.35, -0.02, 0.47, false, None);
            self.slab(wl, "Bronze", u0, u1, -0.5, -0.25, 2.9, 3.2, 0.0, "u");
            if q as i32 == door {
                self.glass(wl, "Glow", u0, u1, -0.47, 3.2, zc - 0.1);
                self.doors(wl, c, r * 0.72, -0.5, 0.16, 2.6, 2, true);
                self.slab(wl, "Bronze", c - 0.06, c + 0.06, -0.5, -0.4, 3.2, zc - 0.4, 0.0, "e");
            } else {
                self.slab(wl, "Base", u0, u1, -0.5, -0.1, 0.0, 0.7, 0.0, "");
                self.slab(wl, "Bronze", c - 0.06, c + 0.06, -0.5, -0.3, 0.7, zc - 0.3, 0.0, "e");
            }
        }
    }
}
