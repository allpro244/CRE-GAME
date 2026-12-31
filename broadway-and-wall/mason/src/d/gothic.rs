//! GOTHIC OFFICE BLOCK, after the Trinity Building (111 Broadway, New York, 1905): one solid block of limestone, an even run of
//! paired windows between slim piers, pointed arches in the base and in the top floors, a carved parapet that runs all the way
//! round. A long front is broken as the real one is, by stronger bays at its ends and round its door, never by a gap.
//! What lies between two floors is one band of stone that runs a whole front behind the piers and mullions, so a bay more
//! or a floor more costs next to nothing and the ornament can go where it is seen.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// the wall line lies this far inside the lot; piers stand in front of it
const IN: f64 = 0.72;
/// how far the slim piers stand out, and the stronger ones
const PO: f64 = 0.36;
const PB: f64 = 0.46;
/// where the glass lies, on the street and higher up, and the bands between the floors
const GB: f64 = -0.56;
const GU: f64 = -0.38;
const BW: f64 = -0.10;
/// a window's sill over its floor, and its head under the next one
const SILL: f64 = 0.80;
const HEAD: f64 = 0.42;
/// the two lowest floors are one stage
const A1: f64 = 2.0 * FL;
/// springing and rise of the arches of the covered walk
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
/// How many windows stand side by side in an opening of this width.
fn lights(g: f64) -> i32 { rnd(g / 1.5).max(1) }
/// half the width of the mullions between them
const MU: f64 = 0.17;
/// Those windows, from mullion to mullion.
fn panes(s0: f64, s1: f64) -> Vec<V2> {
    let n = lights(s1 - s0);
    let b = (s1 - s0) / n as f64;
    (0..n).map(|q| [s0 + b * q as f64 + or(q > 0, MU, 0.0), s0 + b * (q + 1) as f64 - or(q + 1 < n, MU, 0.0)]).collect()
}

/// A wall seen from outside: u along it from `a`, w out of it, z up.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall {
    fn p(self, u: f64, w: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * w, self.a[1] + self.d[1] * u + self.o[1] * w, z] }
    /// one of the two fronts the players see most
    fn front(self) -> bool { self.o[0] > 0.5 || self.o[1] < -0.5 }
}
/// A pier's own frame: where its section's two measures run.
#[derive(Clone, Copy)]
struct Frame { x: f64, y: f64, a: V2, b: V2 }
impl Frame {
    fn at(self, q: V2) -> V2 { [self.x + self.a[0] * q[0] + self.b[0] * q[1], self.y + self.a[1] * q[0] + self.b[1] * q[1]] }
}
const SIDES: [char; 4] = ['S', 'E', 'N', 'W'];
/// direction along a front and outwards
fn side(s: char) -> (V2, V2) {
    match s { 'S' => ([1.0, 0.0], [0.0, -1.0]), 'E' => ([0.0, 1.0], [1.0, 0.0]), 'N' => ([-1.0, 0.0], [0.0, 1.0]), _ => ([0.0, -1.0], [-1.0, 0.0]) }
}
/// the front round the corner
fn next(s: char) -> char { match s { 'S' => 'E', 'E' => 'N', 'N' => 'W', _ => 'S' } }

/// The bays of a front: where its piers stand (from its start), which piers are the stronger ones, and which bays:
/// 1 has a low gable in the parapet, 2 lies under the great gable of shape 3.
#[derive(Clone, Default)]
struct Grid { u: Vec<f64>, big: Vec<bool>, mark: Vec<u8> }
impl Grid {
    /// A front `l` long; `great`: how wide its gabled middle is (0: none); `ends`: its end bays are always the stronger ones.
    fn new(l: f64, great: f64, ends: bool) -> Grid {
        // the bays from the end of the front to its middle, and those of the middle
        let (k, mid) = if great > 0.0 { (rnd((l - great) / 2.0 / 4.4).max(1), or(great > 10.0, 3, 1)) } else {
            let n = rnd(l / 4.5).max(3);
            (or(n % 2 == 1, n, or(l / (n + 1) as f64 >= 3.9, n + 1, n - 1)) / 2, 1)
        };
        let mut half = vec![0u8; k as usize];
        if k > 2 || ends && k > 1 { half[0] = 1 }
        let parts = (k + 7) / 9; // no run of more than eight like bays
        for t in 1..parts { half[(k * t / parts) as usize] = 1 }
        let mut mark = half.clone();
        mark.extend(vec![or(great > 0.0, 2, (k > 1 && (k > 2 || !ends)) as u8); mid as usize]);
        mark.extend(half.iter().rev());
        let n = mark.len();
        // a stronger bay is a little wider, for its piers are; on a narrow front the middle one is, for its door
        let one = |i: usize| if mark[i] == 2 { 0.0 } else if mark[i] == 1 { 1.1 } else if n == 3 && i == 1 && l < 12.5 { 1.4 } else { 1.0 };
        let w = (l - great) / (0..n).map(one).sum::<f64>();
        let mut u = vec![0.0];
        for i in 0..n { u.push(u[i] + or(mark[i] == 2, great / mid as f64, w * one(i))) }
        let big = (0..=n).map(|i| { let (a, b) = (if i > 0 { mark[i - 1] } else { 0 }, if i < n { mark[i] } else { 0 }); a != b || a == 1 }).collect();
        Grid { u, big, mark }
    }
    /// m like bays between two half piers of e.
    fn even(l: f64, m: i32, e: f64) -> Grid {
        let u = (0..=m).map(|i| if i == 0 { 0.0 } else if i == m { l } else { e + (l - 2.0 * e) * i as f64 / m as f64 }).collect();
        Grid { u, big: vec![false; m as usize + 1], mark: vec![0; m as usize] }
    }
    fn n(&self) -> usize { self.mark.len() }
    fn len(&self) -> f64 { self.u[self.n()] }
}
/// One block: its bays across and back, how far back its middle lies, its first floor and the one after its last.
#[derive(Clone)]
struct Tier { x: Grid, y: Grid, mid: f64, f0: i32, f1: i32 }
impl Tier {
    fn half(&self) -> V2 { [self.x.len() / 2.0, self.y.len() / 2.0] }
    /// Its outline, `e` outside its walls.
    fn rect(&self, e: f64) -> Vec<V2> { let ([x, y], m) = (self.half(), self.mid); rect(-x - e, m - y - e, x + e, m + y + e) }
    fn front(&self, s: char) -> Front {
        let (r, (d, o)) = (self.rect(0.0), side(s));
        let a = match s { 'S' => r[0], 'E' => r[1], 'N' => r[2], _ => r[3] };
        let g = or(s == 'S' || s == 'N', &self.x, &self.y).clone();
        // narrow bays have slimmer piers
        let p = g.u.windows(2).map(|k| k[1] - k[0]).fold(4.4, f64::min) / 4.4;
        Front { wl: Wall { a, d, o }, s, g, slim: [0.44 * p, 0.68 * p, 0.98 * p] }
    }
    fn floors(&self) -> i32 { self.f1 - self.f0 }
}
/// One side of a tier. `slim`: half the width of a slim pier and of a stronger one, and what a corner pier takes of the wall.
#[derive(Clone)]
struct Front { wl: Wall, s: char, g: Grid, slim: [f64; 3] }
impl Front {
    fn n(&self) -> usize { self.g.n() }
    fn hw(&self, i: usize) -> f64 { if i == 0 || i == self.n() { self.slim[2] } else { self.slim[self.g.big[i] as usize] } }
    /// Like bays side by side: (first, the one after the last, are they the stronger ones), and where their bands start and end.
    fn runs(&self) -> Vec<(usize, usize, bool, f64, f64)> {
        let (n, m, mut l, mut k) = (self.n(), &self.g.mark, vec![], 0);
        while k < n {
            let mut e = k + 1;
            while e < n && (m[e] > 0) == (m[k] > 0) { e += 1 }
            // (a band ends inside a pier)
            l.push((k, e, m[k] > 0, or(k == 0, self.slim[2] - 0.1, self.g.u[k]), or(e == n, self.g.len() - self.slim[2] + 0.1, self.g.u[e])));
            k = e;
        }
        l
    }
    /// The opening of bay k.
    fn gap(&self, k: usize) -> (f64, f64) { (self.g.u[k] + self.hw(k), self.g.u[k + 1] - self.hw(k + 1)) }
    /// The shops, from one end to the other: (first bay, how many bays, is it the entrance). Two plain bays make one wide shop.
    fn shops(&self) -> Vec<(usize, usize, bool)> {
        let (mid, mut k, mut l) = (self.n() / 2, 0, vec![]);
        while k < mid {
            let two = k + 1 < mid && self.g.mark[k] == 0 && self.g.mark[k + 1] == 0;
            l.push((k, 1 + two as usize, false));
            k += 1 + two as usize;
        }
        let back: Vec<_> = l.iter().rev().map(|q| (self.n() - q.0 - q.1, q.1, false)).collect();
        l.push((mid, 1, true));
        l.extend(back);
        l
    }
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
/// A quatrefoil: four round lobes.
fn foil(c: f64, zc: f64, r: f64) -> Vec<V2> { (0..16).map(|i| { let (t, k) = (PI / 8.0 * i as f64, r * [1.0, 0.92, 0.60, 0.92][i % 4]); [c + k * t.cos(), zc + k * t.sin()] }).collect() }
/// A small pointed panel, as five corners.
fn lancet(u: f64, r: f64, z0: f64, z1: f64) -> [V2; 5] { [[u - r, z0], [u + r, z0], [u + r, z1 - r * 1.3], [u, z1], [u - r, z1 - r * 1.3]] }
fn sq(x: f64, y: f64, k: f64, d: V2) -> [V2; 4] {
    let o = [-d[1], d[0]];
    [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0f64]].map(|[a, b]| [x + (d[0] * a + o[0] * b) * k / 2.0, y + (d[1] * a + o[1] * b) * k / 2.0])
}
/// The section of a pier h wide to either side that stands out p: a stepped one near by, a stronger pier with a step more.
fn flat_s(h: f64, p: f64, big: bool, lv: u8) -> Vec<V2> {
    let l: &[V2] = match (lv, big) {
        (0, true) => &[[-h, GB], [-h, 0.10], [-h * 0.80, 0.10], [-h * 0.80, p * 0.66], [-h * 0.52, p * 0.66], [-h * 0.52, p]],
        (0, _) => &[[-h, GB], [-h, 0.08], [-h * 0.64, 0.20], [-h * 0.64, p]],
        (1, _) => &[[-h, GB], [-h, 0.10], [-h * 0.62, p]],
        _ => &[[-h, GB], [-h * 0.75, p]],
    };
    l.iter().copied().chain(l.iter().rev().map(|q| [-q[0], q[1]])).collect()
}
/// The section of a corner pier that takes h of either wall, from the first one round to the second.
fn corn_s(h: f64, p: f64, lv: u8) -> Vec<V2> {
    if lv == 2 { return vec![[-h, GB], [-h, p], [p, p], [p, -h], [GB, -h]] }
    let n = p * 0.62;
    vec![[-h, GB], [-h, p], [p - n, p], [p - n, p - n], [p, p - n], [p, -h], [GB, -h]]
}

/// How far in the slopes of a copper roof of some floors come at the top.
fn roof_run(t: &Tier, floors: f64) -> f64 { let [x, y] = t.half(); ((floors * FL - 0.45) * 0.42).min(x.min(y) - 1.6).max(0.2) }

struct G {
    m: Mesh, info: Info, w: f64, d: f64, n: i32, h: f64, sh: u8, gr: u8,
    /// the blocks from the ground up, each within the one below it
    tiers: Vec<Tier>,
    /// floors of the base, and its top
    bf: i32, zb: f64,
    /// how many bays it has all round; a big building's are drawn with fewer pieces each
    bays: usize, lite: bool,
    /// depth of the covered walk behind the wall line
    cd: f64,
    /// how much larger the crown of a tall building is
    k: f64,
    /// doors met so far: the main ones have the lowest number
    ways: Vec<(u8, V2)>,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut g = G::plan(std::mem::take(m), lot);
    g.m.soft = vec!["Green".into()];
    let (t, w2, d2) = (g.tiers[0].clone(), g.w / 2.0, g.d / 2.0);
    for s in SIDES { g.street(&t.front(s)) }
    if g.gr == 1 { g.portal(&t.front('S')); g.portal(&t.front('E')) }
    if g.gr == 3 { g.walk() }
    let (yi, xi) = or(g.gr == 3, (IN - d2 + g.cd, w2 - IN - g.cd), (-d2, w2));
    g.m.prism("Pave", &rect(-w2, yi, xi, d2), 0.0, 0.05, Some("Pave"), None);
    for i in 0..g.tiers.len() { g.block(i) }
    match g.sh { 1 => g.cupola(), 2 => g.copper(), _ => g.great() }
    g.tell();
    *m = g.m;
    g.info
}

impl G {
    // ------------------------------------------------------------------ the blocks and their bays
    fn plan(m: Mesh, lot: Lot) -> G {
        let (w, d, n, sh, gr) = (lot.w, lot.d, lot.floors.max(4) as i32, lot.shape, lot.ground);
        let (x, y, h) = (w - 2.0 * IN, d - 2.0 * IN, n as f64 * FL);
        let least = x.min(y);
        let bf = if n >= 20 { 4 } else if n >= 11 { 3 } else { 2 };
        let mut tiers = vec![];
        let mut block = |e: f64, great: f64, f0: i32, f1: i32| {
            let (gx, gy) = (Grid::new(x - 2.0 * e, great, sh == 1), Grid::new(y - 2.0 * e, 0.0, sh == 1));
            tiers.push(Tier { x: gx, y: gy, mid: 0.0, f0, f1 });
        };
        if sh == 2 {
            // set back all round once, a tall building twice; the last floors are in the copper roof
            let f = |t: f64| rnd(n as f64 * t);
            let roof = if n < 14 { 1 } else if n < 36 { 2 } else { 3 };
            let e = cl(least * 0.12, 1.3, 5.0);
            let up = if n >= 28 && least > 4.0 * e + 5.0 { vec![f(0.60), f(0.84), n - roof] } else { vec![n - f(0.27).clamp(3, 8), n - roof] };
            let mut f0 = 0;
            for (i, f1) in up.into_iter().enumerate() { block(e * i as f64, 0.0, f0, f1); f0 = f1 }
        } else if sh == 3 {
            // the gabled middle, one wide bay or three on a long front, goes up some floors more than the rest
            let share = cl(0.18 + h / 1000.0, 0.22, 0.34);
            let great = if x < 34.0 { cl(x * 0.28, 4.8f64.min(x * 0.42), 7.0) } else { cl(x * share, 10.2, 16.5f64.min(h * 0.32)) };
            block(0.0, great, 0, n);
            let (e, deep) = (0.35, (great * 0.95 + 1.0).min(y - 1.2));
            let (m, up) = (or(great > 10.0, 3, 1), if n < 16 { 1 } else if n < 32 { 2 } else { 3 });
            let (gx, gy) = (Grid::even(great + 2.0 * e, m, e), Grid::even(deep, rnd(deep / 4.2).max(1), 0.0));
            tiers.push(Tier { x: gx, y: gy, mid: (deep - y) / 2.0, f0: n, f1: n + up });
        } else { block(0.0, 0.0, 0, n) }
        let bays = 2 * (tiers[0].x.n() + tiers[0].y.n());
        let (k, cd) = (cl((h / 45.0).sqrt(), 0.9, 1.5), 3.7f64.min(least * 0.34));
        G { m, info: Info::default(), w, d, n, h, sh, gr, tiers, bf, zb: bf as f64 * FL, bays, lite: bays > 32, cd, k, ways: vec![] }
    }
    /// A whole city block, seen whole only from far off.
    fn huge(&self) -> bool { self.bays > 48 }
    /// One block over the base: rows of floors, the uppermost under pointed arches, piers, a moulding between the rows, the crest.
    fn block(&mut self, i: usize) {
        let t = self.tiers[i].clone();
        let a = or(i == 0, self.bf, t.f0);
        let k = t.f1 - a;
        // the arches of the crown: two floors, more on a tall building
        let c = or(self.n < 14 || self.sh == 2 && self.n < 28, 2, or(self.n < 28, 3, 4)).min(or(i == 0, (k - 1).max(1), k));
        let (b, parts) = (t.f1 - c, or(k - c > 14, rnd((k - c) as f64 / 12.5).max(2), 1));
        let rows: Vec<i32> = (0..=parts).map(|q| a + ((b - a) as f64 * q as f64 / parts as f64).round() as i32).collect();
        for s in SIDES {
            let f = t.front(s);
            for (j, q) in rows.windows(2).enumerate() {
                // (carved; on a tall building only up to the first belt, on a very big one nowhere)
                let fine = !self.huge() && (self.n <= 30 || i + j == 0);
                if q[1] > q[0] { self.floors(&f, q[0], q[1], j + 2 < rows.len(), fine) }
            }
            self.arcade(&f, b, t.f1);
            let shops: Vec<usize> = if self.gr == 2 { f.shops().iter().filter(|q| q.1 == 2).map(|q| q.0 + 1).collect() } else { vec![] };
            for q in 1..f.n() {
                let door = self.gr == 1 && f.wl.front() && (q == f.n() / 2 || q == f.n() / 2 + 1);
                self.pier(&t, &f, q, shops.contains(&q), door);
            }
            self.corner(&t, &f);
        }
        for q in rows.iter().skip(1) { if *q > a { self.belt(&t, *q as f64 * FL, 0.30) } }
        if i == 0 { self.belt(&t, self.zb, 0.55) }
        self.crest(&t, i == 0 || i + 1 < self.tiers.len());
    }

    // ------------------------------------------------------------------ rows of floors
    /// Floors a to b of a front: windows in pairs between bands of stone; between two stronger piers they run on over dark
    /// metal, as one tall window. `arched`: the last floor's stand under pointed arches; `fine`: with lancets in the bands.
    /// (The materials that end in F are for the far drawing: the average colour of what stands there near by.)
    fn floors(&mut self, f: &Front, a: i32, b: i32, arched: bool, fine: bool) {
        let (wl, lv, z0, z1) = (f.wl, self.m.l, a as f64 * FL, b as f64 * FL);
        let fine = fine && lv == 0;
        for (k0, k1, tall, u0, u1) in f.runs() {
            if lv == 2 { self.face(wl, or(tall, "TallF", "BayF"), u0, u1, -0.30, z0, z1) }
            else { for k in k0..k1 {
                let (s0, s1) = f.gap(k);
                self.glass(wl, "Glass", s0 - 0.05, s1 + 0.05, GU, z0, z1);
                for (i, [p, q]) in panes(s0, s1).into_iter().enumerate() {
                    if i > 0 { self.slab(wl, "Pier", p - 2.0 * MU, p, GU, 0.04, z0, z1, 0.0, "e") }
                    self.close(|g| for u in [p, q - 0.07] { g.face(wl, "Bronze", u, u + 0.07, GU + 0.06, z0, z1) });
                }
                if arched {
                    let (c, r) = ((s0 + s1) / 2.0, (s1 - s0) / 2.0 - 0.05);
                    let rise = (r * 0.8).min(1.35);
                    let p = parc(c, r, z1 - 0.42 - rise, rise, self.m.pick(or(self.lite, 3, 4), 2, 2));
                    self.panel(wl, "Trim", &p, s0, s1, z1 - 0.30, -0.02, -0.02 - GU, false, None);
                }
            } }
            for q in a..=b {
                let (z, inner) = (q as f64 * FL, q > a && q < b);
                let below = lv == 0 && z < or(self.lite, 15.0, 30.0); // (seen from below? higher up nobody can tell)
                let under = or(below, "u", "");
                if q < b { self.close(|g| g.face(wl, "Bronze", u0, u1, GU + 0.06, z + SILL + 1.2, z + SILL + 1.28)) }
                if tall && inner { if lv < 2 { self.slab(wl, or(fine, "Panel", "PanelM"), u0, u1, GU, -0.24, z - 0.36, z + 0.62, 0.0, under) } continue }
                let (lo, hi) = (or(q > a, z - HEAD, z), or(q < b, z + SILL, z));
                self.face(wl, or(lv == 2 && inner, "BandF", "Reveal"), u0, u1, BW, lo, hi);
                if q < b && lv < 2 { self.slab(wl, "Trim", u0, u1, GU, 0.0, hi, hi + 0.11, 0.03, under) }
                if q > a && lv == 0 && (below || !self.lite) { self.m.quad("Reveal", wl.p(u0, GU, lo), wl.p(u1, GU, lo), wl.p(u1, BW, lo), wl.p(u0, BW, lo)) }
                if inner && lv < 2 { self.face(wl, or(fine, "Panel", "PanelM"), u0, u1, BW + 0.015, z - 0.30, z + SILL - 0.12) }
                if inner && fine { for k in k0..k1 { self.lancets(f, k, z) } }
            }
        }
    }
    /// Small lancets in the band under the windows of bay k.
    fn lancets(&mut self, f: &Front, k: usize, z: f64) {
        let (s0, s1) = f.gap(k);
        for [a, e] in panes(s0, s1) {
            let m = rnd((e - a) / 0.56).max(1);
            let v = (e - a) / m as f64;
            for i in 0..m { self.flat(f.wl, "Carve", &lancet(a + v * (i as f64 + 0.5), v * 0.30, z - 0.23, z + SILL - 0.19), BW + 0.03) }
        }
    }
    /// The crown of a front: floors a to b under one row of pointed arches, dark metal between the floors.
    fn arcade(&mut self, f: &Front, a: i32, b: i32) {
        let (wl, lv) = (f.wl, self.m.l);
        let (u0, u1, z0, z1) = (f.slim[2] - 0.1, f.g.len() - f.slim[2] + 0.1, a as f64 * FL, b as f64 * FL);
        if lv == 2 { self.face(wl, "CrownF", u0, u1, -0.30, z0, z1) }
        else { for q in a + 1..b { let z = q as f64 * FL; self.face(wl, "Spandrel", u0, u1, GU + 0.10, z - 0.30, z + 0.62) } }
        self.slab(wl, "Trim", u0, u1, GU, 0.02, z0, z0 + 0.62, 0.08, "");
        for k in 0..f.n() { let (s0, s1) = f.gap(k); self.arch(wl, s0, s1, z0, z1, 0.98 * self.k, 1.25, "Trim", -0.02, z0 > 30.0 && !wl.front()) }
    }
    /// One opening of a crown or a base: lights with traceried heads under a pointed arch. `cap`: the stone over its point.
    #[allow(clippy::too_many_arguments)]
    fn arch(&mut self, wl: Wall, s0: f64, s1: f64, z0: f64, z1: f64, cap: f64, steep: f64, m: &'static str, w: f64, high: bool) {
        let (c, r) = ((s0 + s1) / 2.0, (s1 - s0) / 2.0 + or(self.m.l == 2, 0.12, -0.05));
        let rise = (r * steep).min((z1 - z0 - cap) * 0.6).min(3.4);
        let sp = z1 - cap - rise;
        let few = self.lite || high || !wl.front();
        let p = parc(c, r, sp, rise, self.m.pick(or(few, 4, 5), 2, 1));
        self.panel(wl, m, &p, s0, s1, z1, w, w - GU, false, None);
        if self.m.l == 2 { return }
        self.glass(wl, "Glass", s0 - 0.1, s1 + 0.1, GU, z0, z1);
        let n = lights(s1 - s0);
        let b = 2.0 * r / n as f64;
        let low = sp - z0 < 2.0;
        for q in 1..n {
            let u = c - r + b * q as f64;
            let top = or(low, sp + rise * (1.0 - ((u - c).abs() / r).powi(2)), sp);
            self.slab(wl, m, u - 0.13, u + 0.13, GU, w - 0.10, z0, top, 0.0, "e");
        }
        // (the heads in one average colour from further off, and high up on a very big building)
        if !self.m.near() || self.huge() && z0 > 45.0 { if !low { self.flat_back(wl, "TraceM", &p, GU + 0.14) } return }
        let up = z0 > 15.0; // (nobody sees the inner sides up there)
        self.rib(wl, m, &p, -0.17, w, w + 0.11, false, or(up, 0, 1));
        if low { return }
        for q in 0..n { self.rib(wl, m, &parc(c - r + b * (q as f64 + 0.5), b / 2.0, sp - 0.1, (b * 0.62).min(rise * 0.6), or(few, 2, 3)), 0.13, GU, w - 0.12, false, or(few || up, 1, 2)) }
        if n > 1 { self.rib(wl, m, &ring(c, sp + rise * 0.60, r * 0.25, or(few, 6, 8), 0.0, -1.0), 0.12, GU, w - 0.12, true, 1) }
    }

    // ------------------------------------------------------------------ piers and mouldings
    /// A pier from the pavement (or from the arch of a wide shop) to the cornice. `door`: its foot is in the great portal.
    fn pier(&mut self, t: &Tier, f: &Front, i: usize, shop: bool, door: bool) {
        let (p, big, lv) = (f.wl.p(f.g.u[i], 0.0, 0.0), f.g.big[i], self.m.l);
        let (h, po) = (f.hw(i), or(big, PB, PO));
        let fr = Frame { x: p[0], y: p[1], a: f.wl.d, b: f.wl.o };
        let s = |e: f64| flat_s(h + e * 0.09, po + e * 0.15, big, lv);
        let mut z0 = t.f0 as f64 * FL - 0.02;
        if t.f0 == 0 {
            z0 = self.zb - 0.1;
            if shop {
                let c = |k: f64, o: f64| flat_s(h * k, o, big, lv);
                if lv == 0 { self.run(fr, &c(0.6, 0.14), &c(0.85, 0.36), A1 - 1.0, A1 - 0.62, &["Trim"]); self.run(fr, &c(0.85, 0.36), &s(1.0), A1 - 0.62, A1 - 0.36, &["Trim"]) }
                self.run(fr, &s(1.0), &s(1.0), A1 - or(lv == 0, 0.36, 0.8), z0, &["Base"]);
            } else if !door {
                if lv == 0 { self.run(fr, &s(1.6), &s(1.6), 0.0, 0.95, &["Base"]); self.run(fr, &s(1.6), &s(1.0), 0.95, 1.25, &["Base"]) }
                self.run(fr, &s(1.0), &s(1.0), or(lv == 0, 1.25, 0.0), z0, &["Base"]);
                if big && lv == 0 { self.blind(f.wl, f.g.u[i], po + 0.16, 1.7, A1 - 0.7, h * 0.36) }
            }
            if self.gr == 3 && lv < 2 && f.wl.front() { self.back(f.wl, "Base", f.g.u[i] - h, f.g.u[i] + h, -0.83, 0.0, A1 - 0.3) } // its side that faces the walk
        }
        let l = s(0.0);
        let mut mt = vec!["Pier"; l.len() - 1];
        if lv < 2 { mt[0] = "Reveal"; mt[l.len() - 2] = "Reveal" }
        self.run(fr, &l, &l, z0, t.f1 as f64 * FL - 0.04, &mt);
    }
    /// The corner pier at the end of a front, round to the next one.
    fn corner(&mut self, t: &Tier, f: &Front) {
        let (p, lv, h) = (f.wl.p(f.g.len(), 0.0, 0.0), self.m.l, f.slim[2]);
        let fr = Frame { x: p[0], y: p[1], a: f.wl.d, b: f.wl.o };
        // (the next front's bays may be narrower or wider than this one's)
        let on = t.front(next(f.s));
        let s = |e: f64| {
            let (mut l, o) = (corn_s(h + e * 0.06, PB + e * 0.15, lv), on.slim[2] + e * 0.06);
            let n = l.len();
            (l[n - 1][1], l[n - 2][1]) = (-o, -o);
            l
        };
        let mut z0 = t.f0 as f64 * FL - 0.02;
        if t.f0 == 0 {
            z0 = self.zb - 0.1;
            self.run(fr, &s(1.0), &s(1.0), or(lv == 0, 1.25, 0.0), z0, &["Base"]);
            if lv == 0 {
                self.run(fr, &s(1.6), &s(1.6), 0.0, 0.95, &["Base"]);
                self.run(fr, &s(1.6), &s(1.0), 0.95, 1.25, &["Base"]);
                for (wl, u) in [(f.wl, f.g.len() - h * 0.42), (on.wl, h * 0.42)] {
                    self.blind(wl, u, PB + 0.16, 1.7, A1 - 0.7, h * 0.28);
                    if self.bf > 2 { self.blind(wl, u, PB + 0.16, A1 + 0.6, self.zb - 0.9, h * 0.28) }
                }
            }
            // its sides that face the walk
            if self.gr == 3 && lv < 2 && f.s != 'N' {
                let q = [[-0.83, -h], [-0.83, -0.83], [-h, -0.83]].map(|q| fr.at(q));
                for k in q.windows(2) { self.m.quad("Base", at(k[0], 0.0), at(k[1], 0.0), at(k[1], A1 - 0.3), at(k[0], A1 - 0.3)) }
            }
        }
        let mt: &[&'static str] = or(lv == 2, &["Pier"], &["Reveal", "Pier", "Pier", "Pier", "Pier", "Reveal"]);
        self.run(fr, &s(0.0), &s(0.0), z0, t.f1 as f64 * FL - 0.04, mt);
    }
    /// A moulding all the way round a block, from below: how far out of the wall, how high.
    fn mould(&mut self, t: &Tier, m: &str, l: &[V2]) {
        for k in l.windows(2) { self.m.loft(m, &t.rect(k[0][0]), &t.rect(k[1][0]), k[0][1], k[1][1]) }
    }
    /// The same but for the middle of the south front, `g` to either side, where the gabled bays go on up.
    fn mould_but(&mut self, t: &Tier, m: &str, l: &[V2], g: f64) {
        let path = |e: f64| { let r = t.rect(e); [[g, r[0][1]], r[1], r[2], r[3], r[0], [-g, r[0][1]]] };
        for k in l.windows(2) {
            let (a, b) = (path(k[0][0]), path(k[1][0]));
            for i in 0..5 { self.m.quad(m, at(a[i], k[0][1]), at(a[i + 1], k[0][1]), at(b[i + 1], k[1][1]), at(b[i], k[1][1])) }
        }
    }
    /// A string course round piers and all, h high.
    fn belt(&mut self, t: &Tier, z: f64, h: f64) {
        let o = or(h > 0.4, PB + 0.27, PB + 0.09);
        let l = self.m.pick(vec![[BW, -0.75], [o - 0.12, -0.5], [o, -0.3], [o, 0.25], [BW, 1.0]], vec![[BW, -0.6], [o, -0.3], [o, 0.25], [BW, 1.0]], vec![[o, -0.6], [o, 0.4], [BW, 1.0]]);
        let l: Vec<V2> = l.iter().map(|q| [q[0], z + q[1] * h]).collect();
        self.mould(t, or(h > 0.4, "Base", "Trim"), &l);
    }

    // ------------------------------------------------------------------ the crown of a block
    /// The cornice over a block, on small corbels, and what stands on it: a carved parapet round a flat roof, or a steep roof.
    fn crest(&mut self, t: &Tier, flat: bool) {
        let (z, k) = (t.f1 as f64 * FL, self.k * or(t.f0 > 0, 0.8, 1.0));
        let l = self.m.pick(&[[BW, -0.88], [0.10, -0.80], [0.10, -0.12], [0.60, -0.12], [0.60, 0.08], [0.84, 0.16], [0.84, 0.38], [0.24, 0.58]][..],
            &[[BW, -0.80], [0.60, -0.10], [0.84, 0.16], [0.84, 0.38], [0.24, 0.58]], &[[BW, -0.45], [0.84, 0.12], [0.84, 0.38], [0.24, 0.58]]);
        let l: Vec<V2> = l.iter().map(|q| [q[0] * or(q[0] > 0.0, k, 1.0), z + q[1] * k]).collect();
        self.mould(t, "Trim", &l);
        if self.m.near() { for s in SIDES { self.corbels(&t.front(s), z, k) } }
        if flat { self.parapet(t, z, k) } else { self.mould(t, "Trim", &[[0.24 * k, z + 0.58 * k], [-0.1, z + 0.58 * k]]) }
    }
    fn corbels(&mut self, f: &Front, z: f64, k: f64) {
        let p = |u: f64, w: f64, z: f64| f.wl.p(u, w, z);
        let (z0, z1, zi, o, i) = (z - 0.58 * k, z - 0.12 * k, z - 0.78 * k, 0.52 * k, 0.05);
        for q in 0..f.n() {
            let (s0, s1) = f.gap(q);
            let m = rnd((s1 - s0) / or(self.huge(), 1.6, or(self.lite || !f.wl.front(), 1.1, 0.8))).max(1);
            for q in 0..m {
                let u = s0 + (s1 - s0) * (q as f64 + 0.5) / m as f64;
                let (a, b) = (u - 0.14, u + 0.14);
                self.m.quad("Trim", p(a, o, z0), p(b, o, z0), p(b, o, z1), p(a, o, z1));
                self.m.quad("Trim", p(a, i, zi), p(b, i, zi), p(b, o, z0), p(a, o, z0));
                self.m.quad("Trim", p(b, o, z0), p(b, i, zi), p(b, i, z1), p(b, o, z1));
                self.m.quad("Trim", p(a, i, zi), p(a, o, z0), p(a, o, z1), p(a, i, z1));
            }
        }
    }
    /// The parapet round a flat roof, one line all the way round: carved over the plain bays, a low gable over the stronger
    /// ones, a low block over every pier, a small finial on each corner.
    fn parapet(&mut self, t: &Tier, z: f64, k: f64) {
        let (a, b, z0, hh, lv) = (0.24 * k, -0.18, z + 0.58 * k, z + 1.62 * k, self.m.l);
        // outer face, coping, inner face down to the roof
        let l = self.m.pick(vec![[a, z0], [a, hh - 0.26], [a + 0.10, hh - 0.18], [a + 0.10, hh], [b - 0.06, hh], [b - 0.06, hh - 0.14], [b, hh - 0.14], [b, z]],
            vec![[a, z0], [a + 0.05, hh], [b, hh], [b, z]], vec![[a, z0], [a, hh], [b, hh], [b, z]]);
        // (the gabled middle of shape 3 goes on up through it)
        let mid = or(self.sh == 3, self.tiers[self.tiers.len() - 1].half()[0] - 0.3, 0.0);
        if mid > 0.0 { self.mould_but(t, "Trim", &l, mid) } else { self.mould(t, "Trim", &l) }
        self.m.poly("Roof", &t.rect(b).iter().map(|q| at(*q, z)).collect::<Vec<_>>());
        for f in SIDES.map(|s| t.front(s)) {
            for q in 0..f.n() {
                let ((s0, s1), mark) = (f.gap(q), f.g.mark[q]);
                let under = self.sh == 1 && (f.s == 'S' && q + 1 == f.n() || f.s == 'E' && q == 0); // (the cupola stands there)
                if mark == 1 && self.sh != 2 && !under { self.gablet(f.wl, s0, s1, z + 0.5 * k, hh, k, q == f.n() / 2) }
                else if self.m.near() && !(mark == 2 && f.s == 'S') {
                    let plain = self.lite || !f.wl.front();
                    let m = rnd((s1 - s0) / or(plain, 0.8, 0.92)).max(1);
                    let (v, zc) = ((s1 - s0) / m as f64, (z0 + hh - 0.24) / 2.0);
                    for i in 0..m {
                        let u = s0 + v * (i as f64 + 0.5);
                        let p = or(plain, lancet(u, 0.2, zc - 0.36 * k, zc + 0.36 * k).to_vec(), foil(u, zc, (0.38 * k).min(v * 0.45)));
                        self.flat(f.wl, "Sunk", &p, a + 0.015);
                    }
                }
            }
            for q in 1..f.n() {
                let (u, big) = (f.g.u[q], f.g.big[q]);
                if lv == 2 && (!big || self.sh == 2) || f.s == 'S' && (u - f.g.len() / 2.0).abs() < mid + 0.8 { continue }
                let (r, up) = (f.hw(q) * 0.8, or(big, 0.75, 0.24) * k);
                self.slab(f.wl, "Trim", u - r, u + r, b - 0.08, a + 0.18, z + 0.3 * k, hh + up, 0.0, or(lv == 2, "e", "eb"));
                if lv == 0 { let p = f.wl.p(u, (a + b + 0.10) / 2.0, 0.0); self.cap(p[0], p[1], hh + up, 2.0 * r, a - b + 0.26, f.wl.d, 0.34 * k) }
            }
            if self.sh == 1 && f.s == 'S' { continue } // (the cupola stands on that corner)
            let p = f.wl.p(f.g.len() - 0.06, 0.06, 0.0);
            self.stack("Trim", p[0], p[1], 0.0, &[[0.98 * k, z + 0.3 * k], [0.98 * k, hh + 0.45 * k]], f.wl.d);
            self.lid("Trim", p[0], p[1], hh + 0.45 * k, 0.98 * k, f.wl.d, true);
            self.pinnacle(p[0], p[1], hh + 0.45 * k, 1.9 * k, 0.66 * k, f.wl.d);
        }
    }
    /// A hipped stone cap w by d, up high.
    fn cap(&mut self, x: f64, y: f64, z: f64, w: f64, d: f64, t: V2, up: f64) {
        let o = [t[1], -t[0]];
        let q = [[-w, -d], [w, -d], [w, d], [-w, d]].map(|[a, b]| [x + (t[0] * a - o[0] * b) / 2.0, y + (t[1] * a - o[1] * b) / 2.0]);
        for i in 0..4 { self.m.poly("Trim", &[at(q[i], z), at(q[(i + 1) % 4], z), [x, y, z + up]]) }
    }
    /// A small steep gable in the parapet over a stronger bay, with a quatrefoil in it.
    #[allow(clippy::too_many_arguments)]
    fn gablet(&mut self, wl: Wall, s0: f64, s1: f64, z: f64, hh: f64, k: f64, top: bool) {
        let (c, r) = ((s0 + s1) / 2.0, (s1 - s0) / 2.0 + 0.2);
        let (w1, w0, up) = (0.24 * k + 0.07, -0.26, r * 0.95);
        let p = [[c - r, z], [c + r, z], [c + r, hh], [c, hh + up], [c - r, hh]];
        self.flat(wl, "Trim", &p, w1);
        self.flat_back(wl, "Trim", &p, w0);
        for (a, b) in [(p[4], p[3]), (p[3], p[2])] { self.bar(wl, "Trim", a, b, w0 - 0.08, w1 + 0.12, self.m.pick(0.2, 0.2, 0.05)) }
        if self.m.l == 2 { return }
        self.flat(wl, "Sunk", &or(self.m.near(), foil(c, hh + up * 0.32, r * 0.32), ring(c, hh + up * 0.32, r * 0.27, 6, 0.0, 1.0)), w1 + 0.02);
        if top { let q = wl.p(c, (w0 + w1) / 2.0, 0.0); self.finial("Trim", q[0], q[1], hh + up + 0.15, 0.7 * k) }
    }
    /// An eight-sided shaft of (radius, height) steps.
    fn drum(&mut self, m: &str, x: f64, y: f64, z: f64, l: &[V2]) {
        for k in l.windows(2) { self.m.loft(m, &ngon(x, y, k[0][0], 8, 0.5), &ngon(x, y, k[1][0], 8, 0.5), z + k[0][1], z + k[1][1]) }
    }
    /// Where the cupola stands: its middle and the side of its square stage, over the end bays at the corner of the two streets.
    fn stage(&self) -> (f64, f64, f64) {
        let t = &self.tiers[0];
        let ([x, y], e) = (t.half(), 0.24 * self.k + 0.12);
        let s = t.x.u[1].min(t.y.u[1]) + e;
        (x + e - s / 2.0, -y - e + s / 2.0, s)
    }
    /// The corner cupola: a square stage with a gable on each side, an eight-sided lantern and a steep copper spire.
    fn cupola(&mut self) {
        let ((x, y, s), d, lv) = (self.stage(), [1.0, 0.0], self.m.l);
        let k = cl(0.35 + self.h / 110.0, 0.66, 1.6) * (s / 4.9).min(1.0);
        let (z, h1, h2, r) = (self.h + 0.3 * self.k, 1.4 * self.k + 2.4 * k, 3.3 * k, s * 0.335);
        let (zd, zr) = (h1 + 1.1 * k, z + h1 + 1.1 * k + h2);
        if lv == 2 {
            self.stack("Trim", x, y, z, &[[s, 0.0], [s, h1 + 0.4 * k]], d);
            self.stack("Copper", x, y, z, &[[s, h1 + 0.4 * k], [r * 1.9, h1 + 1.2 * k]], d);
            self.drum("Trim", x, y, z, &[[r, h1 + 0.8 * k], [r, zd + h2]]);
            self.drum("Copper", x, y, zr, &[[r + 0.2 * k, 0.0], [r * 0.50, 2.6 * k], [0.05, 6.4 * k]]);
        } else {
            self.stack("Trim", x, y, z, &[[s, 0.0], [s, h1], [s + 0.30 * k, h1 + 0.18 * k], [s + 0.30 * k, h1 + 0.40 * k], [s - 0.1 * k, h1 + 0.46 * k]], d);
            self.stack("Copper", x, y, z, &[[s - 0.1 * k, h1 + 0.46 * k], [r * 1.9, h1 + 1.3 * k]], d);
            self.drum("Trim", x, y, z, &[[r + 0.14 * k, h1 + 0.8 * k], [r + 0.14 * k, zd + 0.3 * k], [r, zd + 0.42 * k], [r, zd + h2 - 0.42 * k],
                [r + 0.2 * k, zd + h2 - 0.2 * k], [r + 0.2 * k, zd + h2]]);
            self.drum("Copper", x, y, zr, &[[r + 0.2 * k, 0.0], [r * 0.86, 0.5 * k], [r * 0.62, 1.7 * k], [r * 0.40, 3.2 * k], [r * 0.19, 4.9 * k], [0.06, 6.4 * k]]);
            self.stack("Brass", x, y, zr, &[[0.10 * k, 6.0 * k], [0.36 * k, 6.4 * k], [0.10 * k, 6.8 * k], [0.03, 7.7 * k]], d);
        }
        for c in SIDES {
            let (d, o) = side(c);
            let wl = Wall { a: [x + o[0] * s / 2.0, y + o[1] * s / 2.0], d, o };
            let (g, zg) = (s * 0.30, z + h1 + 0.40 * k);
            let gable = [[-g, zg], [g, zg], [0.0, zg + g * 1.25]];
            self.flat(wl, "Trim", &gable, 0.02);
            if lv == 2 { continue }
            self.flat_back(wl, "Trim", &gable, -0.28);
            for (a, b) in [(gable[0], gable[2]), (gable[2], gable[1])] { self.bar(wl, "Trim", a, b, -0.34, 0.12, 0.14 * k) }
            for t in [-1.0, 1.0] { self.louvre(wl, t * s * 0.17, s * 0.115, z + 1.45 * self.k, z + h1 - 0.25 * k) }
            let p = wl.p(s / 2.0 - 0.10 * k, -0.10 * k, 0.0);
            self.pinnacle(p[0], p[1], z + h1 + 0.40 * k, 1.9 * k, 0.52 * k, d);
        }
        if lv == 2 { return }
        let ap = r * (PI / 8.0).cos();
        for i in 0..8 {
            let t = PI / 4.0 * i as f64;
            let o = [t.cos(), t.sin()];
            self.louvre(Wall { a: [x + o[0] * ap, y + o[1] * ap], d: [-o[1], o[0]], o }, 0.0, r * 0.23, z + zd + 0.6 * k, z + zd + h2 - 0.55 * k);
        }
    }
    /// A tall dark pointed opening in a stone frame.
    fn louvre(&mut self, wl: Wall, u: f64, r: f64, z0: f64, z1: f64) {
        let mut p = vec![[u - r, z0]];
        p.extend(parc(u, r, z1 - r * 1.7, r * 1.7, self.m.pick(2, 1, 1)));
        p.push([u + r, z0]);
        self.flat_back(wl, "Louvre", &p, 0.02);
        self.rib(wl, "Trim", &p, -r * 0.24, 0.0, 0.10, false, 1);
    }
    /// The copper roof over a set-back top: steep slopes that hold the last floors, stone dormers in them, a flat deck within a low rail.
    fn copper(&mut self) {
        let t = self.tiers[self.tiers.len() - 1].clone();
        let (z0, z1) = (t.f1 as f64 * FL + 0.3, self.h);
        let run = roof_run(&t, (self.n - t.f1) as f64);
        // how far out the slope lies at height z
        let out = |z: f64| 0.12 - (run + 0.12) * (z - z0) / (z1 - z0);
        self.mould(&t, "Copper", &[[0.12, z0], [-run, z1]]);
        let (a, b) = (-run + 0.08, -run - 0.14);
        let far = vec![[a - 0.08, 0.0], [a - 0.08, 0.72], [b, 0.72], [b, 0.0]];
        let curb = self.m.pick(vec![[a - 0.08, -0.12], [a, -0.06], [a, 0.14], [a - 0.09, 0.2], [a - 0.09, 0.72], [b, 0.72], [b, 0.0]], far.clone(), far);
        self.mould(&t, "Seam", &curb.iter().map(|q| [q[0], z1 + q[1]]).collect::<Vec<_>>());
        let deck: Vec<V3> = t.rect(b).iter().map(|q| at(*q, z1)).collect();
        self.m.poly("Roof", &deck);
        for f in SIDES.map(|s| t.front(s)) {
            let (wl, len) = (f.wl, f.g.len());
            for j in 0..self.n - t.f1 {
                let (zb, r) = (z0 + 0.12 + j as f64 * FL, 0.92 - 0.14 * j as f64);
                // one over every bay; in the next row one between every two
                for q in 0..f.n() - (j % 2) as usize {
                    let c = or(j % 2 == 0, (f.g.u[q] + f.g.u[q + 1]) / 2.0, f.g.u[q + 1]);
                    let zt = zb + 1.75 + r * 1.2;
                    // clear of the hips, eaves and ridge
                    let (e, g) = (c.min(len - c), 0.2 - out(zt.min(z1)));
                    if zt < z1 + 0.5 && e > g && e - r > 0.2 - out(zb + 1.75) { self.dormer(wl, c, r, zb, 1.75, zt, &out) }
                }
            }
            // standing seams, cut off by the hips
            if self.m.near() { let m = rnd(len / 1.1).max(2); for q in 1..m {
                let u = len * q as f64 / m as f64;
                let e = u.min(len - u);
                let zt = if e >= run { z1 - 0.1 } else { z0 + (z1 - z0) * (e + 0.12) / (run + 0.12) - 0.05 };
                self.m.quad("Seam", wl.p(u - 0.04, out(z0) + 0.03, z0), wl.p(u + 0.04, out(z0) + 0.03, z0), wl.p(u + 0.04, out(zt) + 0.03, zt), wl.p(u - 0.04, out(zt) + 0.03, zt));
            } }
        }
    }
    /// A stone dormer with a pointed window and a copper gable, in a slope that lies `out` of the wall at each height.
    #[allow(clippy::too_many_arguments)]
    fn dormer(&mut self, wl: Wall, c: f64, r: f64, z0: f64, h: f64, zt: f64, out: &dyn Fn(f64) -> f64) {
        let (w, z1) = (out(z0) + 0.02, z0 + h);
        let (w1, wt) = (out(z1), out(zt));
        self.flat(wl, "Trim", &[[c - r, z0], [c + r, z0], [c + r, z1], [c, zt], [c - r, z1]], w);
        self.m.poly("Trim", &[wl.p(c + r, w, z0), wl.p(c + r, w1, z1), wl.p(c + r, w, z1)]);
        self.m.poly("Trim", &[wl.p(c - r, w, z0), wl.p(c - r, w, z1), wl.p(c - r, w1, z1)]);
        let (e, o) = (self.m.pick(0.12, 0.12, 0.0), self.m.pick(0.14, 0.14, 0.0));
        let ze = z1 - e * 1.1;
        self.m.quad("Copper", wl.p(c + r + e, w + o, ze), wl.p(c + r + e, w1, ze), wl.p(c, wt, zt + 0.05), wl.p(c, w + o, zt + 0.05));
        self.m.quad("Copper", wl.p(c - r - e, w1, ze), wl.p(c - r - e, w + o, ze), wl.p(c, w + o, zt + 0.05), wl.p(c, wt, zt + 0.05));
        let v = r * 0.56;
        let mut p = vec![[c - v, z0 + 0.35]];
        p.extend(parc(c, v, z1 - 0.35, v * 1.2, self.m.pick(2, 1, 1)));
        p.push([c + v, z0 + 0.35]);
        self.pane(wl, &p, w + 0.02, c - v);
        if !self.m.near() { return }
        self.rib(wl, "Trim", &p, -0.12, w, w + 0.12, false, 1);
        self.slab(wl, "Trim", c - v - 0.16, c + v + 0.16, w, w + 0.16, z0 + 0.21, z0 + 0.35, 0.0, "eu");
        self.close(|g| g.slab(wl, "Bronze", c - 0.05, c + 0.05, w, w + 0.07, z0 + 0.35, z1 - 0.38 + v * 1.2, 0.0, "e"));
    }
    /// Glass of any outline, left foot over the top to the right foot.
    fn pane(&mut self, wl: Wall, p: &[V2], w: f64, u0: f64) {
        if self.m.l == 2 { self.flat_back(wl, "CrownF", p, w); return }
        let g: Vec<V3> = p.iter().rev().map(|k| wl.p(k[0], w, k[1])).collect();
        let uv: Vec<V2> = p.iter().rev().map(|k| [k[0] - u0, k[1]]).collect();
        self.m.poly_uv("Glass", &g, &uv, [p[p.len() - 1][0] - p[0][0], self.h * 1.03]);
    }
    /// The gable over the middle bays that go on up, three small windows in it, and the steep copper roof behind.
    fn great(&mut self) {
        let t = self.tiers[1].clone();
        let ([c, deep], k, wl) = (t.half(), self.k * 0.8, t.front('S').wl);
        let (wide, deep, z) = (2.0 * c, 2.0 * deep, t.f1 as f64 * FL + 0.5 * k);
        let rise = wide * or(t.x.n() > 1, 0.70, 0.88);
        let (w1, w0, zs) = (0.24 * k + 0.06, -0.34, z + 0.6);
        let (zt, v) = (zs + rise, wide / 11.6);
        let p = [[0.1, z - 0.1], [wide - 0.1, z - 0.1], [wide - 0.1, zs], [c, zt], [0.1, zs]];
        self.flat(wl, "Trim", &p, w1);
        self.flat_back(wl, "Trim", &p, w0);
        for (a, b) in [(p[4], p[3]), (p[3], p[2])] { self.bar(wl, "Trim", a, b, w0 - 0.10, w1 + 0.18, self.m.pick(0.28, 0.28, 0.06)) }
        let q = wl.p(c, (w0 + w1) / 2.0, 0.0);
        self.finial("Copper", q[0], q[1], zt + 0.25, 1.1 * k);
        for i in -1..=1 {
            let (u, r, top) = (c + 2.3 * v * i as f64, 0.76 * v, zs + or(i == 0, 4.8, 3.5) * v);
            let mut p = vec![[u - r, zs + 0.5 * v]];
            p.extend(parc(u, r, top - 1.5 * r, 1.5 * r, self.m.pick(4, 2, 1)));
            p.push([u + r, zs + 0.5 * v]);
            self.pane(wl, &p, w1 + 0.02, u - r);
            self.ribbon(wl, "Trim", &p, -0.16, w1, w1 + 0.16, false);
        }
        if self.m.mid() {
            self.slab(wl, "Trim", c - 3.4 * v, c + 3.4 * v, w1, w1 + 0.2, zs + 0.5 * v - 0.16, zs + 0.5 * v, 0.0, "eu");
            self.flat(wl, "Sunk", &foil(c, zs + rise * 0.70, 0.75 * v), w1 + 0.02);
        }
        for u in [0.12, wide - 0.12] {
            let q = wl.p(u, 0.12, 0.0);
            self.stack("Trim", q[0], q[1], 0.0, &[[1.05 * k, z - 0.2], [1.05 * k, zs + 0.5 * k]], wl.d);
            self.lid("Trim", q[0], q[1], zs + 0.5 * k, 1.05 * k, wl.d, true);
            self.pinnacle(q[0], q[1], zs + 0.5 * k, 2.3 * k, 0.7 * k, wl.d);
        }
        // the roof: from the cornice up to a ridge, hipped at its far end
        let (u0, u1, zr, w, e) = (-0.08, wide + 0.08, zt - 0.42, w0 + 0.05, -deep - 0.08);
        let hip = (wide * 0.45).min(deep * 0.7);
        self.m.quad("Copper", wl.p(u1, w, z), wl.p(u1, e, z), wl.p(c, e + hip, zr), wl.p(c, w, zr));
        self.m.quad("Copper", wl.p(u0, e, z), wl.p(u0, w, z), wl.p(c, w, zr), wl.p(c, e + hip, zr));
        self.m.poly("Copper", &[wl.p(u1, e, z), wl.p(u0, e, z), wl.p(c, e + hip, zr)]);
        if !self.m.near() { return }
        let m = rnd((w - e) / 1.0).max(2);
        for q in 1..m {
            let y = w - (w - e) * q as f64 / m as f64;
            let t = ((y - e) / hip).min(1.0); // how far up the slope the hip lets it run
            for (u, s) in [(u0, -1.0), (u1, 1.0)] {
                let (p, zz, s) = (u + (c - u) * t, z + (zr - z) * t, s * 0.03);
                let q = [wl.p(u + s, y + 0.04, z + 0.03), wl.p(u + s, y - 0.04, z + 0.03), wl.p(p + s, y - 0.04, zz + 0.03), wl.p(p + s, y + 0.04, zz + 0.03)];
                if s > 0.0 { self.m.poly("Seam", &q) } else { self.m.poly("Seam", &[q[1], q[0], q[3], q[2]]) }
            }
        }
        self.slab(wl, "Seam", c - 0.12, c + 0.12, e + hip, w, zr - 0.08, zr + 0.14, 0.0, "e");
    }
    /// What the game asks: floor area, free roofs, how high the paving lies, the doors.
    fn tell(&mut self) {
        for t in self.tiers.iter().filter(|t| t.f1 <= self.n) { self.info.area += t.x.len() * t.y.len() * t.floors() as f64 }
        // the walk is open to the street and two floors high
        if self.gr == 3 { self.info.area -= 2.0 * self.cd * (self.w + self.d - 4.0 * IN - self.cd) }
        let t = self.tiers[or(self.sh == 2, self.tiers.len() - 1, 0)].clone();
        let ([x, y], g) = (t.half(), 0.75);
        let tray = |x0: f64, y0: f64, x1: f64, y1: f64| Tray { x0, y0, x1, y1, z: self.h + 0.02 };
        let big = |a: Tray, b: Tray| or(a.area() > b.area(), a, b);
        let trays = match self.sh {
            1 => { let s = self.stage().2; vec![big(tray(-x + g, -y + g, x - s, y - g), tray(-x + g, -y + s, x - g, y - g))] }
            2 => {
                let up = (self.n - t.f1) as f64;
                let run = roof_run(&t, up);
                self.info.area += (2.0 * x - run) * (2.0 * y - run) * up;
                let e = run + 0.3;
                vec![tray(-x + e, -y + e, x - e, y - e)]
            }
            _ => {
                // to the right and left of the gabled middle, or behind it
                let (q, back) = (self.tiers[1].half(), -y + 2.0 * self.tiers[1].half()[1]);
                self.info.area += 4.0 * q[0] * q[1] * self.tiers[1].floors() as f64;
                let (r, b) = (tray(q[0] + 0.6, -y + g, x - g, y - g), tray(-x + g, back + 0.7, x - g, y - g));
                if b.y1 - b.y0 > 4.0 && b.area() > r.area() { vec![b] } else { vec![r, Tray { x0: -r.x1, x1: -r.x0, ..r }] }
            }
        };
        self.info.trays = trays;
        self.info.pave = or(self.gr == 3, 0.16, 0.05);
        self.info.foot = crate::Foot { floors: self.bf as u32, z: self.zb, each: FL };
        self.ways.sort_by_key(|q| q.0);
        self.info.doors = self.ways.iter().map(|q| q.1).collect();
    }

    // ------------------------------------------------------------------ the street: two floors, and the base above them
    fn street(&mut self, f: &Front) {
        let (wl, n) = (f.wl, f.n());
        for k in 0..n {
            let (s0, s1) = f.gap(k);
            let door = self.gr == 1 && wl.front() && k == n / 2;
            if !door { self.upper(wl, s0, s1) }
            let walk = wl.front() || (f.s == 'N' && k == 0) || (f.s == 'W' && k + 1 == n);
            if self.gr == 3 && walk { self.cloister(wl, s0, s1) } else if self.gr != 2 && !door { self.plainwin(wl, s0, s1) }
        }
        if self.gr != 2 { return }
        for (k, q, e) in f.shops() {
            let (s0, s1, e) = (f.gap(k).0, f.gap(k + q - 1).1, e && wl.front());
            if q == 2 || s1 - s0 > 4.6 { self.wideshop(wl, s0, s1, e) } else if e { self.entry(wl, s0, s1) } else { self.shop(wl, s0, s1, 2 * k >= n) }
        }
    }
    /// The base over the street: a row of small pointed windows in each bay, or one tall arch where it is two floors high.
    fn upper(&mut self, wl: Wall, s0: f64, s1: f64) {
        let (z0, zb, lv) = (A1 + 0.1, self.zb, self.m.l);
        if self.bf > 2 && lv == 2 { self.face(wl, "BayF", s0 - 0.1, s1 + 0.1, -0.30, A1, zb) }
        if self.bf > 3 {
            for q in 3..self.bf { let z = q as f64 * FL; self.face(wl, "Spandrel", s0, s1, GU + 0.10, z - 0.3, z + 0.62) }
            self.slab(wl, "Base", s0, s1, GU, 0.12, z0, z0 + 0.62, 0.1, "");
            self.arch(wl, s0, s1, z0, zb, 0.62, 1.2, "Base", 0.10, false);
        } else if self.bf > 2 {
            self.slab(wl, "Base", s0, s1, GU, 0.14, z0, z0 + 0.72, 0.06, "");
            let n = rnd((s1 - s0) / 1.15).max(1);
            let b = (s1 - s0) / n as f64;
            if lv == 2 { self.face(wl, "Base", s0 - 0.1, s1 + 0.1, 0.10, zb - 1.1, zb) } else { self.glass(wl, "Glass", s0 - 0.1, s1 + 0.1, GU, z0, zb) }
            if lv < 2 { for q in 0..n {
                let (a, r) = (s0 + b * q as f64, b * 0.34);
                let p = parc(a + b / 2.0, r, zb - 0.72 - r * 1.35, r * 1.35, self.m.pick(or(self.lite || !wl.front(), 2, 3), 1, 1));
                self.panel(wl, "Base", &p, a, a + b, zb, 0.10, 0.10 - GU, false, Some(z0 + 0.7));
            } }
        }
        // the course over the arches of the street runs into the piers at either end
        if self.m.mid() { self.slab(wl, "Base", s0 - 0.2, s1 + 0.2, GB, 0.36, A1 - 0.35, A1 + 0.12, 0.0, "u") }
    }
    /// The pieces `f` adds are drawn only close up.
    fn close(&mut self, f: impl FnOnce(&mut G)) {
        if self.m.l > 0 { return }
        let was = std::mem::replace(&mut self.m.fine, true);
        f(self);
        self.m.fine = was;
    }

    // ------------------------------------------------------------------ pieces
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
            // (nobody sees the underside of an arch high up, nor from further off that of a small one)
            if back || self.m.l < 2 && zt < 20.0 && (self.m.near() || l[0] - f[0] > 1.5) { self.m.quad(m, wl.p(a[0], w - dep, a[1]), wl.p(b[0], w - dep, b[1]), wl.p(b[0], w, b[1]), wl.p(a[0], w, a[1])) }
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
    fn ribbon(&mut self, wl: Wall, m: &str, p: &[V2], t: f64, w0: f64, w1: f64, closed: bool) { self.rib(wl, m, p, t, w0, w1, closed, 2) }
    /// The same with fewer `sides`: 0 its face alone, 1 on the street fronts the side away from the opening too, 2 both sides.
    #[allow(clippy::too_many_arguments)]
    fn rib(&mut self, wl: Wall, m: &str, p: &[V2], t: f64, w0: f64, w1: f64, closed: bool, sides: u8) {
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
            if sides == 0 || sides == 1 && (self.lite || !wl.front()) { continue }
            if sides == 2 { self.m.quad(m, wl.p(q[i][0], w0, q[i][1]), wl.p(q[j][0], w0, q[j][1]), wl.p(q[j][0], w1, q[j][1]), wl.p(q[i][0], w1, q[i][1])) }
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
    /// A square stone shaft with four little gables and a slim spire.
    fn pinnacle(&mut self, x: f64, y: f64, z: f64, hh: f64, w: f64, d: V2) {
        let a = hh * 0.30;
        if self.m.l == 2 {
            let q = sq(x, y, w * 1.35, d);
            for i in 0..4 { self.m.poly("Trim", &[at(q[i], z), at(q[(i + 1) % 4], z), [x, y, z + hh]]) }
            return;
        }
        if !self.m.near() {
            self.stack("Trim", x, y, z, &[[w * 1.06, 0.0], [w * 1.06, a + 0.14], [w * 0.16, hh * 0.92]], d);
            self.stack("Trim", x, y, z, &[[w * 0.4, hh * 0.89], [0.03, hh * 1.04]], d);
            return;
        }
        self.stack("Trim", x, y, z, &[[w, 0.0], [w, a]], d);
        self.stack("Trim", x, y, z, &[[w * 1.14, a], [w * 1.14, a + 0.14], [w * 0.74, a + 0.26], [w * 0.16, hh * 0.90]], d);
        self.lid("Trim", x, y, z + a, w * 1.14, d, false);
        self.stack("Trim", x, y, z, &[[w * 0.16, hh * 0.88], [w * 0.36, hh * 0.915], [0.03, hh * 1.04]], d);
        if self.lite { return }
        let r = w * 0.5;
        for (e, t) in [(d, [-d[1], d[0]]), ([-d[0], -d[1]], [d[1], -d[0]]), ([-d[1], d[0]], [-d[0], -d[1]]), ([d[1], -d[0]], d)] {
            let g = |u: f64, k: f64, zz: f64| [x + e[0] * k + t[0] * u, y + e[1] * k + t[1] * u, z + zz];
            let (k, lo, hi) = (r * 1.18, a + 0.1, a + 0.1 + w * 0.95);
            self.m.poly("Trim", &[g(-r, k, lo), g(r, k, lo), g(0.0, k, hi)]);
            self.m.poly("Trim", &[g(r, k, lo), g(0.0, r * 0.2, hi), g(0.0, k, hi)]);
            self.m.poly("Trim", &[g(-r, k, lo), g(0.0, k, hi), g(0.0, r * 0.2, hi)]);
            let (v, w) = (w * 0.17, r + 0.02);
            self.m.poly("Spandrel", &[g(-v, w, 0.12), g(v, w, 0.12), g(v, w, a * 0.55), g(0.0, w, a * 0.88), g(-v, w, a * 0.55)]);
        }
    }
    fn finial(&mut self, m: &str, x: f64, y: f64, z: f64, k: f64) {
        let l = [[0.16 * k, -0.2], [0.16 * k, 0.25 * k], [0.44 * k, 0.55 * k], [0.04, 1.5 * k]];
        let l = if self.lite || z > 40.0 { &[[0.22 * k, -0.2], [0.44 * k, 0.55 * k], [0.04, 1.5 * k]][..] } else { &l[..] };
        match self.m.l { 0 => self.stack(m, x, y, z, l, [1.0, 0.0]), 1 => self.stack(m, x, y, z, &[[0.34 * k, -0.2], [0.04, 1.4 * k]], [1.0, 0.0]), _ => {} }
    }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, hh: f64) {
        let j = some(x, y, 1, 0.0, 1.0);
        let p = [(0.7, 0.0), (1.05, 0.42), (0.36, 1.0)].map(|q| (ngon(x, y, r * q.0, 5, j), z + hh * q.1));
        for k in p.windows(2) { self.m.loft("Green", &k[0].0, &k[1].0, k[0].1, k[1].1) }
        self.m.poly("Green", &p[2].0.iter().map(|q| at(*q, z + hh)).collect::<Vec<_>>());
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
            self.bush(x, y, z + hh + 0.05, r * q, tall * q * 1.15);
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
    fn run(&mut self, f: Frame, a: &[V2], b: &[V2], z0: f64, z1: f64, mt: &[&'static str]) {
        for i in 0..a.len() - 1 { self.m.quad(mt[i % mt.len()], at(f.at(a[i]), z0), at(f.at(a[i + 1]), z0), at(f.at(b[i + 1]), z1), at(f.at(b[i]), z1)) }
    }
    /// A slim blind lancet: a dark sunk panel in a raised pale frame.
    fn blind(&mut self, wl: Wall, u: f64, w: f64, z0: f64, z1: f64, r: f64) {
        if self.m.l == 2 { return }
        let mut p = vec![[u - r, z0]];
        p.extend(parc(u, r, z1 - r * 1.9, r * 1.9, self.m.pick(2, 1, 1)));
        p.push([u + r, z0]);
        self.flat_back(wl, "BlindM", &p, w + 0.015);
        self.rib(wl, "Trim", &p, -r * 0.4, w, w + 0.09, false, 1);
        self.slab(wl, "Trim", u - r * 1.45, u + r * 1.45, w, w + 0.12, z0 - 0.14, z0, 0.0, "eu");
    }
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
            if !wl.front() { continue }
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
    /// Tall lobby window: dado, two lancets, bronze transom, planter.
    fn plainwin(&mut self, wl: Wall, s0: f64, s1: f64) {
        let (c, r, w) = ((s0 + s1) / 2.0, (s1 - s0) / 2.0 - 0.16, 0.12);
        let rise = (r * 1.7).min(3.0);
        let sp = A1 - 0.75 - rise;
        if self.m.l == 2 { self.face(wl, "GroundF", s0 - 0.15, s1 + 0.15, 0.0, 0.0, A1 + 0.12); return }
        let few = self.lite || !wl.front();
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
            self.rib(wl, "Base", &parc(u, r / 2.0, sp, rise * 0.52, or(few, 2, 3)), 0.14, -0.6, -0.3, false, 1);
            self.slab(wl, "Bronze", u - 0.05, u + 0.05, -0.6, -0.58, 0.95, sp, 0.0, "e");
        }
        self.rib(wl, "Base", &ring(c, sp + rise * 0.6, r * 0.27, or(few, 6, 8), 0.0, -1.0), 0.11, -0.6, -0.3, true, 1);
        let (a, b) = (wl.p(s0 + 0.12, 0.28, 0.0), wl.p(s1 - 0.12, 0.98, 0.0));
        self.bed(a[0].min(b[0]), a[1].min(b[1]), a[0].max(b[0]), a[1].max(b[1]), 0.05, 0.55, or(few, 1.7, 1.2), 0.75);
    }
    /// Everyday front door: one bay, a pointed arch in two orders, a bronze canopy, a pair of bronze doors.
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
        self.slab(wl, "Bronze", c - r2 - 0.06, c + r2 + 0.06, 1.45, 1.52, 3.2, 3.62, 0.0, "eub");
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
        let p = parc(c, r, 4.3, (r * 1.3).min(2.3), self.m.pick(or(wl.front(), 5, 3), 2, 2));
        self.panel(wl, "Base", &p, s0, s1, A1 - 0.3, w, 0.66, false, Some(0.0));
        self.rib(wl, "Trim", &p, -0.16, w, w + 0.1, false, 1);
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
        let p = parc(c, r, sp, ri, self.m.pick(or(wl.front(), 7, 5), 3, 3));
        self.panel(wl, "Base", &p, s0, s1, A1 - 0.3, w, 0.66, false, Some(0.0));
        self.rib(wl, "Trim", &p, -0.24, w, w + 0.13, false, 1);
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
            self.slab(wl, "Bronze", c - dw - 0.46, c + dw + 0.46, 1.0, 1.07, 3.24, 3.66, 0.0, "eub");
        } else { self.board(wl, c - r * 0.80, c + r * 0.80, g); self.slab(wl, "Bronze", c - r, c + r, g, g + 0.26, 3.12, 3.42, 0.0, "u") }
        for q in 1..6 { let u = c - r + 2.0 * r * q as f64 / 6.0; self.slab(wl, "Bronze", u - 0.05, u + 0.05, g, g + 0.16, or(door, 3.5, 4.25), top(u) + 0.03, 0.0, "e") }
    }
    /// One rib vault over a rectangle: four pointed webs and two diagonal ribs.
    fn vault(&mut self, p: V2, q: V2) {
        let (x0, y0, x1, y1) = (p[0].min(q[0]), p[1].min(q[1]), p[0].max(q[0]), p[1].max(q[1]));
        let (mx, my, hx, hy) = ((x0 + x1) / 2.0, (y0 + y1) / 2.0, (x1 - x0) / 2.0, (y1 - y0) / 2.0);
        if !self.m.near() { return }
        let (z0, n) = (CSP, 3);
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
        self.rib(wl, "Trim", &p, -0.22, 0.12, 0.24, false, 1);
        for (a, b) in [(s0, s0 + j + 0.13), (s1 - j - 0.13, s1)] { self.slab(wl, "Trim", a, b, -0.86, 0.24, CSP - 0.26, CSP, 0.0, "eu") }
    }
    /// The great door: a pointed arch in four stepped orders under a steep gable, bronze doors, lit tracery, lanterns, steps.
    fn portal(&mut self, fr: &Front) {
        let (wl, d) = (fr.wl, fr.wl.d);
        let (k, c) = (fr.n() / 2, fr.g.len() / 2.0);
        // (it hides the feet of the piers on either side)
        let hw = (fr.g.u[k + 1] - fr.g.u[k]) / 2.0 + fr.hw(k + 1) + 0.12;
        let (f, zt, r) = (0.60, self.zb.min(3.0 * FL) - 0.15, hw - 0.72);
        let rise = (r * 1.75).min(zt * 0.42);
        let sp = zt - 1.1 - rise;
        let (st, dp, fl) = (0.32f64.min(r * 0.17), 0.55, 0.36);
        let (lv, np) = (self.m.l, self.m.pick(6, 3, 2));
        let q = (rise * rise + r * r) / (2.0 * r); // the orders share the outer arch's centres
        let order = |e: f64| { let k = q - e; parc(c, r - e, sp, or(rise > r, (k * k - (q - r).powi(2)).max(0.01).sqrt(), rise * (r - e) / r), np) };
        if lv == 2 {
            self.face(wl, "Trim", c - hw, c + hw, f, 0.0, zt);
            let mut p = vec![[c - r, 0.1]];
            p.extend(order(0.0));
            p.push([c + r, 0.1]);
            self.flat_back(wl, "DoorF", &p, f + 0.04);
        } else { self.panel(wl, "Trim", &order(0.0), c - hw, c + hw, zt, f, dp * self.m.pick(1.0, 2.0, 2.0), false, Some(0.0)) }
        if lv == 1 { self.panel(wl, "Trim", &order(2.0 * st), c - r + st - 0.03, c + r - st + 0.03, sp + rise + 0.02, f - 2.0 * dp, 2.0 * dp, false, Some(0.0)) }
        if lv == 0 { for k in 1..4 {
            let e = k as f64 * st;
            self.panel(wl, or(k % 2 == 1, "Base", "Trim"), &order(e), c - r + e - st - 0.03, c + r - e + st + 0.03, sp + rise + 0.02, f - k as f64 * dp, dp, false, Some(0.0));
        } }
        for k in 0..4 { let w = f - k as f64 * dp; self.ribbon(wl, "Trim", &order(k as f64 * st), or(k == 0, -0.2, -0.13), w, w + 0.12, false) }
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
        self.bar(wl, "Trim", t[0], t[2], f - 0.6, f + 0.21, 0.24);
        self.bar(wl, "Trim", t[2], t[1], f - 0.6, f + 0.21, 0.24);
        let p = wl.p(c, f - 0.25, 0.0);
        self.finial("Trim", p[0], p[1], zt + gh + 0.2, 1.1);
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
        let (t, cd) = (self.tiers[0].clone(), self.cd);
        let (nx, ny, [x, y]) = (t.x.n(), t.y.n(), t.half());
        let (ax, ay) = (|i: usize| t.x.u[i] - x, |j: usize| t.y.u[j] - y);
        let (yi, xi, zc) = (cd - y, x - cd, CSP + CRI);
        self.m.prism("Pave", &rect(-self.w / 2.0, -self.d / 2.0, self.w / 2.0, yi), 0.0, 0.16, Some("Pave"), None);
        self.m.prism("Pave", &rect(xi, yi, self.w / 2.0, self.d / 2.0), 0.0, 0.16, Some("Pave"), None);
        if self.m.l == 2 { self.way(Wall { a: [0.0, yi], d: [1.0, 0.0], o: [0.0, -1.0] }, 0.0, 0.0, true); return }
        // a ceiling over the vaults: no light between them and the arches
        for (a, b, c, d) in [(-x, -y, x, yi), (xi, yi, x, y)] { self.m.poly("Reveal", &rect(a, b, c, d).iter().rev().map(|q| at(*q, zc + 0.06)).collect::<Vec<_>>()) }
        for i in 0..nx {
            let (mut x0, mut x1) = (ax(i), ax(i + 1));
            if i == nx - 1 { x0 = xi; x1 = x - 0.8 } else if i == nx - 2 { x1 = xi }
            if i == 0 { x0 = -x + 0.8 }
            self.vault([x0, -y + 0.8], [x1, yi]);
            if i % 2 == (nx - 1) / 2 % 2 { self.hang((x0 + x1) / 2.0, (-y + 0.8 + yi) / 2.0) }
        }
        for j in 1..ny {
            let (y0, y1) = (or(j == 1, yi, ay(j)), or(j == ny - 1, y - 0.8, ay(j + 1)));
            self.vault([xi, y0], [x - 0.8, y1]);
            if j % 2 == ny / 2 % 2 { self.hang((xi + x - 0.8) / 2.0, (y0 + y1) / 2.0) }
        }
        let mut u = vec![0.0];
        u.extend((1..nx - 1).map(|i| ax(i) + x - 0.8));
        u.push(xi + x - 0.8);
        self.inner(Wall { a: [-x + 0.8, yi], d: [1.0, 0.0], o: [0.0, -1.0] }, &u, (nx - 1) / 2, zc);
        let mut u = vec![0.0];
        u.extend((2..ny).map(|j| ay(j) - yi));
        u.push(y - 0.8 - yi);
        self.inner(Wall { a: [xi, yi], d: [0.0, 1.0], o: [1.0, 0.0] }, &u, (ny - 1) / 2, zc);
    }
    fn hang(&mut self, x: f64, y: f64) {
        if !self.m.near() { return }
        self.lamp(Wall { a: [x, y], d: [1.0, 0.0], o: [0.0, -1.0] }, 0.0, 0.0, 3.35, 1.25, 0.46, None);
        self.stack("Bronze", x, y, 4.6, &[[0.05, 0.0], [0.05, CSP + CRI - 4.55]], [1.0, 0.0]);
    }
    fn inner(&mut self, wl: Wall, us: &[f64], door: usize, zc: f64) {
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
            if q == door {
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
