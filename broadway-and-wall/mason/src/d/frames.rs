//! OFFSET FRAMES, after One South First (Brooklyn, COOKFOX 2019) and the Watermark tower in Hamburg: pale frames three
//! and four floors tall. Two grains stand against each other, as in the real pair of towers: big frames two bays wide, laid
//! like bricks over the portals of the street floor, and single bays, where every second group slides half a bay and gets a
//! broad corner pier. The body moves by whole or half bays and by whole groups only. A wide lot is drawn turned and
//! swapped round at the end, so the long side always carries the steps.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// how far the glass sits back; width of a pier's front, its splay, a corner pier
const REC: f64 = 0.95;
const PW: f64 = 0.74;
const SPL: f64 = 0.42;
const CW: f64 = 0.95;
/// a belt stands this far proud; half its height; a slid group stands this far back
const PR: f64 = 0.12;
const HB: f64 = 0.44;
const SET: f64 = 0.20;
/// the first belt line, the underside of the base beam
const BZ: f64 = 2.0 * FL;
const SOF: f64 = BZ - 1.05;
/// width and depth of a leg
const LW: f64 = 1.25;
const LD: f64 = 1.25;
/// height of a parapet; the solid foot of a block that lands on a terrace
const PAR: f64 = 1.05;
const UB: f64 = 1.14;
/// width of the corner shop's cut
const CH: f64 = 3.45;

/// how far the floor bands inside a frame stand off the glass
const BAND: f64 = 0.24;
/// no block of the stepped tower gets thinner than this
const LEAST: f64 = 9.0;

/// Chance, seeded by where a piece stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
fn mix(v: u64) -> u64 {
    let v = v.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let v = (v ^ (v >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    v ^ (v >> 31)
}
impl Dice {
    fn at(p: V3) -> Dice { Dice(p.iter().fold(7, |a, c| mix(a ^ (c * 16.0).round() as i64 as u64))) }
    fn random(&mut self) -> f64 { self.0 = mix(self.0); (self.0 >> 11) as f64 / (1u64 << 53) as f64 }
    fn below(&mut self, n: usize) -> usize { ((self.random() * n as f64) as usize).min(n - 1) }
}

type R4 = [f64; 4];
fn ri(x: f64) -> usize { round_even(x).max(1.0) as usize }
fn or<T>(c: bool, a: T, b: T) -> T { if c { a } else { b } }
fn span(r: R4) -> V2 { [r[2] - r[0], r[3] - r[1]] }
fn inset(r: R4, k: f64) -> R4 { [r[0] + k, r[1] + k, r[2] - k, r[3] - k] }

/// One wall seen from outside: u along it, o out of it, z up.
#[derive(Clone, Copy)]
struct Side { a: V2, d: V2, o: V2, l: f64 }
impl Side {
    fn p(&self, u: f64, o: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o, z] }
    fn xy(&self, u: f64, o: f64) -> V2 { let p = self.p(u, o, 0.0); [p[0], p[1]] }
    /// the plan rectangle between two corners of this wall's own measures
    fn plan(&self, u0: f64, o0: f64, u1: f64, o1: f64) -> R4 { let (p, q) = (self.xy(u0, o0), self.xy(u1, o1)); [p[0].min(q[0]), p[1].min(q[1]), p[0].max(q[0]), p[1].max(q[1])] }
}
fn sides(r: R4) -> [Side; 4] {
    let e = edges(&rect(r[0], r[1], r[2], r[3]));
    std::array::from_fn(|i| Side { a: e[i].a, d: e[i].d, o: e[i].o, l: e[i].l })
}
/// a without b, as rectangles: whole strips south and north, then west and east
fn minus(a: R4, b: Option<R4>) -> Vec<R4> {
    let Some(b) = b else { return vec![a] };
    let (x0, y0, x1, y1) = (a[0].max(b[0]), a[1].max(b[1]), a[2].min(b[2]), a[3].min(b[3]));
    if x0 >= x1 || y0 >= y1 { return vec![a] }
    [[a[0], a[1], a[2], y0], [a[0], y1, a[2], a[3]], [a[0], y0, x0, y1], [x1, y0, a[2], y1]].into_iter().filter(|r| r[2] - r[0] > 0.05 && r[3] - r[1] > 0.05).collect()
}
/// Equal openings on a face of n bays; a slid face has one less, between broad corner piers.
fn openings(l: f64, n: usize, slid: bool) -> Vec<V2> {
    let c = CW.min(l * 0.12);
    let w = (l - 2.0 * c - (n as f64 - 1.0) * PW) / n as f64;
    let q = w + PW;
    let (n, c) = if slid && n > 2 { (n - 1, c + q / 2.0) } else { (n, c) };
    (0..n).map(|i| { let a = c + i as f64 * q; [a, a + w] }).collect()
}
/// Big frames: two bays share one opening, laid like bricks. A slid group starts with a single one, so its piers stand
/// over the middles of the openings below; an odd bay is left at the other end.
fn bond(open: Vec<V2>, slid: bool) -> Vec<V2> {
    let (one, rest) = open.split_at(slid as usize);
    one.iter().copied().chain(rest.chunks(2).map(|q| [q[0][0], q[q.len() - 1][1]])).collect()
}
/// Where the legs stand, in bays: portals of two bays, or one of three.
fn legs(n: usize) -> Vec<usize> {
    if n % 2 == 0 { (0..=n).step_by(2).collect() } else if n <= 3 { vec![0, n] } else { [0, 3].into_iter().chain((5..=n).step_by(2)).collect() }
}
/// Floors in each group, threes low down and the taller frames of four above them. Never a frame of one floor: it reads
/// as a blank band.
fn threes(n: usize) -> Vec<usize> {
    let r = n % 3;
    if n < 4 * r { return vec![2; n / 2] }
    [vec![3; (n - 4 * r) / 3], vec![4; r]].concat()
}
/// The same with a frame of four on top; a low building has frames of two floors, so that it has steps at all.
fn sizes(up: usize) -> Vec<usize> {
    match up {
        0..=3 => vec![up],
        4..=8 => { let mut v = vec![2; up / 2]; v[up / 2 - 1] += up % 2; v }
        9..=13 => threes(up),
        _ => [threes(up - 4), vec![4]].concat(),
    }
}
/// n groups shared out over blocks by weight
fn split(n: usize, w: &[usize]) -> Vec<usize> {
    if n < w.len() { return vec![1; n] }
    let t: usize = w.iter().sum();
    let mut q: Vec<usize> = w.iter().map(|x| (n * x / t).max(1)).collect();
    let want = |i: usize, q: &[usize]| (n * w[i]) as f64 / t as f64 - q[i] as f64;
    while q.iter().sum::<usize>() < n { let mut b = 0; for i in 1..q.len() { if want(i, &q) > want(b, &q) { b = i } } q[b] += 1 }
    while q.iter().sum::<usize>() > n {
        let mut b = usize::MAX;
        for i in 0..q.len() { if q[i] > 1 && (b == usize::MAX || want(i, &q) < want(b, &q)) { b = i } }
        q[b] -= 1;
    }
    q
}
/// One block of the body: its plan, its bays (x, y), how many groups of frames high.
type Block = (R4, [usize; 2], usize);
#[derive(Clone, Copy, PartialEq)]
enum Top { Tray, Open, Crown }
/// A run of parapet: which wall, from where to where, and whether each end is an outer corner.
struct Run { k: usize, s: Side, u0: f64, u1: f64, m0: bool, m1: bool }

struct B<'a> { m: &'a mut Mesh, r: Dice, w: f64, d: f64, nx: usize, ny: usize, px: f64, py: f64, street: u8, pz: f64, area: f64, trays: Vec<Tray>, shopn: usize, mains: Vec<V2>, doors: Vec<V2>, boards: Vec<Board>, beam: f64 }

impl B<'_> {
    // ---------------------------------------------------------------- small tools
    fn seed(&mut self, x: f64, y: f64, z: f64) { self.r = Dice::at([x, y, z]) }
    fn rnd(&mut self) -> f64 { self.r.random() }
    fn quad(&mut self, s: &Side, mat: &str, q: [V3; 4]) { let p = q.map(|c| s.p(c[0], c[1], c[2])); self.m.quad(mat, p[0], p[1], p[2], p[3]) }
    fn tri(&mut self, s: &Side, mat: &str, q: [V3; 3], turn: bool) { let mut p = q.map(|c| s.p(c[0], c[1], c[2])); if turn { p.reverse() } self.m.poly(mat, &p) }
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, s: &Side, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, s.p((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [s.d[0], s.d[1], 0.0], [-s.o[0], -s.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn cube(&mut self, mat: &str, x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64, skip: &str) { self.m.bx(mat, x0, y0, z0, x1, y1, z1, skip) }
    /// A mitred band round a rectangle: its face at `pr`, its back at `-inn`. Skip: f face, t top, b under, k back.
    #[allow(clippy::too_many_arguments)]
    fn ring(&mut self, mat: &str, r: R4, z0: f64, z1: f64, pr: f64, inn: f64, rise: f64, skip: &str) {
        for s in sides(r) {
            let (l, e, i) = (s.l, pr, inn);
            let has = |c: char| !skip.contains(c);
            if has('f') { self.quad(&s, mat, [[-e, e, z0], [l + e, e, z0], [l + e, e, z1], [-e, e, z1]]) }
            if has('t') { self.quad(&s, mat, [[-e, e, z1], [l + e, e, z1], [l - i, -i, z1 + rise], [i, -i, z1 + rise]]) }
            if has('b') { self.quad(&s, mat, [[i, -i, z0], [l - i, -i, z0], [l + e, e, z0], [-e, e, z0]]) }
            if has('k') { self.quad(&s, mat, [[l - i, -i, z0], [i, -i, z0], [i, -i, z1 + rise], [l - i, -i, z1 + rise]]) }
        }
    }
    fn flat(&mut self, mat: &str, r: R4, z: f64, up: bool) {
        let mut q = rect(r[0], r[1], r[2], r[3]);
        if !up { q.reverse() }
        let p: Vec<V3> = q.iter().map(|p| at(*p, z)).collect();
        self.m.poly_uv(mat, &p, &q, [0.0; 2]);
    }
    // ---------------------------------------------------------------- planting and seats
    /// a round thing of leaves: rings of (radius, height)
    fn leaves(&mut self, c: V3, r: f64, prof: &[V2], turn: f64, wob: V2, close: bool) {
        self.r = Dice::at(c);
        let n = self.m.pick(7, 5, 4);
        let all = prof;
        // farther off a crown keeps its foot, its widest ring and its top
        let few = [all[0], all[all.len() / 2], all[all.len() - 1]];
        let prof = if self.m.near() { all } else { &few[..] };
        let rings: Vec<Vec<V3>> = prof.iter().enumerate().map(|(k, q)| (0..n).map(|i| {
            let a = 2.0 * PI * i as f64 / n as f64 + k as f64 * turn;
            let (e, f) = (wob[0] + wob[1] * self.r.random(), wob[0] + wob[1] * self.r.random());
            [c[0] + a.cos() * r * q[0] * e, c[1] + a.sin() * r * q[0] * f, c[2] + q[1]]
        }).collect()).collect();
        for w in rings.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad("Green", w[0][i], w[0][j], w[1][j], w[1][i]) } }
        self.m.poly("Green", rings.last().unwrap());
        if close { let b: Vec<V3> = rings[0].iter().rev().copied().collect(); self.m.poly("Green", &b) }
    }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) { if self.m.mid() { self.leaves([x, y, z], r, &[[0.95, 0.0], [1.0, 0.5 * h], [0.5, 0.95 * h]], 0.4, [0.85, 0.3], false) } }
    fn blob(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) { self.leaves([x, y, z], r, &[[0.35, -h], [0.92, -0.5 * h], [1.0, 0.1 * h], [0.62, 0.72 * h], [0.15, h]], 0.45, [0.84, 0.3], self.m.near()) }
    /// a trunk that forks into two uneven crowns
    fn tree(&mut self, x: f64, y: f64, z: f64, h: f64, r: f64) {
        self.seed(x, y, z);
        if !self.m.mid() { return self.blob(x, y, z + h - r * 1.05, r, r * 1.05) }
        let a = self.rnd() * 6.28;
        let (c, q) = (a.cos(), a.sin());
        self.cube("Wood", x - 0.1, y - 0.1, z, x + 0.1, y + 0.1, z + h * 0.62, "bt");
        self.blob(x + c * r * 0.28, y + q * r * 0.28, z + h - r * 0.82, r * 0.86, r * 0.82);
        self.blob(x - c * r * 0.5, y - q * r * 0.5, z + h - r * 1.45, r * 0.66, r * 0.6);
    }
    fn planter(&mut self, r: R4, z: f64, h: f64, mat: &str, step: f64, tall: f64) {
        if !self.m.mid() { return self.cube("Green", r[0], r[1], z, r[2], r[3], z + h + tall * 0.5, "b") }
        self.cube(mat, r[0], r[1], z, r[2], r[3], z + h, "b");
        let [lx, ly] = span(r);
        let (k, q) = (ri(lx.max(ly) / step), (lx.min(ly) * 0.55).min(0.75));
        if self.m.l > 0 { let b = inset(r, 0.05); return self.cube("Green", b[0], b[1], z + h - 0.1, b[2], b[3], z + h + tall * 0.55, "b") }
        self.flat("Soil", inset(r, 0.12), z + h + 0.03, true);
        for i in 0..k {
            let t = (i as f64 + 0.5) / k as f64;
            self.seed(r[0] + t, r[1] + t, z);
            let (e, f) = (self.rnd(), self.rnd());
            self.bush(r[0] + lx * or(lx >= ly, t, 0.5), r[1] + ly * or(ly > lx, t, 0.5), z + h, q * (0.85 + 0.3 * e), tall * (0.55 + 0.6 * f));
        }
    }
    fn bench(&mut self, x: f64, y: f64, z: f64, l: f64, along_x: bool) {
        let (a, b) = or(along_x, (l / 2.0, 0.24), (0.24, l / 2.0));
        self.cube("Wood", x - a, y - b, z + 0.40, x + a, y + b, z + 0.50, "");
        for t in [-0.7, 0.7] {
            let (cx, cy) = or(along_x, (x + a * t, y), (x, y + b * t));
            self.cube("Stone", cx - 0.17, cy - 0.17, z, cx + 0.17, cy + 0.17, z + 0.40, "bt");
        }
    }
    // ---------------------------------------------------------------- the wall
    /// One group of frames round a block: nb = its bays (x, y), nf floors between z0 and z1.
    fn group(&mut self, r: R4, nb: [usize; 2], z0: f64, z1: f64, nf: usize, slid: bool, big: bool) {
        let (a0, a1, f0) = (z0 + or(nf > 1, HB, 0.28) - 0.02, z1 - HB + 0.02, or(slid, -SET, 0.0));
        let line = |f: usize| z0 + (z1 - z0) * f as f64 / nf as f64;
        let mut zs = vec![a0];
        zs.extend((1..nf).map(line));
        zs.push(a1);
        for (k, s) in sides(r).iter().enumerate() {
            let (n, tight) = (nb[k % 2], s.l < 3.0 * nb[k % 2] as f64); // on a short wall single bays would be slits
            let open = if big || tight { bond(openings(s.l, n, false), slid && !(tight && n == 2)) } else { openings(s.l, n, slid) };
            let e = -f0;
            // far off, one flat face in the colour of glass and floor bands together
            let back = self.m.pick("Glass", "Glass", "Bay");
            let c = REC.min(CW.min(s.l * 0.12)); // on a short wall the corner pier is narrower than the glass is deep
            self.m.glass(back, s.xy(c, 0.0), s.xy(s.l - c, 0.0), z0, z1, z1, REC, 0.0, Some(s.l));
            let mut ends = vec![e];
            ends.extend(open.iter().flatten());
            ends.push(s.l - e);
            for q in ends.chunks(2) {
                if self.m.l > 0 { self.quad(s, "Frame", [[q[0], f0, a0], [q[1], f0, a0], [q[1], f0, a1], [q[0], f0, a1]]); continue }
                // pier fronts: one panel a floor, three close tones, a joint between
                let c = s.p(q[0], 0.0, z0);
                self.r = Dice::at(c);
                for i in 0..nf {
                    let (z, y) = (zs[i] + or(i > 0, 0.03, 0.0), zs[i + 1] - or(i < nf - 1, 0.03, 0.0));
                    let mat = ["Frame", "Frame", "FrameB", "FrameC"][self.r.below(4)];
                    self.quad(s, mat, [[q[0], f0, z], [q[1], f0, z], [q[1], f0, y], [q[0], f0, y]]);
                    if i > 0 { self.quad(s, "Joint", [[q[0], f0, z - 0.06], [q[1], f0, z - 0.06], [q[1], f0, z], [q[0], f0, z]]) }
                }
            }
            let (sl, sr) = or(slid, (SPL, 0.0), (0.0, SPL));
            let last = open.len() - 1;
            for (i, [a, b]) in open.into_iter().enumerate() {
                // far off only the sides next to the corners
                if self.m.mid() || i == 0 { self.quad(s, "Frame", [[a, f0, a0], [a + sl, -REC, a0], [a + sl, -REC, a1], [a, f0, a1]]) }
                if self.m.mid() || i == last { self.quad(s, "Frame", [[b - sr, -REC, a0], [b, f0, a0], [b, f0, a1], [b - sr, -REC, a1]]) }
                let (g0, g1) = (a + sl, b - sr);
                let n = match g1 - g0 { x if x < 3.3 => 2, x if x < 4.6 => 3, _ => 4 };
                if self.m.near() { for i in 1..n { let (u, e) = (g0 + (g1 - g0) * i as f64 / n as f64, or(n == 4 && i == 2, 0.13, 0.06)); self.bx(s, "Metal", u - e, u + e, -REC, -REC + 0.16, a0, a1, "btk") } }
            }
        }
        // floor bands run through behind the piers, so they die into the pier sides
        if self.m.mid() { for f in 1..nf { self.ring("Spandrel", inset(r, REC), line(f) - 0.32, line(f) + 0.28, BAND, 0.0, 0.0, self.m.pick("k", "kb", "")) } }
    }
    /// A belt whose ledge is weathered stone, a tone darker than its face: from above the ledges would else run together
    /// into white stripes.
    fn sill(&mut self, r: R4, z0: f64, z1: f64, pr: f64, rise: f64, skip: &str) {
        self.ring("Belt", r, z0, z1, pr, REC, rise, &format!("t{skip}"));
        self.ring("Ledge", r, z0, z1, pr, REC, rise, "fbk");
    }
    /// The belt between two groups of a block: two half belts with a shadow gap, so each group is a frame of its own.
    fn joint(&mut self, r: R4, z: f64) {
        if self.m.l > 0 { return self.sill(r, z - HB, z + HB, PR, 0.1, "kb") }
        self.ring("Belt", r, z - HB, z - 0.07, PR, REC, 0.0, "k");
        self.sill(r, z + 0.07, z + HB, PR, 0.18, "k");
        self.ring("Spandrel", r, z - 0.07, z + 0.07, -0.16, REC, 0.0, "tbk");
    }
    /// A solid parapet on the part of block l that the block above (u) leaves free.
    fn parapet(&mut self, l: R4, u: Option<R4>, z: f64) -> Vec<Run> {
        let mut runs = vec![];
        for (k, s) in sides(l).into_iter().enumerate() {
            let mut cut = vec![[0.0, s.l]];
            if let Some(u) = u {
                let line = [l[1], l[2], l[3], l[0]][k];
                let (lo, hi) = or(k % 2 == 0, (u[1], u[3]), (u[0], u[2]));
                if lo - 0.01 <= line && line <= hi + 0.01 {
                    let (a, b, from) = or(k % 2 == 0, (u[0], u[2], l[0]), (u[1], u[3], l[1]));
                    let (a, b) = or(k >= 2, (s.l - (b - from), s.l - (a - from)), (a - from, b - from));
                    cut = vec![[0.0, a], [b, s.l]];
                }
            }
            for [mut u0, mut u1] in cut {
                if u1 - u0 < 0.3 { continue }
                let (m0, m1) = (u0 < 0.01, u1 > s.l - 0.01);
                let (e, t, z1) = (PR, 0.42, z + PAR);
                if !m0 { u0 += PR + 0.02 }
                if !m1 { u1 -= PR + 0.02 }
                let a = |o: f64| or(m0, u0 - o, u0);
                let b = |o: f64| or(m1, u1 + o, u1);
                let (c, i) = (e + 0.07, -t - 0.07);
                let far = self.m.l > 0;
                // a shadow line where the parapet starts
                if !far { self.quad(&s, "Spandrel", [[a(e + 0.03), e + 0.03, z - 0.07], [b(e + 0.03), e + 0.03, z - 0.07], [b(e + 0.03), e + 0.03, z + 0.07], [a(e + 0.03), e + 0.03, z + 0.07]]) }
                let mut q = |p: [V3; 4]| self.quad(&s, "Belt", p);
                if far { q([[a(c), c, z], [b(c), c, z], [b(c), c, z1], [a(c), c, z1]]) }
                else {
                    q([[a(e), e, z], [b(e), e, z], [b(e), e, z1 - 0.2], [a(e), e, z1 - 0.2]]);
                    q([[a(c), c, z1 - 0.2], [b(c), c, z1 - 0.2], [b(c), c, z1], [a(c), c, z1]]);
                    q([[a(e), e, z1 - 0.2], [b(e), e, z1 - 0.2], [b(c), c, z1 - 0.2], [a(c), c, z1 - 0.2]]);
                }
                q([[a(c), c, z1], [b(c), c, z1], [b(i), i, z1], [a(i), i, z1]]);
                q([[b(i), i, z], [a(i), i, z], [a(i), i, z1], [b(i), i, z1]]);
                if !m0 { q([[u0, i, z], [u0, c, z], [u0, c, z1], [u0, i, z1]]) }
                if !m1 { q([[u1, c, z], [u1, i, z], [u1, i, z1], [u1, c, z1]]) }
                runs.push(Run { k, s, u0, u1, m0, m1 });
            }
        }
        runs
    }
    /// A planted, paved terrace on the free part of block l.
    fn terrace(&mut self, l: R4, u: R4, z: f64) {
        let free = minus(l, Some(u));
        let least = |r: &R4| { let q = span(*r); q[0].min(q[1]) };
        if !free.is_empty() && free.iter().map(least).fold(0.0, f64::max) < 2.5 {
            // a narrow ledge: the parapet is the trough, planted full
            self.parapet(l, Some(u), z);
            for r in free {
                let [lx, ly] = span(r);
                if !self.m.mid() { self.cube("Green", r[0], r[1], z, r[2], r[3], z + 1.35, "b"); continue }
                self.flat("Soil", r, z + 0.62, true);
                let n = ri(lx.max(ly));
                for i in 0..n {
                    let t = (i as f64 + 0.5) / n as f64;
                    let (x, y) = or(lx > ly, (r[0] + lx * t, (r[1] + r[3]) / 2.0), ((r[0] + r[2]) / 2.0, r[1] + ly * t));
                    self.seed(x, y, z);
                    let (e, f) = (self.rnd(), self.rnd());
                    self.bush(x, y, z + 0.6, (lx.min(ly) * 0.42).min(0.62) * (0.9 + 0.2 * e), 0.7 + 0.75 * f);
                }
            }
            return;
        }
        for r in &free {
            self.flat("Stone", *r, z + 0.05, true);
            if self.m.near() { self.joints(*r, z + 0.07) }
        }
        for Run { k, s, u0, u1, m0, m1 } in self.parapet(l, Some(u), z) {
            let gap = or(k % 2 == 0, 0.55, 1.6);
            let (a, b) = (u0 + or(m0, gap, 0.5), u1 - or(m1, gap, 0.5));
            if b - a < 1.0 { continue }
            let n = ri((b - a) / 7.0);
            let q = (b - a) / n as f64;
            for i in 0..n {
                let t = i as f64;
                let p = s.plan(a + t * q + or(i > 0, 0.35, 0.0), -0.55, a + (t + 1.0) * q - or(i < n - 1, 0.35, 0.0), -1.37);
                self.planter(p, z + 0.05, 0.5, "Belt", 1.2, 1.3);
                let c = s.xy(a + (t + 0.5) * q, -1.75);
                if q > 4.0 { self.bench(c[0], c[1], z + 0.05, 2.2, k % 2 == 0) }
            }
            for i in 0..n {
                let c = s.xy(a + q * i as f64, 0.0);
                self.seed(c[0], c[1], z);
                let c = a + q * (i as f64 + 0.16 + 0.68 * self.rnd());
                if self.rnd() < 0.75 {
                    let t = s.xy(c, -0.96);
                    let (h, r) = (3.0 + 1.5 * self.rnd(), 1.05 + 0.3 * self.rnd());
                    self.tree(t[0], t[1], z + 0.4, h, r);
                }
            }
        }
        for [x0, y0, x1, y1] in free {
            if (x1 - x0).min(y1 - y0) > 6.2 && (x1 - x0).max(y1 - y0) > 8.0 {
                // a deep terrace: timber decks with tables and lawns with a tree take turns
                let q = or(y1 - y0 < x1 - x0, [x0 + 2.5, y0 + 3.1, x1 - 2.9, y1 - 1.0], [x0 + 1.0, y0 + 3.1, x1 - 3.1, y1 - 1.0]);
                let [lx, ly] = span(q);
                let n = ((lx / 6.5) as usize).max(2);
                let (e, rows) = (lx / n as f64, ri(ly / 4.8));
                for i in 0..n {
                    let (a, b) = (q[0] + e * i as f64 + or(i > 0, 0.15, 0.0), q[0] + e * (i as f64 + 1.0) - or(i < n - 1, 0.15, 0.0));
                    let mx = (a + b) / 2.0;
                    if i % 2 == 1 {
                        self.cube("Green", a, q[1], z + 0.05, b, q[3], z + 0.17, "b");
                        let k = (ly / 5.5) as usize;
                        for t in 0..k { self.tree(mx + or(t % 2 == 0, -0.8, 0.8), q[1] + ly * (t as f64 + 0.5) / k as f64, z + 0.15, 4.2, 1.5) }
                        continue;
                    }
                    self.cube("Wood", a, q[1], z + 0.05, b, q[3], z + 0.13, "b");
                    for k in 0..rows * 2 {
                        let (x, y) = (a + (b - a) * (0.27 + 0.46 * (k % 2) as f64), q[1] + ly * ((k / 2) as f64 + 0.5) / rows as f64);
                        self.cube("Belt", x - 0.55, y - 0.4, z + 0.78, x + 0.55, y + 0.4, z + 0.86, "");
                        self.cube("Metal", x - 0.08, y - 0.08, z + 0.13, x + 0.08, y + 0.08, z + 0.78, "bt");
                        for e in [-0.75, 0.75] { self.cube("Metal", x - 0.45, y + e - 0.2, z + 0.13, x + 0.45, y + e + 0.2, z + 0.55, "b") }
                    }
                }
            }
        }
    }
    /// Paving joints: slabs of about 1.8 m, two rows or more.
    fn joints(&mut self, r: R4, z: f64) {
        let [lx, ly] = span(r);
        let (n, k) = (ri(lx / 1.8), ri(ly / 1.8));
        for i in 1..n { let x = r[0] + lx * i as f64 / n as f64; self.flat("Pave", [x - 0.05, r[1], x + 0.05, r[3]], z, true) }
        for i in 1..k { let y = r[1] + ly * i as f64 / k as f64; self.flat("Pave", [r[0], y - 0.05, r[2], y + 0.05], z, true) }
    }
    /// The underside where block u hangs over l: an edge beam, set back timber boards, small downlights.
    fn soffit(&mut self, u: R4, l: R4, z: f64) {
        let free = minus(u, Some(l));
        if free.is_empty() { return }
        self.ring("Belt", u, z, z + 0.16, PR, 0.6, 0.0, "ft");
        self.ring("Belt", l, z - 0.02, z + 0.17, PR - 0.05, 0.5, 0.0, "tbk"); // closes the slit over the block below
        for r in free {
            self.flat("Wood", r, z + 0.15, false);
            let [lx, ly] = span(r);
            let ax = lx >= ly;
            let (a, b) = or(ax, (lx, ly), (ly, lx));
            let k = ((round_even(a / 1.6)) as usize).max(2);
            for i in 0..k {
                let (t, j, c) = ((i as f64 + 0.5) * a / k as f64, (i as f64 + 1.0) * a / k as f64, b / 2.0);
                let p = |u: f64, w: f64| or(ax, [r[0] + u, r[1] + w], [r[0] + w, r[1] + u]);
                let (e, f) = (p(t - 0.13, c - 0.13), p(t + 0.13, c + 0.13));
                self.cube("Lamp", e[0], e[1], z + 0.10, f[0], f[1], z + 0.15, "t");
                if i < k - 1 { let (e, f) = (p(j - 0.03, 0.62), p(j + 0.03, b - 0.1)); self.cube("Metal", e[0].min(f[0]), e[1].min(f[1]), z + 0.12, e[0].max(f[0]), e[1].max(f[1]), z + 0.15, "t") }
            }
        }
    }
    /// The frames run on past the roof as an open crown.
    fn openframe(&mut self, r: R4, nb: [usize; 2], z: f64, h: f64) {
        let (a0, a1) = (z + HB - 0.02, z + h - HB + 0.02);
        for (k, s) in sides(r).iter().enumerate() { for w in openings(s.l, nb[k % 2], false).windows(2) { self.bx(s, "Frame", w[0][1], w[1][0], -0.75, 0.0, a0, a1, "bt") } }
        for x in [r[0], r[2] - CW] { for y in [r[1], r[3] - CW] { self.cube("Frame", x, y, a0, x + CW, y + CW, a1, "bt") } }
        self.ring("Belt", r, z + h - HB, z + h + 0.45, PR, REC, 0.0, "");
        // the inside of the belt the posts stand on, seen across the roof
        self.ring("Belt", r, z + 0.05, z + HB, PR, REC, or(self.m.near(), 0.18, 0.1), "ftb");
    }
    // ---------------------------------------------------------------- the body
    /// The blocks from the base up; `floors` = floors in each group; returns the height of the main roof.
    fn body(&mut self, stack: &[Block], par0: usize, top: Top, floors: &[usize], big: fn(usize, usize) -> bool) -> f64 {
        let (mut z, mut g) = (BZ, 0);
        let b0 = stack[0].0;
        let q = span(b0);
        self.area += q[0] * q[1] * or(self.street != 3, 2.0, 0.6);
        if stack[0].2 == 0 { self.beam = PR; self.ring("Belt", b0, SOF, BZ, PR, REC, 0.0, "kb") } // a low building: the first step lies on the street floors
        else if self.m.l > 0 { self.sill(b0, SOF, BZ + HB, PR + 0.06, 0.1, "kb") }
        else {
            self.ring("Belt", b0, SOF, BZ - 0.07, PR + 0.06, REC, 0.0, "kb");
            self.sill(b0, BZ + 0.07, BZ + HB, PR + 0.06, 0.18, "k");
            self.ring("Spandrel", b0, BZ - 0.07, BZ + 0.07, -0.12, REC, 0.0, "tbk");
        }
        for (bi, &(r, nb, k)) in stack.iter().enumerate() {
            if bi > 0 {
                let prev = stack[bi - 1].0;
                self.terrace(prev, r, z);
                self.sill(r, z, z + or(floors[g] > 1, UB, 0.30), PR, or(floors[g] > 1, 0.10, 0.0), "kb");
                self.soffit(r, prev, z);
            }
            for i in 0..k {
                let z1 = z + floors[g] as f64 * FL;
                self.group(r, nb, z, z1, floors[g], (i + par0) % 2 == 1, big(bi, g));
                let q = span(r);
                self.area += q[0] * q[1] * floors[g] as f64;
                if i < k - 1 { self.joint(r, z1) }
                z = z1;
                g += 1;
            }
            if bi < stack.len() - 1 && k > 0 { self.ring("Belt", r, z - HB, z, PR, REC, 0.0, "k") }
        }
        let (r, nb, _) = stack[stack.len() - 1];
        let mut tray = |t: R4, z: f64| self.trays.push(Tray { x0: t[0], y0: t[1], x1: t[2], y1: t[3], z });
        match top {
            Top::Tray => {
                tray(inset(r, 0.55), z + 0.05);
                self.ring("Belt", r, z - HB, z, PR, REC, 0.0, "kt");
                self.parapet(r, None, z);
                self.flat("Roof", inset(r, 0.4), z + 0.05, true);
            }
            Top::Open => {
                tray(inset(r, REC + 0.1), z + 0.12);
                self.joint(r, z);
                self.openframe(r, nb, z, FL);
                self.flat("Roof", inset(r, 0.5), z + 0.12, true);
            }
            Top::Crown => {
                self.joint(r, z);
                self.openframe(r, nb, z, FL);
                self.flat("Stone", inset(r, 0.5), z + 0.12, true);
                self.crownroof(r, z + 0.12);
            }
        }
        z
    }
    /// Inside the open crown: a low glazed garden room with a planted roof and a thin dark edge, beds round it.
    fn crownroof(&mut self, r: R4, z: f64) {
        let [w, d] = span(r);
        let (ix, iy, h) = (cl(w * 0.25, 3.2, 5.2), cl(d * 0.27, 3.2, 5.2), 2.55);
        let q = [r[0] + ix, r[1] + iy, r[2] - ix, r[3] - iy];
        if q[2] - q[0] > 2.4 && q[3] - q[1] > 1.6 {
            for (k, s) in sides(q).iter().enumerate() {
                self.glazing(s, 0.0, s.l, 0.0, z, z + h, 1.5, "Lobby", &[]);
                if k == 0 { self.doors(s, s.l / 2.0, 0.12, z, 2.2f64.min(s.l - 0.6), 2.2, 2) }
            }
            self.ring("Metal", q, z + h, z + h + 0.24, 0.5, 0.0, 0.0, "");
            self.flat("Stone", inset(q, -0.02), z + h + 0.16, true);
            if !self.m.mid() { let b = inset(q, 0.2); self.cube("Green", b[0], b[1], z + h + 0.1, b[2], b[3], z + h + 0.32, "b") }
            let n = ri((q[2] - q[0]) / 3.2);
            let (e, my) = ((q[2] - q[0]) / n as f64, (q[1] + q[3]) / 2.0);
            for i in 0..or(self.m.mid(), n, 0) {
                // planted trays with paths between
                for (half, (y0, y1)) in [(q[1] + 0.1, my - 0.25), (my + 0.25, q[3] - 0.1)].into_iter().enumerate() {
                    if i == n / 2 && half == 1 { continue }
                    let b = [q[0] + i as f64 * e + 0.2, y0, q[0] + (i as f64 + 1.0) * e - 0.2, y1];
                    self.cube("Green", b[0], b[1], z + h + 0.16, b[2], b[3], z + h + 0.32, "b");
                    self.seed(b[0], b[1], z);
                    for _ in 0..or(self.m.near(), 2, 0) {
                        let x = b[0] + 0.5 + (b[2] - b[0] - 1.0) * self.rnd();
                        let y = b[1] + 0.4 + (b[3] - b[1] - 0.8) * self.rnd();
                        let (r, t) = (0.38 + 0.15 * self.rnd(), 0.4 + 0.3 * self.rnd());
                        let next = Dice(self.r.0);
                        self.bush(x, y, z + h + 0.3, r, t);
                        self.r = next;
                    }
                }
            }
            let c = [q[0] + ((n / 2) as f64 + 0.5) * e, (my + 0.25 + q[3]) / 2.0];
            let (lx, ly) = (3f64.min(e - 0.5), 0.6f64.max(q[3] - my - 0.8));
            self.cube("Spandrel", c[0] - lx / 2.0, c[1] - ly / 2.0, z + h + 0.2, c[0] + lx / 2.0, c[1] + ly / 2.0, z + h + 0.95, "b");
            for i in 0..5 { let x = c[0] - lx / 2.0 + lx * (i as f64 + 0.5) / 5.0; self.cube("Metal", x - lx * 0.07, c[1] - ly / 2.0 + 0.12, z + h + 0.95, x + lx * 0.07, c[1] + ly / 2.0 - 0.12, z + h + 1.02, "b") }
            self.cube("Wood", q[0], q[1] - 1.35, z, q[2], q[1] - 0.05, z + 0.07, "b");
        } else {
            // too narrow for a room: a timber deck round one long bed
            let b = inset(r, REC + 1.9);
            let ([w, d], [x, y]) = (span(b), [(b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0]);
            if w > 1.6 && d > 1.6 {
                self.cube("Wood", b[0], b[1], z, b[2], b[3], z + 0.08, "b");
                let (e, f) = or(w >= d, (w / 2.0 - 0.7, 0.45), (0.45, d / 2.0 - 0.7));
                if e.max(f) > 0.6 { self.planter([x - e, y - f, x + e, y + f], z + 0.08, 0.5, "Stone", 1.2, 1.2) }
            }
        }
        let (a, w) = (REC + 0.25, 0.95);
        for b in [[r[0] + a, r[1] + a, r[2] - a, r[1] + a + w], [r[0] + a, r[3] - a - w, r[2] - a, r[3] - a], [r[0] + a, r[1] + a + w + 0.7, r[0] + a + w, r[3] - a - w - 0.7], [r[2] - a - w, r[1] + a + w + 0.7, r[2] - a, r[3] - a - w - 0.7]] {
            if b[3] - b[1] > 0.8 { self.planter(b, z, 0.5, "Stone", 1.2, 1.3) }
        }
    }
    // ---------------------------------------------------------------- the ground floors
    fn lamp(&mut self, s: &Side, u: f64, o: f64, z: f64) {
        self.bx(s, "Metal", u - 0.09, u + 0.09, o, o + 0.10, z - 0.1, z + 0.75, "");
        self.bx(s, "Lamp", u - 0.14, u + 0.14, o + 0.10, o + 0.32, z, z + 0.6, "");
    }
    /// Framed shop or lobby glass between a and b at depth o.
    #[allow(clippy::too_many_arguments)]
    fn glazing(&mut self, s: &Side, a: f64, b: f64, o: f64, z0: f64, z1: f64, step: f64, mat: &str, tr: &[f64]) {
        self.m.glass(mat, s.xy(a, 0.0), s.xy(b, 0.0), z0, z1, z1, -o, 0.0, None);
        let k = ri((b - a) / step);
        for i in 0..=k { let u = a + (b - a) * i as f64 / k as f64; self.bx(s, "Metal", a.max(u - 0.07), b.min(u + 0.07), o, o + 0.18, z0, z1, "btk") }
        for z in tr { self.bx(s, "Metal", a, b, o, o + 0.13, z - 0.06, z + 0.06, "k") }
        self.bx(s, "Pave", a + 0.02, b - 0.02, o, o + 0.24, z0, z0 + 0.35, "bk");
    }
    #[allow(clippy::too_many_arguments)]
    fn doors(&mut self, s: &Side, uc: f64, o: f64, z: f64, w: f64, h: f64, leaf: usize) {
        self.quad(s, "Lobby", [[uc - w / 2.0, o + 0.05, z], [uc + w / 2.0, o + 0.05, z], [uc + w / 2.0, o + 0.05, z + h], [uc - w / 2.0, o + 0.05, z + h]]);
        for u in [uc - w / 2.0, uc + w / 2.0] { self.bx(s, "Metal", u - 0.08, u + 0.08, o, o + 0.3, z, z + h, "btk") }
        self.bx(s, "Metal", uc - w / 2.0 - 0.08, uc + w / 2.0 + 0.08, o, o + 0.3, z + h, z + h + 0.16, "k");
        let q = w / leaf as f64;
        for i in 0..or(self.m.near(), leaf, 0) {
            let c = uc - w / 2.0 + q * (i as f64 + 0.5);
            for u in [c - q / 2.0 + 0.09, c + q / 2.0 - 0.09] { self.bx(s, "Metal", u - 0.055, u + 0.055, o + 0.05, o + 0.15, z, z + h, "btk") }
            self.bx(s, "Metal", c - q / 2.0, c + q / 2.0, o + 0.05, o + 0.15, z, z + 0.25, "bk");
            let hu = c + (q / 2.0 - 0.24) * or(i % 2 == 0, 1.0, -1.0);
            self.bx(s, "Lamp", hu - 0.03, hu + 0.03, o + 0.17, o + 0.23, z + 0.8, z + 1.9, "");
        }
    }
    /// A timber lined porch round the doors, a pale canopy out to the street, steps.
    #[allow(clippy::too_many_arguments)]
    fn entrance(&mut self, s: &Side, uc: f64, o: f64, w: f64, reach: f64, steps: bool, rods: bool) {
        let (h, z, f, e) = (3.1, self.pz, o + 1.0, w / 2.0);
        self.mains.push(s.xy(uc, o + 0.05));
        for (a, b) in [(uc - e, uc - e + 0.45), (uc + e - 0.45, uc + e)] { self.bx(s, "Wood", a, b, o, f, z, z + h, "btk") }
        self.bx(s, "Wood", uc - e + 0.45, uc + e - 0.45, o, f - 0.02, z + h - 0.1, z + h, "k");
        self.doors(s, uc, o, z, w - 1.1, h - 0.45, or(w > 4.0, 3, 2));
        let c = z + h;
        self.bx(s, "Belt", uc - e - 0.45, uc + e + 0.45, o, reach, c + 0.03, c + 0.38, "k");
        self.bx(s, "Spandrel", uc - e - 0.27, uc + e + 0.27, o, reach - 0.18, c + 0.38, c + 0.41, "k"); // its bronze roof inside a pale rim
        self.bx(s, "Wood", uc - e - 0.3, uc + e + 0.3, o, reach - 0.15, c - 0.05, c + 0.03, "tk");
        for i in 0..3 { let u = uc + (i as f64 - 1.0) * w * 0.3; self.bx(s, "Lamp", u - 0.16, u + 0.16, reach - 0.95, reach - 0.63, c - 0.09, c - 0.05, "t") }
        if rods { for u in [uc - e + 0.1, uc + e - 0.1] { self.bx(s, "Metal", u - 0.04, u + 0.04, -0.40, -0.32, c + 0.38, SOF, "bt") } }
        if steps && z > 0.2 { self.bx(s, "Stone", uc - e - 0.6, uc + e + 0.6, -0.05, 0.45, 0.0, z / 2.0, "bk") }
    }
    /// The shoulder a leg spreads into under the beam: from u, sg = which way, on = how far.
    fn shoulder(&mut self, s: &Side, a: f64, sg: f64, on: f64) {
        let (b, z0, f, k) = (a + sg * on, SOF - 1.9 * on.sqrt(), 0.0, -LD);
        self.tri(s, "Frame", [[a, f, z0], [b, f, SOF], [a, f, SOF]], sg < 0.0);
        if self.m.mid() { self.tri(s, "Frame", [[a, k, z0], [b, k, SOF], [a, k, SOF]], sg > 0.0) }
        let mut q = [[a, f, z0], [a, k, z0], [b, k, SOF], [b, f, SOF]];
        if sg < 0.0 { q.reverse() }
        self.quad(s, "Frame", q);
    }
    /// A broad leg with splayed shoulders on a stone foot.
    fn leg(&mut self, s: &Side, u: f64, flares: [bool; 2]) {
        let (hw, pz) = (LW / 2.0, self.pz);
        self.bx(s, "Frame", u - hw, u + hw, -LD, 0.0, pz, SOF, "bt");
        if self.m.mid() { self.bx(s, "Pave", u - hw - 0.09, u + hw + 0.09, -LD - 0.09, 0.09, pz, pz + 0.5, "b") }
        for (sg, on) in [(-1.0, flares[0]), (1.0, flares[1])] { if on { self.shoulder(s, u + sg * hw, sg, 1.0) } }
    }
    /// A lit window display between a and b: shelves, a clothes rail, or cafe tables under lamps.
    #[allow(clippy::too_many_arguments)]
    fn goods(&mut self, s: &Side, a: f64, b: f64, o: f64, z: f64, kind: usize) {
        if !self.m.near() { return }
        let w = b - a;
        self.r = Dice::at(s.p(a, o, z));
        match kind {
            0 => {
                for h in [0.62, 1.28] {
                    self.bx(s, "Wood", a + 0.1, b - 0.1, o, o + 0.3, z + h, z + h + 0.06, "k");
                    let mut u = a + 0.25;
                    while u < b - 0.4 {
                        let (q, t) = (0.16 + 0.2 * self.rnd(), 0.2 + 0.28 * self.rnd());
                        let mat = ["Accent", "Frame", "Wood", "Soil"][self.r.below(4)];
                        self.bx(s, mat, u, u + q, o + 0.04, o + 0.24, z + h + 0.06, z + h + 0.06 + t, "bk");
                        u += q + 0.1 + 0.25 * self.rnd();
                    }
                }
                let n = ri(w / 1.3);
                for i in 0..n { let u = a + w * (i as f64 + 0.5) / n as f64; self.bx(s, or(i % 2 == 0, "Wood", "Accent"), u - 0.28, u + 0.28, o, o + 0.3, z, z + 0.34 + 0.12 * (i % 2) as f64, "bk") }
            }
            1 => {
                self.bx(s, "Metal", a + 0.2, b - 0.2, o + 0.12, o + 0.17, z + 1.75, z + 1.8, "");
                let mut u = a + 0.35;
                while u < b - 0.5 {
                    let q = 0.22 + 0.1 * self.rnd();
                    let mat = ["Accent", "Belt", "Soil", "Wood"][self.r.below(4)];
                    let low = 0.75 - 0.25 * self.rnd();
                    self.bx(s, mat, u, u + q, o + 0.05, o + 0.24, z + low, z + 1.74, "k");
                    u += q + 0.09 + or(self.rnd() < 0.25, 0.5, 0.0);
                }
                self.bx(s, "Wood", a + 0.3, a + 1.3f64.min(w * 0.45), o, o + 0.32, z, z + 0.3, "bk");
            }
            _ => {
                let n = ri(w / 1.7);
                for i in 0..n {
                    let u = a + w * (i as f64 + 0.5) / n as f64;
                    self.bx(s, "Wood", u - 0.55, u + 0.55, o + 0.02, o + 0.32, z + 0.66, z + 0.73, "k");
                    self.bx(s, "Metal", u - 0.05, u + 0.05, o + 0.12, o + 0.2, z, z + 0.66, "btk");
                    let p = s.xy(u - 0.2, o + 0.18);
                    self.bush(p[0], p[1], z + 0.73, 0.16, 0.42);
                    self.bx(s, "Accent", u + 0.1, u + 0.34, o + 0.08, o + 0.26, z + 0.73, z + 0.95, "bk");
                    self.bx(s, "Metal", u - 0.02, u + 0.02, o + 0.14, o + 0.18, z + 1.6, z + 2.2, "bt");
                    self.bx(s, "Accent", u - 0.17, u + 0.17, o + 0.04, o + 0.3, z + 1.42, z + 1.62, "");
                }
            }
        }
    }
    /// Tells the game where a tenant's name goes.
    fn board(&mut self, s: &Side, u: f64, o: f64, z: f64, w: f64, h: f64) {
        let p = s.xy(u, o);
        if w >= 1.6 { self.boards.push(Board { x: p[0], y: p[1], z, face: s.o[1].atan2(s.o[0]), w, h }) }
    }
    /// One shop between two legs: a door to one side, a wide lit window on a sill, a sign board, sometimes an awning.
    #[allow(clippy::too_many_arguments)]
    fn shop(&mut self, s: &Side, a: f64, b: f64, o: f64, left: bool, door: bool) {
        let c = self.shopn;
        self.shopn += 1;
        let (z, w) = (self.pz, b - a);
        let (hue, cloth) = [("Wood", "Accent"), ("Metal", "Accent"), ("Accent", "Wood"), ("Accent", "Accent")][c % 4];
        self.glazing(s, a, b, o, z, SOF, (w / ri(w / 1.6) as f64).max(1.2), "Lobby", &[5.0]);
        let (dw, mut u0, mut u1) = (1.35, a + 0.1, b - 0.1);
        if door {
            let dc = or(left, a + 0.25 + dw / 2.0, b - 0.25 - dw / 2.0);
            self.doors(s, dc, o + 0.2, z, dw, 2.35, 1);
            if s.o[0] > 0.5 || s.o[1] < -0.5 { self.doors.push(s.xy(dc, o + 0.25)) } // the two streets only
            self.bx(s, "Metal", dc - dw / 2.0 - 0.08, dc + dw / 2.0 + 0.08, o + 0.1, o + 0.4, z + 2.51, z + 2.8, "k");
            self.bx(s, "Pave", dc - dw / 2.0, dc + dw / 2.0, o + 0.2, o + 0.95, z, z + 0.03, "bk");
            if left { u0 = dc + dw / 2.0 + 0.12 } else { u1 = dc - dw / 2.0 - 0.12 }
        }
        let (zs, zt, f) = (z + 0.5, z + 2.72, o + 0.72);
        self.bx(s, "Stone", u0, u1, o, f + 0.06, z, zs, "bk");
        self.quad(s, "Display", [[u0, o + 0.21, zs], [u1, o + 0.21, zs], [u1, o + 0.21, zt], [u0, o + 0.21, zt]]);
        if self.m.mid() { self.bx(s, "Metal", u0, u1, o, f, zt, zt + 0.1, "k") }
        self.bx(s, "Lamp", u0 + 0.2, u1 - 0.2, o + 0.3, o + 0.42, zt - 0.05, zt, "t");
        let k = ri((u1 - u0) / 2.3);
        for i in 0..or(self.m.mid(), k + 1, 0) {
            let (u, inner) = (u0 + (u1 - u0) * i as f64 / k as f64, 0 < i && i < k);
            let e = or(inner, 0.05, 0.09);
            self.bx(s, "Metal", u0.max(u - e), u1.min(u + e), or(inner, f - 0.1, o), f, zs, zt, "bt");
        }
        self.bx(s, "Metal", u0, u1, f - 0.1, f, zs, zs + 0.07, "bk");
        self.goods(s, u0 + 0.1, u1 - 0.1, o + 0.24, zs, c % 3);
        let (y0, y1) = (z + 2.84, z + 3.62);
        self.bx(s, hue, a + 0.08, b - 0.08, o, f + 0.04, y0, y1, "k");
        self.bx(s, "Belt", a + 0.04, b - 0.04, o, f + 0.12, y1, y1 + 0.12, "k");
        self.board(s, (a + b) / 2.0, f + 0.04, (y0 + y1) / 2.0, w - 0.16, y1 - y0);
        if !cloth.is_empty() {
            let (u0, u1, zt, zb, i0, i1) = (a + 0.14, b - 0.14, y0 - 0.02, z + 2.28, f + 0.05, 1.15);
            self.quad(s, cloth, [[u0, i1, zb], [u1, i1, zb], [u1, i0, zt], [u0, i0, zt]]);
            if self.m.mid() { self.quad(s, cloth, [[u0, i0, zt - 0.05], [u1, i0, zt - 0.05], [u1, i1 - 0.04, zb - 0.05], [u0, i1 - 0.04, zb - 0.05]]) }
            self.bx(s, cloth, u0, u1, i1 - 0.04, i1, zb - 0.26, zb, "t");
            for (u, right) in [(u0, false), (u1, true)] {
                let t = [[u, i0, zt], [u, i0, zb], [u, i1, zb]];
                self.tri(s, cloth, t, right);
                let e = or(right, -0.03, 0.03);
                if self.m.near() { self.tri(s, cloth, t.map(|q| [q[0] + e, q[1], q[2]]), !right) }
            }
        } else {
            for i in 0..3 {
                let u = a + w * (i as f64 + 0.5) / 3.0;
                self.bx(s, "Metal", u - 0.03, u + 0.03, f + 0.1, f + 0.42, y1 + 0.06, y1 + 0.11, "");
                self.bx(s, "Metal", u - 0.09, u + 0.09, f + 0.3, f + 0.46, y1 + 0.02, y1 + 0.13, "");
            }
        }
    }
    /// The shop on the street corner turns it at 45 degrees behind the free standing leg, with its door in the slant.
    fn cornershop(&mut self, a: &Side, b: &Side, o: f64) {
        let (p, q) = (a.xy(a.l - CH, o), b.xy(CH, o));
        let l = (q[0] - p[0]).hypot(q[1] - p[1]);
        let d = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
        let s = Side { a: p, d, o: [d[1], -d[0]], l };
        let (z, w) = (self.pz, 1.9f64.min(l - 0.7));
        self.glazing(&s, 0.0, l, 0.0, z, SOF, l / 2.0, "Lobby", &[5.0]);
        self.doors(&s, l / 2.0, 0.2, z, w, 2.45, 2);
        for (a, b) in [(0.0, l / 2.0 - w / 2.0 - 0.09), (l / 2.0 + w / 2.0 + 0.09, l)] { self.bx(&s, "Wood", a, b, 0.0, 0.34, z, z + 2.84, "btk") }
        self.bx(&s, "Metal", l / 2.0 - 1.05, l / 2.0 + 1.05, 0.1, 0.4, z + 2.61, z + 2.84, "k");
        self.bx(&s, "Accent", 0.0, l, 0.0, 0.76, z + 2.84, z + 3.62, "k");
        self.bx(&s, "Belt", 0.0, l, 0.0, 0.84, z + 3.62, z + 3.74, "k");
        self.board(&s, l / 2.0, 0.76, z + 3.23, l, 0.78);
        self.doors.push(s.xy(l / 2.0, 0.25));
    }
    /// The street level under a block: r = its plan, entr = the portal of the entrance on the south and the east side,
    /// back = the sides that face the slot between two slabs.
    fn ground(&mut self, r: R4, nb: [usize; 2], entr: [Option<usize>; 2], back: &[usize]) {
        let ss = sides(r);
        let (g, pz, hw) = (self.street, self.pz, LW / 2.0);
        // the middles of the legs along a wall of n bays: a portal of three bays is that much wider
        let stand = |l: f64, n: usize| {
            let lg = legs(n);
            let tot = l - LW * lg.len() as f64;
            let mut x = vec![hw];
            for w in lg.windows(2) { x.push(x[x.len() - 1] + LW + tot * (w[1] - w[0]) as f64 / n as f64) }
            x
        };
        // how far the glass sits back; the lobby reaches at least as far as the porch in front of it, whose back is open
        let mut depth = or(g == 1, cl((span(r)[0].min(span(r)[1]) - 2.6) / 2.0, 1.3, 2.9), 1.35);
        for k in 0..2 { if let (1, Some(e)) = (g, entr[k]) {
            let (l, x) = (ss[k].l, stand(ss[k].l, nb[k]));
            let (c, h) = ((x[e] + x[e + 1]) / 2.0, 5f64.min(x[e + 1] - x[e] - LW - 1.2) / 2.0);
            depth = depth.min((c - h).min(l - c - h) - 0.05).max(1.3);
        } }
        self.flat("Belt", inset(r, -self.beam), SOF, false);
        for (k, s) in ss.iter().enumerate() {
            let (n, lg) = (nb[k % 2], legs(nb[k % 2]));
            let (p, np) = (s.l / n as f64, lg.len() - 1);
            let x = stand(s.l, n);
            let fl = |i: usize| lg[i + 1] - lg[i] != 1;
            for (i, &j) in lg.iter().enumerate() {
                if j == 0 { self.leg(s, hw, [false, fl(0)]) } // corner legs: the next side starts from the same square
                else if j == n { if fl(i - 1) { self.shoulder(s, s.l - LD, -1.0, 1.0) } }
                else { self.leg(s, x[i], [fl(i - 1), fl(i)]) }
                if (k < 2 || g == 2) && 0 < j && j < n { self.lamp(s, x[i], 0.0, pz + 2.7) }
            }
            let ports: Vec<V2> = (0..np).map(|i| [x[i] + hw, x[i + 1] - hw]).collect();
            let turn = g == 2 && !back.contains(&0) && !back.contains(&1) && legs(nb[0]).len() > 2 && legs(nb[1]).len() > 2;
            let e = if k < 2 { entr[k] } else { None };
            let behind = back.contains(&k);
            if g == 1 {
                if !behind { for i in 0..n { let u = (i as f64 + 0.5) * p; self.bx(s, "Lamp", u - 0.22, u + 0.22, -2.25, -1.81, SOF - 0.07, SOF, "t") } }
                self.glazing(s, depth, s.l - depth, -depth, pz, SOF, p / 2.0, "Lobby", &[pz + 3.45]);
                for (i, &[a, b]) in ports.iter().enumerate() {
                    if Some(i) == e {
                        self.entrance(s, (a + b) / 2.0, -depth, 5f64.min(b - a - 1.2), 1.4, true, true);
                        if b - a > 8.5 { for (u0, u1) in [(a + 0.45, a + 2.4), (b - 2.4, b - 0.45)] { self.planter(s.plan(u0, -0.95, u1, -0.12), pz, 0.6, "Stone", 0.95, 0.9) } }
                    } else if b - a > 2.0 && !behind { self.planter(s.plan(a + 0.45, -0.95, b - 0.45, -0.12), pz, 0.6, "Stone", 0.95, 0.9) }
                }
            } else if g == 2 {
                for (i, &[a, b]) in ports.iter().enumerate() {
                    let c = (a + b) / 2.0;
                    if behind { self.glazing(s, a, b, -depth, pz, SOF, p / 2.0, "Lobby", &[pz + 3.45]); continue }
                    if Some(i) == e && b - a <= 8.5 {
                        self.glazing(s, a, b, -depth, pz, SOF, p / 2.0, "Lobby", &[pz + 3.45]);
                        self.entrance(s, c, -depth, 3.8f64.min(b - a - 0.6), 1.4, true, true);
                    } else if Some(i) == e {
                        let w = 2.3;
                        self.glazing(s, c - w, c + w, -depth, pz, SOF, 1.5, "Lobby", &[pz + 3.45]);
                        self.entrance(s, c, -depth, 3.6, 1.4, true, true);
                        for u in [c - w, c + w] { self.bx(s, "Frame", u - 0.2, u + 0.2, -LD - 0.2, -0.35, pz, SOF, "bt") }
                        self.shop(s, a, c - w - 0.2, -depth, true, true);
                        self.shop(s, c + w + 0.2, b, -depth, false, true);
                    } else {
                        let (mut a, mut b, mut door) = (a, b, true);
                        if turn && k == 0 && i == np - 1 { b = s.l - CH; door = false }
                        if turn && k == 1 && i == 0 { a = CH; door = false }
                        if b - a > 8.0 {
                            let c = (a + b) / 2.0;
                            self.bx(s, "Frame", c - 0.3, c + 0.3, -depth, -0.45, pz, SOF, "btk");
                            self.shop(s, a, c - 0.3, -depth, false, true);
                            self.shop(s, c + 0.3, b, -depth, true, true);
                        } else { self.shop(s, a, b, -depth, i % 2 == 0, door || b - a > 4.6) }
                    }
                }
                if turn && k == 0 { self.cornershop(s, &ss[1], -depth) }
                // the wall behind the legs
                for (i, &j) in lg.iter().enumerate() { if 0 < j && j < n { self.bx(s, "Frame", x[i] - hw, x[i] + hw, -depth - 0.05, -LD, pz, SOF, "btkf") } }
            }
        }
        if g == 3 { self.court(r) }
    }
    /// An open covered garden: a glass pavilion for the lobby, a timber ceiling, beds, trees, seats.
    fn court(&mut self, r: R4) {
        let ([w, d], pz) = (span(r), self.pz);
        for (k, s) in sides(or(d < 9.0, [r[0] + w * 0.22, r[1] + d * 0.34, r[2] - w * 0.22, r[3] - LD - 0.2], [r[0] + w * 0.22, r[1] + d * 0.46, r[2] - w * 0.30, r[3] - d * 0.14])).iter().enumerate() {
            self.glazing(s, 0.0, s.l, 0.0, pz, SOF, 1.9, "Lobby", &[pz + 3.1]);
            if k < 2 && s.l > 3.2 {
                self.doors(s, s.l * 0.5, 0.05, pz, 2.6, 2.7, 2);
                self.mains.push(s.xy(s.l * 0.5, 0.1));
                let e = 2.2f64.min(s.l / 2.0);
                self.bx(s, "Wood", s.l * 0.5 - e, s.l * 0.5 + e, 0.0, 1.3, pz + 2.95, pz + 3.15, "k");
            }
        }
        let k = round_even(d / 1.4) as usize;
        for i in 1..k { let y = r[1] + d * i as f64 / k as f64; self.cube("Wood", r[0] + LD + 0.3, y - 0.11, SOF - 0.28, r[2] - LD - 0.3, y + 0.11, SOF - 0.01, "t") }
        for b in [[r[0] + 1.7, r[1] + 1.7, r[0] + w * 0.40, r[1] + d * 0.30], [r[2] - w * 0.40, r[1] + 1.7, r[2] - 1.7, r[1] + d * 0.30], [r[2] - w * 0.22, r[1] + d * 0.42, r[2] - 1.7, r[3] - 1.7]] {
            if b[2] - b[0] < 0.9 || b[3] - b[1] < 0.9 { continue }
            self.cube("Stone", b[0], b[1], pz, b[2], b[3], pz + 0.45, "b");
            self.flat("Soil", inset(b, 0.2), pz + 0.48, true);
            let [lx, ly] = span(b);
            let (a, c) = (ri(lx / 1.7), ri(ly / 1.7));
            if !self.m.mid() { self.cube("Green", b[0] + 0.2, b[1] + 0.2, pz, b[2] - 0.2, b[3] - 0.2, pz + 1.1, "b") }
            for i in 0..a { for j in 0..c {
                self.seed(b[0] + i as f64, b[1] + j as f64, pz);
                let (e, f) = (self.rnd(), self.rnd());
                self.bush(b[0] + lx * (i as f64 + 0.5) / a as f64, b[1] + ly * (j as f64 + 0.5) / c as f64, pz + 0.42, 0.75 + 0.2 * e, 0.5 + 0.6 * f);
            } }
            let k = or(lx.max(ly) > 5.0, 2, 1);
            for i in 0..k {
                let t = (i as f64 + 0.5) / k as f64;
                self.seed(b[0], b[1], i as f64);
                let h = 4.6 + 0.5 * self.rnd();
                self.tree(b[0] + lx * or(lx > ly, t, 0.5), b[1] + ly * or(ly >= lx, t, 0.5), pz + 0.4, h, 1.45);
            }
        }
        for e in [-0.27, 0.27] { self.bench((r[0] + r[2]) / 2.0 + w * e, r[1] + d * 0.30 + 0.75, pz, 2.6, true) } // beside the way in, not across it
        self.bench(r[2] - w * 0.22 - 0.7, (r[1] + r[3]) / 2.0 + d * 0.1, pz, 2.6, false);
    }
    /// Paving to the lot line with darker joints on the bay grid; trees and seats on the open corners.
    fn lot(&mut self, free: &[R4]) {
        let (w, d, pz) = (self.w, self.d, self.pz);
        let all = [-w / 2.0, -d / 2.0, w / 2.0, d / 2.0];
        self.cube("Stone", all[0], all[1], 0.0, all[2], all[3], pz, "b");
        for r in if self.street == 3 { vec![all] } else { free.to_vec() } {
            for i in 1..self.nx {
                let x = all[0] + i as f64 * self.px;
                if r[0] + 0.5 < x && x < r[2] - 0.5 { self.cube("Pave", x - 0.05, r[1] + 0.03, pz - 0.05, x + 0.05, r[3] - 0.03, pz + 0.025, "b") }
            }
            for j in 1..self.ny {
                let y = all[1] + j as f64 * self.py;
                if r[1] + 0.5 < y && y < r[3] - 0.5 { self.cube("Pave", r[0] + 0.03, y - 0.05, pz - 0.05, r[2] - 0.03, y + 0.05, pz + 0.02, "b") }
            }
        }
        for &r in free {
            let [lx, ly] = span(r);
            if lx.min(ly) < 1.5 { continue }
            let l = lx.max(ly);
            let (n, ax) = (ri(l / 7.8), lx >= ly);
            let q = l / n as f64;
            for i in 0..n {
                let t = (i as f64 + 0.5) * q;
                let c = or(ax, [r[0] + t, (r[1] + r[3]) / 2.0], [(r[0] + r[2]) / 2.0, r[1] + t]);
                let e = or(ax, [1.5, 0.8], [0.8, 1.5]);
                self.planter([c[0] - e[0], c[1] - e[1], c[0] + e[0], c[1] + e[1]], pz, 0.5, "Stone", 1.0, 0.6);
                self.seed(c[0], c[1], 1.0);
                let h = 5.0 + 0.6 * self.rnd();
                self.tree(c[0], c[1], pz + 0.45, h, 1.6);
                let b = t + q * 0.36;
                if (n > 1 || l > 6.0) && b < l - 1.2 { let p = or(ax, [r[0] + b, c[1]], [c[0], r[1] + b]); self.bench(p[0], p[1], pz, 2.0, ax) }
            }
        }
    }
    // ---------------------------------------------------------------- the three shapes
    fn grid(&self, b: [usize; 4]) -> R4 { let (x, y) = (-self.w / 2.0, -self.d / 2.0); [x + b[0] as f64 * self.px, y + b[1] as f64 * self.py, x + b[2] as f64 * self.px, y + b[3] as f64 * self.py] }
    fn blocks(&self, b: &[[usize; 4]], q: &[usize]) -> Vec<Block> { b.iter().zip(q).map(|(b, k)| (self.grid(*b), [b[2] - b[0], b[3] - b[1]], *k)).collect() }
    /// Two slabs slide past each other, a glazed recess one bay wide between them; the frame lines of the two are one
    /// floor apart; some frames slide half a bay and leave planted ledges.
    fn slabs(&mut self, up: usize) {
        let (hw, hd, px, py, pz) = (self.w / 2.0, self.d / 2.0, self.px, self.py, self.pz);
        let t: Vec<usize> = match up {
            14.. => [vec![2], threes(up - 6), vec![4]].concat(),
            0..=2 => vec![up],
            4 => vec![2, 2],
            _ => { let mut v = vec![3]; v.resize(1 + ((up - 3) / 2).saturating_sub(1 - up % 2), 2); if up % 2 == 0 { v.push(3) } v }
        };
        let mut q = if up == 4 { vec![3] } else if up > 13 { vec![3; ri(up as f64 * 0.19)] } else { [&[2], &t[1..]].concat() };
        while q.len() > 1 && q.iter().sum::<usize>() as f64 > or(up > 8, 0.68, 0.76) * up as f64 { q.pop(); }
        if up < 3 { q = vec![1] }
        let mb = (self.ny - 1) / 2;
        let (d2, nb, h) = (mb as f64 * py, [self.nx - 1, mb], px / 2.0);
        let a = [-hw, -hd, hw - px, -hd + d2];
        let b = [-hw + px, hd - d2, hw, hd];
        let slab = |r: R4, n: usize, (a, b): (usize, usize), dx: f64| -> Vec<Block> { [(r, a), ([r[0] + dx, r[1], r[2] + dx, r[3]], b - a), (r, n - b)].into_iter().filter(|x| x.1 > 0).map(|(r, k)| (r, nb, k)).collect() };
        let run = |n: usize, f: f64| if n < 2 { (n, n) } else if n == 2 { (1, 2) } else { let a = ri(n as f64 * f); (a, n.min(a + or(n > 5, 2, 1))) };
        let zs = self.body(&slab(a, q.len(), run(q.len(), 0.36), h), 0, Top::Tray, &q, |_, _| true);
        self.body(&slab(b, t.len(), run(t.len(), or(t.len() > 4, 0.55, 0.4)), -h), (t.len() > 2) as usize, or(t[t.len() - 1] > 1, Top::Crown, Top::Tray), &t, |_, _| false);
        // the recess
        let kx = (px / 2.0).max(hw - 2.0 * px).min(hw - px - 0.55); // its ends stay behind the piers of both slabs
        let ke = (REC + 0.02).min(d2 * 0.12 - 0.03); // how far it runs in behind a corner pier
        let k = [-kx, a[3] - ke, kx, b[1] + ke];
        let (g0, g1) = (ke, k[3] - k[1] - ke);
        let qs: usize = q.iter().sum();
        for s in [sides(k)[1], sides(k)[3]] {
            self.m.glass("Glass", s.xy(0.0, 0.0), s.xy(s.l, 0.0), BZ, zs, zs, 0.0, 0.0, None);
            self.m.glass("Lobby", s.xy(0.0, 0.0), s.xy(s.l, 0.0), pz, BZ, BZ, 0.0, 0.0, None);
            let n = (round_even((g1 - g0) / 1.3) as usize).max(2);
            for i in 1..n { let u = g0 + (g1 - g0) * i as f64 / n as f64; self.bx(&s, "Metal", u - 0.05, u + 0.05, 0.0, 0.12, pz, zs - 0.3, "btk") }
            for f in 0..qs { let z = BZ + f as f64 * FL; self.bx(&s, "Belt", 0.0, s.l, 0.0, 0.34, z - 0.30, z + 0.26, or(self.m.mid(), "klr", "kblr")) }
            let e = ke + PR + 0.02;
            self.bx(&s, "Belt", e, s.l - e, -0.42, 0.40, zs - 0.5, zs + PAR, "");
        }
        // its ends under the slabs, where the street floor is open or set far back
        for s in [sides(k)[0], sides(k)[2]] { self.m.glass("Lobby", s.xy(0.0, 0.0), s.xy(s.l, 0.0), pz, SOF, SOF, 0.0, 0.0, None) }
        self.flat("Stone", [k[0], a[3] + 0.1, k[2], b[1]], zs + 0.05, true);
        self.flat("Stone", [k[0], b[1], k[2], k[3]], zs + 0.05, true);
        let my = (k[1] + k[3]) / 2.0;
        self.planter([k[0] + 0.7, my - 0.6, k[2] - 0.7, my + 0.6], zs + 0.05, 0.5, "Stone", 1.2, 1.2);
        self.area += 2.0 * kx * py * (qs + 2) as f64;
        self.lot(&[[a[2], a[1], hw, b[1]], [-hw, a[3], b[0], hd]]);
        let s = sides(k)[1];
        self.entrance(&s, s.l / 2.0, 0.02, 3f64.min(py - 0.8), 1.75, pz > 0.2, false);
        if self.street == 1 { self.bx(&s, "Stone", s.l / 2.0 - 1.4, s.l / 2.0 + 1.4, 1.02, 1.9, pz, pz + 0.02, "bk") }
        self.ground(a, nb, [Some((legs(self.nx - 1).len() - 1) / 2), None], &[2]);
        self.ground(b, nb, [None, None], &[0]);
    }
    /// One body that steps back on the south and east fronts, a deep step half way up.
    fn shoulders(&mut self, up: usize) {
        let (nx, ny, s) = (self.nx, self.ny, sizes(up));
        // no block gets thinner than LEAST: on small lots the upper steps are fewer
        let keep = |n: usize, p: f64, cut: usize| cut.min(n - ((LEAST / p).ceil() as usize).clamp(1, n));
        let (east, south) = (|k| nx - keep(nx, self.px, k), |k| keep(ny, self.py, k));
        let mut st = vec![[0, 0, nx, ny], [0, south(1), east(1), ny], [0, south(or(ny >= 8, 3, 2)), east(1), ny], [0, south(ny / 2), east(2), ny]];
        if s.len() < 6 { st.remove(2); } // low buildings: two steps, the second one deep
        st.dedup();
        let q = if s.len() == 1 { st.truncate(2); vec![0, 1] } else { split(s.len(), match (st.len(), s.len()) { (4, 8..) => &[5, 2, 2, 1], (4, _) => &[3, 1, 1, 1], (3, 6..) => &[3, 2, 2], (3, _) => &[2, 1, 1], _ => &[2, 1] }) };
        let b = self.blocks(&st, &q);
        self.body(&b, 0, or(s[s.len() - 1] > 1, Top::Open, Top::Tray), &s, |b, _| b == 0);
        self.lot(&[]);
        let all = self.grid([0, 0, nx, ny]);
        self.ground(all, [nx, ny], [Some(or(nx % 4 > 0, nx / 4, 0)), Some(ny / 4)], &[]);
    }
    /// Blocks of whole frame groups, each shifted against the one below by whole bays.
    fn stacked(&mut self, up: usize) {
        let (nx, ny, s) = (self.nx, self.ny, sizes(up));
        let mut b = [[0, 0, nx - 1, ny - 1], [1, 1, nx, ny], [0, 0, nx - 1, ny - 1], [1, or(ny > 5, 2, 1), nx, ny], [0, 1, nx - 1, ny - 1]];
        // on a narrow lot a block takes the whole width and slides one way only, or it would hang by a corner
        if nx == 3 { for q in &mut b { (q[0], q[2]) = (0, nx) } }
        let m = match s.len() { 0..=2 => 2, 3..=5 => 3, 6 => 4, _ => 5 };
        let q = if s.len() == 1 { vec![0, 1] } else { split(s.len(), if m == 3 { &[3, 2, 3] } else { &[2, 3, 2, 2, 1][..m] }) };
        let st = self.blocks(&b[..m], &q);
        self.body(&st, 0, Top::Tray, &s, |b, _| b % 2 == 0);
        let (f, n) = (st[0].0, st[0].1);
        self.lot(&[[f[2], -self.d / 2.0, self.w / 2.0, self.d / 2.0], [-self.w / 2.0, f[3], f[2], self.d / 2.0]]);
        self.ground(f, n, [Some((legs(n[0]).len() - 1) / 2), Some((legs(n[1]).len() - 1) / 2)], &[]);
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let turned = lot.w > lot.d * 1.08;
    let (w, d) = or(turned, (lot.d, lot.w), (lot.w, lot.d));
    let up = (lot.floors as usize).saturating_sub(2).max(1);
    let odd = |v: f64| (2 * ((v - 1.0) / 2.0 + 0.5) as usize + 1).max(3);
    let (nx, ny) = match lot.shape {
        2 => (((2.0 * round_even(w / 7.8)) as usize).max(4), ((2.0 * round_even(d / 7.8)) as usize).max(4)),
        1 => { let mut b = 2; for m in [3, 4, 6, 8, 10, 12] { let far = |m: usize| (d / (2.0 * m as f64 + 1.0) - 3.8).abs(); if far(m) < far(b) { b = m } } (odd(w / 3.6), 2 * b + 1) }
        _ => (odd(w / 3.6), odd(d / 3.6)), // an odd grid: the blocks inside it are one bay less, so their portals come out equal
    };
    m.soft.push("Green".into());
    let mut b = B { m, r: Dice(7), w, d, nx, ny, px: w / nx as f64, py: d / ny as f64, street: lot.ground, pz: or(lot.ground == 1, 0.30, 0.15), area: 0.0, trays: vec![], shopn: 0, mains: vec![], doors: vec![], boards: vec![], beam: PR + 0.06 };
    match lot.shape { 1 => b.slabs(up), 2 => b.shoulders(up), _ => b.stacked(up) }
    let (area, mut trays, pave, mut mains, mut doors, mut boards) = (b.area, b.trays, b.pz, b.mains, b.doors, b.boards);
    if turned {
        // swap x and y round: the south east corner stays where it is
        for q in &m.polys {
            let r = q.first as usize..(q.first + q.n) as usize;
            for p in &mut m.pts[r.clone()] { *p = [-p[1], -p[0], p[2]] }
            m.pts[r.clone()].reverse();
            m.uv[r].reverse();
        }
        for t in &mut trays { *t = Tray { x0: -t.y1, y0: -t.x1, x1: -t.y0, y1: -t.x0, z: t.z } }
        for p in mains.iter_mut().chain(&mut doors) { *p = [-p[1], -p[0]] }
        for b in &mut boards { let (s, c) = b.face.sin_cos(); *b = Board { x: -b.y, y: -b.x, face: (-c).atan2(-s), ..*b } }
    }
    mains.sort_by(|a, b| a[1].total_cmp(&b[1])); // the one on the south street is the main one
    mains.append(&mut doors);
    Info { area, trays, pave, doors: mains, boards, eaves: 0.0 }
}
