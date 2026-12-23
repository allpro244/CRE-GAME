//! MAIN STREET SHOPS, after the brick shop rows of American main streets, 1880 to 1930 (Galena, Port Townsend,
//! Saratoga Springs). SHAPE 1 a row of separate fronts, 2 a corner block with a turret, 3 an arcade with a glass roofed
//! passage. GROUND 1 shopfronts, 2 cafe, 3 porch. A low building: it finishes every roof itself and lists no free one.
//!
//! Everything is drawn on walls in their own coordinates (`Wall`): u along the wall, o outward, z up. The first half of
//! this file is the kit (openings, cornices, awnings, shopfronts, what stands on roofs), the second half the three plans.
use crate::mesh::*;
use crate::pyrand::Rand;
use crate::{Board, Info, Lot};
use std::f64::consts::PI;

const PV: f64 = 0.12; // top of the paving
const ZS: f64 = 3.3; // head of the shopfronts
const GH: f64 = 4.25; // first floor
const FL: f64 = 3.55;
type Mt = &'static str;

/// One wall in plan: where it starts, which way it runs, which way it looks.
#[derive(Clone, Copy)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall {
    fn new(a: V2, d: V2) -> Wall { Wall { a, d, o: [d[1], -d[0]] } }
    fn from(a: V2, b: V2) -> (Wall, f64) { let l = (b[0] - a[0]).hypot(b[1] - a[1]); (Wall::new(a, [(b[0] - a[0]) / l, (b[1] - a[1]) / l]), l) }
    fn at(&self, u: f64, o: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o, z] }
    /// a direction (along, out, up) in the building's own metres
    fn dir(&self, n: V3) -> V3 { [self.d[0] * n[0] + self.o[0] * n[1], self.d[1] * n[0] + self.o[1] * n[1], n[2]] }
    /// the same wall seen from `o` metres further out
    fn go(&self, o: f64) -> Wall { let p = self.at(0.0, o, 0.0); Wall::new([p[0], p[1]], self.d) }
}
/// One opening in a stretch of wall. `mull` -1: as many bars as its head calls for; `k` 0: as many corners as its arch needs.
#[derive(Clone, Copy)]
struct Win { a: f64, b: f64, zb: f64, zs: f64, rise: f64, rec: f64, head: Mt, mull: i32, sill: bool, k: usize, rail: bool, stile: bool, fill: Mt }
fn win(a: f64, b: f64, zb: f64, zs: f64, rise: f64) -> Win { Win { a, b, zb, zs, rise, rec: 0.26, head: "ring", mull: -1, sill: true, k: 0, rail: true, stile: true, fill: "" } }
/// A plain window of the side streets: a thin arched label, no stiles.
fn thin(a: f64, b: f64, zb: f64, zs: f64, rise: f64) -> Win { Win { head: "thin", k: 3, stile: false, ..win(a, b, zb, zs, rise) } }
struct Cornice<'a> { pr: f64, h: f64, back: f64, step: f64, e0: f64, e1: f64, breaks: &'a [f64], lining: Mt }
const CORNICE: Cornice = Cornice { pr: 0.55, h: 0.8, back: -0.4, step: 0.85, e0: 0.0, e1: 0.0, breaks: &[], lining: "" };
/// The ground floor of one shop.
#[derive(Clone, Copy)]
struct Shop { gh: f64, door: Option<f64>, board: Mt, aw: f64, cafe: Option<bool>, pw: f64, porch: bool, cap: V2, lamps: u8, sid: usize, po: f64, co: [bool; 2], hang: bool, cl: [bool; 2] }
const SHOPF: Shop = Shop { gh: GH, door: None, board: "Frame", aw: 1.35, cafe: None, pw: 0.5, porch: false, cap: [0.0; 2], lamps: 2, sid: 0, po: 0.1, co: [false; 2], hang: true, cl: [false; 2] };
#[derive(Clone, Copy)]
struct House { sid: usize, x0: f64, x1: f64, t: usize, mat: Mt, rr: f64, gh: f64, nf: usize, nw: usize, r: f64, g: usize, ym: f64, k: [Mt; 2], cafe: Option<bool>, rp: f64, pt: f64 }

const SHOPS: [Mt; 4] = ["hats", "loaves", "books", "bottles"]; // what lies in each shop's window
const CLOTH: [(Mt, Mt); 3] = [("Canvas", "Trim"), ("Canvas", ""), ("Accent", "Trim")];
const BRICKS: [Mt; 3] = ["BrickA", "BrickB", "BrickC"];
fn dark(m: &str) -> Mt { match m { "BrickA" => "DarkA", "BrickB" => "DarkB", _ => "DarkC" } }
fn glyph(c: char) -> Mt {
    match c {
        'A' => "LRtm", 'B' => "Ltmbuv", 'C' => "Ltb", 'D' => "Ltbd", 'E' => "Ltmb", 'F' => "Ltm", 'H' => "LRm", 'I' => "c", 'K' => "LKk", 'L' => "Lb", 'M' => "LRwW",
        'N' => "LRn", 'O' => "LRtb", 'P' => "Ltmx", 'R' => "Ltmxk", 'S' => "TMBpq", 'T' => "Tc", 'U' => "LRb", 'Y' => "yYs", _ => "",
    }
}
fn rnd0(v: f64, lo: f64) -> usize { round_even(v).max(lo) as usize }
fn split(a: f64, b: f64, ws: &[f64]) -> Vec<(f64, f64)> {
    let s: f64 = ws.iter().sum();
    let mut x = a;
    ws.iter().map(|w| { let y = x + (b - a) * w / s; let r = (x, y); x = y; r }).collect()
}
fn floors_z(gh: f64, r: f64, nf: usize) -> Vec<f64> { if nf > 1 { let mut z = vec![0.0, gh]; z.extend((1..nf).map(|k| gh + (r - gh) * k as f64 / (nf - 1) as f64)); z } else { vec![0.0, r] } }
fn signbays(first: usize, n: usize, p: f64) -> Option<usize> { if n >= 2 && 2.0 * p > 5.6 { Some(first + (n - 2) / 2) } else { None } }
/// Points of a circular arch from the left spring to the right one.
fn arc(a: f64, b: f64, zs: f64, rise: f64, k: usize) -> Vec<V2> {
    if rise < 0.02 { return vec![[a, zs], [b, zs]] }
    let h = (b - a) / 2.0;
    let r = (h * h + rise * rise) / (2.0 * rise);
    let (t, m) = (2.0 * (rise / h).atan(), (a + b) / 2.0);
    (0..=k).map(|i| { let q = -t + 2.0 * t * i as f64 / k as f64; [m + r * q.sin(), zs + rise - r + r * q.cos()] }).collect()
}
/// An open line of wall corners moved out by `dep` (outside on the right).
fn offset(p: &[V2], dep: f64) -> Vec<V2> {
    let n: Vec<V2> = p.windows(2).map(|w| Wall::from(w[0], w[1]).0.o).collect();
    (0..p.len()).map(|i| { let (a, b) = (n[i.max(1) - 1], n[i.min(n.len() - 1)]); let s = [a[0] + b[0], a[1] + b[1]]; let k = 2.0 / (s[0] * s[0] + s[1] * s[1]); [p[i][0] + s[0] * k * dep, p[i][1] + s[1] * k * dep] }).collect()
}

struct B<'a> { m: &'a mut Mesh, rnd: Rand, w: f64, d: f64, n: usize, sh: u8, gr: u8, strip: f64, side: f64, x0: f64, x1: f64, y0: f64, y1: f64, area: f64, lite: bool, bare: bool, mute: bool, bay: f64, own: Mt, info: Info }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, sh, gr) = (lot.w, lot.d, lot.shape, lot.ground);
    m.soft.push("Green".into());
    let strip = if lot.raised { 0.35 } else { [0.95, 2.45, 2.15][gr as usize - 1] };
    let mut side: f64 = if sh == 2 && gr > 1 { strip } else { 0.8 };
    if sh == 2 && gr > 1 { side = side.min(w * 0.13).min(if gr == 3 { 2.15 } else { 1.95 }) }
    let mut b = B { m, rnd: Rand::new(7), w, d, n: lot.floors.max(1) as usize, sh, gr, strip, side, x0: -w / 2.0 + 0.35, x1: w / 2.0 - side, y0: -d / 2.0 + strip, y1: d / 2.0 - 0.35, area: 0.0, lite: w < 14.0, bare: false, mute: false, bay: 4.3, own: "BrickB", info: Info::default() };
    // paving to the lot line, and the kerb stones
    b.m.bx("Paving", -w / 2.0, -d / 2.0, 0.0, w / 2.0, d / 2.0, PV, "b");
    for (x0, y0, x1, y1) in [(-w / 2.0, -d / 2.0, w / 2.0, -d / 2.0 + 0.28), (w / 2.0 - 0.28, -d / 2.0 + 0.28, w / 2.0, d / 2.0)] { if b.m.l == 2 { b.flat("Trim", x0, y0, x1, y1, PV + 0.08) } else { b.m.bx("Trim", x0, y0, PV - 0.02, x1, y1, PV + 0.025, "b") } }
    if sh == 2 { b.corner() } else { b.row() }
    b.info.area = b.area;
    b.info.pave = PV;
    b.info.foot = crate::Foot { floors: 1, z: GH, each: FL };
    std::mem::take(&mut b.info)
}

#[allow(clippy::too_many_arguments)]
impl B<'_> {
    // ------------------------------------------------------------------ drawing on a wall
    /// A flat face that looks towards `n`, whichever way its corners run.
    fn face(&mut self, mat: &str, pts: &[V3], n: V3) { self.face_uv(mat, pts, n, None, [0.0; 2]) }
    fn face_uv(&mut self, mat: &str, pts: &[V3], n: V3, uv: Option<&[V2]>, uv2: V2) {
        let mut s = [0.0; 3];
        for i in 1..pts.len() - 1 { s = add(s, cross(sub(pts[i], pts[0]), sub(pts[i + 1], pts[0]))) }
        let back = dot(s, n) < 0.0;
        let p: Vec<V3> = if back { pts.iter().rev().copied().collect() } else { pts.to_vec() };
        match uv {
            Some(u) => { let u: Vec<V2> = if back { u.iter().rev().copied().collect() } else { u.to_vec() }; self.m.poly_uv(mat, &p, &u, uv2) }
            None => self.m.poly(mat, &p),
        }
    }
    fn bx(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, w.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    fn q(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        if self.bare && mat.starts_with("Brick") { return }
        if u1 - u0 > 0.002 && z1 - z0 > 0.002 { self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2]) }
    }
    fn f(&mut self, w: Wall, mat: &str, pts: &[V3], n: V3) { let p: Vec<V3> = pts.iter().map(|p| w.at(p[0], p[1], p[2])).collect(); self.face(mat, &p, w.dir(n)) }
    fn fu(&mut self, w: Wall, mat: &str, pts: &[V3], n: V3, uv: &[V2], uv2: V2) { let p: Vec<V3> = pts.iter().map(|p| w.at(p[0], p[1], p[2])).collect(); self.face_uv(mat, &p, w.dir(n), Some(uv), uv2) }
    /// A pane of any outline [(u,z)]; the floor lines of the game's glass are kept out of it.
    fn gl(&mut self, w: Wall, pts: &[V2], o: f64) {
        let (a, b, z) = (pts.iter().fold(f64::MAX, |s, p| s.min(p[0])), pts.iter().fold(f64::MIN, |s, p| s.max(p[0])), pts.iter().fold(f64::MAX, |s, p| s.min(p[1])));
        let (p, uv): (Vec<V3>, Vec<V2>) = pts.iter().map(|p| ([p[0], o, p[1]], [p[0] - a + 0.1, p[1] - z + 0.8])).unzip();
        self.fu(w, "Glass", &p, [0.0, 1.0, 0.0], &uv, [b - a + 0.2, 9.0])
    }
    /// The same box at every level, however thin it is (parapets, copings: without them a roof has no edge).
    fn keep(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        let l = std::mem::replace(&mut self.m.l, 0);
        self.bx(w, mat, u0, u1, o0, o1, z0, z1, skip);
        self.m.l = l
    }
    /// A band on a wall (a course, a plinth, a sill): from the middle distance its front and top, from afar one flat strip as tall as both look.
    fn band(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        match self.m.l {
            0 => self.bx(w, mat, u0, u1, o0, o1, z0, z1, skip),
            1 => if u1 - u0 > 4.0 { self.keep(w, mat, u0, u1, o0, o1, z0, z1, "kblr") } else { self.bx(w, mat, u0, u1, o0, o1, z0, z1, if skip == "kb" { skip } else { "kblr" }) }, // ("kb": both ends stand free)
            _ => { let h = z1 - z0 + o1 * 0.6; if h > 0.27 && !self.bare { self.q(w, mat, u0, u1, 0.06, z0, z0 + h) } }
        }
    }
    /// A pier of brick; from afar just the wall it stands on.
    fn pier(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64, skip: &str) { if self.m.l < 2 { self.bx(w, mat, u0, u1, 0.0, o, z0, z1, skip) } else { self.q(w, mat, u0, u1, 0.0, z0, z1) } }
    /// From afar a stretch of wall is one face of brick with a pale foot and a pale belt over the shops; what is drawn on
    /// it until `bare` is taken back adds only what stands on it.
    fn skin(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, z1: f64, gh: f64, foot: bool) {
        if self.m.l < 2 { return }
        self.bare = false;
        let k = if w.o[1] > 0.9 || (w.o[0] < -0.9 && self.sh != 2) { 0.08 } else { 0.22 }; // (no signs and no ledges on the yard and the blind side)
        self.q(w, mat, u0, u1, 0.0, PV, z1);
        if foot { self.q(w, "Trim", u0, u1, 0.08, PV, PV + 0.75) }
        self.f(w, "Cornice", &[[u0, 0.32, gh - 0.1], [u1, 0.32, gh - 0.1], [u1, 0.02, gh + k], [u0, 0.02, gh + k]], [0.0, 1.0, 1.0]); // (it leans back, so that it catches the sun as the ledge does)
        self.bare = true
    }
    /// A raised band between two outlines of equal length.
    fn curb(&mut self, w: Wall, mat: &str, i: &[V2], q: &[V2], o0: f64, o1: f64, inner: bool, ends: bool) {
        let near = self.m.near();
        for k in 0..i.len() - 1 {
            let (p, r, pp, rr) = (i[k], i[k + 1], q[k], q[k + 1]);
            self.f(w, mat, &[[p[0], o1, p[1]], [r[0], o1, r[1]], [rr[0], o1, rr[1]], [pp[0], o1, pp[1]]], [0.0, 1.0, 0.0]);
            let n = [pp[0] + rr[0] - p[0] - r[0], 0.0, pp[1] + rr[1] - p[1] - r[1]];
            if near || (self.m.mid() && o1 - o0 > 0.14) { self.f(w, mat, &[[pp[0], o0, pp[1]], [rr[0], o0, rr[1]], [rr[0], o1, rr[1]], [pp[0], o1, pp[1]]], n) }
            if inner && near { self.f(w, mat, &[[p[0], o0, p[1]], [r[0], o0, r[1]], [r[0], o1, r[1]], [p[0], o1, p[1]]], mul(n, -1.0)) }
        }
        if ends && near {
            let l = i.len();
            for (a, b) in [(0, 1), (l - 1, l - 2)] {
                let n = [i[a][0] - i[b][0], 0.0, i[a][1] - i[b][1]];
                self.f(w, mat, &[[i[a][0], o0, i[a][1]], [q[a][0], o0, q[a][1]], [q[a][0], o1, q[a][1]], [i[a][0], o1, i[a][1]]], n)
            }
        }
    }
    /// The raised label over an arched opening: `g` clear of it, `t` thick, `pr` proud, its legs `leg` long.
    fn hood(&mut self, w: Wall, a: f64, b: f64, zs: f64, rise: f64, k: usize, g: f64, t: f64, pr: f64, leg: f64, mat: &str, key: bool, inner: bool) {
        let h = (b - a) / 2.0;
        let r = (h * h + rise * rise) / (2.0 * rise);
        let c = [(a + b) / 2.0, zs + rise - r];
        let p = arc(a, b, zs, rise, k);
        let f = |e: f64| -> Vec<V2> { p.iter().map(|p| [c[0] + (p[0] - c[0]) * (1.0 + e / r), c[1] + (p[1] - c[1]) * (1.0 + e / r)]).collect() };
        let t = if self.m.l == 1 && pr < 0.14 { t + 0.14 } else { t }; // (for its top face, left out from afar)
        let (mut i, mut o) = (f(g), f(g + t));
        if leg > 0.0 {
            let l = i.len() - 1;
            let (z0, z1) = (i[0][1] - leg, i[l][1] - leg);
            i.insert(0, [i[0][0], z0]); i.push([i[l + 1][0], z1]);
            o.insert(0, [o[0][0], z0]); o.push([o[l + 1][0], z1]);
        }
        self.curb(w, mat, &i, &o, 0.0, pr, inner, true);
        if key && self.m.near() && !(self.lite && pr < 0.13) { let m = (a + b) / 2.0; self.bx(w, mat, m - 0.15, m + 0.15, 0.0, pr + 0.09, zs + rise - 0.02, zs + rise + g + t + 0.12, "k") }
    }
    /// One opening in a wall strip from z0 to z1.
    fn window(&mut self, w: Wall, mat: &str, x: Win, z0: f64, z1: f64) {
        let Win { a, b, zb, zs, rise, rec, head, .. } = x;
        let mull = if x.mull < 0 { if head == "thin" || (self.lite && head == "side") { 0 } else { 1 } } else { x.mull as usize };
        let (mut k, near) = (x.k, self.m.near());
        let stile = x.stile && !self.lite;
        let rec = if !near && rec < 0.4 { rec * 0.85 } else { rec }; // (the sash bars, left out from the middle distance, hide half of the reveal)
        if self.lite { k = (if k == 0 { 5 } else { k }).min(if rise < 1.0 { 5 } else { 8 }) }
        k = if rise > 0.02 { if k > 0 { k } else if rise > 0.3 { 6 } else { 4 } } else { 1 };
        if !near && rise > 0.02 { k = if rise > 1.0 { self.m.pick(k, 6, 6) } else { if rise > 0.3 { 4 } else { 2 } } }
        let p = arc(a, b, zs, rise, k);
        self.q(w, mat, a, b, 0.0, z0, zb);
        let mut top = vec![[a, 0.0, z1]];
        top.extend(p.iter().map(|p| [p[0], 0.0, p[1]]));
        top.push([b, 0.0, z1]);
        self.f(w, mat, &top, [0.0, 1.0, 0.0]);
        if near { for s in p.windows(2) {
            let (p, q) = (s[0], s[1]);
            self.f(w, mat, &[[p[0], 0.0, p[1]], [q[0], 0.0, q[1]], [q[0], -rec, q[1]], [p[0], -rec, p[1]]], [q[1] - p[1], 0.0, p[0] - q[0]])
        } }
        for (u, s) in [(a, 1.0), (b, -1.0)] { self.f(w, mat, &[[u, 0.0, zb], [u, 0.0, zs], [u, -rec, zs], [u, -rec, zb]], [s, 0.0, 0.0]) }
        let mut pane = vec![[a, zb], [b, zb]];
        pane.extend(p.iter().rev());
        if !x.fill.is_empty() {
            let f: Vec<V3> = pane.iter().map(|p| [p[0], -rec, p[1]]).collect();
            self.f(w, x.fill, &f, [0.0, 1.0, 0.0]);
            if near { self.hood(w, a, b, zs, rise, k, 0.0, 0.27, 0.05, 0.0, x.fill, false, false) }
            self.band(w, "Trim", a - 0.12, b + 0.12, -rec, 0.13, zb - 0.17, zb, "k");
            return;
        }
        self.gl(w, &pane, -rec);
        if near {
            for i in 1..=mull { let u = a + (b - a) * i as f64 / (mull + 1) as f64; self.bx(w, "Frame", u - 0.04, u + 0.04, -rec, -rec + 0.1, zb, zs + rise * if mull == 1 { 0.98 } else { 0.9 }, "kbt") }
            if stile { self.bx(w, "Frame", a, a + 0.08, -rec, -rec + 0.1, zb, zs, "kblt"); self.bx(w, "Frame", b - 0.08, b, -rec, -rec + 0.1, zb, zs, "kbrt") }
            if x.rail { let z = if rise > 0.3 { zs } else { zb + (zs - zb) * 0.52 }; self.bx(w, "Frame", a, b, -rec, -rec + 0.12, z - 0.05, z + 0.05, "klr") }
        }
        if x.sill { self.band(w, "Trim", a - 0.12, b + 0.12, -rec, 0.16, zb - 0.17, zb, "k") }
        else if zb > PV + 0.01 { self.f(w, "Trim", &[[a, 0.0, zb], [b, 0.0, zb], [b, -rec, zb], [a, -rec, zb]], [0.0, 0.0, 1.0]) } // a threshold
        match head {
            "ring" => self.hood(w, a, b, zs, rise, k, 0.05, 0.24, 0.13, 0.34, "Trim", true, true),
            "thin" => self.hood(w, a, b, zs, rise, k, 0.0, 0.2, 0.09, 0.0, "Trim", false, false),
            "side" => self.hood(w, a, b, zs, rise, k, 0.05, 0.22, 0.12, 0.0, "Trim", true, true),
            "arch" | "archk" => self.hood(w, a, b, zs, rise, k, 0.0, 0.27, 0.13, 0.0, "Trim", head == "archk", true),
            "cap" => { let z = zs + rise; self.band(w, "Trim", a - 0.12, b + 0.12, 0.0, 0.1, z + 0.02, z + 0.3, "k"); self.band(w, "Trim", a - 0.24, b + 0.24, 0.0, 0.26, z + 0.3, z + 0.42, "k") }
            _ => {}
        }
    }
    /// A stretch of wall with a row of openings. From afar: one face, with a dark pane and a pale head for each opening.
    fn wall(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, z0: f64, z1: f64, ops: &[Win]) {
        if self.m.l == 2 {
            self.q(w, mat, u0, u1, 0.0, z0, z1);
            for x in ops {
                let z = x.zs + x.rise * 0.72;
                if !x.fill.is_empty() { self.q(w, x.fill, x.a, x.b, 0.05, x.zb, z); continue }
                if x.rise > 0.8 && x.head != "none" {
                    // a great arch keeps its curve
                    let half = |a: f64, b: f64, zb: f64, r: f64| -> Vec<V2> { let mut p = vec![[a, zb], [b, zb]]; p.extend(arc(a, b, x.zs, r, 4).iter().rev()); p };
                    let f: Vec<V3> = half(x.a - 0.26, x.b + 0.26, x.zb - if x.sill { 0.28 } else { 0.0 }, x.rise + 0.28).iter().map(|p| [p[0], 0.05, p[1]]).collect();
                    self.f(w, "Trim", &f, [0.0, 1.0, 0.0]);
                    let g = half(x.a + 0.16, x.b - 0.16, x.zb + 0.12, x.rise - 0.16);
                    if self.gr == 3 && self.n > 2 { let f: Vec<V3> = g.iter().map(|p| [p[0], 0.12, p[1]]).collect(); self.f(w, "Pane~", &f, [0.0, 1.0, 0.0]) } else { self.gl(w, &g, 0.12) } // (behind the porch it is half hidden by iron)
                    continue;
                }
                // one pale plate is sill, frame and head; the pane lies on it
                let (e, t) = match x.head { "thin" | "side" => (0.05, 0.46), "none" => (0.0, 0.0), _ if self.lite => (0.04, 0.42), _ => (0.1, 0.5) };
                self.q(w, if self.sh == 2 { "Plate~" } else { "Trim" }, x.a - e, x.b + e, 0.05, x.zb - if x.sill { 0.22 } else { 0.0 }, z + t);
                let i = if x.b - x.a > 1.6 { 0.17 } else { (0.13 * (x.b - x.a)).min(0.12) };
                self.gl(w, &[[x.a + i, x.zb + i - 0.04], [x.b - i, x.zb + i - 0.04], [x.b - i, z - i + 0.04], [x.a + i, z - i + 0.04]], 0.12)
            }
            return;
        }
        let mut c = u0;
        for x in ops { self.q(w, mat, c, x.a, 0.0, z0, z1); self.window(w, mat, *x, z0, z1); c = x.b }
        self.q(w, mat, c, u1, 0.0, z0, z1)
    }
    fn coping(&mut self, w: Wall, u0: f64, u1: f64, z: f64, o0: f64, o1: f64, t: f64) { self.keep(w, "Trim", u0, u1, o0, o1, z, z + t, self.m.pick("", "b", "b")) }
    fn bracket(&mut self, w: Wall, mat: &str, u: f64, o0: f64, o1: f64, z0: f64, z1: f64) {
        let (t, dz, dp) = (0.11, z1 - z0, o1 - o0);
        let p = [[o0, z0], [o0 + dp * 0.45, z0 + dz * 0.12], [o1, z1 - dz * 0.3], [o1, z1], [o0, z1]];
        for s in [-1.0, 1.0] { let f: Vec<V3> = p.iter().map(|p| [u + s * t, p[0], p[1]]).collect(); self.f(w, mat, &f, [s, 0.0, 0.0]) }
        for k in 0..3 { let (a, c) = (p[k], p[k + 1]); self.f(w, mat, &[[u - t, a[0], a[1]], [u + t, a[0], a[1]], [u + t, c[0], c[1]], [u - t, c[0], c[1]]], [0.0, c[1] - a[1], -(c[0] - a[0])]) }
    }
    /// A bracketed cornice: bed mould, brackets, crown. e0, e1 carry the crown round an outer corner; it steps forward over `breaks`.
    fn cornice(&mut self, w: Wall, u0: f64, u1: f64, z: f64, c: Cornice) {
        let l = self.m.l;
        let (mat, Cornice { pr, h, back, step, e0, e1, breaks, lining }) = (if l == 2 { "Cornice~" } else { "Cornice" }, c);
        self.keep(w, mat, u0 - e0 * 0.12, u1 + e1 * 0.12, back, 0.12, z, z + h * 0.62, self.m.pick("", "bt", "btlrk"));
        if l == 0 {
            let n = rnd0((u1 - u0) / step, 2.0);
            for k in 0..=n {
                let u = u0 + 0.14 + (u1 - u0 - 0.28) * k as f64 / n as f64;
                if breaks.iter().all(|q| (u - q).abs() > 0.42) { self.bracket(w, mat, u, 0.12, pr * 0.85, z - 0.02, z + h * 0.62) }
            }
            self.bx(w, mat, u0 - e0 * pr, u1 + e1 * pr, back - 0.06, pr, z + h * 0.62, z + h * 0.86, "");
            self.bx(w, mat, u0 - e0 * (pr + 0.09), u1 + e1 * (pr + 0.09), back - 0.12, pr + 0.09, z + h * 0.86, z + h, "")
        } else { let p = pr + 0.06; self.keep(w, mat, u0 - e0 * p, u1 + e1 * p, back - 0.1, p, z + h * 0.62, z + h, "b") }
        if !lining.is_empty() { self.keep(w, lining, u0 + 0.02, u1 - 0.02, back - 0.17, back, z - 0.15, z + h + 0.03, self.m.pick("fb", "fbt", "fbtlr")) }
        for &q in breaks {
            if l < 2 { self.bx(w, mat, q - 0.34, q + 0.34, 0.12, 0.42, z - 0.06, z + h * 0.62, "kt") }
            if l == 0 {
                self.bx(w, mat, q - 0.44, q + 0.44, pr - 0.05, pr + 0.17, z + h * 0.62 - 0.03, z + h * 0.86 - 0.02, "k");
                self.bx(w, mat, q - 0.52, q + 0.52, pr, pr + 0.26, z + h * 0.86 - 0.03, z + h + 0.025, "k")
            } else if l == 1 { self.bx(w, mat, q - 0.48, q + 0.48, pr, pr + 0.22, z + h * 0.62 - 0.03, z + h + 0.025, "kb") }
        }
    }
    fn corbels(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, z: f64, step: f64, pr: f64, h: f64) {
        if self.m.near() { let n = rnd0((u1 - u0) / step, 2.0); for k in 0..n { let u = u0 + (u1 - u0) * (k as f64 + 0.5) / n as f64; self.bx(w, mat, u - 0.13, u + 0.13, 0.0, pr, z - h, z, "kt") } }
        if self.m.mid() { self.band(w, mat, u0, u1, 0.0, pr, z, z + 0.3, "k") }
    }
    /// A parapet of brick blocks (u0, u1, top), each with its own coping.
    fn blocks(&mut self, w: Wall, mat: &str, l: &[(f64, f64, f64)], z0: f64) {
        for (i, &(a, b, t)) in l.iter().enumerate() {
            let (p, q) = (i == 0 || l[i - 1].2 < t, i + 1 == l.len() || l[i + 1].2 < t);
            self.keep(w, mat, a, b, -0.4, 0.0, z0, t, match (self.m.l == 2, p && i > 0, q && i + 1 < l.len()) { (true, false, false) => "btlr", (true, true, false) => "btr", (true, false, true) => "btl", _ => "bt" });
            self.coping(w, a - if p { 0.09 } else { 0.0 }, b + if q { 0.09 } else { 0.0 }, t, -0.46, 0.1, 0.17)
        }
    }
    /// A parapet with a curved or sloping top [(u,z)].
    fn curved(&mut self, w: Wall, mat: &str, pts: &[V2], z0: f64, back: f64, t: f64) {
        let l = pts.len() - 1;
        for (e, n) in [(0.0, 1.0), (back, -1.0)] {
            // (from afar the back runs on up to the edge of the coping, whose own back is left out)
            let (e, up) = if n < 0.0 && !self.m.mid() { (e - 0.07, t) } else { (e, 0.0) };
            let mut p = vec![[pts[0][0], e, z0]];
            p.extend(pts.iter().map(|p| [p[0], e, p[1] + up]));
            p.push([pts[l][0], e, z0]);
            self.f(w, mat, &p, [0.0, n, 0.0])
        }
        if self.m.near() { for (e0, e1) in [(0.0, 0.12), (back, back - 0.07)] { for s in pts.windows(2) { let (p, q) = (s[0], s[1]); self.f(w, "Trim", &[[p[0], e0, p[1]], [q[0], e0, q[1]], [q[0], e1, q[1]], [p[0], e1, p[1]]], [0.0, 0.0, -1.0]) } } } // the lip of the coping, seen from below
        for (p, n) in [(pts[0], -1.0), (pts[l], 1.0)] { self.f(w, mat, &[[p[0], 0.0, z0], [p[0], back, z0], [p[0], back, p[1]], [p[0], 0.0, p[1]]], [n, 0.0, 0.0]) }
        for s in pts.windows(2) {
            let (p, q, o, f) = (s[0], s[1], back - 0.07, 0.12);
            self.f(w, "Trim", &[[p[0], f, p[1]], [q[0], f, q[1]], [q[0], f, q[1] + t], [p[0], f, p[1] + t]], [0.0, 1.0, 0.0]);
            if self.m.mid() { self.f(w, "Trim", &[[p[0], o, p[1]], [q[0], o, q[1]], [q[0], o, q[1] + t], [p[0], o, p[1] + t]], [0.0, -1.0, 0.0]) }
            self.f(w, "Trim", &[[p[0], o, p[1] + t], [q[0], o, q[1] + t], [q[0], f, q[1] + t], [p[0], f, p[1] + t]], [p[1] - q[1], 0.0, q[0] - p[0]])
        }
        for (p, n) in [(pts[0], -1.0), (pts[l], 1.0)] { self.f(w, "Trim", &[[p[0], back - 0.07, p[1]], [p[0], 0.12, p[1]], [p[0], 0.12, p[1] + t], [p[0], back - 0.07, p[1] + t]], [n, 0.0, 0.0]) }
    }
    fn disc(&mut self, w: Wall, mat: &str, u: f64, z: f64, r: f64, o: f64, n: usize, rim: &str) {
        if self.m.l == 2 && r < 0.45 { return }
        let n = self.m.pick(n, 6, 6);
        let round = |r: f64| -> Vec<V2> { (0..n).map(|k| { let t = 2.0 * PI * k as f64 / n as f64; [u + r * t.cos(), z + r * t.sin()] }).collect() };
        let plate = |s: &mut Self, m: &str, r: f64, o: f64| { let f: Vec<V3> = round(r).iter().map(|p| [p[0], o, p[1]]).collect(); s.f(w, m, &f, [0.0, 1.0, 0.0]) };
        if rim.is_empty() { plate(self, mat, r, o); return }
        if !self.m.near() { plate(self, rim, r * 1.26, o); plate(self, mat, r, o + 0.05); return }
        plate(self, mat, r, o);
        let mut i = round(r);
        i.push(i[0]);
        let q: Vec<V2> = i.iter().map(|p| [u + (p[0] - u) * 1.22, z + (p[1] - z) * 1.22]).collect();
        self.curb(w, rim, &i, &q, 0.0, o + 0.07, true, false)
    }
    fn clock(&mut self, w: Wall, u: f64, z: f64, r: f64) {
        let o = 0.06;
        self.disc(w, "Light", u, z, r, o, 12, "Trim");
        if !self.m.near() { return }
        self.bx(w, "Frame", u - 0.045, u + 0.045, o, o + 0.04, z - 0.08, z + r * 0.78, "k");
        self.f(w, "Frame", &[[u, o + 0.05, z - 0.06], [u + r * 0.55, o + 0.05, z + r * 0.22], [u + r * 0.55, o + 0.05, z + r * 0.34], [u, o + 0.05, z + 0.06]], [0.0, 1.0, 0.0])
    }
    /// Raised block letters centred on u, standing on z.
    fn text(&mut self, w: Wall, s: &str, u: f64, z: f64, h: f64, o: f64, maxw: f64) {
        if self.m.l > (h > 0.6) as u8 { return }
        let (mut lw, mut gp) = (0.62 * h, 0.2 * h);
        let tot = s.len() as f64 * (lw + gp) - gp;
        let f = (maxw / tot).min(1.0);
        lw *= f; gp *= f;
        let mut x = u - tot * f / 2.0;
        let t = 0.19 * h;
        let tx = t.min(lw * 0.36);
        let (m0, m1, z1) = (z + h * 0.5 - t / 2.0, z + h * 0.5 + t / 2.0, z + h);
        for ch in s.chars() {
            let (a, b, g) = (x, x + lw, glyph(ch));
            x += lw + gp;
            let c = (a + b) / 2.0;
            let e = if g.contains(['R', 'd', 'u', 'x']) { b - tx } else { b };
            for p in g.chars() {
                let r = match p {
                    'L' => [a, a + tx, z, z1], 'R' => [b - tx, b, z, z1], 'd' => [b - tx, b, z + t * 0.6, z1 - t * 0.6], 't' => [a + tx, e, z1 - t, z1], 'm' => [a + tx, e, m0, m1], 'b' => [a + tx, e, z, z + t],
                    'T' => [a, b, z1 - t, z1], 'M' => [a, b, m0, m1], 'B' => [a, b, z, z + t], 'u' => [b - tx, b, m1 - t * 0.3, z1 - t * 0.4], 'v' => [b - tx, b, z + t * 0.4, m0 + t * 0.3], 'x' => [b - tx, b, m0 + t * 0.3, z1 - t * 0.3],
                    'p' => [a, a + tx, m1, z1 - t], 'q' => [b - tx, b, z + t, m0], 'c' => [c - tx / 2.0, c + tx / 2.0, z, z1 - if g.contains('T') { t } else { 0.0 }], 's' => [c - tx / 2.0, c + tx / 2.0, z, z + h * 0.45],
                    _ => {
                        let q: [V2; 4] = match p {
                            'k' => [[a + tx, m0], [a + tx * 2.0, m0], [b, z], [b - tx, z]],
                            'K' => [[a + tx, m0], [a + tx * 2.0, m0], [b, z1], [b - tx, z1]],
                            'n' => [[a + tx, z1], [b - tx, z + h * 0.3], [b - tx, z], [a + tx, z1 - h * 0.3]],
                            'w' => [[a + tx, z1], [c, z + h * 0.45], [c, z + h * 0.15], [a + tx, z1 - h * 0.32]],
                            'W' => [[b - tx, z1], [c, z + h * 0.45], [c, z + h * 0.15], [b - tx, z1 - h * 0.32]],
                            'y' => [[a, z1], [a + tx, z1], [c, z + h * 0.45 + t * 0.6], [c - tx / 2.0, z + h * 0.45]],
                            _ => [[b, z1], [b - tx, z1], [c, z + h * 0.45 + t * 0.6], [c + tx / 2.0, z + h * 0.45]],
                        };
                        self.f(w, "Trim", &q.map(|q| [q[0], o, q[1]]), [0.0, 1.0, 0.0]);
                        continue;
                    }
                };
                self.q(w, "Trim", r[0], r[1], o, r[2], r[3])
            }
        }
    }
    /// A small board hung out over the pavement from an iron arm.
    fn blade(&mut self, w: Wall, u: f64, o: f64, z: f64, mat: &str) {
        if self.m.l > 0 { if self.m.l == 1 { self.bx(w, mat, u - 0.05, u + 0.05, o + 0.18, o + 0.76, z, z + 0.7, "b") } return }
        self.bx(w, "Frame", u - 0.03, u + 0.03, o, o + 0.82, z + 0.74, z + 0.8, "k");
        self.bx(w, mat, u - 0.05, u + 0.05, o + 0.18, o + 0.76, z, z + 0.7, "");
        for s in [-1.0, 1.0] { let p: Vec<V3> = (0..6).map(|k| { let t = PI * k as f64 / 3.0; [u + s * 0.065, o + 0.47 + 0.17 * t.cos(), z + 0.35 + 0.2 * t.sin()] }).collect(); self.f(w, "Light", &p, [s, 0.0, 0.0]) }
    }
    /// The iron star of a tie rod.
    fn star(&mut self, w: Wall, u: f64, z: f64) {
        if !self.m.near() { return }
        let (r, o) = (0.27, 0.13);
        let p: Vec<V2> = (0..10).map(|k| { let (q, t) = (if k % 2 == 0 { r } else { r * 0.45 }, PI * k as f64 / 5.0); [u + q * t.sin(), z + q * t.cos()] }).collect();
        for k in (0..10).step_by(2) { let (a, b, c) = (p[(k + 9) % 10], p[k], p[(k + 1) % 10]); self.f(w, "Frame", &[[u, o, z], [a[0], o, a[1]], [b[0], o, b[1]], [c[0], o, c[1]]], [0.0, 1.0, 0.0]) }
    }
    fn pipe(&mut self, w: Wall, u: f64, z1: f64, o: f64) {
        if self.m.l == 1 { self.q(w, "Frame", u - 0.07, u + 0.07, o + 0.06, PV, z1 - 0.12) }
        if self.m.l > 0 { return }
        self.bx(w, "Frame", u - 0.06, u + 0.06, o + 0.04, o + 0.15, PV, z1 - 0.45, "kt");
        self.bx(w, "Frame", u - 0.17, u + 0.17, o + 0.02, o + 0.32, z1 - 0.45, z1 - 0.12, "");
        self.bx(w, "Frame", u - 0.1, u + 0.1, o + 0.03, o + 0.22, z1 - 0.6, z1 - 0.45, "kt")
    }
    /// A solid corner: one block of brick on one plinth, wrapping both faces.
    fn post(&mut self, cx: f64, cy: f64, sx: f64, sy: f64, mat: &str, z1: f64, ox: f64, oy: f64, cap: bool, fin: bool, imp: bool) {
        let l = self.m.l;
        let mut b = |m: &str, z0: f64, zt: f64, e: f64, inn: f64, skip: &str| {
            let (xa, xb, ya, yb) = (cx - sx * inn, cx + sx * (ox + e), cy - sy * inn, cy + sy * (oy + e));
            self.m.l = 0; // (never too thin to draw: the corner of the building)
            self.m.bx(m, xa.min(xb), ya.min(yb), z0, xa.max(xb), ya.max(yb), zt, skip);
            self.m.l = l
        };
        let far = l == 2;
        b(mat, PV, z1, if far { 0.06 } else { 0.0 }, 0.38, &format!("b{}{}{}", if sx > 0.0 { "l" } else { "r" }, if sy > 0.0 { "f" } else { "k" }, if far && !cap { "t" } else { "" }));
        let hid = format!("b{}{}t", if sx > 0.0 { "l" } else { "r" }, if sy > 0.0 { "f" } else { "k" });
        b("Trim", PV, PV + 0.59, 0.1, 0.37, if far { &hid } else { "b" });
        if far { b("Cornice", GH - 0.1, GH + 0.32, 0.12, 0.37, &hid); return }
        if imp { b("Trim", ZS - 0.14, ZS + 0.12, 0.1, 0.41, "b") }
        if cap { b("Trim", z1, z1 + 0.2, 0.1, 0.52, "") }
        if fin { self.spike(cx + sx * (ox - 0.42) / 2.0, cy + sy * (oy - 0.42) / 2.0, z1 + 0.2, 1.0, 0.46) }
    }
    /// A big old painted advertisement on a blind wall.
    fn wallsign(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, z0: f64, z1: f64) {
        if self.m.l < 2 { self.q(w, mat, u0 - 0.17, u1 + 0.17, 0.0, z0 - 0.12, z1) } // the wall behind it
        self.bx(w, mat, u0, u1, 0.0, 0.125, z0, z1, "k");
        let (a, b, c, d) = (u0 + 0.35, u1 - 0.35, z0 + 0.3, z1 - 0.25);
        self.q(w, "Trim", a, b, 0.15, c, d);
        self.q(w, if self.m.l == 2 { "Paint~" } else { "Paint" }, a + 0.16, b - 0.16, 0.18, c + 0.16, d - 0.16);
        let hh = d - c - 0.32;
        let h = hh * 0.33;
        self.text(w, "FRESH", (a + b) / 2.0, d - 0.16 - hh * 0.12 - h, h, 0.21, b - a - 1.2);
        self.text(w, "BREAD", (a + b) / 2.0, c + 0.16 + hh * 0.12, h, 0.21, b - a - 1.2)
    }
    fn goods(&mut self, w: Wall, kind: &str, u: f64, o: f64, z: f64, k: usize) {
        if !self.m.near() { return }
        let mut b = |m: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, s: &str| self.bx(w, m, u + u0, u + u1, o + o0, o + o1, z + z0, z + z1, s);
        match kind {
            "loaves" => {
                b("Timber", -0.27, 0.27, -0.13, 0.13, 0.0, 0.16, "kb"); b("Timber", -0.2, 0.2, -0.09, 0.09, 0.16, 0.26, "kb");
                if k % 2 == 1 { b("Trim", -0.3, 0.3, -0.42, -0.16, 0.0, 0.34, "kb"); b("Timber", -0.18, 0.18, -0.4, -0.18, 0.34, 0.58, "kb") }
            }
            "bottles" => for (q, m) in [(-0.17, "Canvas"), (0.13, "Accent")] {
                let h = 0.5 + 0.14 * ((k + (q > 0.0) as usize) % 2) as f64;
                b(m, q - 0.1, q + 0.1, -0.1, 0.1, 0.0, h, "kb"); b("Trim", q - 0.045, q + 0.045, -0.05, 0.05, h, h + 0.2, "kb")
            },
            "hats" => {
                let (h, m) = (0.3 + 0.35 * (k % 2) as f64, ["Canvas", "BrickB", "Accent"][k % 3]);
                b("Frame", -0.04, 0.04, -0.04, 0.04, 0.0, h, "ktb"); b(m, -0.27, 0.27, -0.2, 0.2, h, h + 0.05, "k"); b(m, -0.15, 0.15, -0.12, 0.12, h + 0.05, h + 0.28, "kb")
            }
            _ => for q in 0..3 {
                let t = q as f64;
                if k % 2 == 1 { b(["Canvas", "Trim", "Accent"][q], -0.24 + 0.03 * t, 0.22 - 0.02 * t, -0.16, 0.16, 0.12 * t, 0.12 * (t + 1.0), "kb") }
                else { b(["Accent", "BrickB", "Canvas"][q], -0.24 + 0.16 * t, -0.1 + 0.16 * t, -0.12, 0.12, 0.0, [0.46, 0.56, 0.42][q], "kb") }
            },
        }
    }
    // ------------------------------------------------------------------ small things
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) {
        let n = 5;
        let mut ring: Vec<Vec<V3>> = vec![];
        for (k, (f, q)) in [(0.9, 0.0), (1.05, 0.45), (0.55, 0.9)].into_iter().enumerate() {
            ring.push((0..n).map(|i| { let t = 2.0 * PI * i as f64 / n as f64 + k as f64 * 0.5; let a = x + t.cos() * r * f * (0.85 + 0.3 * self.rnd.random()); let b = y + t.sin() * r * f * (0.85 + 0.3 * self.rnd.random()); [a, b, z + h * q] }).collect())
        }
        if !self.m.near() { return }
        for s in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad("Green", s[0][i], s[0][j], s[1][j], s[1][i]) } }
        self.m.poly("Green", &ring[2])
    }
    fn cyl(&mut self, mat: &str, x: f64, y: f64, r0: f64, r1: f64, z0: f64, z1: f64, n: usize, top: bool, bottom: bool) {
        let ring = |r: f64| -> Vec<V2> { (0..n).map(|k| { let t = 2.0 * PI * k as f64 / n as f64 + PI / n as f64; [x + r * t.cos(), y + r * t.sin()] }).collect() };
        let (a, b) = (ring(r0), ring(r1));
        if r1 < 0.02 { for k in 0..n { self.m.poly(mat, &[at(a[k], z0), at(a[(k + 1) % n], z0), [x, y, z1]]) } }
        else {
            self.m.loft(mat, &a, &b, z0, z1);
            if top { let p: Vec<V3> = b.iter().map(|p| at(*p, z1)).collect(); self.m.poly(mat, &p) }
        }
        if bottom { let p: Vec<V3> = a.iter().rev().map(|p| at(*p, z0)).collect(); self.m.poly(mat, &p) }
    }
    fn planter(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, h: f64, mat: &str) {
        let (lx, ly) = (x1 - x0, y1 - y0);
        match self.m.l {
            0 => self.m.bx(mat, x0, y0, z, x1, y1, z + h, "b"),
            1 => self.m.bx(mat, x0, y0, z, x1, y1, z + h, "b"),
            _ => if lx * ly > 0.6 && !self.mute { self.flat("Green~", x0, y0, x1, y1, z + h); if z < 1.0 { self.m.bx(mat, x0, y0, z, x1, y1, z + h, "bkt") } }
        }
        let k = rnd0(lx.max(ly) / 1.35, 1.0);
        let r = lx.min(ly) * 0.6;
        for i in 0..k { let t = (i as f64 + 0.5) / k as f64; let hh = 0.42 + 0.35 * self.rnd.random(); if self.m.l == 1 { let (x, y, q) = (x0 + lx * if lx > ly { t } else { 0.5 }, y0 + ly * if ly >= lx { t } else { 0.5 }, cl(r, 0.25, 0.5) * 0.8); self.m.l = 0; self.m.bx("Green", x - q, y - q, z + h - 0.02, x + q, y + q, z + h + hh * 0.8, "b"); self.m.l = 1 } self.bush(x0 + lx * if lx > ly { t } else { 0.5 }, y0 + ly * if ly >= lx { t } else { 0.5 }, z + h - 0.04, cl(r, 0.25, 0.5), hh) }
    }
    fn pot(&mut self, x: f64, y: f64, z: f64) { if self.m.near() { self.cyl("Trim", x, y, 0.2, 0.27, z, z + 0.5, 8, true, false) } else if self.m.mid() { self.m.bx("Trim", x - 0.23, y - 0.23, z, x + 0.23, y + 0.23, z + 0.5, "bt"); self.m.bx("Green", x - 0.26, y - 0.26, z + 0.48, x + 0.26, y + 0.26, z + 1.08, "b") } self.bush(x, y, z + 0.44, 0.3, 0.7) }
    fn bench(&mut self, x: f64, y: f64, z: f64) {
        if !self.m.near() { if self.m.mid() { self.m.bx("Timber", x - 0.9, y - 0.22, z, x + 0.9, y + 0.16, z + 0.48, "b") } else { self.flat("Timber", x - 0.9, y - 0.3, x + 0.9, y + 0.24, z + 0.48) } return }
        for s in [-0.7, 0.7] { self.m.bx("Frame", x + s - 0.04, y - 0.2, z, x + s + 0.04, y + 0.22, z + 0.42, "bt"); self.m.bx("Frame", x + s - 0.04, y + 0.165, z + 0.42, x + s + 0.04, y + 0.23, z + 0.88, "b") }
        self.m.bx("Timber", x - 0.9, y - 0.22, z + 0.42, x + 0.9, y + 0.14, z + 0.48, "");
        self.m.bx("Timber", x - 0.9, y + 0.11, z + 0.58, x + 0.9, y + 0.16, z + 0.85, "")
    }
    fn chair(&mut self, x: f64, y: f64, z: f64, a: f64) {
        let (c, s) = (a.cos(), a.sin());
        let (ax, ay, up) = ([c, s, 0.0], [-s, c, 0.0], [0.0, 0.0, 1.0]);
        let o = |u: f64, v: f64, h: f64| [x + c * u - s * v, y + s * u + c * v, z + h];
        self.m.obox("Timber", o(0.0, 0.0, 0.42), ax, ay, up, 0.44, 0.44, 0.06, "b");
        self.m.obox("Timber", o(0.0, 0.2, 0.6), ax, ay, up, 0.44, 0.05, 0.32, "b");
        for (u, v) in [(-0.19, 0.2), (0.19, 0.2), (-0.19, -0.19), (0.19, -0.19)] {
            let zt = z + if v > 0.0 { 0.62 } else { 0.42 };
            for (e, q) in [(0.0, 1.0), (-0.015, -1.0)] { let (a, b) = (o(u + e, v - 0.045, 0.0), o(u + e, v + 0.045, 0.0)); self.face("Frame", &[a, b, [b[0], b[1], zt], [a[0], a[1], zt]], [c * q, s * q, 0.0]) }
        }
    }
    fn parasol(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64, m: &str, edge: &str, rise: f64) {
        if !self.m.near() { self.cyl(m, x, y, if self.m.mid() { r } else { r * 1.08 }, 0.0, z + h - 0.08, z + h + rise, self.m.pick(6, 6, 4), true, false); if self.m.mid() { self.cyl(edge, x, y, r * 1.02, r * 1.02, z + h - 0.2, z + h - 0.06, 6, false, false) } return }
        self.cyl("Trim", x, y, 0.3, 0.1, z, z + 0.14, 4, false, false);
        self.m.bx("Timber", x - 0.04, y - 0.04, z + 0.1, x + 0.04, y + 0.04, z + h + rise + 0.08, "b");
        let p: Vec<V2> = (0..6).map(|k| { let t = 2.0 * PI * k as f64 / 6.0 + PI / 8.0; [x + r * t.cos(), y + r * t.sin()] }).collect();
        for k in 0..6 {
            let (a, b) = (p[k], p[(k + 1) % 6]);
            self.m.poly(m, &[at(a, z + h), at(b, z + h), [x, y, z + h + rise]]);
            self.m.poly(m, &[at(b, z + h - 0.03), at(a, z + h - 0.03), [x, y, z + h + rise - 0.08]]);
            self.m.quad(edge, at(a, z + h - 0.16), at(b, z + h - 0.16), at(b, z + h), at(a, z + h))
        }
    }
    /// A small round table and two chairs.
    fn setting(&mut self, x: f64, y: f64, z: f64, a: f64) {
        if self.m.l == 2 && z < 1.0 { self.flat("ShopF", x - 0.85, y - 0.6, x + 0.85, y + 0.6, z + 0.06) } // (table and chairs as one patch on the pale pavement)
        if !self.m.near() { if self.m.mid() { self.m.bx("Trim", x - 0.36, y - 0.36, z + 0.6, x + 0.36, y + 0.36, z + 0.76, "b") } return }
        self.cyl("Frame", x, y, 0.24, 0.05, z, z + 0.1, 5, false, false);
        self.m.bx("Frame", x - 0.04, y - 0.04, z + 0.05, x + 0.04, y + 0.04, z + 0.72, "bt");
        self.cyl("Trim", x, y, 0.4, 0.4, z + 0.7, z + 0.76, 6, true, true);
        for k in 0..2 { let t = a + PI * k as f64; self.chair(x + t.sin() * 0.75, y + t.cos() * 0.75, z, t) }
    }
    fn lamp(&mut self, w: Wall, u: f64, o: f64, z: f64) {
        if !self.m.near() { return }
        self.bx(w, "Frame", u - 0.03, u + 0.03, o, o + 0.3, z + 0.27, z + 0.35, "kf");
        self.bx(w, "Light", u - 0.1, u + 0.1, o + 0.2, o + 0.4, z - 0.1, z + 0.2, "t");
        self.bx(w, "Frame", u - 0.14, u + 0.14, o + 0.16, o + 0.44, z + 0.2, z + 0.27, "")
    }
    /// A canvas awning with a scalloped edge, striped with `mat2`, or of one colour ("").
    fn awning(&mut self, w: Wall, a: f64, b: f64, z: f64, out: f64, mat: &str, mat2: &str) {
        let (drop, oi) = (0.5, -0.2);
        let mut n = rnd0((b - a) / 0.8, 3.0);
        n += 1 - n % 2;
        let (zf, one, l) = (z - drop, mat2.is_empty(), self.m.l);
        let up = [0.0, 0.5, 1.0];
        if l > 0 {
            // its top, the hanging edge, and seen from the side its two ends; stripes until they blur into one tone
            let n = if l == 2 || one { 1 } else { n };
            let tone = if one { mat } else if mat == "Accent" { "Accent~" } else { "Canvas~" };
            for q in 0..n {
                let (u0, u1) = (a + (b - a) * q as f64 / n as f64, a + (b - a) * (q + 1) as f64 / n as f64);
                let m = if n == 1 { tone } else if q % 2 == 0 { mat } else { mat2 };
                self.f(w, m, &[[u0, out, zf], [u1, out, zf], [u1, oi, z], [u0, oi, z]], up);
                self.q(w, m, u0, u1, out, zf - 0.26, zf)
            }
            if l == 1 { for (u, s) in [(a, -1.0), (b, 1.0)] { self.f(w, mat, &[[u, oi, z], [u, oi, z - 0.06], [u, out, zf - 0.2], [u, out, zf]], [s, 0.0, 0.0]) } }
            return;
        }
        let m2 = if one { mat } else { mat2 };
        if one { self.f(w, mat, &[[a, out, zf], [b, out, zf], [b, oi, z], [a, oi, z]], up) }
        self.f(w, mat, &[[a, out - 0.02, zf - 0.05], [b, out - 0.02, zf - 0.05], [b, oi, z - 0.06], [a, oi, z - 0.06]], [0.0, -0.5, -1.0]);
        self.f(w, m2, &[[a, out - 0.03, zf], [a, out - 0.03, zf - 0.2], [b, out - 0.03, zf - 0.2], [b, out - 0.03, zf]], [0.0, -1.0, 0.0]);
        for q in 0..n {
            let m = if q % 2 == 0 { mat } else { m2 };
            let (u0, u1) = (a + (b - a) * q as f64 / n as f64, a + (b - a) * (q + 1) as f64 / n as f64);
            let e = (u0 + u1) / 2.0;
            if !one { self.f(w, m, &[[u0, out, zf], [u1, out, zf], [u1, oi, z], [u0, oi, z]], up) }
            self.f(w, m, &[[u0, out, zf], [u0, out, zf - 0.2], [e, out, zf - 0.32], [u1, out, zf - 0.2], [u1, out, zf]], [0.0, 1.0, 0.0]);
            self.f(w, m, &[[u0, out - 0.03, zf - 0.2], [e, out - 0.03, zf - 0.32], [u1, out - 0.03, zf - 0.2]], [0.0, -1.0, 0.0])
        }
        if one { self.bx(w, "Trim", a, b, out, out + 0.025, zf - 0.09, zf - 0.01, "k") }
        for (u, s) in [(a, -1.0), (b, 1.0)] { for k in [1.0, -1.0] { let u = u + 0.01 * k * s; self.f(w, mat, &[[u, oi, z], [u, oi, z - 0.06], [u, out - 0.02, zf - 0.2], [u, out - 0.02, zf]], [s * k, 0.0, 0.0]) } }
    }
    /// A flat iron and glass canopy on hangers over the cafe.
    fn canopy(&mut self, w: Wall, a: f64, b: f64, z: f64, out: f64) {
        if !self.m.near() {
            if self.m.l == 2 { self.f(w, "Pane~", &[[a, 0.0, z + 0.06], [b, 0.0, z + 0.06], [b, out, z + 0.06], [a, out, z + 0.06]], [0.0, 0.0, 1.0]); self.q(w, "Trim", a, b, out, z - 0.16, z + 0.16); return }
            self.fu(w, "Glass", &[[a, 0.0, z + 0.06], [b, 0.0, z + 0.06], [b, out, z + 0.06], [a, out, z + 0.06]], [0.0, 0.0, 1.0], &[[0.2, 0.9], [1.2, 0.9], [1.2, 1.4], [0.2, 1.4]], [9.0, 9.0]);
            self.q(w, "Trim", a, b, out, z - 0.1, z + 0.12); self.f(w, "Trim", &[[a, out - 0.12, z + 0.12], [b, out - 0.12, z + 0.12], [b, out, z + 0.12], [a, out, z + 0.12]], [0.0, 0.0, 1.0]);
            if self.m.mid() { let n = rnd0((b - a) / 1.2, 2.0); for k in 0..=n { let u = cl(a + (b - a) * k as f64 / n as f64, a + 0.06, b - 0.06); self.f(w, "Trim", &[[u - 0.06, 0.0, z + 0.1], [u + 0.06, 0.0, z + 0.1], [u + 0.06, out, z + 0.12], [u - 0.06, out, z + 0.12]], [0.0, 0.0, 1.0]) } }
            return;
        }
        let n = rnd0((b - a) / 1.2, 2.0);
        self.bx(w, "Trim", a, b, out - 0.1, out, z - 0.1, z + 0.12, "");
        self.bx(w, "Trim", a, b, 0.0, 0.08, z - 0.08, z + 0.1, "k");
        for k in 0..=n { let u = cl(a + (b - a) * k as f64 / n as f64, a + 0.05, b - 0.05); self.bx(w, "Trim", u - 0.05, u + 0.05, 0.08, out - 0.1, z - 0.06, z + 0.09, "kf") }
        for (e, s) in [(0.04, 1.0), (0.0, -1.0)] { self.fu(w, "Glass", &[[a, 0.08, z + e], [b, 0.08, z + e], [b, out - 0.1, z + e], [a, out - 0.1, z + e]], [0.0, 0.0, s], &[[0.2, 0.9], [1.2, 0.9], [1.2, 1.4], [0.2, 1.4]], [9.0, 9.0]) }
        for u in [a + 0.1, b - 0.1] { for (e, o, s) in [(0.75, out - 0.05, 1.0), (0.72, out - 0.08, -1.0)] { self.f(w, "Frame", &[[u - 0.025, 0.1, z + e], [u + 0.025, 0.1, z + e], [u + 0.025, o, z + 0.12], [u - 0.025, o, z + 0.12]], [0.0, 0.6 * s, s]) } }
    }
    // ------------------------------------------------------------------ the ground floors
    /// A door in a frame with a light above; o = the plane of the leaf.
    fn leafdoor(&mut self, w: Wall, a: f64, b: f64, o: f64, z: f64, h: f64, two: bool) {
        let zd = z + 2.15;
        if !self.m.near() {
            // a pair is glazed over a timber panel, a single leaf reads as timber
            if two { self.q(w, "Timber", a, b, o + 0.06, z, z + 0.95); self.gl(w, &[[a, z + 0.95], [b, z + 0.95], [b, zd], [a, zd]], o + 0.06) } else { self.q(w, "Timber", a, b, o + 0.05, z, zd) }
            return
        }
        self.bx(w, "Trim", a, a + 0.09, o - 0.02, o + 0.12, z, h, "kbt"); self.bx(w, "Trim", b - 0.09, b, o - 0.02, o + 0.12, z, h, "kbt");
        self.bx(w, "Trim", a + 0.09, b - 0.09, o - 0.02, o + 0.12, zd, zd + 0.1, "klr");
        if h - zd > 0.25 { self.gl(w, &[[a + 0.09, zd + 0.1], [b - 0.09, zd + 0.1], [b - 0.09, h], [a + 0.09, h]], o) }
        let n = if two { 2 } else { 1 };
        let l = (b - a - 0.18) / n as f64;
        for k in 0..n {
            let p = a + 0.09 + l * k as f64 + 0.01;
            let q = p + l - 0.02;
            for (u0, u1, z0, z1, s) in [(p, q, z + 0.02, z + 0.75, "kb"), (p, q, zd - 0.18, zd, "kt"), (p, p + 0.13, z + 0.75, zd - 0.18, "kbt"), (q - 0.13, q, z + 0.75, zd - 0.18, "kbt")] { self.bx(w, "Timber", u0, u1, o - 0.02, o + 0.05, z0, z1, s) }
            self.gl(w, &[[p + 0.13, z + 0.75], [q - 0.13, z + 0.75], [q - 0.13, zd - 0.18], [p + 0.13, zd - 0.18]], o);
            let h = if !two || k == 0 { q - 0.2 } else { p + 0.14 };
            self.bx(w, "Light", h, h + 0.06, o + 0.05, o + 0.11, z + 0.85, z + 1.25, "k")
        }
    }
    /// A shop window: panelled stall riser, a lit display with goods in it, a row of small lit panes over the transom bar.
    fn pane(&mut self, w: Wall, a: f64, b: f64, o: f64, zt: f64, kind: &str) {
        if b - a < 0.12 { return }
        let (zr, tr, l) = (PV + 0.62, zt - 0.4, b - a);
        if !self.m.near() { self.q(w, "Frame", a, b, o, PV, zr); self.q(w, "Shop~", a, b, o, zr, tr); self.q(w, "Warm", a, b, o, tr, zt); return }
        self.bx(w, "Frame", a, b, o, o + 0.09, PV, zr, "kb"); self.bx(w, "Trim", a, b, o - 0.02, o + 0.14, zr, zr + 0.07, "klr");
        let n = rnd0(l / 1.8, 1.0);
        let zs = zr + 0.071;
        let s = (l * 0.3).min(0.4);
        let e = o - 0.6 * s / 0.4;
        self.f(w, "Warm", &[[a + s, e, zs], [b - s, e, zs], [b - s, e, tr], [a + s, e, tr]], [0.0, 1.0, 0.0]);
        self.f(w, "Timber", &[[a, o, zs], [b, o, zs], [b - s, e, zs], [a + s, e, zs]], [0.0, 0.0, 1.0]);
        self.f(w, "Warm", &[[a, o, tr], [b, o, tr], [b - s, e, tr], [a + s, e, tr]], [0.0, 0.0, -1.0]);
        for (u, v, q) in [(a, a + s, 1.0), (b, b - s, -1.0)] { self.f(w, "Warm", &[[u, o, zs], [v, e, zs], [v, e, tr], [u, o, tr]], [q, 0.3, 0.0]) }
        if l > 1.0 { let k = cl(round_even((l - 0.7) / 0.72), 1.0, if self.sh == 2 { 3.0 } else { 4.0 }) as usize; for i in 0..k { self.goods(w, kind, a + 0.35 + (l - 0.7) * (i as f64 + 0.5) / k as f64, o - 0.3, zs, i) } }
        self.f(w, "Warm", &[[a, o, tr], [b, o, tr], [b, o, zt], [a, o, zt]], [0.0, 1.0, 0.0]);
        self.bx(w, "Frame", a, b, o, o + 0.09, tr - 0.05, tr + 0.05, "klr");
        for k in 0..=n { let u = cl(a + l * k as f64 / n as f64, a + 0.045, b - 0.045); self.bx(w, "Frame", u - 0.045, u + 0.045, o - 0.03, o + 0.1, zr + 0.07, tr - 0.05, "bt") }
        let m = rnd0(l / 0.62, 1.0);
        for k in 1..m { let u = a + l * k as f64 / m as f64; self.f(w, "Frame", &[[u - 0.03, o + 0.03, tr + 0.05], [u + 0.03, o + 0.03, tr + 0.05], [u + 0.03, o + 0.03, zt], [u - 0.03, o + 0.03, zt]], [0.0, 1.0, 0.0]) }
        for k in 0..n { let (p, q) = (a + l * k as f64 / n as f64 + 0.16, a + l * (k + 1) as f64 / n as f64 - 0.16); if q - p > 0.25 { self.q(w, "Canvas", p, q, o + 0.115, PV + 0.16, zr - 0.12) } }
    }
    /// The sides and the soffit of the opening for a shop window.
    fn jambs(&mut self, w: Wall, mat: &str, a: f64, b: f64, o: f64) {
        for (u, s) in [(a, 1.0), (b, -1.0)] { self.f(w, mat, &[[u, 0.0, PV], [u, 0.0, ZS], [u, o, ZS], [u, o, PV]], [s, 0.0, 0.0]) }
        if self.m.near() { self.f(w, "Trim", &[[a, 0.0, ZS], [b, 0.0, ZS], [b, o, ZS], [a, o, ZS]], [0.0, 0.0, -1.0]) }
    }
    /// Notes a door people use from the street, the middle of its threshold; the one at the cut corner comes first.
    fn door(&mut self, w: Wall, u: f64, o: f64) { let p = w.at(u, o, 0.0); let at = if w.o[0].abs() > 0.1 && w.o[1].abs() > 0.1 { 0 } else { self.info.doors.len() }; self.info.doors.insert(at, [p[0], p[1]]) }
    /// The opening in the brick from a to b: windows, and a door set back between splayed panes.
    fn shopfront(&mut self, w: Wall, mat: &str, a: f64, b: f64, dc: Option<f64>, kind: &str, porch: bool) {
        let (zt, o, rec, dw, sp) = (ZS, -0.22, 1.0, 1.1, 0.42);
        let Some(dc) = dc else {
            if self.m.l == 2 { self.q(w, "ShopF", a, b, 0.05, PV, zt) } else { self.jambs(w, mat, a, b, o); self.pane(w, a, b, o, zt, kind) }
            return
        };
        let (mut da, mut db) = (dc - dw / 2.0, dc + dw / 2.0);
        let (mut p, mut q) = (da - sp, db + sp);
        if p - a < 0.45 { p = a; da = da.max(a + 0.05); db = da + dw; q = db + sp }
        if b - q < 0.45 { q = b; db = db.min(b - 0.05); da = db - dw; p = if p > a { p.min(da - sp) } else { a } }
        let (i, zr, fl) = (o - rec, PV + 0.62, if porch { PV + 0.15 } else { PV });
        self.door(w, (da + db) / 2.0, i);
        if self.m.l == 2 { self.q(w, "ShopF", a, b, 0.05, PV, zt); return }
        self.jambs(w, mat, a, b, o);
        if self.m.l == 1 { self.pane(w, a, b, o, zt, kind); self.q(w, "Timber", da, db, o + 0.04, PV, PV + 2.15); return }
        self.pane(w, a, p, o, zt, kind); self.pane(w, q, b, o, zt, kind);
        for (f0, f1, s) in [(p, da, 1.0), (q, db, -1.0)] {
            let (n, l) = ([s, 0.3, 0.0], (f1 - f0 as f64).hypot(rec));
            self.f(w, "Frame", &[[f0, o, PV], [f1, i, PV], [f1, i, zr], [f0, o, zr]], n);
            self.fu(w, "Glass", &[[f0, o, zr], [f1, i, zr], [f1, i, zt], [f0, o, zt]], n, &[[0.1, 0.8], [0.1 + l, 0.8], [0.1 + l, 0.8 + zt - zr], [0.1, 0.8 + zt - zr]], [l, 9.0]);
            self.bx(w, "Frame", f0 - 0.055, f0 + 0.055, o - 0.06, o + 0.12, PV, zt, "bt")
        }
        for (m, z, s) in [("Trim", zt - 0.01, -1.0), ("Timber", fl + 0.012, 1.0)] { self.f(w, m, &[[p, o, z], [q, o, z], [db, i, z], [da, i, z]], [0.0, 0.0, s]) }
        self.leafdoor(w, da, db, i, fl, zt, false)
    }
    /// The windows folded away: leaves stacked at the jambs, a bar on the sill, a warm lit room behind. co: this end is a street corner, the room runs on round it.
    fn cafefront(&mut self, w: Wall, mat: &str, a: f64, b: f64, left: bool, co: [bool; 2]) {
        let (o, zt, deep, gap) = (-0.2, ZS, 2.0, 1.25);
        let (p, q) = if left { (a + 0.62, b - 0.62 - gap) } else { (a + 0.62 + gap, b - 0.62) };
        self.door(w, if left { q + gap / 2.0 } else { p - gap / 2.0 }, 0.0);
        if self.m.l == 2 { self.q(w, "ShopF", a, b, 0.05, PV, zt); return }
        let (near, bar) = (self.m.near(), q - p > 0.7); // (a narrow front has the door alone)
        let s = if co[0] { 0.42 } else { deep };
        for (u, j, n) in [(a, s, 1.0), (b, if co[1] { 0.42 } else { deep }, -1.0)] { self.f(w, mat, &[[u, 0.0, PV], [u, 0.0, zt], [u, -j, zt], [u, -j, PV]], [n, 0.0, 0.0]) }
        let (ra, rb) = (if co[0] { deep } else { a }, if co[1] { b + 0.42 - deep } else { b });
        for (m, z, q) in [("Trim", zt, -1.0), ("Timber", PV + 0.015, 1.0)] {
            if q < 0.0 && !near { continue }
            self.f(w, m, &[[a, 0.0, z], [b, 0.0, z], [b, -s, z], [a, -s, z]], [0.0, 0.0, q]);
            if co[0] { self.f(w, m, &[[ra, -s, z], [b, -s, z], [b, -deep, z], [ra, -deep, z]], [0.0, 0.0, q]) }
        }
        self.q(w, "Timber", ra, rb, -deep, PV, 1.15); self.q(w, "Warm", ra, rb, -deep, 1.15, zt);
        if !near {
            // the room, the bar, the lit transom
            self.q(w, "Warm", a, b, o, zt - 0.6, zt); if !bar { return } self.bx(w, "Frame", p, q, o - 0.14, o + 0.14, PV, PV + 0.92, "bt"); self.bx(w, "Timber", p - 0.05, q + 0.05, o - 0.3, o + 0.34, PV + 0.84, PV + 1.0, "b");
            return;
        }
        self.bx(w, "Trim", ra, rb, -deep, -deep + 0.3, 1.75, 1.81, "klr"); self.bx(w, "Light", ra + 0.3, rb - 0.3, -deep + 0.03, -deep + 0.2, 2.3, 2.62, "k");
        let m = ((rb - ra) / 0.9).max(2.0) as usize;
        for k in 0..m { let u = ra + (rb - ra) * (k as f64 + 0.5) / m as f64; self.bx(w, ["Canvas", "Accent", "Frame"][k % 3], u - 0.16, u + 0.16, -deep + 0.05, -deep + 0.22, 1.81, 2.06 + 0.1 * (k % 2) as f64, "kb") }
        let zf = zt - 0.62;
        self.bx(w, "Frame", a, b, o - 0.05, o + 0.05, zf, zf + 0.1, "lr");
        self.f(w, "Warm", &[[a, o, zf + 0.1], [b, o, zf + 0.1], [b, o, zt], [a, o, zt]], [0.0, 1.0, 0.0]);
        let m = rnd0((b - a) / 0.8, 3.0);
        for k in 1..m { let u = a + (b - a) * k as f64 / m as f64; self.f(w, "Frame", &[[u - 0.035, o + 0.03, zf + 0.1], [u + 0.035, o + 0.03, zf + 0.1], [u + 0.035, o + 0.03, zt], [u - 0.035, o + 0.03, zt]], [0.0, 1.0, 0.0]) }
        for (s, e) in [(1.0, a), (-1.0, b)] {
            for k in 0..2 {
                let u: f64 = e + s * (0.1 + 0.2 * k as f64);
                let (u0, u1) = (u.min(u + s * 0.05), u.max(u + s * 0.05));
                self.bx(w, "Frame", u0, u1, o - 0.4, o + 0.42, PV + 0.05, zf, "b");
                let g = if s > 0.0 { u1 + 0.015 } else { u0 - 0.015 };
                self.fu(w, "Glass", &[[g, o - 0.3, PV + 0.8], [g, o + 0.32, PV + 0.8], [g, o + 0.32, zf - 0.12], [g, o - 0.3, zf - 0.12]], [s, 0.0, 0.0], &[[0.1, 0.9], [0.7, 0.9], [0.7, 2.6], [0.1, 2.6]], [3.0, 9.0])
            }
        }
        if bar {
            self.bx(w, "Frame", p, q, o - 0.14, o + 0.14, PV, PV + 0.92, "bt"); self.bx(w, "Timber", p - 0.05, q + 0.05, o - 0.3, o + 0.34, PV + 0.92, PV + 1.0, "");
            let k = cl(((q - p) / 1.4).trunc(), 1.0, 2.0) as usize;
            for i in 0..k { let x = w.at(p + (q - p) * (i as f64 + 0.5) / k as f64, 0.52, 0.0); self.cyl("Frame", x[0], x[1], 0.05, 0.05, PV, PV + 0.6, 3, false, false); self.cyl("Timber", x[0], x[1], 0.19, 0.19, PV + 0.6, PV + 0.68, 6, true, false) }
        }
        for i in 0..2 { let u = a + (b - a) * (0.3 + 0.4 * i as f64); self.bx(w, "Frame", u - 0.02, u + 0.02, -1.0, -0.96, 2.5, zt, "bt"); self.bx(w, "Light", u - 0.15, u + 0.15, -1.13, -0.83, 2.25, 2.5, "") }
    }
    /// Notes a blank board big enough for a tenant's name.
    fn board(&mut self, w: Wall, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        if u1 - u0 < 1.6 || z1 - z0 < 0.35 { return }
        let p = w.at((u0 + u1) / 2.0, o, (z0 + z1) / 2.0);
        self.info.boards.push(Board { x: p[0], y: p[1], z: p[2], face: w.o[1].atan2(w.o[0]), w: u1 - u0, h: z1 - z0 })
    }
    /// The whole ground floor of one shop: piers on plinths, the shopfront, a blank name board under a small cornice, its own awning, a blade sign.
    fn base(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, s: Shop) {
        let Shop { gh, pw, po, cl: clo, .. } = s;
        let (a, b) = (u0 + pw, u1 - pw);
        let (kind, (c1, c2)) = (SHOPS[s.sid % 4], CLOTH[s.sid % 3]);
        let board = if c1 == "Accent" { "Accent" } else { s.board };
        for i in 0..2 {
            let (p, q) = [(u0, a), (b, u1)][i];
            let j = if clo[i] { "" } else { ["l", "r"][i] };
            self.pier(w, mat, p, q, po, PV, gh, &format!("kbt{j}"));
            if self.m.l == 2 { continue }
            self.band(w, "Trim", p - if i == 1 || clo[i] { 0.04 } else { 0.0 }, q + if i == 0 || clo[i] { 0.04 } else { 0.0 }, 0.0, po + 0.07, PV, PV + 0.55, &format!("kb{j}"));
            self.band(w, "Trim", p, q, po, po + 0.08, ZS - 0.12, ZS + 0.1, &format!("k{j}"))
        }
        match s.cafe { None => self.shopfront(w, mat, a, b, s.door, kind, s.porch), Some(left) => self.cafefront(w, mat, a, b, left, s.co) }
        if self.m.l == 2 { self.q(w, "Trim", a, b, 0.05, ZS, gh); if b - a > 0.9 { self.q(w, board, a + 0.2, b - 0.2, 0.11, ZS + 0.2, gh - 0.26) } } else {
            self.band(w, "Trim", a, b, -0.02, 0.1, ZS, gh, "kt");
            if b - a > 0.9 { self.bx(w, board, a + 0.16, b - 0.16, 0.1, 0.16, ZS + 0.17, gh - 0.17, self.m.pick("k", "kbtlr", "")) }
        }
        if !s.porch { self.board(w, a + 0.16, b - 0.16, 0.16, ZS + 0.17, gh - 0.17) }
        self.band(w, "Cornice", u0 - s.cap[0] * 0.3, u1 + s.cap[1] * 0.3, -0.02, po + 0.2, gh - 0.09, gh + 0.1, "k");
        if s.aw > 0.0 { if s.cafe.is_some() { self.canopy(w, a + 0.03, b - 0.03, ZS - 0.22, s.aw.min(1.05)) } else { self.awning(w, a + 0.05, b - 0.05, ZS - 0.4, s.aw, c1, c2) } }
        if !s.porch { for (on, u) in [(s.lamps > 0, (u0 + a) / 2.0), (s.lamps > 1, (b + u1) / 2.0)] { if on { self.lamp(w, u, po, 2.3) } } }
        if s.hang && s.aw > 0.0 { self.blade(w, (u0 + a) / 2.0, po, 2.95, c1) }
    }
    // ------------------------------------------------------------------ what stands on the roofs
    fn flat(&mut self, mat: &str, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) { self.m.quad_uv(mat, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [0.0; 2]) }
    /// What lies on a flat roof between its walls: a pale border, a drain line beside it, seams.
    fn roofing(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        if x1 - x0 < 1.6 || y1 - y0 < 1.6 || self.m.l == 2 { return }
        let (e, h) = (0.4, z + 0.03);
        self.flat("Paving", x0, y0, x0 + e, y1, h); self.flat("Paving", x1 - e, y0, x1, y1, h); self.flat("Paving", x0 + e, y0, x1 - e, y0 + e, h); self.flat("Paving", x0 + e, y1 - e, x1 - e, y1, h);
        if self.m.l > 0 { return }
        for x in [x0 + e, x1 - e - 0.12] { self.flat("Seam", x, y0 + e, x + 0.12, y1 - e, h) }
        let n = rnd0((y1 - y0) / 2.4, 1.0);
        for k in 1..n { let y = y0 + (y1 - y0) * k as f64 / n as f64; self.flat("Seam", x0 + e + 0.12, y - 0.04, x1 - e - 0.12, y + 0.04, h) }
    }
    fn hatch(&mut self, x: f64, y: f64, z: f64) {
        if !self.m.near() { self.m.bx("Copper", x - 0.6, y - 0.7, z, x + 0.6, y + 0.7, z + 0.5, "b"); return }
        self.m.bx("Trim", x - 0.55, y - 0.65, z, x + 0.55, y + 0.65, z + 0.42, "b"); self.m.bx("Copper", x - 0.62, y - 0.72, z + 0.42, x + 0.62, y + 0.72, z + 0.52, "");
        for q in [-0.36, 0.36] { self.m.bx("Frame", x + 0.66, y + q - 0.03, z, x + 0.72, y + q + 0.03, z + 1.35, "b") }
        for k in 0..if self.sh == 2 { 2 } else { 3 } { let t = 0.35 * k as f64; self.m.bx("Frame", x + 0.67, y - 0.33, z + 0.3 + t, x + 0.71, y + 0.33, z + 0.35 + t, "fkb") }
    }
    fn cowl(&mut self, x: f64, y: f64, z: f64, h: f64) {
        if self.sh == 2 && self.gr == 3 && h < 0.7 { return }
        if !self.m.near() { if self.m.mid() { self.m.bx("Trim", x - 0.17, y - 0.17, z, x + 0.17, y + 0.17, z + h, "bt"); self.cyl("Copper", x, y, 0.33, 0.0, z + h, z + h + 0.3, 4, true, false) } return }
        self.cyl("Trim", x, y, 0.19, 0.15, z, z + h, 5, false, false); self.cyl("Copper", x, y, 0.33, 0.0, z + h + 0.02, z + h + 0.3, 5, true, false)
    }
    fn duct(&mut self, x: f64, y0: f64, y1: f64, z: f64) {
        if self.m.l == 2 { return }
        self.m.bx("Trim", x - 0.3, y0, z + 0.2, x + 0.3, y1, z + 0.72, ""); self.m.bx("Copper", x - 0.4, y1 - 0.95, z + 0.72, x + 0.4, y1 - 0.1, z + 1.0, "b");
        for k in 0..2 { let y = y0 + (y1 - y0) * (0.2 + 0.6 * k as f64); self.m.bx("Timber", x - 0.45, y - 0.1, z, x + 0.45, y + 0.1, z + 0.2, "b") }
    }
    /// A raised lawn in a stone kerb, with a few shrubs along its middle.
    fn lawn(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        if x1 - x0 < 0.7 || y1 - y0 < 0.7 { return }
        let l = std::mem::replace(&mut self.m.l, 0);
        self.m.bx("Trim", x0, y0, z, x1, y1, z + 0.38, "b");
        self.flat("Lawn", x0 + 0.2, y0 + 0.2, x1 - 0.2, y1 - 0.2, z + 0.42);
        self.m.l = l;
        let n = rnd0((y1 - y0) / 3.2, 1.0);
        for k in 0..n {
            let (x, y) = ((x0 + x1) / 2.0 + (x1 - x0) * if k % 2 == 0 { 0.16 } else { -0.16 }, y0 + (y1 - y0) * (k as f64 + 0.5) / n as f64);
            let q = (x1 - x0).min(y1 - y0).mul_add(0.24, 0.0).min(0.75);
            if self.m.l > 0 { self.m.bx("Green", x - q * 0.85, y - q * 0.85, z + 0.4, x + q * 0.85, y + q * 0.85, z + 0.4 + q * 1.3, "b") }
            self.bush(x, y, z + 0.38, q, q * 1.7)
        }
    }
    /// A window set on a party wall: a stone frame a hand proud of the brick, its sill at z.
    fn sidewin(&mut self, w: Wall, z: f64) {
        let (g, h) = (0.5, 1.65);
        if self.m.l == 2 { self.q(w, "Pane~", -g, g, 0.05, z, z + h); return }
        self.bx(w, "Trim", -g - 0.16, g + 0.16, 0.0, 0.14, z - 0.16, z, "k"); self.bx(w, "Trim", -g - 0.16, g + 0.16, 0.0, 0.14, z + h, z + h + 0.26, "k");
        for s in [-1.0, 1.0] { self.bx(w, "Trim", s * (g + 0.05) - 0.05, s * (g + 0.05) + 0.05, 0.0, 0.09, z, z + h, "kbt") }
        self.gl(w, &[[-g, z], [g, z], [g, z + h], [-g, z + h]], 0.03);
        if self.m.near() { self.bx(w, "Frame", -0.03, 0.03, 0.03, 0.07, z, z + h, "kbt"); self.bx(w, "Frame", -g, g, 0.03, 0.08, z + h * 0.5 - 0.04, z + h * 0.5 + 0.04, "klr") }
    }
    /// A flat strip of metal along a ridge or a hip from a to b.
    fn cap(&mut self, mat: &str, a: V3, b: V3, n: V3, hw: f64) {
        let (t, u) = (norm(sub(b, a)), mul(norm(n), 0.06));
        let s = mul(norm(cross(n, t)), hw);
        self.face(mat, &[add(sub(a, s), u), add(add(a, s), u), add(add(b, s), u), add(sub(b, s), u)], n)
    }
    /// A dormer with a small gable: `w` runs along the eaves, its front stands at `o`, its foot at z, on a slope that
    /// rises `t` metres for each metre inward.
    fn dormer(&mut self, w: Wall, u: f64, o: f64, z: f64, hw: f64, h: f64, t: f64) {
        let (rise, v) = (hw * 0.62, 0.17);
        let (z1, zr, back) = (z + h, z + h + rise, o - (h + rise) / t - 0.12);
        for s in [-1.0, 1.0] { self.f(w, "Slate", &[[u + s * hw, o, z - 0.05], [u + s * hw, back, z - 0.05], [u + s * hw, back, z1], [u + s * hw, o, z1]], [s, 0.0, 0.0]) }
        self.f(w, "Trim", &[[u - hw, o, z - 0.1], [u + hw, o, z - 0.1], [u + hw, o, z1], [u, o, zr], [u - hw, o, z1]], [0.0, 1.0, 0.0]);
        let (g, a, b) = (hw * 0.68, z + 0.22, z1 + 0.02);
        if self.m.l == 2 { self.q(w, "Pane~", u - g, u + g, o + 0.05, a, b) } else {
            self.gl(w, &[[u - g, a], [u + g, a], [u + g, b], [u - g, b]], o + 0.03);
            if self.m.near() {
                self.bx(w, "Trim", u - 0.05, u + 0.05, o, o + 0.08, a, b, "kbt"); self.bx(w, "Trim", u - g, u + g, o, o + 0.08, a + (b - a) * 0.55, a + (b - a) * 0.55 + 0.08, "klr");
                for s in [-1.0, 1.0] { let c = u + s * (hw + g) / 2.0; self.bx(w, "Trim", c - (hw - g) / 2.0, c + (hw - g) / 2.0, o, o + 0.12, a, b, "kb") }
                self.bx(w, "Trim", u - hw - 0.06, u + hw + 0.06, o - 0.05, o + 0.2, z + 0.06, a, "k")
            } else { self.q(w, "Trim", u - 0.08, u + 0.08, o + 0.05, a, b) }
        }
        let (e, dz, f, th) = (hw + v, rise * (hw + v) / hw, o + 0.24, 0.16);
        for s in [-1.0, 1.0] {
            let p = |x: f64, o: f64, z: f64| [u + s * x, o, z];
            self.f(w, "Copper", &[p(0.0, f, zr + th), p(0.0, back, zr + th), p(e, back, zr + th - dz), p(e, f, zr + th - dz)], [s * rise, 0.0, hw]);
            if self.m.l == 2 { continue }
            self.f(w, "Trim", &[p(0.0, f, zr), p(e, f, zr - dz), p(e, f, zr + th - dz), p(0.0, f, zr + th)], [0.0, 1.0, 0.0]);
            if self.m.near() { self.f(w, "Trim", &[p(e, f, zr - dz), p(e, back, zr - dz), p(e, back, zr + th - dz), p(e, f, zr + th - dz)], [s, 0.0, 0.0]); self.f(w, "Trim", &[p(0.0, f, zr), p(0.0, back, zr), p(e, back, zr - dz), p(e, f, zr - dz)], [-s * rise, 0.0, -hw]) }
        }
    }
    /// A window lying in a slope, from o0 (low) to o1 (high) inward of the eaves `w`.
    fn rooflight(&mut self, w: Wall, u: f64, o0: f64, o1: f64, z: f64, t: f64) {
        let n = [0.0, t, 1.0];
        let p = |u: f64, i: f64, e: f64| [u, -i + e * t * 0.7, z + i * t + e];
        self.f(w, "Trim", &[p(u - 0.68, o0, 0.08), p(u + 0.68, o0, 0.08), p(u + 0.68, o1, 0.08), p(u - 0.68, o1, 0.08)], n);
        let q = [p(u - 0.5, o0 + 0.14, 0.12), p(u + 0.5, o0 + 0.14, 0.12), p(u + 0.5, o1 - 0.14, 0.12), p(u - 0.5, o1 - 0.14, 0.12)];
        if self.m.l == 2 { self.f(w, "Pane~", &q, n) } else { self.fu(w, "Glass", &q, n, &[[0.2, 0.9], [1.2, 0.9], [1.2, 1.9], [0.2, 1.9]], [9.0, 9.0]) }
    }
    /// A pitched roof over a long narrow house, ridge front to back, hipped at both ends or (`gable`) with a glazed gable
    /// towards the street. Dormers sit on the bay lines of the house: `every` bay on the east slope, or every second one.
    fn pitched(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, gable: bool, every: bool) {
        let (m, hw, d, t) = ((x0 + x1) / 2.0, (x1 - x0) / 2.0, y1 - y0, 0.78);
        let (ze, zr) = (z + 0.4, z + 0.4 + hw * t);
        let hy = (hw * 0.8).min(d * 0.32);
        let (ya, yb) = (if gable { y0 } else { y0 + hy }, y1 - hy);
        self.m.bx("Trim", x0, y0, z, x1, y1, ze, "bt");
        for (x, s) in [(x0, -1.0), (x1, 1.0)] { self.face("Slate", &[[x, y0, ze], [x, y1, ze], [m, yb, zr], [m, ya, zr]], [s * t, 0.0, 1.0]) }
        self.face("Slate", &[[x0, y1, ze], [x1, y1, ze], [m, yb, zr]], [0.0, 1.0, 1.0]);
        if !gable { self.face("Slate", &[[x0, y0, ze], [x1, y0, ze], [m, ya, zr]], [0.0, -1.0, 1.0]) }
        let l = std::mem::replace(&mut self.m.l, 0);
        self.m.bx("Copper", m - 0.16, ya, zr - 0.08, m + 0.16, yb, zr + 0.1, if l == 0 { "" } else { "b" });
        self.m.l = l;
        for (x, s) in [(x0, -1.0), (x1, 1.0)] {
            self.cap("Copper", [x, y1, ze], [m, yb, zr], [s, 1.0, 1.4], 0.13);
            if !gable { self.cap("Copper", [x, y0, ze], [m, ya, zr], [s, -1.0, 1.4], 0.13) }
        }
        let inside = |y: f64, g: f64| y - g > ya + if gable { 0.5 } else { -0.35 * hy } && y + g < yb + 0.35 * hy;
        if gable {
            let (w, own) = (Wall::new([x0, y0], [1.0, 0.0]), self.own);
            self.f(w, own, &[[0.0, 0.0, ze], [2.0 * hw, 0.0, ze], [hw, 0.0, zr]], [0.0, 1.0, 0.0]);
            for (a, b) in [([0.0, ze], [hw, zr]), ([hw, zr], [2.0 * hw, ze])] {
                // the raised verge
                let p = |q: V2, o: f64, e: f64| [q[0], o, q[1] + e];
                self.f(w, "Trim", &[p(a, 0.12, -0.12), p(b, 0.12, -0.12), p(b, 0.12, 0.2), p(a, 0.12, 0.2)], [0.0, 1.0, 0.0]);
                self.f(w, "Trim", &[p(a, 0.12, 0.2), p(b, 0.12, 0.2), p(b, -0.25, 0.2), p(a, -0.25, 0.2)], [a[1] - b[1], 0.0, b[0] - a[0]]);
                self.f(w, "Trim", &[p(a, -0.25, -0.1), p(b, -0.25, -0.1), p(b, -0.25, 0.2), p(a, -0.25, 0.2)], [0.0, -1.0, 0.0])
            }
            // tall glass doors to the terrace
            let g = (hw * 0.42).min(1.5);
            let top = |u: f64| (ze + (hw - u) * t - 0.5).min(z + 2.75);
            self.f(w, "Trim", &[[hw - g - 0.16, 0.05, z], [hw + g + 0.16, 0.05, z], [hw + g + 0.16, 0.05, top(g) + 0.16], [hw, 0.05, top(0.0) + 0.3], [hw - g - 0.16, 0.05, top(g) + 0.16]], [0.0, 1.0, 0.0]);
            if self.m.l == 2 { self.q(w, "Pane~", hw - g, hw + g, 0.1, z + 0.2, top(g)) } else {
                self.gl(w, &[[hw - g, z + 0.15], [hw + g, z + 0.15], [hw + g, top(g)], [hw, top(0.0) + 0.12], [hw - g, top(g)]], 0.09);
                let near = self.m.near();
                for u in if near { vec![hw - g / 2.0, hw, hw + g / 2.0] } else { vec![hw] } { self.bx(w, "Frame", u - 0.05, u + 0.05, 0.09, 0.15, z, top((u - hw).abs()).max(top(g)), "kb") }
            }
        }
        if hw < 2.0 { return }
        let (e, w, gw) = (Wall::new([x1, y0], [0.0, 1.0]), Wall::new([x0, y1], [0.0, -1.0]), cl(hw * 0.27, 0.62, 0.95));
        let h = (hw * t - 0.45 * t - gw * 0.62 - 0.35).min(1.35);
        let n = (y1 - self.y0) / self.bay;
        for j in 0..n.ceil() as usize {
            let y = self.y0 + (j as f64 + 0.5) * self.bay;
            if !inside(y, gw) { continue }
            for (w, u, all) in [(e, y - y0, every), (w, y1 - y, false)] {
                if h > 0.7 && (all || j % 2 == 1) { self.dormer(w, u, -0.45, ze + 0.45 * t, gw, h, t) } else { self.rooflight(w, u, hw * 0.3, hw * 0.3 + 1.5_f64.min(hw * 0.5), ze, t) }
            }
        }
    }
    /// A paved patch round a raised lawn, and a bench.
    fn garden(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        if self.m.l == 2 { self.flat("Paving", x0, y0, x1, y1, z + 0.09) } else { self.m.bx("Paving", x0, y0, z, x1, y1, z + 0.09, "b") }
        let (w, z) = (x1 - x0, z + 0.09);
        let e = cl(w * 0.14, 0.35, 0.9);
        self.lawn(x0 + e, y0 + 0.5, x1 - e, y1 - if y1 - y0 > 3.0 { 1.2 } else { 0.5 }, z);
        if y1 - y0 > 3.0 && w > 2.6 { self.bench((x0 + x1) / 2.0, y1 - 0.5, z) }
    }
    /// A skylight: a curb, sloping glass both ways, glazing bars, a ridge cap.
    fn lantern(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, h: f64) {
        self.m.bx("Trim", x0, y0, z, x1, y1, z + 0.45, "b");
        let (m, e, zb) = ((x0 + x1) / 2.0, 0.1, z + 0.46);
        let (a, b, c, d, zt) = (x0 + e, y0 + e, x1 - e, y1 - e, zb + h);
        let hy = ((d - b) * 0.25).min(0.9);
        for (p, n) in [
            (vec![[a, b, zb], [a, d, zb], [m, d - hy, zt], [m, b + hy, zt]], [-1.0, 0.0, 1.0]), (vec![[c, b, zb], [c, d, zb], [m, d - hy, zt], [m, b + hy, zt]], [1.0, 0.0, 1.0]),
            (vec![[a, b, zb], [c, b, zb], [m, b + hy, zt]], [0.0, -1.0, 1.0]), (vec![[a, d, zb], [c, d, zb], [m, d - hy, zt]], [0.0, 1.0, 1.0]),
        ] { let uv: Vec<V2> = p.iter().map(|p| [if n[0] != 0.0 { p[1] } else { p[0] } * 0.1 + 0.3, 0.8 + p[2] - zb]).collect(); if self.m.l == 2 && n[1] != 0.0 { self.face("Pane~", &p, n) } else if self.m.l == 2 { self.face("PaneB~", &p, n) } else { self.face_uv("Glass", &p, n, Some(&uv), [9.0, 9.0]) } }
        if self.m.l == 2 { self.flat("Trim", m - 0.2, b + hy - 0.2, m + 0.2, d - hy + 0.2, zt + 0.1); return }
        if self.m.l == 1 {
            // the bars as flat strips just over the glass
            let n = rnd0((d - b - 2.0 * hy) / 1.6, 2.0);
            for k in 0..=n { let y = b + hy + (d - b - 2.0 * hy) * k as f64 / n as f64; for (x, g) in [(a, -1.0), (c, 1.0)] { let (e, t) = (0.05, 0.055); self.face("Trim", &[[x + g * e, y - t, zb + e], [x + g * e, y + t, zb + e], [m + g * e, y + t, zt + e], [m + g * e, y - t, zt + e]], [g, 0.0, 1.0]) } }
            for (x, g) in [(a, -1.0), (c, 1.0)] { for (y, yy, q) in [(b, b + hy, -1.0), (d, d - hy, 1.0)] { let t = 0.12; self.face("Trim", &[[x + g * 0.03 - g * t, y, zb + 0.06], [x + g * 0.03 + g * t, y, zb + 0.06], [m + g * t, yy, zt + 0.08], [m - g * t, yy, zt + 0.08]], [g, q, 1.0]) } }
            self.m.bx("Trim", m - 0.1, b + hy - 0.1, zt - 0.02, m + 0.1, d - hy + 0.1, zt + 0.14, "b");
            return;
        }
        let n = rnd0((d - b - 2.0 * hy) / 1.6, 2.0);
        let (s, l) = (norm([m - a, 0.0, zt - zb]), (m - a).hypot(zt - zb));
        for k in 0..=n { let y = b + hy + (d - b - 2.0 * hy) * k as f64 / n as f64; for (g, x) in [(1.0, a), (-1.0, c)] { self.m.obox("Trim", [x, y, zb], [0.0, g, 0.0], [-g * s[2], 0.0, s[0]], [g * s[0], 0.0, s[2]], 0.09, 0.16, l, "btf") } }
        for (x, y, yy) in [(a, b, b + hy), (c, b, b + hy), (a, d, d - hy), (c, d, d - hy)] {
            let t = [m - x, yy - y, zt - zb];
            let l = dot(t, t).sqrt();
            let t = norm(t);
            let r = norm(cross([0.0, 0.0, 1.0], t));
            self.m.obox("Trim", [x, y, zb], r, cross(t, r), t, 0.1, 0.16, l, "bt")
        }
        self.m.bx("Trim", m - 0.11, b + hy - 0.1, zt - 0.02, m + 0.11, d - hy + 0.1, zt + 0.14, "")
    }
    /// A chimney of two flues along y.
    fn chimney(&mut self, x: f64, y: f64, z: f64, h: f64, mat: &str) {
        let (lx, ly, far) = (0.62, 0.62 + 0.42, self.m.l == 2);
        let mut b = |m: &str, e: f64, z0: f64, z1: f64, s: &str| self.m.bx(m, x - lx / 2.0 - e, y - ly / 2.0 - e, z0, x + lx / 2.0 + e, y + ly / 2.0 + e, z1, s);
        b(mat, 0.0, z, z + h, "bt");
        if far { self.flat("Trim", x - 0.4, y - 0.6, x + 0.4, y + 0.6, z + h); return }
        b(mat, 0.09, z + h - 0.5, z + h - 0.18, ""); b("Trim", 0.12, z + h, z + h + 0.14, "");
        if self.m.l == 1 { self.m.bx("BrickB", x - 0.16, y - 0.42, z + h + 0.14, x + 0.16, y + 0.42, z + h + 0.5, "b"); return }
        for k in 0..2 { self.cyl("BrickB", x, y + (k as f64 - 0.5) * 0.5, 0.18, 0.14, z + h + 0.14, z + h + 0.6, 5, true, false) }
    }
    /// A stair head as a small house with a pitched roof, ridge along y, door to the south.
    fn gablehut(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64) {
        let (h, rise, v, t) = (2.35, 0.95, 0.22, 0.16);
        let m = (x0 + x1) / 2.0;
        let (zr, s) = (z + h + rise, rise / (m - x0));
        let ze = z + h - v * s;
        for (x, n) in [(x0, -1.0), (x1, 1.0)] { self.face("Timber", &[[x, y0, z], [x, y1, z], [x, y1, z + h], [x, y0, z + h]], [n, 0.0, 0.0]) }
        for (y, n) in [(y0, -1.0), (y1, 1.0)] { self.face("Timber", &[[x0, y, z], [x1, y, z], [x1, y, z + h], [m, y, zr], [x0, y, z + h]], [0.0, n, 0.0]) }
        let (a, b) = (y0 - v, y1 + v);
        for (g, x) in [(-1.0, x0 - v), (1.0, x1 + v)] {
            self.face("Copper", &[[x, a, ze + t], [x, b, ze + t], [m, b, zr + t], [m, a, zr + t]], [g * s, 0.0, 1.0]);
            if self.m.l == 2 { continue }
            self.face("Trim", &[[x, a, ze], [x, b, ze], [m, b, zr], [m, a, zr]], [-g * s, 0.0, -1.0]);
            self.face("Trim", &[[x, a, ze], [x, b, ze], [x, b, ze + t], [x, a, ze + t]], [g, 0.0, 0.0]);
            for (y, n) in [(a, -1.0), (b, 1.0)] { self.face("Trim", &[[x, y, ze], [m, y, zr], [m, y, zr + t], [x, y, ze + t]], [0.0, n, 0.0]) }
            if !self.m.near() { continue }
            let (k, r, l, nn) = (rnd0((b - a) / 0.85, 2.0), norm([m - x, 0.0, zr - ze]), (m - x).hypot(zr - ze), norm([g * s, 0.0, 1.0]));
            for i in 0..=k { self.m.obox("Copper", [x, a + 0.04 + (b - a - 0.08) * i as f64 / k as f64, ze + t], [0.0, -g, 0.0], nn, r, 0.06, 0.12, l, "bt") }
        }
        let (w, l) = (Wall::new([x0, y0], [1.0, 0.0]), (x1 - x0) / 2.0);
        if !self.m.near() { self.q(w, "Frame", l - 0.5, l + 0.5, 0.05, z, z + 2.05); return }
        self.bx(w, "Trim", l - 0.56, l + 0.56, 0.0, 0.05, z, z + 2.12, "kb"); self.bx(w, "Frame", l - 0.45, l + 0.45, 0.05, 0.09, z, z + 2.0, "kb");
        self.gl(w, &[[l - 0.28, z + 1.1], [l + 0.28, z + 1.1], [l + 0.28, z + 1.8], [l - 0.28, z + 1.8]], 0.12)
    }
    fn tank(&mut self, x: f64, y: f64, z: f64, r: f64) {
        let (leg, h, k) = (1.5, 2.0, r * 0.62);
        if !self.m.near() {
            let n = self.m.pick(10, 8, 6);
            if self.m.l == 2 { self.m.bx("Frame", x - k * 0.7, y - k * 0.7, z, x + k * 0.7, y + k * 0.7, z + leg + 0.2, "bt") } // (its legs as one dark block)
            if self.m.mid() { for sx in [-1.0, 1.0] { for sy in [-1.0, 1.0] { self.m.bx("Frame", x + sx * k - 0.1, y + sy * k - 0.1, z, x + sx * k + 0.1, y + sy * k + 0.1, z + leg, "bt") } } }
            if self.m.mid() { self.m.bx("Frame", x - r * 0.9, y - r * 0.9, z + leg, x + r * 0.9, y + r * 0.9, z + leg + 0.16, "b") }
            self.cyl("Timber", x, y, r, r * 0.95, z + leg + 0.16, z + leg + 0.16 + h, n, false, false); self.cyl("Copper", x, y, r * 1.14, 0.0, z + leg + 0.16 + h, z + leg + 1.01 + h, n, true, false);
            return;
        }
        for sx in [-1.0, 1.0] { for sy in [-1.0, 1.0] { let (p, q) = (x + sx * k, y + sy * k); self.m.bx("Trim", p - 0.16, q - 0.16, z, p + 0.16, q + 0.16, z + 0.12, "b"); self.m.bx("Frame", p - 0.08, q - 0.08, z + 0.12, p + 0.08, q + 0.08, z + leg, "bt") } }
        for s in [-1.0, 1.0] { let z = z + leg * 0.5; self.m.bx("Frame", x + s * k - 0.05, y - k + 0.08, z, x + s * k + 0.05, y + k - 0.08, z + 0.1, "fk"); self.m.bx("Frame", x - k + 0.08, y + s * k - 0.05, z, x + k - 0.08, y + s * k + 0.05, z + 0.1, "lr") }
        self.m.bx("Frame", x - r * 0.9, y - r * 0.9, z + leg, x + r * 0.9, y + r * 0.9, z + leg + 0.16, "");
        let z = z + leg + 0.16;
        self.cyl("Timber", x, y, r, r * 0.94, z, z + h, 10, false, false);
        for q in [0.2, 0.55, 0.88] { let c = r * (1.0 - 0.06 * q) + 0.03; self.cyl("Frame", x, y, c, c, z + h * q - 0.045, z + h * q + 0.045, 10, false, false) }
        self.cyl("Trim", x, y, r * 1.14, r * 1.14, z + h, z + h + 0.1, 10, false, true); self.cyl("Copper", x, y, r * 1.14, 0.0, z + h + 0.1, z + h + 0.85, 10, true, false)
    }
    fn rail(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, sides: &str) {
        for (s, a, b) in [('S', [x0, y0], [x1, y0]), ('E', [x1, y0], [x1, y1]), ('N', [x1, y1], [x0, y1]), ('W', [x0, y1], [x0, y0])] { if sides.contains(s) { let (w, l) = Wall::from(a, b); self.railing(w, 0.0, l, -0.08, z, "Timber", 0.42, 2) } }
    }
    /// A rail a metre high: posts, and flat pickets every `pick` metres or `bars` bars between them.
    fn railing(&mut self, w: Wall, u0: f64, u1: f64, o: f64, z: f64, mat: &str, pick: f64, bars: usize) {
        let h = 1.0;
        if !self.m.near() {
            // top and bottom rail, a little deeper for the pickets left out
            for s in [1.0, -1.0] {
                let p = |z: f64| [[u0, o + 0.004 * s, z], [u1, o + 0.004 * s, z]];
                for (a, b) in if self.m.mid() { vec![(0.12, 0.3), (0.72, 1.0)] } else { vec![(0.46, 1.0)] } { let (q, r) = (p(z + a), p(z + b)); self.f(w, mat, &[q[0], q[1], r[1], r[0]], [0.0, s, 0.0]) }
            }
            return;
        }
        self.bx(w, mat, u0, u1, o - 0.06, o + 0.06, z + h - 0.08, z + h, ""); self.bx(w, mat, u0, u1, o - 0.03, o + 0.03, z + 0.14, z + 0.2, "");
        let (n, k) = (rnd0((u1 - u0) / 2.4, 1.0), rnd0((u1 - u0) / pick, 2.0));
        for i in 0..=n { let u = cl(u0 + (u1 - u0) * i as f64 / n as f64, u0 + 0.06, u1 - 0.06); self.bx(w, mat, u - 0.06, u + 0.06, o - 0.06, o + 0.06, z, z + h + 0.08, "b") }
        if bars > 0 { for i in 0..bars { let q = z + 0.2 + (h - 0.28) * (i + 1) as f64 / (bars + 1) as f64; self.bx(w, mat, u0, u1, o - 0.025, o + 0.025, q - 0.045, q + 0.045, "lr") } }
        else { for i in 0..k { let u = u0 + (u1 - u0) * (i as f64 + 0.5) / k as f64; for s in [1.0, -1.0] { let o = o + 0.01 * s; self.f(w, mat, &[[u - 0.04, o, z + 0.2], [u + 0.04, o, z + 0.2], [u + 0.04, o, z + h - 0.08], [u - 0.04, o, z + h - 0.08]], [0.0, s, 0.0]) } } }
    }
    /// A string of lamps from post to post.
    fn lights(&mut self, a: V2, b: V2, z: f64, sag: f64) {
        if !self.m.near() { return }
        let (w, l) = Wall::from(a, b);
        let n = rnd0(l / 1.4, 3.0);
        let p: Vec<V3> = (0..=n).map(|k| { let t = k as f64 / n as f64; [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z - sag * 4.0 * t * (1.0 - t)] }).collect();
        let r = [w.d[1] * 0.02, -w.d[0] * 0.02, 0.0];
        for s in p.windows(2) { self.face("Frame", &[sub(s[0], r), sub(s[1], r), add(s[1], r), add(s[0], r)], [0.0, 0.0, 1.0]) }
        for &[x, y, z] in &p[1..n] {
            let t = [0.0, 1.0, 2.0].map(|k: f64| [x + 0.11 * (2.1 * k).cos(), y + 0.11 * (2.1 * k).sin(), z - 0.2]);
            for k in 0..3 { let (a, b) = (t[k], t[(k + 1) % 3]); self.face("Light", &[a, b, [x, y, z - 0.01]], [a[0] + b[0] - 2.0 * x, a[1] + b[1] - 2.0 * y, 0.1]) }
            self.face("Light", &t, [0.0, 0.0, -1.0])
        }
    }
    /// A timber deck with a rail, planters, chairs, a parasol, strings of lights.
    fn terrace(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, sides: &str) {
        let (w, d, z1) = (x1 - x0, y1 - y0, z + 0.16);
        let near = self.m.near();
        if self.m.l == 2 { self.flat("Timber~", x0, y0, x1, y1, z1) } else { self.m.bx("Timber", x0, y0, z, x1, y1, if near { z + 0.1 } else { z1 }, "b") }
        let n = rnd0(w / 0.55, 4.0);
        if near { for k in 0..n { let a = x0 + w * k as f64 / n as f64; self.m.bx("Timber", a + 0.03, y0 - 0.02, z + 0.08, a + w / n as f64 - 0.03, y1 + 0.02, z1, "blr") } }
        self.rail(x0 + 0.05, y0 + 0.05, x1 - 0.05, y1 - 0.05, z1, sides);
        let c = [[x0 + 0.16, y0 + 0.16], [x1 - 0.16, y0 + 0.16], [x1 - 0.16, y1 - 0.16], [x0 + 0.16, y1 - 0.16]];
        for c in c { self.m.bx("Timber", c[0] - 0.11, c[1] - 0.11, z1, c[0] + 0.11, c[1] + 0.11, z1 + 2.6, "b") }
        let wide = w > 8.5;
        if wide {
            // lamps along both edges, on posts every six metres or so
            let k = rnd0(w / 6.0, 2.0);
            let x = |i: usize| c[0][0] + (c[1][0] - c[0][0]) * i as f64 / k as f64;
            for y in [c[0][1], c[2][1]] { for i in 0..k { if i > 0 { self.m.bx("Timber", x(i) - 0.11, y - 0.11, z1, x(i) + 0.11, y + 0.11, z1 + 2.6, "b") } self.lights([x(i), y], [x(i + 1), y], z1 + 2.55, 0.3) } }
        } else {
            self.lights(c[0], c[2], z1 + 2.55, 0.45);
            if !self.lite { self.lights(c[1], c[3], z1 + 2.55, 0.45) }
            self.lights(c[0], c[1], z1 + 2.55, 0.3)
        }
        // planters along the back, parted for a door ('d')
        let g = (w * 0.23).min(1.7);
        for (p, q) in if sides.contains('d') { vec![(x0 + 0.25, x0 + w / 2.0 - g), (x0 + w / 2.0 + g, x1 - 0.25)] } else { vec![(x0 + 0.25, x1 - 0.25)] } {
            self.mute = self.m.l == 2;
            self.planter(p, y1 - 0.75, q, y1 - 0.22, z1, 0.45, "Trim");
            if self.mute { self.flat("Trim", p, y1 - 0.8, q, y1 - 0.2, z1 + 0.4) }
            self.mute = false
        }
        let k = cl(((d - 1.4) / 2.5).trunc(), 1.0, 2.0) as usize;
        let m = if wide { rnd0(w / 3.4, 2.0) } else if self.lite || self.sh == 2 { 1 } else { cl(((w - 0.6) / 2.5).trunc(), 1.0, 2.0) as usize };
        for i in 0..k { for j in 0..m {
            let (x, y) = (x0 + w * (j as f64 + 0.5) / m as f64, y0 + 0.3 + (d - 1.2) * (i as f64 + 0.5) / k as f64);
            self.setting(x, y, z1, 0.5 + 1.1 * ((i + j) % 3) as f64);
            if (i + j) % 2 == 0 { self.parasol(x + 0.02, y + 0.02, z1, 1.15, 2.35, "Canvas", "Trim", 0.45) }
        } }
    }
    /// Lanterns evenly spaced on the centre line from r0 to r1, so that no strip stays half bare.
    fn lanterns(&mut self, m: f64, lw: f64, r0: f64, r1: f64, z: f64) {
        let k = ((r1 - r0) / 9.0).floor().max(1.0) as usize;
        let c = (r1 - r0) / k as f64;
        let l = cl(c - 3.6, 1.4, 5.0) / 2.0;
        for i in 0..k { let q = r0 + c * (i as f64 + 0.5); self.lantern(m - lw, q - l, m + lw, q + l, z, lw * 0.75) }
    }
    /// Finishes one long narrow roof; the rectangle is the clear floor between the walls. Everything stands on the centre line or beside it.
    fn dress(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, z: f64, kind: &str) {
        let (w, d, m) = (x1 - x0, y1 - y0, (x0 + x1) / 2.0);
        if w < 1.6 || d < 1.8 { return }
        if !["deck", "pitch", "street", "attic"].contains(&kind) && w >= 2.4 { self.roofing(x0, y0, x1, y1, z) }
        let (lw, off) = (cl(w - 1.9, 0.9, (w * 0.5).max(2.9)) / 2.0, (w / 2.0 - 0.95).min(1.6));
        match if w < 2.4 { "plain" } else { kind } {
            "lanterns" => {
                let k = rnd0(d / 11.0, 1.0);
                let c = d / k as f64;
                let l = cl(c - 3.6, 1.4, 6.0) / 2.0;
                for i in 0..k { let q = y0 + c * (i as f64 + 0.5); self.lantern(m - lw, q - l, m + lw, q + l, z, lw * 0.75) }
                for i in 1..k { let q = y0 + c * i as f64; if i % 2 == 1 { self.hatch(m - off * 0.5, q, z); self.cowl(m + off, q - 0.3, z, 0.75); self.cowl(m + off, q + 0.5, z, 0.55) } else { self.duct(m, q - 0.9, q + 0.9, z) } }
                if k == 1 && d > 5.5 { self.cowl(m - off, y1 - 0.8, z, 0.75); self.cowl(m - off + 0.75, y1 - 0.8, z, 0.55) }
            }
            "pitch" => self.pitched(x0, y0 - 0.1, x1, y1 + 0.06, z, false, false),
            "street" => self.pitched(x0, y0 - 0.1, x1, y1 + 0.06, z, false, true),
            "attic" if d > 9.0 => {
                let l = (d * 0.36).min(6.4);
                self.terrace(x0 + 0.1, y0 + 0.1, x1 - 0.1, y0 + l, z, "Sd");
                self.pitched(x0, y0 + l + 0.3, x1, y1 + 0.06, z, true, true)
            }
            "terrace" | "court" | "attic" => {
                let l = (d * 0.5).min(7.2);
                self.terrace(x0 + 0.2, y0 + 0.25, x1 - 0.2, y0 + 0.25 + l, z, "SN");
                let mut r = y0 + 0.25 + l;
                let hw = (w / 2.0 - 0.5).min(1.2);
                if y1 - r > 3.9 { if kind == "court" { self.tank(m, r + 1.75, z, (w * 0.25).min(1.15)) } else { self.gablehut(m - hw, r + 0.25, m + hw, r + 3.1, z) } r += 3.1 }
                if kind == "terrace" && self.sh == 1 && y1 - r > 5.5 { self.tank(m, r + 2.4, z, (w * 0.25).min(1.25)); r += 4.2 }
                // what is left: a planted court at the back, and skylights evenly spaced before it
                let g = if y1 - r > 8.5 { 5.2 } else { 0.0 };
                if g > 0.0 { self.garden(x0 + 0.4, y1 - 0.4 - g, x1 - 0.4, y1 - 0.4, z) }
                let e = y1 - g;
                if e - r > 14.0 { self.lanterns(m, lw, r, e, z) }
                else if e - r > 3.2 { let l = cl(e - r - 1.8, 1.6, 5.6) / 2.0; self.lantern(m - lw, (r + e) / 2.0 - l, m + lw, (r + e) / 2.0 + l, z, lw * 0.75) }
                else if e - r > 1.6 { self.lawn(x0 + 0.4, r + 0.35, x1 - 0.4, e - 0.35, z) }
            }
            "tank" => {
                let l = cl(d * 0.3, 1.8, 5.0);
                self.lantern(m - lw, y0 + 0.9, m + lw, y0 + 0.9 + l, z, lw * 0.75);
                let mut r = y0 + 0.9 + l;
                if y1 - r > 3.2 { self.tank(m, r + 1.7, z, (w * 0.25).min(1.1)); r += 3.1 }
                let g = cl(y1 - r - 1.4, 0.0, 4.6);
                if g > 2.2 {
                    self.garden(x0 + 0.55, y1 - 0.5 - g, x1 - 0.55, y1 - 0.5, z);
                    let free = y1 - 0.5 - g - r;
                    if free > 4.4 { self.duct(m - off * 0.6, r + 0.8, r + 3.2, z); self.hatch(m + off * 0.6, r + 1.9, z); if free > 10.0 { self.lanterns(m, lw, r + 3.0, y1 - 0.5 - g, z) } } else if free > 1.8 { self.hatch(m, y1 - 0.5 - g - 0.9, z) }
                }
            }
            "deck" => self.terrace(x0 + 0.15, y0 + 0.2, x1 - 0.15, y1 - 0.2, z, ""),
            "beds" => { let g = (d - 0.3).min(5.5); self.garden(x0 + 0.45, y0 + 0.15, x1 - 0.45, y0 + 0.15 + g, z); let r = y1 - y0 - g; if r > 3.6 { let (c, l) = (y0 + g + r / 2.0 + 0.1, cl(r - 1.8, 1.5, 5.6) / 2.0); self.lantern(m - lw, c - l, m + lw, c + l, z, lw * 0.75) } }
            "small" => {
                let l = cl(d - 2.4, 1.2, 4.2) / 2.0;
                let c = y0 + 0.8 + l;
                self.lantern(m - lw, c - l, m + lw, c + l, z, lw * 0.75);
                if y1 - c - l > 1.0 { self.cowl(m - off, c + l + 0.6, z, 0.6); self.cowl(m - off + 0.7, c + l + 0.6, z, 0.45) }
            }
            _ => {
                // too narrow for people: planted beds with a gap between them
                let k = rnd0(d / 5.0, 1.0);
                for i in 0..k { self.lawn(x0 + 0.2, y0 + d * i as f64 / k as f64 + 0.35, x1 - 0.2, y0 + d * (i + 1) as f64 / k as f64 - 0.35, z) }
            }
        }
    }
    fn finial(&mut self, w: Wall, u: f64, z: f64, o: f64, s: f64) { let p = w.at(u, o, 0.0); self.spike(p[0], p[1], z, s, 0.46 * s) }
    /// A turned stone knob with a point.
    fn spike(&mut self, x: f64, y: f64, z: f64, s: f64, up: f64) {
        match self.m.l {
            0 => { self.cyl("Trim", x, y, 0.13 * s, 0.26 * s, z, z + 0.34 * s, 6, false, false); self.cyl("Trim", x, y, 0.26 * s, 0.0, z + 0.34 * s, z + 0.34 * s + up, 6, true, false) }
            1 => self.cyl("Trim", x, y, 0.27 * s, 0.0, z - 0.02, z + 0.34 * s + up, 4, true, false),
            _ => {}
        }
    }
    /// A painted name board in a moulded frame.
    fn panel(&mut self, w: Wall, u0: f64, u1: f64, z0: f64, z1: f64, mat: &str) { if !self.m.near() { if self.m.mid() { self.q(w, "Trim", u0 - 0.13, u1 + 0.13, 0.05, z0 - 0.13, z1 + 0.13) } self.q(w, mat, u0, u1, 0.1, z0, z1); return } self.bx(w, "Trim", u0 - 0.13, u1 + 0.13, 0.0, 0.08, z0 - 0.13, z1 + 0.13, "k"); self.bx(w, mat, u0, u1, 0.08, 0.115, z0, z1, "k") }
    // ------------------------------------------------------------------ the fronts of the separate houses
    fn front(&mut self, w: Wall, l: f64, h: &mut House, corner: [bool; 2]) {
        let House { t, mat, rr, gh, nf, .. } = *h;
        let (z, pw, one) = (floors_z(gh, rr, nf), 0.42, nf == 1);
        let (a, b, m, porch, lite) = (pw, l - pw, l / 2.0, self.gr == 3, self.lite);
        let cw = b - a;
        self.skin(w, mat, 0.0, l, rr + 0.12, if one { GH } else { gh.min(GH + 0.3) }, false);
        let door = if l < 5.0 && t == 2 { None } else { Some(if (t == 1 || t == 3) && l > 5.6 { m } else if t == 0 { a + 1.25 } else { b - 1.25 }) };
        let on = |c: bool| if c { 1.0 } else { 0.0 };
        self.base(w, mat, 0.0, l, Shop { gh: if one { GH } else { gh.min(GH + 0.3) }, door, board: ["Canvas", "Frame"][t % 2], aw: if porch { 0.0 } else { 1.35 }, cafe: h.cafe, pw, porch, cap: [on(corner[0]), on(corner[1])], lamps: if corner[1] { 2 } else { 1 }, sid: h.sid, co: [false, corner[1]], ..SHOPF });
        for f in 1..nf {
            let (z0, z1) = (z[f], z[f + 1]);
            let hh = z1 - z0;
            let (top, up, door) = (z0 + (hh - 0.5).min(4.1), cl((hh - 3.55) * 0.3, 0.0, 0.25), porch && f == 1);
            let sill = |d: bool, s: f64| z0 + if d { 0.14 } else { s };
            let mut ops: Vec<Win> = vec![];
            match t {
                0 => {
                    let n = rnd0(cw / 2.0, 2.0);
                    let c = cw / n as f64;
                    let ww = (c * 0.6).min(1.2);
                    for k in 0..n { let (d, u) = (door && k == n / 2, a + c * (k as f64 + 0.5)); ops.push(Win { head: "archk", sill: !d, ..win(u - ww / 2.0, u + ww / 2.0, sill(d, 0.95 + up), top - ww / 2.0, ww / 2.0) }) }
                    self.wall(w, mat, a, b, z0, z1, &ops);
                    self.impost(w, a, b, &ops, 0.08, 0.1, top - ww / 2.0)
                }
                1 => {
                    let n = rnd0(cw / 2.1, 2.0);
                    let c = cw / n as f64;
                    let ww = (c * 0.56).min(1.15);
                    for k in 0..n { let (d, u) = (door && k == n / 2, a + c * (k as f64 + 0.5)); ops.push(Win { k: 4, sill: !d, ..win(u - ww / 2.0, u + ww / 2.0, sill(d, 0.85), top - 0.3, 0.26) }) }
                    self.wall(w, mat, a, b, z0, z1, &ops)
                }
                2 => {
                    let ww = (cw * 0.62).min(4.4);
                    let r = (ww * 0.42).min(1.45);
                    self.wall(w, mat, a, b, z0, z1, &[Win { mull: if ww > 2.6 { 3 } else { 2 }, k: 10, sill: !door, ..win(m - ww / 2.0, m + ww / 2.0, sill(door, 0.8), top + 0.1 - r, r) }]);
                    if (cw - ww) / 2.0 > 0.95 { for u in [a + (cw - ww) / 4.0, b - (cw - ww) / 4.0] { self.disc(w, "Canvas", u, top - 0.35 - r * 0.4, 0.24, 0.05, 10, "Trim") } }
                }
                _ => {
                    let n = rnd0(cw / 3.0, 2.0);
                    let c = cw / n as f64;
                    let ww = (c * 0.66).min(1.9);
                    for k in 0..n { let (d, u) = (door && k == 0, a + c * (k as f64 + 0.5)); ops.push(Win { head: "cap", sill: !d, ..win(u - ww / 2.0, u + ww / 2.0, sill(d, 0.85), top - 0.35, 0.0) }) }
                    self.wall(w, mat, a, b, z0, z1, &ops);
                    if f < nf - 1 { self.band(w, "Trim", a, b, 0.0, 0.08, z1 - 0.1, z1 + 0.08, "k") }
                }
            }
        }
        // the top: each front has its own
        self.bare = false;
        let e = on(one);
        let pt = rr + [0.95, 1.05, 0.8, 0.75][t] + e * 0.75; // height of the parapet at the party walls
        if self.m.mid() { self.q(w, mat, a, b, 0.0, if one { GH + 0.1 } else { rr }, rr + 0.12) }
        for (p, q, cc) in [(0.0, a, corner[0]), (b, l, corner[1])] {
            self.keep(w, mat, p, q, -0.4, 0.1, if one { GH } else { gh } + 0.1, pt + 0.12, self.m.pick("", "bt", "bt"));
            if !cc { self.coping(w, p - 0.06, q + 0.06, pt + 0.12, -0.46, 0.17, 0.16); self.finial(w, (p + q) / 2.0, pt + 0.28, -0.15, 1.0) }
        }
        let zz = rr + 0.12;
        match t {
            0 => {
                let (c0, c1, s, hh) = (m - cw * 0.27, m + cw * 0.27, cw * 0.12, 0.95 + e * 0.6);
                self.corbels(w, mat, a, b, pt - 0.62, 0.72, 0.16, 0.34);
                self.blocks(w, mat, &[(a, c0 - s, pt), (c0 - s, c0, pt + hh * 0.4), (c0, c1, pt + hh), (c1, c1 + s, pt + hh * 0.4), (c1 + s, b, pt)], zz);
                if one { self.panel(w, c0, c1, pt - 1.65, pt - 1.05, "Canvas"); self.disc(w, "Trim", m, pt + hh * 0.45, 0.3, 0.07, 12, "") }
                else { self.panel(w, c0 + 0.3, c1 - 0.3, pt - 0.05, pt + hh - 0.28, "Canvas"); if !lite { let h = hh - 0.23; self.text(w, "STORES", m, pt - 0.05 + h * 0.2, h * 0.6, 0.145, c1 - c0 - 1.0) } }
            }
            1 => {
                self.keep(w, mat, a, b, -0.4, 0.0, zz, pt - 0.55, "bt");
                self.cornice(w, a, b, pt - 0.6, Cornice { h: 0.95, step: 0.8, lining: mat, ..CORNICE });
                if one { self.panel(w, a + 0.5, b - 0.5, GH + 0.45, GH + 1.0, "Frame") }
                let c = cw * 0.26;
                let ri = (c * 0.62).min(1.05);
                let ka = self.m.pick(8, 6, 4);
                let y = arc(m - c, m + c, pt + 0.6, ri, ka);
                let mut p = vec![[m - c - 0.5, pt + 0.6], [m - c - 0.01, pt + 0.6]];
                p.extend(&y[1..y.len() - 1]);
                p.extend([[m + c + 0.01, pt + 0.6], [m + c + 0.5, pt + 0.6]]);
                self.curved(w, mat, &p, pt + 0.34, -0.4, 0.2);
                self.disc(w, "Canvas", m, pt + 0.62 + ri * 0.42, 0.3, 0.05, 12, "Trim")
            }
            2 => {
                let (r, hh) = (cw * 0.34, 1.35 + e * 0.55);
                let mut p = vec![[a, pt], [m - r - 0.001, pt]];
                p.extend(arc(m - r, m + r, pt + 0.12, hh, self.m.pick(12, 8, 4)));
                p.extend([[m + r + 0.001, pt], [b, pt]]);
                self.curved(w, mat, &p, zz, -0.4, 0.2);
                self.band(w, "Trim", a, b, 0.0, 0.14, pt - 0.62, pt - 0.42, "k");
                self.panel(w, m - r * 0.62, m + r * 0.62, pt - 0.08, pt + 0.52, "Frame");
                if !lite { self.text(w, "MAIN ST", m, pt + 0.05, 0.34, 0.145, r) }
                if one { self.panel(w, a + 0.5, b - 0.5, GH + 0.45, GH + 1.0, "Canvas") }
            }
            _ => {
                let (st, hh) = (cw * 0.115, (1.5 + e * 0.5) / 3.0);
                let s = |k: f64| a + st * k;
                let r = |k: f64| b - st * k;
                self.corbels(w, mat, a, b, pt - 0.6, 0.72, 0.16, 0.34);
                self.blocks(w, mat, &[(s(0.0), s(1.0), pt), (s(1.0), s(2.0), pt + hh), (s(2.0), s(3.0), pt + hh * 2.0), (s(3.0), r(3.0), pt + hh * 3.0), (r(3.0), r(2.0), pt + hh * 2.0), (r(2.0), r(1.0), pt + hh), (r(1.0), r(0.0), pt)], zz);
                self.panel(w, s(3.0) + 0.35, r(3.0) - 0.35, pt + hh * 3.0 - 0.95, pt + hh * 3.0 - 0.4, "Canvas");
                if one { self.panel(w, a + 0.6, b - 0.6, GH + 0.45, GH + 0.95, "Frame") }
            }
        }
        h.pt = pt
    }
    /// The course at the springing that ties a row of arches together.
    fn impost(&mut self, w: Wall, a: f64, b: f64, ops: &[Win], least: f64, pr: f64, z: f64) {
        if self.m.l == 2 { return }
        for k in 0..=ops.len() { let (p, q) = (if k == 0 { a } else { ops[k - 1].b }, if k == ops.len() { b } else { ops[k].a }); if q - p > least { if self.m.near() { self.bx(w, "Trim", p, q, 0.0, pr, z - 0.2, z, "k") } else { self.q(w, "Trim", p, q, 0.06, z - 0.2, z) } } }
    }
    // ------------------------------------------------------------------ long side walls, backs
    /// A blank bay: a window bricked up long ago.
    fn blindbay(&mut self, w: Wall, mat: &str, a: f64, b: f64, z0: f64, z1: f64, zb: f64, zs: f64, ww: f64) {
        let (m, ww) = ((a + b) / 2.0, ww.min((b - a) * 0.6));
        self.wall(w, mat, a, b, z0, z1, &[Win { fill: dark(mat), rec: 0.12, k: 3, ..win(m - ww / 2.0, m + ww / 2.0, zb, zs, 0.2) }])
    }
    /// The two piers of one blank bay and their plinths.
    fn piers(&mut self, w: Wall, mat: &str, u0: f64, u1: f64, pw: f64, z1: f64) {
        for (p, q, l) in [(u0, u0 + pw, true), (u1 - pw, u1, false)] {
            let j = if l { "l" } else { "r" };
            self.pier(w, mat, p, q, 0.1, PV, z1, &format!("kbt{j}"));
            if self.m.mid() { self.band(w, "Trim", p - if l { 0.0 } else { 0.04 }, q + if l { 0.04 } else { 0.0 }, 0.0, 0.17, PV, PV + 0.55, &format!("kb{j}")) }
        }
        if self.m.mid() { self.band(w, "Trim", u0 + pw, u1 - pw, 0.0, 0.07, PV, PV + 0.55, "k") }
    }
    /// nb bays along the side street; the first nm belong to the main block, the rest to the lower wing. Not `rich`: the
    /// long party wall, with bricked up windows and one big painted sign.
    fn side(&mut self, w: Wall, l: f64, h: &House, nm: usize, nb: usize, rich: bool) {
        let (mat, p) = (h.mat, l / nb as f64);
        let gh = if h.nf == 1 { GH } else { h.gh };
        let sg = if rich || h.nf < 2 { None } else { signbays(nb - nm, nm, p) };
        let cut = if rich { nm } else { nb - nm } as f64 * p;
        for (u0, u1, r) in if rich { [(0.0, cut, h.rr), (cut, l, h.r)] } else { [(0.0, cut, h.r), (cut, l, h.rr)] } { if u1 - u0 > 0.1 { self.skin(w, mat, u0, u1, r + 0.02, gh, !rich) } }
        let mut run: Vec<(f64, f64, f64, f64)> = vec![]; // the parapet: from, to, foot, top; neighbours of one height are one piece
        for k in 0..nb {
            let i = if rich { k } else { nb - 1 - k }; // i counts from the street
            let main = i < nm;
            let (rr, nf) = if main { (h.rr, h.nf) } else { (h.r, h.nw) };
            let (z, pw, u0, u1) = (floors_z(gh, rr, nf), if rich && i == 0 { 0.42 } else { 0.3 }, k as f64 * p, (k + 1) as f64 * p);
            let (a, b) = (u0 + pw, u1 - pw);
            let m = (a + b) / 2.0;
            if rich && (i == 0 || i == nb - 1 || (nb > 5 && i == nb / 2) || (nb > 7 && i + 1 == nb / 2)) {
                self.base(w, mat, u0, u1, Shop { gh, door: if i == 0 { None } else { Some(m) }, board: ["Frame", "Canvas"][i % 2], aw: 1.1, cafe: if self.gr == 2 && i == 0 { Some(true) } else { None }, pw, lamps: 1, sid: h.sid + if i == 0 { 0 } else { 1 + i % 2 }, co: [true, false], hang: i > 0, ..SHOPF })
            } else {
                self.piers(w, mat, u0, u1, pw, gh);
                if rich || i % 2 == 0 {
                    if b - a > 2.3 { self.wall(w, mat, a, b, PV, gh, &[Win { mull: 2, ..thin(m - 1.05, m + 1.05, 1.45, 2.85, 0.32) }]) } else { self.wall(w, mat, a, b, PV, gh, &[thin(m - 0.5, m + 0.5, 1.45, 2.85, 0.2)]) }
                    if rich && b - a > 2.3 { let (x, y) = (w.at(m - 1.0, 0.12, 0.0), w.at(m + 1.0, 0.6, 0.0)); self.planter(x[0].min(y[0]), x[1].min(y[1]), x[0].max(y[0]), x[1].max(y[1]), PV, 0.5, "Timber") }
                } else { self.blindbay(w, mat, a, b, PV, gh, 1.35, 2.95, 1.3) }
                self.band(w, "Cornice", u0, u1, -0.02, 0.2, gh - 0.09, gh + 0.1, "k")
            }
            for f in 1..nf {
                let (z0, z1) = (z[f], z[f + 1]);
                let top = z0 + (z1 - z0 - 0.5).min(3.05);
                let n = if rich && p > 3.4 { 2 } else { 1 };
                let c = (b - a) / n as f64;
                let ww = (c * 0.6).min(1.05);
                if f == nf - 1 && sg.is_some_and(|s| k == s || k == s + 1) { continue }
                if !rich && i % 2 == 1 { self.blindbay(w, mat, a, b, z0, z1, z0 + 0.95, top - 0.2, 1.05); continue }
                let ops: Vec<Win> = (0..n).map(|j| { let u = a + c * (j as f64 + 0.5); Win { head: if rich { "side" } else { "thin" }, ..thin(u - ww / 2.0, u + ww / 2.0, z0 + 0.95, top - 0.22, 0.2) } }).collect();
                self.wall(w, mat, a, b, z0, z1, &ops)
            }
            let (fi, fm) = (i as f64, nm as f64);
            let pt = (rr + 0.55).max(if !main { h.rp } else if i == 0 { h.pt + 0.02 } else { rr + if fi < (fm * 0.3).max(1.0) { 1.25 } else if fi < fm * 0.65 { 0.95 } else { 0.65 } });
            let step = |k: usize| k == if rich { nm } else { nb - nm }; // (where the main block ends over the wing, and at the corners, the end of the pier shows)
            for (q0, q1, j) in [(u0, a, if k == 0 || step(k) { "" } else { "l" }), (b, u1, if k + 1 == nb || step(k + 1) { "" } else { "r" })] { self.pier(w, mat, q0, q1, 0.1, gh, rr + 0.02, &format!("kbt{j}")) }
            self.q(w, mat, a, b, 0.0, if nf == 1 { gh } else { rr }, rr + 0.02);
            if rich { self.corbels(w, mat, a, b, rr - 0.02, if self.lite { 1.15 } else { 0.95 }, 0.13, 0.26) }
            else if nf > 1 { for z in [gh + 0.5, rr - 0.4] { if (z > gh + 0.5 || !self.lite) && u0 > 0.5 && sg.map(|s| s + 1) != Some(k) { self.star(w, u0, z) } } }
            match run.last_mut() { Some(q) if (q.2, q.3) == (rr, pt) => q.1 = u1, _ => run.push((u0, u1, rr, pt)) }
        }
        self.bare = false;
        for (u0, u1, rr, pt) in run {
            // at the street it meets the corner post
            let (s, e) = (rich && u0 == 0.0, !rich && u1 > l - 0.01);
            self.keep(w, mat, u0 + if s { 0.41 } else { 0.0 }, u1 - if e { 0.41 } else { 0.0 }, -0.36, 0.1, rr + 0.02, pt, self.m.pick("t", "bt", "bt"));
            self.coping(w, u0 + if s { 0.45 } else { 0.0 }, u1 - if e { 0.45 } else { 0.0 }, pt, -0.42, 0.18, 0.16)
        }
        if let Some(s) = sg { let z = floors_z(gh, h.rr, h.nf); self.wallsign(w, mat, s as f64 * p + 0.46, (s + 2) as f64 * p - 0.46, z[h.nf - 1] + if h.nf == 2 { 0.1 } else { 0.02 }, h.rr + 0.42) }
        if !rich && nm < nb { self.pipe(w, (nb - nm) as f64 * p + 0.5, h.rr, 0.0) }
    }
    /// A back wall from z0 up to the roof z1; nf floors. `low`: the wall above a lower wing.
    fn rear(&mut self, w: Wall, l: f64, mat: &str, z0: f64, z1: f64, gh: f64, nf: usize, low: bool, pt: f64, corner: [f64; 2]) {
        let (a, b) = (0.36, l - 0.36);
        let n = rnd0((b - a) / if l < 12.0 { 2.6 } else { 3.7 }, 1.0);
        let c = (b - a) / n as f64;
        if low && self.m.l == 2 { self.q(w, mat, 0.0, l, 0.0, z0, z1 + 0.02); self.bare = true } else { self.skin(w, mat, 0.0, l, z1 + 0.02, gh, false) }
        for (u0, u1) in [(0.0, a), (b, l)] { self.pier(w, mat, u0, u1, 0.08, z0, z1 + 0.02, "kbt") }
        let zs: Vec<f64> = if low { (0..=nf).map(|k| z0 + (z1 - z0) * k as f64 / nf as f64).collect() } else {
            // the yard door, windows, a small roof over the door
            let ops: Vec<Win> = (0..n).map(|k| { let m = a + c * (k as f64 + 0.5); if k == 0 { Win { sill: false, mull: 0, rail: false, ..thin(m - 0.55, m + 0.55, PV, 2.55, 0.18) } } else { thin(m - 0.6, m + 0.6, 1.3, 2.75, 0.18) } }).collect();
            self.wall(w, mat, a, b, PV, gh, &ops);
            let m = a + c * 0.5;
            if !self.m.near() { self.q(w, "Timber", m - 0.55, m + 0.55, 0.06 - 0.2 * (self.m.l == 1) as u8 as f64, PV, 2.2) } else { self.bx(w, "Frame", m - 0.55, m + 0.55, -0.26, -0.18, PV, 2.2, "kblr") } if self.m.near() { self.bx(w, "Timber", m - 0.48, m + 0.48, -0.18, -0.14, PV + 0.1, 2.12, "k") } self.bx(w, "Copper", m - 0.95, m + 0.95, 0.0, 0.3, 2.92, 3.02, "");
            if l > 4.0 { self.lamp(w, m + 0.95, 0.0, 2.1) }
            self.band(w, "Trim", 0.0, l, 0.0, 0.1, gh - 0.09, gh + 0.09, "k");
            if nf == 1 { self.q(w, mat, a, b, 0.0, gh, z1 + 0.02) }
            (0..nf).map(|k| gh + (z1 - gh) * k as f64 / (nf as f64 - 1.0).max(1.0)).collect()
        };
        for f in 0..zs.len() - 1 {
            let (y0, y1) = (zs[f], zs[f + 1]);
            if y1 - y0 < 2.6 { self.q(w, mat, a, b, 0.0, y0, y1 + 0.02); continue }
            let top = y0 + (y1 - y0 - 0.45).min(2.95);
            let ops: Vec<Win> = (0..n).map(|k| { let (m, d) = (a + c * (k as f64 + 0.5), low && f == 0 && k == 0); Win { sill: !d, ..thin(m - 0.5, m + 0.5, y0 + if d { 0.2 } else { 0.95 }, top - 0.2, 0.18) } }).collect();
            self.wall(w, mat, a, b, y0, y1, &ops)
        }
        if zs.len() > 1 { self.q(w, mat, a, b, 0.0, z1, z1 + 0.02) }
        self.bare = false;
        self.keep(w, mat, 0.0, l, -0.36, 0.08, z1 + 0.02, pt, self.m.pick("t", "bt", "bt"));
        self.coping(w, -corner[0] * 0.13, l + corner[1] * 0.13, pt, -0.42, 0.16, 0.15);
        if !low { self.pipe(w, b + 0.1, z1, 0.06) }
    }
    /// The glass roof of the passage.
    fn vault(&mut self, p0: f64, p1: f64, y0: f64, y1: f64, zs: f64, rise: f64) {
        let n8 = if self.lite { 6 } else { 8 };
        let k = self.m.pick(n8, n8, 4);
        let (m, hw) = ((p0 + p1) / 2.0, (p1 - p0) / 2.0);
        let t = |i: usize| PI * i as f64 / k as f64;
        let p: Vec<V2> = (0..=k).map(|i| [m - hw * t(i).cos(), zs + rise * t(i).sin()]).collect();
        let out: Vec<V3> = (0..=k).map(|i| norm([-t(i).cos() * rise, 0.0, t(i).sin() * hw])).collect();
        let n = rnd0((y1 - y0) / 1.9, 4.0);
        let s = (y1 - y0) / n as f64;
        for c in p.windows(2) { let ([a, za], [b, zb]) = (c[0], c[1]); self.face_uv("Glass", &[[a, y0, za], [a, y1, za], [b, y1, zb], [b, y0, zb]], [za - zb, 0.0, b - a], Some(&[[0.2, 0.9], [0.2, 1.0], [1.2, 1.0], [1.2, 0.9]]), [9.0, 9.0]) }
        for j in 0..=n {
            let big = j % 3 == 0;
            let (t, o) = if big { (0.14, 0.22) } else { (0.07, 0.04) };
            let y = cl(y0 + j as f64 * s, y0 + t, y1 - t);
            for i in 0..k {
                let (a, b, oa, ob) = (p[i], p[i + 1], out[i], out[i + 1]);
                let (pa, pb) = ([a[0] + oa[0] * o, a[1] + oa[2] * o], [b[0] + ob[0] * o, b[1] + ob[2] * o]);
                self.face("Trim", &[[pa[0], y - t, pa[1]], [pb[0], y - t, pb[1]], [pb[0], y + t, pb[1]], [pa[0], y + t, pa[1]]], add(oa, ob));
                if big && self.m.near() { for (q, g) in [(y - t, -1.0), (y + t, 1.0)] { self.face("Trim", &[[a[0], q, a[1]], [b[0], q, b[1]], [pb[0], q, pb[1]], [pa[0], q, pa[1]]], [0.0, g, 0.0]) } }
            }
        }
        if !self.m.near() { for i in [k / 4, k - k / 4] { let (o, r) = (out[i], out[i]); let f = |g: f64, y: f64| [p[i][0] + o[2] * g + r[0] * 0.08, y, p[i][1] - o[0] * g + r[2] * 0.08]; self.face("Trim", &[f(-0.08, y0), f(0.08, y0), f(0.08, y1), f(-0.08, y1)], o) } }
        if self.m.near() { for i in [k / 4, k - k / 4] { let o = out[i]; self.m.obox("Trim", [p[i][0], (y0 + y1) / 2.0, p[i][1]], [o[2], 0.0, -o[0]], [0.0, 1.0, 0.0], o, 0.08, y1 - y0, 0.1, "bfk") } }
        self.m.bx("Copper", m - 0.42, y0 + 0.1, zs + rise + 0.16, m + 0.42, y1 - 0.1, zs + rise + 0.3, self.m.pick("", "b", "bfk"));
        if self.m.near() { for j in 0..n { let y = y0 + (j as f64 + 0.5) * s; self.m.bx("Trim", m - 0.3, y - 0.12, zs + rise - 0.03, m + 0.3, y + 0.12, zs + rise + 0.16, "bt") } }
    }
    /// The great arch at the end of the passage.
    fn gate(&mut self, w: Wall, l: f64, rr: f64, vs: f64, rise: f64, mat: &str) {
        let pw = cl(l * 0.13, 0.5, 0.8);
        let (a, b, m, rec) = (pw, l - pw, l / 2.0, 1.0);
        let wo = b - a;
        let zo = (vs + rise * 0.55).min(PV + 2.15 * wo);
        let r = wo / 2.0;
        let (zs, zt) = (zo - r, rr.max(zo + 0.35));
        if w.o[1] < 0.0 { self.door(w, m, 0.0); self.info.doors.rotate_right(1) } // the passage is the main door
        self.window(w, mat, Win { rec, head: "none", mull: 0, sill: false, k: 12, rail: false, ..win(a, b, PV, zs, r) }, PV, zt);
        for (u0, u1, uo, n) in [(0.0, a, 0.0, -1.0), (b, l, l, 1.0)] {
            // solid jambs: the brick runs back to the screen, on one plinth
            self.q(w, mat, u0, u1, 0.0, PV, zt);
            self.f(w, mat, &[[uo, 0.0, PV], [uo, -0.5, PV], [uo, -0.5, zt], [uo, 0.0, zt]], [n, 0.0, 0.0]);
            let (x0, x1) = if n < 0.0 { (u0 - 0.02, u1 + 0.05) } else { (u0 - 0.05, u1 + 0.02) };
            if self.m.l == 2 { self.q(w, "Trim", x0, x1, 0.1, PV, PV + 0.8); self.q(w, "Trim", x0, x1, 0.1, zs - 0.34, zs) }
            if self.m.mid() { self.bx(w, "Trim", x0, x1, -rec + 0.24, 0.1, PV, PV + 0.75, "kb"); self.bx(w, "Trim", x0, x1, -rec + 0.24, 0.1, zs - 0.32, zs - 0.02, self.m.pick("k", "kb", "")) }
        }
        let ka = self.m.pick(12, 6, 6);
        self.hood(w, a, b, zs, r, ka, 0.0, 0.42, 0.16, 0.0, "Trim", true, true);
        let o = -rec;
        self.bx(w, "Trim", a, b, o, o + 0.22, zs - 0.14, zs + 0.14, "klr"); // the glazed screen: fan above, doors below
        let fan: Vec<V3> = arc(a, b, zs + 0.001, r - 0.002, ka).iter().map(|q| [q[0], o + 0.04, q[1]]).collect();
        self.f(w, "Warm", &fan, [0.0, 1.0, 0.0]);
        let dw = (wo * 0.62).min(2.1);
        if !self.m.near() {
            // from afar: the door, one mullion each side, the transom
            self.leafdoor(w, m - dw / 2.0, m + dw / 2.0, o + 0.1, PV, zs, true);
            self.q(w, "Trim", a, b, o + 0.24, zs - 0.16, zs + 0.16);
            { let t = self.m.pick(0.09, 0.09, 0.18); for u in [m - dw / 2.0, m + dw / 2.0] { self.q(w, "Trim", u - t, u + t, o + 0.1, PV + 2.15, zs) } }
            if self.m.mid() {
                // the bars of the fan, the glazing bars beside the doors and the rail over them, as strips
                for k in 1..6 { let t = PI * k as f64 / 6.0; let (c, s, h, e) = (t.cos(), t.sin(), 0.09, r - 0.05); self.f(w, "Trim", &[[m + s * h, o + 0.12, zs - c * h], [m + c * e + s * h, o + 0.12, zs + s * e - c * h], [m + c * e - s * h, o + 0.12, zs + s * e + c * h], [m - s * h, o + 0.12, zs + c * h]], [0.0, 1.0, 0.0]) }
                for (u0, u1) in [(a, m - dw / 2.0), (m + dw / 2.0, b)] { let c = (u0 + u1) / 2.0; self.q(w, "Trim", c - 0.07, c + 0.07, o + 0.1, 0.8, zs) }
                let zm = PV + 2.6 + (zs - PV - 2.6) * 0.55;
                if zs - zm > 1.0 { self.q(w, "Trim", a, b, o + 0.16, zm - 0.1, zm + 0.1) }
            }
            if self.m.l == 2 { for s in arc(a, b, zs, r, ka).windows(2) { let (p, q) = (s[0], s[1]); self.f(w, mat, &[[p[0], 0.0, p[1]], [q[0], 0.0, q[1]], [q[0], o, q[1]], [p[0], o, p[1]]], [m - (p[0] + q[0]) / 2.0, 0.0, zs - 0.1 - (p[1] + q[1]) / 2.0]) } }
            self.f(w, "Timber", &[[a, 0.0, PV + 0.03], [b, 0.0, PV + 0.03], [b, o, PV + 0.03], [a, o, PV + 0.03]], [0.0, 0.0, 1.0]);
            self.gatehead(w, l, rr, vs, rise, mat, [a, b, zo, zt, pw]);
            return;
        }
        for k in 1..6 { let t = PI * k as f64 / 6.0; let (ax, n) = (w.dir([t.cos(), 0.0, t.sin()]), w.dir([-t.sin(), 0.0, t.cos()])); self.m.obox("Trim", w.at(m, o + 0.08, zs), n, cross(ax, n), ax, 0.14, 0.16, r, "bt") }
        let q = arc(m - r * 0.5, m + r * 0.5, zs, r * 0.5, 8);
        let q2: Vec<V2> = q.iter().map(|q| [m + (q[0] - m) * 1.12, zs + (q[1] - zs) * 1.12]).collect();
        self.curb(w, "Trim", &q, &q2, o, o + 0.16, true, false);
        let zm = PV + 2.6 + (zs - PV - 2.6) * 0.55;
        if zs - zm > 1.0 { self.bx(w, "Trim", a, b, o, o + 0.14, zm - 0.07, zm + 0.07, "klr") }
        self.leafdoor(w, m - dw / 2.0, m + dw / 2.0, o + 0.05, PV, zs - 0.14, true);
        for (u0, u1) in [(a, m - dw / 2.0), (m + dw / 2.0, b)] { let c = (u0 + u1) / 2.0; self.bx(w, "Frame", u0, u1, o, o + 0.13, PV, 0.8, "kblr"); self.bx(w, "Trim", c - 0.04, c + 0.04, o, o + 0.1, 0.8, zs, "kbt") }
        self.f(w, "Timber", &[[a, 0.0, PV + 0.014], [b, 0.0, PV + 0.014], [b, o, PV + 0.014], [a, o, PV + 0.014]], [0.0, 0.0, 1.0]);
        for (u, s) in [(a, 1.0), (b, -1.0)] { self.lamp(w, u - s * pw / 2.0, 0.0, 2.9) }
        let x = w.at(m, -0.45, 0.0);
        self.m.bx("Frame", x[0] - 0.03, x[1] - 0.03, zo - 1.3, x[0] + 0.03, x[1] + 0.03, zo - 0.05, "bt");
        self.cyl("Light", x[0], x[1], 0.12, 0.26, zo - 1.75, zo - 1.3, 8, true, true); self.cyl("Frame", x[0], x[1], 0.3, 0.1, zo - 1.3, zo - 1.12, 8, true, true);
        self.gatehead(w, l, rr, vs, rise, mat, [a, b, zo, zt, pw])
    }
    /// The head of the great arch: shoulders with finials, then a curve that covers the end of the glass roof.
    fn gatehead(&mut self, w: Wall, l: f64, rr: f64, vs: f64, rise: f64, mat: &str, [a, b, zo, zt, pw]: [f64; 5]) {
        let m = l / 2.0;
        for (u0, u1, z0) in [(0.0, a, rr - 0.3), (b, l, rr - 0.3), (a, b, zo + 0.03)] { self.f(w, mat, &[[u0, -0.5, z0], [u1, -0.5, z0], [u1, -0.5, zt], [u0, -0.5, zt]], [0.0, -1.0, 0.0]) }
        let (sh, hw) = ((zt + 0.25).max(vs + 0.35), l / 2.0 - pw * 0.9);
        let h = (vs + rise + 0.75 - sh).max(0.9).min(hw * 0.98);
        let mut p = vec![[0.0, sh], [m - hw - 0.001, sh]];
        p.extend(arc(m - hw, m + hw, sh + 0.05, h, self.m.pick(12, 8, 4)));
        p.extend([[m + hw + 0.001, sh], [l, sh]]);
        self.curved(w, mat, &p, zt, -0.5, 0.26);
        for (u0, u1) in [(0.0, a), (b, l)] { self.coping(w, u0 - 0.08, u1 + 0.08, sh + 0.18, -0.62, 0.2, 0.14); self.finial(w, (u0 + u1) / 2.0, sh + 0.32, -0.2, 1.25) }
        let top = sh + 0.05 + h;
        let (c, r) = ((zo + 0.6 + top) / 2.0, ((top - zo - 0.8) / 2.7).min(0.75));
        if r > 0.34 { self.clock(w, m, c + 0.05, r) }
    }
    /// A porch along the plan line `p` (outside on the right): deck, posts on plinths, a beam with name boards (one list a
    /// stretch), a balcony or a metal roof. Gives the floor of the balcony.
    fn porch(&mut self, p: &[V2], dep: f64, roofed: bool, names: &[Vec<(f64, f64, Mt)>]) -> f64 {
        let q = offset(p, dep);
        let (zd, zb, zf, fm) = (PV + 0.15, 3.42, 3.98, "Cornice");
        for i in 0..p.len() - 1 {
            let (a, b, aa, bb) = (p[i], p[i + 1], q[i], q[i + 1]);
            let (w, l) = Wall::from(aa, bb);
            let (e0, e1) = (i == 0, i + 2 == p.len());
            let slab = |s: &mut Self, m: &str, z: f64, n: f64| s.face_uv(m, &[at(aa, z), at(bb, z), at(b, z), at(a, z)], [0.0, 0.0, n], Some(&[aa, bb, b, a]), [0.0; 2]);
            slab(self, "Timber", zd, 1.0);
            self.f(w, "Trim", &[[0.0, 0.05, PV], [l, 0.05, PV], [l, 0.05, zd + 0.02], [0.0, 0.05, zd + 0.02]], [0.0, 1.0, 0.0]);
            self.f(w, "Trim", &[[0.0, 0.05, zd + 0.02], [l, 0.05, zd + 0.02], [l, -0.25, zd + 0.02], [0.0, -0.25, zd + 0.02]], [0.0, 0.0, 1.0]);
            let ends: Vec<(V2, V2, f64)> = [(e0, a, aa, -1.0), (e1, b, bb, 1.0)].iter().filter(|e| e.0).map(|e| (e.1, e.2, e.3)).collect();
            for &(p, q, s) in &ends { self.face("Trim", &[at(p, PV), at(q, PV), at(q, zd), at(p, zd)], [w.d[0] * s, w.d[1] * s, 0.0]) }
            let n = rnd0(l / 3.3, 1.0);
            for k in 0..=n {
                if k == 0 && !e0 { continue }
                let u = cl(l * k as f64 / n as f64, if e0 { 0.16 } else { 0.0 }, if e1 { l - 0.16 } else { l });
                if !self.m.near() {
                    if self.m.mid() { self.bx(w, "Trim", u - 0.2, u + 0.2, -0.36, 0.04, zd, zd + 0.7, "b") }
                    self.keep(w, fm, u - 0.12, u + 0.12, -0.28, -0.04, zd, zb, "bt");
                    continue;
                }
                self.bx(w, "Trim", u - 0.2, u + 0.2, -0.36, 0.04, zd, zd + 0.7, "b"); self.bx(w, fm, u - 0.11, u + 0.11, -0.27, -0.05, zd + 0.7, zb, "bt");
                let x = w.at(u, -0.16, 0.0);
                self.cyl(fm, x[0], x[1], 0.13, 0.23, zb - 0.32, zb - 0.1, 8, false, false); self.bx(w, fm, u - 0.23, u + 0.23, -0.39, 0.07, zb - 0.1, zb + 0.002, "");
                if self.sh == 3 || self.lite || l < 8.0 { for s in [-1.0, 1.0] { if 0.0 < u + s * 0.5 && u + s * 0.5 < l {
                    let t = norm([s, 0.0, 1.0]);
                    let (t, r) = (w.dir(t), w.dir([-t[2], 0.0, t[0]]));
                    self.m.obox(fm, w.at(u + s * 0.1, -0.16, zb - 0.75), r, cross(t, r), t, 0.1, 0.1, 0.98, "bt")
                } } }
            }
            let ns = if self.m.near() { rnd0(l / 0.5, 3.0) } else { 0 };
            self.bx(w, fm, 0.0, l, -0.19, -0.13, zb - 0.36, zb - 0.3, "lr");
            for k in 0..ns { let u = l * (k as f64 + 0.5) / ns as f64; for (e, s) in [(-0.145, 1.0), (-0.175, -1.0)] { self.f(w, fm, &[[u - 0.08, e, zb - 0.3], [u + 0.08, e, zb - 0.3], [u + 0.08, e, zb], [u - 0.08, e, zb]], [0.0, s, 0.0]) } }
            if self.m.near() { self.bx(w, fm, 0.0, l, -0.3, -0.02, zb, zf - 0.06, "t"); self.bx(w, fm, 0.0, l, -0.36, 0.08, zf - 0.1, zf, "") } else { self.keep(w, fm, 0.0, l, -0.36, 0.04, zb, zf, if ends.is_empty() { "blr" } else { "b" }) }
            for &(p, q, s) in &ends {
                let w2 = if s < 0.0 { Wall::new(p, [(q[0] - p[0]) / dep, (q[1] - p[1]) / dep]) } else { Wall::new(q, [(p[0] - q[0]) / dep, (p[1] - q[1]) / dep]) };
                let (u0, u1) = if s < 0.0 { (0.02, dep - 0.32) } else { (0.32, dep - 0.02) };
                self.keep(w2, fm, u0, u1, -0.28, 0.0, zb, zf - 0.02, "t");
                if !roofed { let (u0, u1) = if s < 0.0 { (0.05, dep - 0.16) } else { (0.16, dep - 0.05) }; self.railing(w2, u0, u1, -0.16, zf, fm, 0.42, 0) }
            }
            if self.m.mid() { slab(self, "Trim", zb + 0.12, -1.0) }
            if let Some(n) = names.get(i) { for &(u0, u1, m) in n {
                self.bx(w, "Trim", u0 - 0.08, u1 + 0.08, -0.02, 0.1, zb - 0.04, zf - 0.08, self.m.pick("k", "kbt", "")); self.keep(w, m, u0, u1, 0.1, 0.13, zb + 0.03, zf - 0.15, self.m.pick("k", "kbtlr", "kbtlr"));
                self.board(w, u0, u1, 0.13, zb + 0.03, zf - 0.15)
            } }
            if !roofed { slab(self, if self.m.l == 2 { "Timber~" } else { "Timber" }, zf + 0.035, 1.0); self.railing(w, 0.0, l, -0.16, zf, fm, if self.sh == 2 { 0.6 } else { 0.52 }, 0) }
            else {
                let (e, zo, zi) = (0.35, zf - 0.02, zf + 0.85);
                let p2 = |v: V3| [v[0], v[1]];
                let wide = offset(p, dep + e);
                let (a2, b2) = (if e0 { p2(w.at(-0.25, e, 0.0)) } else { wide[i] }, if e1 { p2(w.at(l + 0.25, e, 0.0)) } else { wide[i + 1] });
                let (ai, bi) = (if e0 { [a[0] - w.d[0] * 0.25, a[1] - w.d[1] * 0.25] } else { a }, if e1 { [b[0] + w.d[0] * 0.25, b[1] + w.d[1] * 0.25] } else { b });
                self.face("Copper", &[at(a2, zo + 0.12), at(b2, zo + 0.12), at(bi, zi + 0.12), at(ai, zi + 0.12)], [0.0, 0.0, 1.0]);
                self.face("Trim", &[at(a2, zo), at(b2, zo), at(bi, zi), at(ai, zi)], [0.0, 0.0, -1.0]);
                self.face("Trim", &[at(a2, zo), at(b2, zo), at(b2, zo + 0.12), at(a2, zo + 0.12)], [w.o[0], w.o[1], 0.0]);
                for (on, p, q, s) in [(e0, ai, a2, -1.0), (e1, bi, b2, 1.0)] { if on { let n = [w.d[0] * s, w.d[1] * s, 0.0]; self.face("Trim", &[at(p, zi), at(q, zo), at(q, zo + 0.12), at(p, zi + 0.12)], n); self.face("Cornice", &[at(p, zi), at(q, zo), at(p, zo)], n) } }
                let k = rnd0(l / 0.75, 1.0);
                if self.m.near() { for j in 0..=k {
                    let t = j as f64 / k as f64;
                    let (p, q) = (lerp(at(a2, zo + 0.12), at(b2, zo + 0.12), t), lerp(at(ai, zi + 0.12), at(bi, zi + 0.12), t));
                    let t = norm(sub(q, p));
                    let r = [w.d[0], w.d[1], 0.0];
                    let mut n = cross(norm(sub(r, mul(t, dot(r, t)))), t);
                    if n[2] <= 0.0 { n = mul(n, -1.0) }
                    let v = sub(q, p);
                    self.m.obox("Copper", p, cross(n, t), n, t, 0.06, 0.1, dot(v, v).sqrt(), "bt")
                } }
            }
        }
        zf
    }
    /// An iron and glass vault across the mouth of the arcade, from porch to porch.
    fn archcanopy(&mut self, a: f64, b: f64, y0: f64, y1: f64, z: f64, rise: f64) {
        let (k, w, l, fm, d) = (self.m.pick(8, 8, 4), Wall::new([a, y0], [1.0, 0.0]), b - a, "Cornice", y1 - y0);
        let p = arc(0.0, l, z, rise, k);
        for c in p.windows(2) { let ([u, za], [v, zb]) = (c[0], c[1]); for (q, e) in [(1.0, 0.0), (-1.0, -0.03)] { self.face_uv(if self.m.l == 2 { "Pane~" } else { "Glass" }, &[[a + u, y0, za + e], [a + v, y0, zb + e], [a + v, y1, zb + e], [a + u, y1, za + e]], [(za - zb) * q, 0.0, (v - u) * q], Some(&[[0.2, 0.9], [1.2, 0.9], [1.2, 1.4], [0.2, 1.4]]), [9.0, 9.0]) } }
        if !self.m.near() {
            // ribs and purlins as flat strips just over the glass
            let up = 0.07;
            if self.m.mid() { for i in [0.0, 0.5, 1.0] { let y = y0 + 0.05 + (d - 0.1) * i; for c in p.windows(2) { let (u, v) = (c[0], c[1]); self.face(fm, &[[a + u[0], y - 0.05, u[1] + up], [a + v[0], y - 0.05, v[1] + up], [a + v[0], y + 0.05, v[1] + up], [a + u[0], y + 0.05, u[1] + up]], [u[1] - v[1], 0.0, v[0] - u[0]]) } } }
            for q in &p[1..k] { self.flat(fm, a + q[0] - 0.05, y0, a + q[0] + 0.05, y1, q[1] + up + 0.02) }
        }
        for q in &p[1..k] { self.m.bx(fm, a + q[0] - 0.035, y0, q[1] - 0.05, a + q[0] + 0.035, y1, q[1] + 0.06, "fkb") }
        let (lo, hi): (Vec<V2>, Vec<V2>) = p.iter().map(|q| ([q[0], q[1] - 0.09], [q[0], q[1] + 0.1])).unzip();
        for i in 0..self.m.pick(3, 1, 1) { let t = if i == 0 { 0.09 } else { 0.05 }; let o = -(t + (d - 2.0 * t) * i as f64 / 2.0); self.curb(w, fm, &lo, &hi, o - t, o + t, true, true) }
        self.bx(w, fm, 0.0, l, -0.12, 0.0, z - 0.12, z, "");
        if !self.m.near() { return }
        for i in 1..6 {
            let u = l * i as f64 / 6.0;
            let up = p.windows(2).find(|c| c[0][0] <= u && u <= c[1][0] + 1e-6).map_or(0.0, |c| c[0][1] + (c[1][1] - c[0][1]) * (u - c[0][0]) / (c[1][0] - c[0][0]) - z).max(0.0);
            self.bx(w, fm, u - 0.03, u + 0.03, -0.09, -0.04, z, z + up - 0.08, "kbt")
        }
    }
    // ------------------------------------------------------------------ SHAPE 1 and 3: the row
    fn row(&mut self) {
        let (x0, x1, y0, y1, n, arcade) = (self.x0, self.x1, self.y0, self.y1, self.n, self.sh == 3);
        let (ly, wx) = (y1 - y0, x1 - x0);
        let nb = rnd0(ly / 4.3, 3.0);
        let p = ly / nb as f64;
        let top = GH + (n as f64 - 1.0) * FL + 0.05;
        type K = [Mt; 2];
        let (seq, mt, dl, wg, kinds, ps): (Vec<((f64, f64), usize)>, Vec<usize>, Vec<f64>, Vec<usize>, Vec<K>, Option<V2>);
        if arcade {
            let (pw, xm) = (cl(wx * 0.25, 3.3, 5.8), (x0 + x1) / 2.0);
            let (a, b) = (xm - pw / 2.0, xm + pw / 2.0);
            let k = rnd0((a - x0) / 7.6, 1.0);
            let ones = vec![1.0; k];
            let mirror = |i: usize| if i < k { (k - 1 - i) % 2 } else { (i - k) % 2 };
            seq = split(x0, a, &ones).into_iter().chain(split(b, x1, &ones)).enumerate().map(|(i, q)| (q, 1 - mirror(i))).collect();
            mt = (0..2 * k).map(|i| if k > 1 { mirror(i) } else { 0 }).collect();
            dl = mt.iter().map(|i| [0.0, 0.5][*i]).collect();
            wg = vec![1];
            kinds = if k == 1 { vec![["terrace", "beds"], ["court", "beds"]] } else { (0..2 * k).map(|i| if i == 0 || i == 2 * k - 1 { ["pitch", "beds"] } else if i + 1 == k { ["terrace", "small"] } else if i == k { ["court", "small"] } else { ["lanterns", "beds"] }).collect() };
            ps = Some([a, b])
        } else {
            let mut k = rnd0(wx / 7.3, 1.0);
            if k == 1 && wx > 8.6 { k = 2 }
            let ws: Vec<f64> = if k == 2 { vec![1.12, 0.88] } else { (0..k).map(|i| [1.0, 1.18, 0.96, 1.1][i % 4]).collect() };
            let ty: &[usize] = if k > 2 { &[1, 2, 0, 3] } else { &[1, 0] };
            seq = split(x0, x1, &ws).into_iter().enumerate().map(|(i, q)| (q, ty[i % ty.len()])).collect();
            mt = if k > 2 { (0..k).map(|i| i % 3).collect() } else { vec![1, 0] };
            dl = if k > 2 { vec![0.75, -0.2, 1.35, 0.2] } else { vec![-0.1, 1.2] };
            wg = if nb > 5 { if k > 2 { vec![2, 3, 1, 2] } else { vec![2, 1] } } else { vec![2, 1, 2, 1] };
            kinds = if k > 2 { vec![["pitch", "deck"], ["terrace", "beds"], ["pitch", "beds"], ["lanterns", "small"]] } else if k == 2 { vec![["terrace", "small"], ["pitch", "beds"]] } else { vec![["attic", "small"]] };
            ps = None
        }
        let mut hs: Vec<House> = vec![];
        for (i, &((a, b), t)) in seq.iter().enumerate() {
            let (mut nf, mut rr) = (n, top + dl[i % dl.len()]);
            if self.sh == 1 && n >= 3 && i + 2 == seq.len() { nf = n - 1; rr = GH + (n as f64 - 2.0) * FL + 0.35 }
            let mut gh = GH + if self.gr < 3 && self.sh == 1 { [0.0, 0.22, 0.0, 0.1][i % 4] } else { 0.0 };
            let g = if nb >= 5 { wg[i % wg.len()] } else { (nb > 3) as usize };
            let mut nw = if nf > 1 { nf - 1 } else { 1 };
            let mut r = if nf > 1 { gh + (nw as f64 - 1.0) * FL + 0.1 } else { rr - 0.7 };
            if nf > 1 && nw == 1 { r = gh }
            if g == 0 { r = rr; nw = nf }
            if nf == 1 { gh = GH }
            let sid = if self.sh == 1 { i % 4 } else { [0, 2, 3, 1][i % 4] };
            let cafe = if self.gr == 2 && (arcade || i + 1 == seq.len()) { Some(i % 2 == 0) } else { None };
            hs.push(House { sid, x0: a, x1: b, t, mat: BRICKS[mt[i]], rr, gh, nf, nw, r, g, ym: y1 - g as f64 * p, k: kinds[i % kinds.len()], cafe, rp: (r + 0.55).max(if nf == 1 { GH + 0.5 } else { 0.0 }), pt: 0.0 });
            self.area += (b - a) * ((ly - g as f64 * p) * nf as f64 + g as f64 * p * nw as f64)
        }
        let last = hs.len() - 1;
        for i in 0..=last {
            let mut h = hs[i];
            let l = h.x1 - h.x0;
            self.front(Wall::new([h.x0, y0], [1.0, 0.0]), l, &mut h, [i == 0, i == last]);
            hs[i] = h;
            let (a, b, ye) = (h.x0 + if i == 0 { 0.36 } else { 0.18 }, h.x1 - if i == last { 0.36 } else { 0.18 }, if h.g > 0 { h.ym } else { y1 });
            let tone = if self.m.l == 2 { ["Roof~", "RoofB~"] } else { ["Roof", "RoofB"] }[if arcade { 0 } else { i % 2 }];
            self.flat(tone, h.x0, y0 + 0.02, h.x1, ye, h.rr);
            (self.bay, self.own) = (p, h.mat);
            self.dress(a, y0 + 0.5, b, ye - 0.42, h.rr, if i == last && h.k[0] == "pitch" { "street" } else { h.k[0] });
            let c = |i: bool| if i { 1.0 } else { 0.0 };
            self.rear(Wall::new([h.x1, y1], [-1.0, 0.0]), l, h.mat, PV, h.r, h.gh, h.nw, false, h.rp - 0.05, [c(i == last), c(i == 0)]);
            if h.g > 0 {
                self.flat(tone, h.x0, h.ym, h.x1, y1, h.r);
                self.rear(Wall::new([h.x1, h.ym], [-1.0, 0.0]), l, h.mat, h.r, h.rr, 0.0, (h.nf - h.nw).max(1), true, h.rr + 0.5, [0.0; 2]);
                self.dress(a, h.ym + 0.15, b, y1 - 0.42, h.r, h.k[1])
            }
        }
        let (f, e) = (hs[0], hs[last]);
        self.side(Wall::new([x1, y0], [0.0, 1.0]), ly, &e, nb - e.g, nb, true);
        self.side(Wall::new([x0, y1], [0.0, -1.0]), ly, &f, nb - f.g, nb, false);
        // party walls, stepping down to the back in whole bays
        let mid = hs.len() / 2;
        let mut lines: Vec<(f64, Option<House>, Option<House>)> = (0..last).filter(|i| !(arcade && i + 1 == mid)).map(|i| (hs[i].x1, Some(hs[i]), Some(hs[i + 1]))).collect();
        if let Some(p) = ps { lines.push((p[0], Some(hs[mid - 1]), None)); lines.push((p[1], None, Some(hs[mid]))) }
        for (x, l, r) in lines {
            let both: Vec<House> = [l, r].into_iter().flatten().collect();
            let mut run: Vec<(f64, f64, f64, f64, Mt)> = vec![]; // from, to, foot, top, brick: neighbours of one height are one wall
            for j in 0..nb {
                let z = |h: &House| if j < nb - h.g { h.rr } else { h.r };
                let own = if both.len() > 1 && z(&both[1]) > z(&both[0]) { both[1] } else { both[0] };
                let (hi, low, m) = (z(&own), both.iter().map(&z).fold(f64::MAX, f64::min), (nb - own.g) as f64);
                let mut tp = hi + if j < nb - own.g { if (j as f64) < m * 0.3 { 1.2 } else if (j as f64) < m * 0.65 { 0.9 } else { 0.6 } } else { 0.5 };
                if both.len() == 1 { tp = tp.max(hs.iter().fold(0.0, |s: f64, h| s.max(h.rr)) + 0.62) } // (up to the foot of the glass, whichever side is the higher)
                let (a, b) = (y0 + j as f64 * p + if j == 0 { 0.41 } else { 0.0 }, y0 + (j + 1) as f64 * p - if j + 1 < nb { 0.0 } else { 0.42 });
                match run.last_mut() { Some(q) if (q.2, q.3, q.4) == (low, tp, own.mat) => q.1 = b, _ => run.push((a, b, low, tp, own.mat)) }
            }
            for (a, b, low, tp, mat) in run {
                let (q, l) = (self.m.l, self.m.pick("b", "bt", "btf"));
                self.m.l = 0;
                self.m.bx(mat, x - 0.18, a, low, x + 0.18, b, tp, l); self.m.bx("Trim", x - 0.27, a, tp, x + 0.27, b, tp + 0.15, ["", "b", "bf"][q as usize]);
                self.m.l = q
            }
            // windows where a side stands a storey over the lower roof beside it
            for j in 0..nb {
                let z = |h: Option<House>| h.map(|h| if j < nb - h.g { h.rr } else { h.r });
                let tall = hs.iter().fold(0.0, |s: f64, h| s.max(h.rr));
                let (zl, zr) = (z(l).unwrap_or(tall), z(r).unwrap_or(tall));
                let back = both.iter().map(|h| nb - h.g).min().unwrap_or(nb);
                if (zl - zr).abs() < 2.7 || (both.len() > 1 && ((j == 1 && p < 4.3) || j + 1 == back)) { continue }
                let y = y0 + (j as f64 + 0.5) * p;
                let (w, zb) = if zl > zr { (Wall::new([x + 0.18, y], [0.0, 1.0]), zr) } else { (Wall::new([x - 0.18, y], [0.0, -1.0]), zl) };
                self.sidewin(w, zb + 1.0)
            }
            if let (Some(l), Some(r)) = (l, r) {
                // the last stretch of the taller back wall, seen over the lower neighbour
                let z = |h: &House| if h.g > 0 { h.r } else { h.rr };
                let (o, n, low) = if z(&l) > z(&r) { (l, 1.0, z(&r)) } else { (r, -1.0, z(&l)) };
                if z(&o) - low > 0.05 { let zt = o.rp - 0.05; self.face(o.mat, &[[x + 0.02 * n, y1 - 0.42, low], [x + 0.02 * n, y1, low], [x + 0.02 * n, y1, zt], [x + 0.02 * n, y1 - 0.42, zt]], [n, 0.0, 0.0]) }
                let o = if l.rr >= r.rr { l } else { r }; self.chimney(x, y0 + p + 0.9, o.rr + 0.72, 2.6, o.mat); self.chimney(x, y0 + (nb - l.g.max(r.g)) as f64 * p - 1.6, o.rr + 0.5, 2.4, o.mat) }
        }
        if let Some([a, b]) = ps {
            let rr = hs.iter().fold(0.0, |s: f64, h| s.max(h.rr));
            let (vs, rise) = (rr + 0.62, (b - a) / 2.0 * 0.72);
            self.gate(Wall::new([a, y0 - 0.2], [1.0, 0.0]), b - a, rr, vs, rise, "BrickB"); self.gate(Wall::new([b, y1 + 0.05], [-1.0, 0.0]), b - a, rr, vs, rise, "BrickB");
            self.vault(a + 0.18, b - 0.18, y0 + 0.32, y1 - 0.46, vs, rise);
            self.area += (b - a) * (y1 - y0 - 3.0);
            for (x, h) in [(a - 0.62, hs[mid - 1]), (b + 0.62, hs[mid])] { self.chimney(x, y0 + (nb - h.g) as f64 * p - 1.3, h.rr, 2.6, h.mat) }
        }
        // solid corners
        self.post(x1, y0, 1.0, -1.0, e.mat, e.pt + 0.12, 0.13, 0.13, true, true, true); self.post(x0, y0, -1.0, -1.0, f.mat, f.pt + 0.12, 0.13, 0.13, true, true, true);
        self.post(x1, y1, 1.0, 1.0, e.mat, e.rp, 0.13, 0.13, true, false, false); self.post(x0, y1, -1.0, 1.0, f.mat, f.rp, 0.13, 0.13, true, false, false);
        // the strip in front
        let runs: Vec<(f64, f64, Vec<House>)> = match ps { None => vec![(f.x0, e.x1, hs.clone())], Some(p) => vec![(f.x0, p[0] - 0.12, hs[..mid].to_vec()), (p[1] + 0.12, e.x1, hs[mid..].to_vec())] };
        let dep = self.strip - 0.4;
        if self.gr == 3 {
            for (a, b, hs) in &runs {
                let nm = hs.iter().map(|h| ((h.x0 - a + 0.5).max(0.5), (h.x1 - a - 0.5).min(b - a - 0.5), ["Canvas", "Frame"][h.t % 2])).collect();
                let zf = self.porch(&[[*a, y0], [*b, y0]], dep, n == 1, &[nm]);
                if n > 1 {
                    let k = rnd0((b - a) / 5.5, 1.0);
                    for i in 0..k { let (x, y) = (a + (b - a) * (i as f64 + 0.5) / k as f64, y0 - dep / 2.0); self.setting(x + 0.5, y - 0.05, zf, 1.57); self.planter(x - 1.9, y - 0.72, x - 0.75, y - 0.35, zf, 0.4, "Trim") }
                }
            }
        }
        if let Some(p) = ps {
            self.flat("Timber", p[0] + 0.1, -self.d / 2.0 + 0.32, p[1] - 0.1, y0 - 0.21, PV + 0.02);
            if self.gr == 3 { self.archcanopy(p[0] - 0.14, p[1] + 0.14, y0 - dep + 0.1, y0 - 0.34, 3.93, cl((p[1] - p[0]) * 0.2, 0.5, 1.0)) }
        }
        let ys = -self.d / 2.0 + 0.3;
        for (a, b, hs) in &runs {
            if self.gr == 2 {
                for h in hs {
                    let (x0, x1) = (h.x0.max(*a), h.x1.min(*b));
                    let l = x1 - x0;
                    if h.cafe.is_some() { let k = ((l - 0.5) / 2.55).max(1.0) as usize; for i in 0..k { let x = x0 + l * (i as f64 + 0.5) / k as f64; self.setting(x, ys + 0.85, PV, 0.3 + i as f64 * 1.3); self.parasol(x + 0.02, ys + 0.83, PV, 1.05, 1.95, "Trim", "Accent", 0.4) } }
                    else { self.planter(x0 + 0.8, ys + 0.1, x0 + 2.4, ys + 0.6, PV, 0.5, "Timber"); self.bench(x0 + l * 0.62, ys + 0.5, PV) }
                }
                self.planter(a + 0.05, ys + 0.05, a + 0.5, y0 - 0.5, PV, 0.6, "Timber"); self.planter(b - 0.5, ys + 0.05, b - 0.05, y0 - 0.5, PV, 0.6, "Timber")
            } else if self.gr == 1 { for h in &hs[..hs.len() - 1] { self.pot(h.x1, y0 - 0.4, PV) } }
        }
    }
    // ------------------------------------------------------------------ SHAPE 2: the corner block
    fn corner(&mut self) {
        let (w, d, n, gr, mat) = (self.w, self.d, self.n, self.gr, "BrickA");
        let (x0, x1, y0, y1) = (self.x0, self.x1, self.y0, self.y1);
        let small = w.min(d);
        let rt = cl(small * 0.122, if small > 10.0 { 2.15 } else { 1.95 }, 2.95);
        let c = [x1 - rt, y0 + rt];
        let (t8, pj) = ((PI / 8.0).tan(), 0.22);
        let rf = rt + pj; // the turret stands `pj` proud of both fronts
        let (st, rr) = (2.0 * rf * t8, GH + (n as f64 - 1.0) * FL + 0.05);
        let ring = |r: f64| -> Vec<V2> { (0..8).map(|i| { let t = -PI / 2.0 - PI / 8.0 + PI / 4.0 * i as f64; let q = r / (PI / 8.0).cos(); [c[0] + q * t.cos(), c[1] + q * t.sin()] }).collect() };
        let (ls, le) = (c[0] - st / 2.0 - pj - x0, y1 - (c[1] + st / 2.0 + pj));
        let (ns, ne) = (rnd0(ls / 4.9, 1.0), rnd0(le / 5.0, 1.0));
        let (ps, pe) = (ls / ns as f64, le / ne as f64);
        let g = (n > 1 && ne > 1) as usize;
        let (ms, me) = ((ns - 1) / 2, ((ne - g) / 2).min(ne - g - 1));
        let gp = g as f64 * pe;
        let (ym, r, ly, wx) = (y1 - gp, GH + (n as f64 - 2.0) * FL + if n > 2 { 0.1 } else { 0.0 }, y1 - y0, x1 - x0);
        self.area += wx * ((ly - gp) * n as f64 + gp * if g > 0 { n as f64 - 1.0 } else { 0.0 }) - (rt * 0.59) * (rt * 0.59) * n as f64;
        let p8 = ring(rf);
        let tone = if self.m.l == 2 { "Roof~" } else { "Roof" };
        let ke = ne.min((ne / 2).max(2)); // the porch covers this many bays of the side street
        let (ws, we) = (Wall::new([x0, y0], [1.0, 0.0]), Wall::new([x1, c[1] + st / 2.0 + pj], [0.0, 1.0]));
        let pl = Block { n, rr, r, ns, ne, ms, me, ke, nm: ne - g };
        for k in 0..ns { let a = k as f64 * ps; self.bay(&pl, ws, a, a + ps + if k == ns - 1 { 0.02 } else { 0.0 }, k, true, k % 2 == (ns - 1) % 2 && ns > 1, true) }
        for k in 0..ne { let a = k as f64 * pe; self.bay(&pl, we, a, a + pe, k, k < ne - g, k % 2 == 1, false) }
        let zc = rr + 0.1;
        self.crown(ws, ls, ns, ps, zc, true, ms); self.crown(we, le - gp, ne - g, pe, zc, false, me);
        // west and north
        let nw = (n - 1).max(1);
        self.blind(Wall::new([x0, y1], [0.0, -1.0]), ly, gp, mat, rr, r, n, nw, zc + 1.5);
        if g > 0 {
            self.rear(Wall::new([x1, ym], [-1.0, 0.0]), wx, mat, r, rr, 0.0, 1, true, rr + 1.2, [1.0; 2]); self.rear(Wall::new([x1, y1], [-1.0, 0.0]), wx, mat, PV, r, GH, n - 1, false, r + 0.75, [1.0; 2]);
            let w = Wall::new([x1, ym], [0.0, 1.0]);
            self.cornice(w, 0.0, gp, r, Cornice { h: 0.6, pr: 0.35, step: pe / 4.0, breaks: &[0.6, gp - 0.6], ..CORNICE });
            self.keep(w, mat, 0.0, gp - 0.37, -0.36, 0.0, r + 0.6, r + 0.95, "bt"); self.coping(w, 0.0, gp - 0.3, r + 0.95, -0.42, 0.1, 0.14);
            self.flat(tone, x0, ym, x1, y1, r);
            let k = rnd0(wx / 8.0, 1.0); // (the wing behind)
            for (i, (a, b)) in split(x0 + 0.45, x1 - 0.45, &vec![1.0; k]).into_iter().enumerate() { self.dress(a + 0.1, ym + 0.2, b - 0.1, y1 - 0.5, r, if i == k - 1 { "beds" } else { ["small", "plain"][(k - i) % 2] }) }
        } else { self.rear(Wall::new([x1, y1], [-1.0, 0.0]), wx, mat, PV, rr, GH, n, false, rr + 1.06, [1.0; 2]) }
        self.post(x0, y0, -1.0, -1.0, mat, rr + 0.12, 0.13, 0.28, false, false, true);
        let z = if g > 0 { r + 0.75 } else { rr + 1.06 };
        self.post(x1, y1, 1.0, 1.0, mat, z, 0.28, 0.13, true, false, false); self.post(x0, y1, -1.0, 1.0, mat, z, 0.13, 0.13, true, false, false);
        // the turret: three sides on the street, a drum above the cornice, a copper dome
        let zf = floors_z(GH, rr, n);
        for i in 0..8 {
            let w = Wall::from(p8[i], p8[(i + 1) % 8]).0;
            if i < 3 {
                let mid = i == 1;
                self.skin(w, mat, 0.0, st, zc + 0.05, GH, false);
                self.base(w, mat, 0.0, st, Shop { door: if mid { Some(st / 2.0) } else { None }, board: if mid { "Canvas" } else { "Frame" }, aw: if mid && gr != 3 { 1.0 } else { 0.0 }, pw: 0.3, porch: gr == 3, lamps: if mid { 2 } else { 0 }, cl: [true; 2], sid: mid as usize, hang: false, ..SHOPF });
                for f in 1..n {
                    let (z0, z1, ww, dr) = (zf[f], zf[f + 1], st * 0.52, gr == 3 && f == 1 && mid);
                    self.wall(w, mat, 0.0, st, z0, z1, &[Win { k: 4, stile: false, sill: !dr, ..win(st / 2.0 - ww / 2.0, st / 2.0 + ww / 2.0, z0 + if dr { 0.14 } else { 0.8 }, z0 + 3.2 - ww / 2.0, ww / 2.0) }])
                }
                self.q(w, mat, 0.0, st, 0.0, if n == 1 { GH } else { rr }, zc + 0.05);
                self.bare = false
            } else { self.q(w, mat, 0.0, st, 0.0, if i > 3 && i < 7 { rr } else { PV }, zc + 0.05) }
        }
        let slab = |s: &mut Self, m: &str, r: f64, za: f64, zb: f64| { if s.m.l == 2 && zb - za < 0.195 { return } let q = ring(r); s.m.loft(m, &q, &q, za, zb); let t: Vec<V3> = q.iter().map(|p| at(*p, zb)).collect(); s.m.poly(m, &t); if s.m.l > 0 { return } let b: Vec<V3> = q.iter().rev().map(|p| at(*p, za)).collect(); s.m.poly(m, &b) };
        for (e, za, zb) in [(0.12, 0.0, 0.62), (0.6, 0.62, 0.87), (0.7, 0.87, 1.03)] { slab(self, "Cornice", rf + e, zc + za, zc + zb) }
        if self.m.near() { for i in 0..3 { let w = Wall::from(p8[i], p8[i + 1]).0; for k in 0..4 { let u = st * (k as f64 + 0.5) / 4.0; self.bx(w, "Cornice", u - 0.1, u + 0.1, 0.12, 0.48, zc + 0.2, zc + 0.62, "kt") } } }
        let zd = zc + 1.03;
        let rd = (rf * 0.86 - 0.1).min(small / 6.0 - 0.42).max(1.2);
        // the attic roof rises from behind the parapet, and the drum stands clear of it
        let (zm, hm) = (rr + 1.45, if n > 1 { 2.55 } else { 2.35 });
        let hd = zm + hm + 1.75 * cl(rd / 1.9, 0.75, 1.1) - zd;
        slab(self, mat, rf - 0.02, zd, zd + 0.34); if self.m.l == 2 { slab(self, "Trim", rf + 0.06, zd + 0.24, zd + 0.46) } else { slab(self, "Trim", rf + 0.05, zd + 0.34, zd + 0.46) }
        let (d8, sd) = (ring(rd), 2.0 * rd * t8);
        for i in 0..8 {
            let w = Wall::from(d8[i], d8[(i + 1) % 8]).0;
            let (ww, z0, z1) = (sd * 0.5, zd + 0.46, zd + hd);
            let r = (sd * 0.4).min(0.95);
            let win = |zb: f64, zt: f64| Win { head: "thin", k: 4, stile: false, ..win(sd / 2.0 - ww / 2.0, sd / 2.0 + ww / 2.0, zb, zt - ww / 2.0, ww / 2.0) };
            if i == 1 {
                // the clock over a tall window, or alone where there is no height for one
                let h = z1 - z0 - 0.7 - r * 2.5 - 0.45;
                if h > 2.0 * ww { self.wall(w, mat, 0.0, sd, z0, z1, &[win(z0 + 0.45, z0 + 0.45 + h)]) } else { self.q(w, mat, 0.0, sd, 0.0, z0, z1); if h > 0.5 { self.panel(w, sd * 0.24, sd * 0.76, z0 + 0.45, z0 + 0.4 + h, "Copper") } }
                self.clock(w, sd / 2.0, z1 - 0.35 - r * 1.22, r)
            }
            else if i < 3 { self.wall(w, mat, 0.0, sd, z0, z1, &[win(z0 + 0.45, z1 - 0.45)]) }
            else { self.q(w, mat, 0.0, sd, 0.0, z0, z1); self.disc(w, "Trim", sd / 2.0, z1 - 0.75, (sd * 0.3).min(0.5), 0.05, 10, "") }
            if self.m.l == 2 { self.q(w, "Trim", 0.0, 0.3, 0.03, z0, z1); self.q(w, "Trim", sd - 0.3, sd, 0.03, z0, z1) }
            self.bx(w, "Trim", -0.1, 0.1, -0.1, 0.08, z0, z1, "kbt"); self.bx(w, "Trim", sd - 0.1, sd + 0.1, -0.1, 0.075, z0, z1, "kbt");
            if self.m.near() { for k in 0..2 { let u = sd * (0.28 + 0.44 * k as f64); self.bx(w, "Cornice", u - 0.09, u + 0.09, 0.0, 0.34, z1 - 0.2, z1 + 0.24, "kt") } }
        }
        let zt = zd + hd;
        for (e, za, zb) in [(0.08, 0.0, 0.22), (0.44, 0.22, 0.42), (0.32, 0.42, 0.54)] { slab(self, "Cornice", rd + e, zt + za, zt + zb) }
        let (z, ro, kd) = (zt + 0.54, rd + 0.16, self.m.pick(8, 4, 3));
        let pr: Vec<(f64, f64, f64)> = (0..=kd).map(|k| { let t = 1.36 * k as f64 / kd as f64; (t.cos(), 1.08 * ro * t.sin(), t) }).collect();
        let w8: Vec<Vec<V2>> = pr.iter().map(|p| ring(ro * p.0)).collect();
        for k in 0..kd { self.m.loft("Copper", &w8[k], &w8[k + 1], z + pr[k].1, z + pr[k + 1].1) }
        for i in 0..if self.m.near() { 8 } else { 0 } {
            // raised ribs on the eight ridges
            let an = -PI / 2.0 - PI / 8.0 + PI / 4.0 * i as f64;
            let (e, t) = ([an.cos(), an.sin()], [-an.sin(), an.cos()]);
            for k in 0..kd {
                let (a, b, za, zb, na, nb) = (w8[k][i], w8[k + 1][i], z + pr[k].1, z + pr[k + 1].1, pr[k].2, pr[k + 1].2);
                let f = |a: V2, z: f64, n: f64, s: f64, o: f64| [a[0] + t[0] * 0.075 * s + e[0] * n.cos() * o, a[1] + t[1] * 0.075 * s + e[1] * n.cos() * o, z + n.sin() * o];
                for s in [-1.0, 1.0] { self.face("Copper", &[f(a, za, na, s, -0.04), f(a, za, na, s * 0.35, 0.1), f(b, zb, nb, s * 0.35, 0.1), f(b, zb, nb, s, -0.04)], [t[0] * s + e[0] * 0.5, t[1] * s + e[1] * 0.5, 0.2]) }
                self.face("Copper", &[f(a, za, na, -0.35, 0.1), f(a, za, na, 0.35, 0.1), f(b, zb, nb, 0.35, 0.1), f(b, zb, nb, -0.35, 0.1)], [e[0] * na.cos(), e[1] * na.cos(), na.sin() + 0.01])
            }
        }
        for i in if self.m.mid() { vec![1, 3, 5, 7] } else { vec![] } {
            // a lucarne on alternate faces
            let q = ring(ro);
            let (w, l) = Wall::from(q[i], q[(i + 1) % 8]);
            let (m, k) = (l / 2.0, ro / 2.4);
            let (hw, z0, o0, o1) = (0.33 * k, z + 0.32 * ro, -0.9 * k, -0.02);
            let z1 = z0 + 0.62 * k;
            let zr = z1 + 0.36 * k;
            self.bx(w, "Trim", m - hw, m + hw, o0, o1, z0, z1, "kbt");
            self.f(w, "Trim", &[[m - hw, o1, z1], [m + hw, o1, z1], [m, o1, zr]], [0.0, 1.0, 0.0]);
            self.gl(w, &[[m - hw * 0.55, z0 + 0.12 * k], [m + hw * 0.55, z0 + 0.12 * k], [m + hw * 0.55, z1 - 0.02], [m, z1 + 0.12 * k], [m - hw * 0.55, z1 - 0.02]], o1 + 0.03);
            for s in [-1.0, 1.0] {
                let (u, dz) = (m + s * hw * 1.25, (zr - z1) * 1.25);
                self.f(w, "Copper", &[[m, o1 + 0.12, zr + 0.05], [m, o0 - 0.4 * k, zr + 0.05], [u, o0 - 0.4 * k, zr + 0.05 - dz], [u, o1 + 0.12, zr + 0.05 - dz]], [s, 0.0, 1.0]);
                self.f(w, "Trim", &[[m, o1 + 0.11, zr + 0.045], [u, o1 + 0.11, zr + 0.045 - dz], [u, o1 + 0.11, zr - 0.06 - dz], [m, o1 + 0.11, zr - 0.06]], [0.0, 1.0, 0.0])
            }
        }
        // the open lantern on top
        let (mut z, k) = (z + pr[kd].1, cl(ro / 2.7, 0.6, 1.0));
        let [cx, cy] = c;
        if self.m.l == 2 { self.cyl("Trim", cx, cy, 0.66 * k, 0.6 * k, z - 0.12, z + 0.9 * k, 6, false, false); self.cyl("Copper", cx, cy, 0.76 * k, 0.05, z + 0.9 * k, z + 1.8 * k, 6, true, false) } else {
        self.cyl("Trim", cx, cy, 0.72 * k, 0.72 * k, z - 0.12, z + 0.1, 8, true, false); self.cyl("Frame", cx, cy, 0.4 * k, 0.4 * k, z + 0.1, z + 0.1 + 0.75 * k, 8, false, false);
        let z0 = z + 0.1;
        z = z0 + 0.75 * k;
        for i in 0..if self.m.near() { 8 } else { 0 } { let a = PI / 4.0 * i as f64; let (x, y) = (cx + 0.52 * k * a.cos(), cy + 0.52 * k * a.sin()); self.m.bx("Trim", x - 0.06, y - 0.06, z0, x + 0.06, y + 0.06, z, "bt") }
        self.cyl("Trim", cx, cy, 0.76 * k, 0.76 * k, z, z + 0.12, 8, true, true); self.cyl("Copper", cx, cy, 0.72 * k, 0.1, z + 0.12, z + 0.12 + 0.6 * k, 8, true, false);
        z += 0.12 + 0.6 * k;
        self.cyl("Trim", cx, cy, 0.1, 0.19, z, z + 0.18, 6, true, false); self.cyl("Trim", cx, cy, 0.19, 0.02, z + 0.18, z + 0.18 + k, 6, true, false)
        }
        self.flat(tone, x0, y0, c[0] - rf * 0.5, ym, rr); self.flat(tone, c[0] - rf * 0.5, c[1] + rf * 0.5, x1, ym, rr);
        self.mansard(&pl, [ws, we], ym, c, rd, [ps, pe], zm, hm);
        // porch and tables round the corner
        if gr == 3 {
            let (dep, t) = (self.strip.min(self.side) - 0.42, ring(rt));
            let ln = [[x0, y0], [t[1][0], y0], [x1, t[2][1]], [x1, c[1] + st / 2.0 + pj + ke as f64 * pe]];
            let bd = |j: usize| ["Frame", "Canvas"][j % 2];
            let q = offset(&ln, dep);
            let l = (q[2][0] - q[1][0]).hypot(q[2][1] - q[1][1]);
            let nm = [
                (0..ns).map(|j| (j as f64 * ps + 0.7, (j + 1) as f64 * ps - 0.7, bd(j))).collect(),
                vec![(0.45, l - 0.45, "Canvas")],
                (0..ke).map(|j| (st + pj + pe * j as f64 + 0.4, st + pj + pe * (j + 1) as f64 - 0.8, bd(j))).collect(),
            ];
            let zf = self.porch(&ln, dep, n == 1, &nm);
            if n > 1 {
                for k in (0..ns).step_by(if ns > 2 { 2 } else { 1 }) { let x = x0 + (k as f64 + 0.5) * ps; self.setting(x + 0.7, y0 - dep / 2.0, zf, 1.57); self.planter(x - 1.5, y0 - dep + 0.3, x - 0.4, y0 - dep + 0.62, zf, 0.4, "Trim") }
                for k in (0..ke).step_by(2) { let y = we.a[1] + (k as f64 + 0.5) * pe; self.planter(x1 + dep - 0.62, y - 0.7, x1 + dep - 0.3, y + 0.7, zf, 0.4, "Trim") }
            }
        } else if gr == 2 {
            let y = -d / 2.0 + 1.2;
            let k = cl(((ps * ns.min(2) as f64 + st) / 2.6).trunc(), 2.0, 4.0) as usize;
            for i in 0..k { let x = c[0] + st * 0.2 - 2.5 * i as f64; if x < x0 + 1.6 { break } self.setting(x, y - 0.05, PV, 0.3 + i as f64 * 1.3); self.parasol(x + 0.02, y - 0.07, PV, 1.05, 1.95, "Trim", "Accent", 0.4) }
            let (x, rp) = (w / 2.0 - 1.02, cl(self.side / 2.0 - 0.2, 0.6, 0.8));
            for i in 0..2 { let y = c[1] + st * 0.5 + 1.5 + 2.6 * i as f64; if y < (y1 - 0.8).min(we.a[1] + pe - 0.6) { self.setting(x, y, PV, 1.7 + i as f64 * 0.4); self.parasol(x + 0.02, y - 0.02, PV, rp, 1.95, "Trim", "Accent", 0.4) } }
            self.planter(x0 + 0.05, -d / 2.0 + 0.35, x0 + 0.5, y0 - 0.4, PV, 0.6, "Timber");
            for (a, b) in [(w / 2.0 - 1.9, -d / 2.0 + 0.45), (w / 2.0 - 0.95, -d / 2.0 + 1.4)] { self.pot(a, b, PV) }
            for k in 0..ns.saturating_sub(2) { let x = x0 + ps * k as f64; self.planter(x + 0.9, -d / 2.0 + 0.4, x + 2.4, -d / 2.0 + 0.9, PV, 0.5, "Timber"); if ps > 5.0 { self.bench(x + ps * 0.68, -d / 2.0 + 0.75, PV) } }
            for k in (3..ne).step_by(2) { let q = we.a[1] + (k as f64 + 0.5) * pe; self.planter(w / 2.0 - 0.85, q - 0.8, w / 2.0 - 0.4, q + 0.8, PV, 0.5, "Timber") }
        } else { for (a, b) in [(x1 - 0.5, -d / 2.0 + 0.55), (w / 2.0 - 0.5, y0 + 0.4)] { self.pot(a, b, PV) } }
    }
    /// The attic of the corner block: one slate roof all round it, steep to the streets, dormers over the bays, and on its
    /// flat top a deck, a great skylight, lawns. It gives way to the turret at the corner.
    #[allow(clippy::too_many_arguments)]
    fn mansard(&mut self, pl: &Block, [ws, we]: [Wall; 2], ym: f64, c: V2, rd: f64, [ps, pe]: [f64; 2], z: f64, h: f64) {
        let (x0, x1, y0, i0, t) = (self.x0, self.x1, self.y0, 0.38, 1.9);
        let cut = |s: f64| c[0] - c[1] + rd * 0.6 - (s - i0) * std::f64::consts::SQRT_2;
        let ring = |s: f64| -> Vec<V2> { vec![[x0 + s, y0 + s], [cut(s) + y0 + s, y0 + s], [x1 - s, x1 - s - cut(s)], [x1 - s, ym - s], [x0 + s, ym - s]] };
        let (s1, zt) = (i0 + h / t, z + h);
        let (a, b) = (ring(i0), ring(s1));
        self.m.loft("Slate", &a, &a, pl.rr, z); self.m.loft("Slate", &a, &b, z, zt);
        let top: Vec<V3> = b.iter().map(|p| at(*p, zt)).collect();
        self.m.poly(if self.m.l == 2 { "Roof~" } else { "Roof" }, &top);
        // the edge of the flat top
        let (o, i) = (ring(s1 - 0.14), ring(s1 + 0.3));
        self.m.loft("Trim", &o, &o, zt - 0.14, zt + 0.24);
        for k in 0..5 { let j = (k + 1) % 5; self.m.quad("Trim", at(o[k], zt + 0.24), at(o[j], zt + 0.24), at(i[j], zt + 0.24), at(i[k], zt + 0.24)); if self.m.mid() { self.m.quad("Trim", at(i[j], zt), at(i[k], zt), at(i[k], zt + 0.24), at(i[j], zt + 0.24)) } }
        // dormers over the middle of each bay (the pediments have none), and over the yard
        let (f, hw) = (0.27, cl(ps.min(pe) * 0.19, 0.55, 0.95));
        let hh = h - f * t - hw * 0.62 - 0.3;
        for k in 0..pl.ns { if pl.n == 1 || k != pl.ms { self.dormer(ws, (k as f64 + 0.5) * ps, -i0 - f, z + f * t, hw, hh, t) } }
        for k in 0..pl.nm { if pl.n == 1 || k != pl.me { self.dormer(we, (k as f64 + 0.5) * pe, -i0 - f, z + f * t, hw, hh, t) } }
        let (l, w) = (x1 - x0, Wall::new([x1, ym], [-1.0, 0.0]));
        let k = rnd0(l / 5.2, 1.0);
        for i in 0..k { self.dormer(w, l * (i as f64 + 0.5) / k as f64, -i0 - f, z + f * t, hw, hh, t) }
        // the flat top
        let e = s1 + 0.45;
        let (xa, xb, ya, yb) = (x0 + e, x1 - e, y0 + e, ym - e);
        let (xt, yt) = (c[0] - rd * 1.09 - 0.5, c[1] + rd * 1.09 + 0.5);
        if yb - yt < 4.5 && xt - xa > 9.0 && yb - ya > 2.4 {
            // a long shallow top: decks, skylights and lawns side by side
            let k = rnd0((xt - xa) / 6.4, 2.0);
            let q = (xt - xa) / k as f64;
            for i in 0..k {
                let (a, b) = (xa + q * i as f64 + 0.1, xa + q * (i + 1) as f64 - 0.3);
                match i % 3 { 0 => self.terrace(a, ya, b, yb, zt, "SEW"), 1 => { let g = ((yb - ya) * 0.36).min(1.7); let m = (ya + yb) / 2.0; self.lantern((a + b) / 2.0 - g, m - (m - ya - 0.2).min(3.0), (a + b) / 2.0 + g, m + (m - ya - 0.2).min(3.0), zt, g * 0.7) } _ => self.lawn(a + 0.2, ya + 0.1, b - 0.2, yb - 0.1, zt) }
            }
            return
        }
        if yb - yt < 4.5 { if xt - xa > 2.4 && yb - ya > 1.8 { self.dress(xa, ya, xt, yb, zt, if xt - xa > yb - ya + 2.0 { "small" } else { "beds" }) } else if yb - yt > 1.8 { self.dress(xa, yt, xb, yb, zt, "beds") } return }
        let yd = yt.max(ya + ((yb - ya) * 0.24).min(6.0));
        if xt - xa > 2.6 { self.terrace(xa, ya, xt, yd - 0.2, zt, "SW") }
        let (yd, nx) = (yd + 0.5, rnd0((xb - xa) / 17.0, 1.0));
        let ny = rnd0((yb - yd) / 17.0, 1.0);
        let (cw, cd) = ((xb - xa) / nx as f64, (yb - yd) / ny as f64);
        for i in 0..nx { for j in 0..ny {
            let (a, b, p, q) = (xa + cw * i as f64, xa + cw * (i + 1) as f64, yd + cd * j as f64, yd + cd * (j + 1) as f64);
            if cw < 6.5 { self.dress(a, p, b, q, zt, "beds"); continue }
            let (m, g, hut, tank) = ((a + b) / 2.0, cl(cw * 0.2, 1.3, 3.0), i + j == 0 && cd > 7.0, i + 1 == nx && j + 1 == ny && cd > 11.0);
            self.lantern(m - g, p + 0.5, m + g, q - 0.5, zt, g * 0.62);
            let s = m - g - 1.0; // the left hand bed ends here, between the stair and the tank
            let (y, bw) = (p + if hut { 3.9 } else { 0.5 }, s - a - 0.3);
            if hut { let r = bw.min(2.5); self.gablehut(a + 0.3, p + 0.4, a + 0.3 + r, p + 3.2, zt) }
            let ye = if tank && nx == 1 { q - 3.6 } else { q - 0.5 };
            self.lawn(a + 0.3, y, s, ye, zt);
            if tank && nx == 1 { self.tank((a + 0.3 + s) / 2.0, q - 1.8, zt, (bw * 0.42).min(1.3)) }
            self.lawn(m + g + 1.0, p + 0.5, b - 0.3, if tank && nx > 1 { q - 3.6 } else { q - 0.5 }, zt);
            if tank && nx > 1 { self.tank((m + g + b + 0.7) / 2.0, q - 1.8, zt, (bw * 0.42).min(1.3)) }
        } }
    }
    /// One bay of the corner block, from a to b along a street; `south` is the front, k counts along it.
    fn bay(&mut self, pl: &Block, w: Wall, a: f64, b: f64, k: usize, main: bool, door: bool, south: bool) {
        let (mat, gr, pw, po, fwd) = ("BrickA", self.gr, 0.32, 0.25, 0.3);
        let n = if south { pl.ns } else { pl.ne };
        let (nf, rr) = if main { (pl.n, pl.rr) } else { (pl.n - 1, pl.r) };
        let (zf, m, zt) = (floors_z(GH, rr, nf), (a + b) / 2.0, rr + 0.12);
        let pav = main && n > 1 && k == if south { pl.ms } else { pl.me };
        let on = |c: bool| if c { 1.0 } else { 0.0 };
        let (mut c0, mut c1) = (on(south && k == 0), on(!south && k == n - 1));
        if b - a < 2.2 {
            // a sliver of wall on a very shallow lot: one tall narrow window a floor
            for (u0, u1) in [(a, a + 0.25), (b - 0.25, b)] { self.pier(w, mat, u0, u1, po, PV, zt, "kbt"); self.band(w, "Trim", u0, u1, 0.0, po + 0.07, PV, PV + 0.55, "kb") }
            for f in 0..nf { let (z0, z1, ww) = (zf[f].max(PV), if f < nf - 1 { zf[f + 1] } else { zt }, ((b - a - 0.5) * 0.6).min(0.9)); self.wall(w, mat, a + 0.25, b - 0.25, z0, z1, &[thin(m - ww / 2.0, m + ww / 2.0, z0 + 1.0, z0 + 2.6, 0.2)]) }
            self.band(w, "Cornice", a, b + c1 * 0.3, -0.02, po + 0.2, GH - 0.09, GH + 0.1, "k");
            return;
        }
        let mut w = w;
        if pav {
            // this bay stands 30 cm forward from pavement to pediment
            for (u, q) in [(a, -1.0), (b, 1.0)] { self.f(w, mat, &[[u, 0.0, PV], [u, fwd, PV], [u, fwd, zt], [u, 0.0, zt]], [q, 0.0, 0.0]); self.bx(w, "Trim", f64::min(u, u + q * 0.04), f64::max(u, u + q * 0.04), 0.0, fwd + 0.07, PV, PV + 0.55, "kb") }
            w = w.go(fwd); c0 = 1.0; c1 = 1.0
        }
        self.skin(w, mat, a, b, zt, GH, false);
        let ce = if pav { [true; 2] } else { [!(south || k > 0), south && k == n - 1] };
        let por = gr == 3 && (south || k < pl.ke);
        let out = if south || self.side >= 1.0 { 1.35 } else { 1.2 } - if pav { 0.3 } else { 0.0 };
        let cafe = if gr == 2 && ((south && k + 2 >= n) || (!south && k == 0)) && b - a > 3.0 { Some(south) } else { None };
        self.base(w, mat, a, b, Shop { gh: GH + if pav { 0.02 } else { 0.0 }, door: if door { Some(m) } else { None }, board: ["Frame", "Canvas"][k % 2], aw: if por { 0.0 } else { out }, cafe, pw, porch: por, cap: [c0, c1], lamps: (k % 2 == 0) as u8, sid: if south { n - 1 - k } else { k + 1 }, po, cl: ce, ..SHOPF });
        for f in 1..nf {
            let (z0, z1) = (zf[f], zf[f + 1]);
            let (top, l) = (z0 + (z1 - z0 - 0.35).min(3.15), b - a - 2.0 * pw);
            if pav && f == nf - 1 {
                // one wide lunette under the pediment
                let ww = (l * 0.74).min(3.9);
                let (r, d) = ((ww * 0.43).min(1.5), f == 1 && por);
                self.wall(w, mat, a + pw, b - pw, z0, z1, &[Win { mull: if ww > 2.6 { 3 } else { 2 }, k: 10, sill: !d, stile: false, ..win(m - ww / 2.0, m + ww / 2.0, z0 + if d { 0.14 } else { 0.85 }, z0 + (z1 - z0 - 0.35).min(3.25) - r, r) }]);
                continue;
            }
            let q = if l < 4.4 { 2 } else { 3 };
            let c = l / q as f64;
            let ww = (c * 0.6).min(1.15);
            let ops: Vec<Win> = (0..q).map(|j| { let (d, u) = (f == 1 && j == 0 && por, a + pw + c * (j as f64 + 0.5)); Win { head: if south { "archk" } else { "arch" }, stile: false, k: 4, sill: !d, ..win(u - ww / 2.0, u + ww / 2.0, z0 + if d { 0.14 } else { 0.95 }, top - ww / 2.0, ww / 2.0) } }).collect();
            self.wall(w, mat, a + pw, b - pw, z0, z1, &ops);
            self.impost(w, a + pw, b - pw, &ops, 0.06, 0.09, top - ww / 2.0)
        }
        for (u0, u1, j) in [(a, a + pw, if ce[0] { "" } else { "l" }), (b - pw, b, if ce[1] || (!south && (k + 1 == pl.nm || k + 1 == n)) { "" } else { "r" })] { // (the last pier of the block, and of the wing, shows its end to the yard)
            self.pier(w, mat, u0, u1, po, GH, zt, &format!("kbt{j}"));
            if nf > 1 && self.m.mid() { self.bx(w, "Trim", u0, u1, po, po + 0.07, rr - 0.35, rr - 0.1, &format!("k{j}")) }
        }
        self.q(w, mat, a + pw, b - pw, 0.0, if nf == 1 { GH } else { rr }, zt);
        self.bare = false
    }
    /// The top of a street front: one strong cornice, then a low parapet of piers and panels with a raised head.
    fn crown(&mut self, w: Wall, l: f64, n: usize, p: f64, zc: f64, south: bool, mid: usize) {
        let (mat, z, ph, e0) = ("BrickA", zc + 1.05, 0.55, if south { 1.0 } else { 0.0 });
        let step = p / rnd0(p / if self.lite { 1.9 } else { 1.8 }, 3.0) as f64;
        let pv = n > 1;
        let low = !pv && l < 5.6;
        let (p0, p1) = if pv { (mid as f64 * p, (mid + 1) as f64 * p) } else { (0.0, l) };
        let cap = |s: &mut Self, w: Wall, u: f64| { if s.m.l == 2 { return } s.bx(w, mat, u - 0.28, u + 0.28, -0.44, 0.2, z, z + ph + 0.32, "b"); s.coping(w, u - 0.36, u + 0.36, z + ph + 0.32, -0.52, 0.28, 0.14); s.finial(w, u, z + ph + 0.46, -0.12, 1.1) };
        let runs = if pv { vec![(0.0, p0), (p1, l)] } else { vec![(0.0, l)] };
        for (u0, u1) in runs {
            if u1 - u0 < 0.3 { continue }
            let br: Vec<f64> = (0..=n).filter(|k| { let u = *k as f64 * p; u0 - 0.01 <= u && u <= u1 + 0.01 && !(pv && (*k == mid || *k == mid + 1)) }).map(|k| cl(k as f64 * p, 0.46, l - 0.46)).collect();
            self.cornice(w, u0, u1, zc, Cornice { h: 1.05, pr: 0.6, lining: mat, step, e0: if u0 < 0.01 { e0 } else { 0.0 }, breaks: &br, ..CORNICE });
            if pv || low { self.keep(w, mat, u0, u1, -0.4, 0.0, z, z + ph, "bt"); self.coping(w, u0 - if u0 < 0.01 { 0.05 * e0 } else { 0.0 }, u1, z + ph, -0.46, 0.08, 0.15) }
            for u in br { cap(self, w, cl(u, 0.28, l - 0.28)) }
        }
        if low { return }
        let fwd = if pv { 0.3 } else { 0.0 };
        let (w2, m, c, bk) = (if pv { w.go(fwd) } else { w }, (p0 + p1) / 2.0, (p1 - p0) / 2.0 - 0.56, -0.4 - fwd);
        if pv {
            // the forward bay: its own piece of cornice, then a solid brick panel that carries the pediment
            self.cornice(w2, p0, p1, zc + 0.03, Cornice { h: 1.05, pr: 0.6, lining: mat, back: bk, step, e0: 0.42, e1: 0.42, breaks: &[p0 + 0.4, p1 - 0.4] });
            for u in [p0 + 0.28, p1 - 0.28] { cap(self, w2, u) }
        }
        let (s0, hw) = (z + ph + 0.18, c - 0.32);
        let rs = (hw * 0.9).min(1.5);
        let mut q = vec![[m - c, s0], [m - hw - 0.001, s0]];
        q.extend(arc(m - hw, m + hw, s0 + 0.12, rs, self.m.pick(8, 6, 4)));
        q.extend([[m + hw + 0.001, s0], [m + c, s0]]);
        let w3 = w2.go(0.1);
        self.curved(w3, mat, &q, z + 0.02, bk - 0.12, 0.2);
        let (rad, zs, hs) = ((hw * hw + rs * rs) / (2.0 * rs), s0 + 0.3, (rs * 0.48).min(0.62));
        let y = zs + hs - (s0 + 0.12) - (rs - rad);
        let half = (rad * rad - y * y).max(0.0).sqrt() - 0.32;
        if half > 0.6 { self.panel(w3, m - half, m + half, zs, zs + hs, "Canvas"); self.text(w3, "MARKET", m, zs + 0.12, hs - 0.24, 0.15, half * 1.7) }
        else { self.disc(w3, "Canvas", m, s0 + 0.12 + rs * 0.42, 0.28, 0.05, 10, "Trim") }
    }
    /// The plain west wall of the corner block; its first `wing` metres belong to the lower wing.
    fn blind(&mut self, w: Wall, l: f64, wing: f64, mat: &str, rr: f64, r: f64, n: usize, nw: usize, top: f64) {
        let nb = if wing > 0.0 { rnd0(wing / 4.3, 1.0) } else { 0 };
        for (a0, ll, nb, rr, nf, pt) in [(0.0, wing, nb, r, nw, r + 0.95), (wing, l - wing, rnd0((l - wing) / 4.3, 2.0), rr, n, top)] {
            if nb == 0 { continue }
            let p = ll / nb as f64;
            let (z, end) = (floors_z(GH, rr, nf), a0 + ll >= l - 0.01);
            let sg = if end && nf > 1 { signbays(0, nb, p) } else { None };
            self.skin(w, mat, a0, a0 + ll, rr + 0.1, GH, true);
            for k in 0..nb {
                let (u0, u1) = (a0 + k as f64 * p, a0 + (k + 1) as f64 * p);
                let (a, b, m) = (u0 + 0.3, u1 - 0.3, (u0 + u1) / 2.0);
                self.piers(w, mat, u0, u1, 0.3, rr + 0.1);
                if k % 2 == 1 && p > 3.0 { self.wall(w, mat, a, b, PV, GH, &[Win { mull: 2, ..thin(m - 0.9, m + 0.9, 1.45, 2.85, 0.3) }]) } else { self.blindbay(w, mat, a, b, PV, GH, 1.35, 2.95, 1.3) }
                self.band(w, "Cornice", u0, u1, 0.0, 0.2, GH - 0.09, GH + 0.1, "k");
                for f in 1..nf {
                    if f == nf - 1 && sg.is_some_and(|s| k == s || k == s + 1) { continue }
                    if k % 2 == 0 { self.blindbay(w, mat, a, b, z[f], z[f + 1], z[f] + 0.95, z[f] + 2.75, 1.1) } else { self.wall(w, mat, a, b, z[f], z[f + 1], &[thin(m - 0.55, m + 0.55, z[f] + 0.95, z[f] + 2.75, 0.2)]) }
                }
                self.q(w, mat, a, b, 0.0, if nf == 1 { GH } else { rr }, rr + 0.1);
                if nf > 1 && k > 0 && sg.map(|s| s + 1) != Some(k) { self.star(w, u0, rr - 0.35); if self.gr == 1 { self.star(w, u0, GH + 0.5) } }
            }
            self.bare = false;
            if let Some(s) = sg { self.wallsign(w, mat, a0 + s as f64 * p + 0.46, a0 + (s + 2) as f64 * p - 0.46, z[nf - 1] + if nf == 2 { 0.1 } else { 0.02 }, rr + 0.1) }
            if end { let e = l - 0.41; if a0 > 0.0 && self.m.l < 2 { self.f(w, mat, &[[a0, 0.0, r], [a0, 0.1, r], [a0, 0.1, rr + 0.1], [a0, 0.0, rr + 0.1]], [-1.0, 0.0, 0.0]) } self.keep(w, mat, a0, e, -0.36, 0.1, rr + 0.1, pt, self.m.pick("t", "bt", "bt")); self.corbels(w, mat, a0, e, rr + 0.55, 1.6, 0.24, 0.3); self.coping(w, a0, e, pt, -0.42, 0.18, 0.16) }
            else { self.keep(w, mat, a0 + 0.4, a0 + ll, -0.36, 0.1, rr + 0.1, pt, self.m.pick("t", "bt", "bt")); self.coping(w, a0 + 0.35, a0 + ll, pt, -0.42, 0.18, 0.16) }
        }
        if wing > 0.0 { self.pipe(w, wing + 0.5, rr, 0.0) }
    }
}
/// What the bays of the corner block share: floors, roof heights of the block and its rear wing, bays on each street,
/// the bay that stands forward on each, and how many bays of the side street the porch covers.
struct Block { n: usize, rr: f64, r: f64, ns: usize, ne: usize, ms: usize, me: usize, ke: usize, nm: usize }
