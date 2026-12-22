//! GRANITE BLADES, after Norwest Center (Minneapolis, Cesar Pelli). The tower is a field of square bays, each with its
//! own height, so every setback falls on a pier line and every pier runs unbroken from the arcade to its own white metal
//! tip. Over the last setback stand three fluted drums, open at the top round a glass roof.
use crate::mesh::*;
use crate::{Info, Lot};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// the pier line stands this far inside the lot line
const EDGE: f64 = 0.15;
/// height of a parapet over its roof
const PAR: f64 = 1.05;
/// the glass stands this far inside the pier line
const GL: f64 = 0.12;
/// Far off, a pier's head, the coping and the white tips over it are one band round the roof: this far outside the pier
/// line, from HEAD to CREST over the roof.
const OUT: f64 = 0.5;
const HEAD: f64 = 1.0;
const CREST: f64 = 1.75;
const X3: V3 = [1.0, 0.0, 0.0];
const Y3: V3 = [0.0, 1.0, 0.0];
const Z3: V3 = [0.0, 0.0, 1.0];

/// A stretch of wall on the plan: its start, its direction (unit), the way it looks (unit).
#[derive(Clone, Copy)]
struct Line { p: V2, d: V2, o: V2 }
impl Line {
    /// the point u along it, e outside it, z up
    fn at(&self, u: f64, e: f64, z: f64) -> V3 { [self.p[0] + self.d[0] * u + self.o[0] * e, self.p[1] + self.d[1] * u + self.o[1] * e, z] }
    fn xy(&self, u: f64, e: f64) -> V2 { let q = self.at(u, e, 0.0); [q[0], q[1]] }
    /// a box along the wall from u0 to u1, from `i` inside the line to `e` outside it
    #[allow(clippy::too_many_arguments)]
    fn slab(&self, m: &mut Mesh, mat: &str, u0: f64, u1: f64, i: f64, e: f64, z0: f64, z1: f64, skip: &str) {
        m.obox(mat, self.at((u0 + u1) / 2.0, (e - i) / 2.0, z0), [self.d[0], self.d[1], 0.0], [-self.o[0], -self.o[1], 0.0], Z3, u1 - u0, e + i, z1 - z0, skip)
    }
    /// front and two sides of an upright bar, from `i` inside the line to `e` outside it
    #[allow(clippy::too_many_arguments)]
    fn fin(&self, m: &mut Mesh, mat: &str, u0: f64, u1: f64, i: f64, e: f64, z0: f64, z1: f64) {
        self.face(m, mat, u0, u1, e, z0, z1);
        m.quad(mat, self.at(u0, -i, z0), self.at(u0, e, z0), self.at(u0, e, z1), self.at(u0, -i, z1));
        m.quad(mat, self.at(u1, e, z0), self.at(u1, -i, z0), self.at(u1, -i, z1), self.at(u1, e, z1))
    }
    /// a flat face on the wall, e outside the line
    #[allow(clippy::too_many_arguments)]
    fn face(&self, m: &mut Mesh, mat: &str, u0: f64, u1: f64, e: f64, z0: f64, z1: f64) {
        m.quad(mat, self.at(u0, e, z0), self.at(u1, e, z0), self.at(u1, e, z1), self.at(u0, e, z1))
    }
}
/// Bays that share a foot and a head: n bays from grid line g0 on, counting up or down (sg), z in floors.
/// `ends`: past its start and its end the wall turns back (1), runs on as high or higher (0), or turns forward (-1).
struct Run { at: Line, n: usize, pt: f64, f0: i64, f1: i64, along_x: bool, g0: i64, sg: i64, ends: [f64; 2] }

/// The bays of the plan and their heights in floors.
struct Plan { nx: i64, ny: i64, gx: Vec<f64>, gy: Vec<f64>, px: f64, py: f64, sx: i64, sy: i64, c: i64, b: i64, h: Vec<i64> }
/// Bays along a front: an even number each side of the pale middle strip of c, as near to `pitch` as that allows.
fn count(l: f64, c: i64, pitch: f64) -> i64 {
    let mut best = (f64::MAX, 0);
    for n in (c + 4..80).step_by(4) { let q = (l / n as f64 - pitch).abs(); if q < best.0 { best = (q, n) } }
    best.1
}
fn stair(lo: f64, k: i64, n: i64) -> f64 { if k < n { lo + (0.925 - lo) * (k.max(0) as f64 / n as f64).powf(0.86) } else { 0.925 } }
/// bay i of n is in the pale middle strip of c
fn mid(i: i64, n: i64, c: i64) -> bool { (i as f64 - (n - 1) as f64 / 2.0).abs() <= (c - 1) as f64 / 2.0 }
/// grid line i of n is strictly inside that strip
fn strip(i: i64, n: i64, c: i64) -> bool { (i as f64 - n as f64 / 2.0).abs() < c as f64 / 2.0 - 0.01 }

impl Plan {
    fn new(w: f64, d: f64, floors: i64) -> Plan {
        let c = if w.min(d) < 34.0 { 3 } else { 5 };
        let pitch = if c == 3 { 2.15 } else { 2.75 };
        let (lx, ly) = (w - 2.0 * EDGE, d - 2.0 * EDGE);
        let (nx, ny) = (count(lx, c, pitch), count(ly, c, pitch));
        let line = |l: f64, l0: f64, n: i64| -> Vec<f64> { (0..=n).map(|i| -l0 / 2.0 + EDGE + l * i as f64 / n as f64).collect() };
        let (gx, gy) = (line(lx, w, nx), line(ly, d, ny));
        // setbacks on the way to the crown
        let sx = 2.max(round_even(nx as f64 * 0.28) as i64);
        let sy = 2.max(round_even(ny as f64 * 0.22) as i64);
        let (px, py) = (gx[1] - gx[0], gy[1] - gy[0]);
        let mut q = Plan { nx, ny, gx, gy, px, py, sx, sy, c, b: if floors < 50 { 4 } else { 5 }, h: vec![] };
        q.h = (-1..=ny).flat_map(|j| (-1..=nx).map(move |i| (i, j))).map(|(i, j)| q.cell(i, j, floors as f64)).collect();
        q
    }
    fn cell(&self, i: i64, j: i64, floors: f64) -> i64 {
        let (nx, ny) = (self.nx, self.ny);
        if i < 0 || i >= nx || j < 0 || j >= ny { return self.b }
        let (a, b) = (i.min(nx - 1 - i), j.min(ny - 1 - j));
        let x = stair(0.63, a + mid(j, ny, self.c) as i64, self.sx);
        let y = stair(0.69, b + mid(i, nx, self.c) as i64, self.sy);
        // the corner bay is cut out from the arcade up, the next ones drop away in steps
        let corner: &[f64] = if self.sx < 4 { &[0.0, 0.44, 0.585] } else { &[0.0, 0.30, 0.48, 0.60] };
        let mut h = x.min(y);
        if let Some(k) = corner.get((a + b) as usize) { h = h.min(*k) }
        if a + b == 0 { self.b } else { (self.b + 1).max(round_even(h * floors) as i64) }
    }
    /// floors in bay i, j; one bay beyond the plan on every side is street, as high as the arcade
    fn at(&self, i: i64, j: i64) -> i64 { self.h[((j + 1) * (self.nx + 2) + i + 1) as usize] }
    /// every stretch of wall between bays of different height
    fn runs(&self) -> Vec<Run> {
        let (nx, ny) = (self.nx, self.ny);
        let mut out = vec![];
        for (o, lines, n) in [([0.0, -1.0], ny + 1, nx), ([0.0, 1.0], ny + 1, nx), ([1.0, 0.0], nx + 1, ny), ([-1.0, 0.0], nx + 1, ny)] {
            let along_x = o[0] == 0.0;
            // floors before and behind bay k of grid line l, as this wall looks
            let pair = |l: i64, k: i64| {
                let (up, down) = if along_x { (self.at(k, l), self.at(k, l - 1)) } else { (self.at(l - 1, k), self.at(l, k)) };
                if o[0] - o[1] > 0.0 { (down, up) } else { (up, down) }
            };
            // the stretch's foot and head there, if there is one
            let get = |l: i64, k: i64| Some(pair(l, k)).filter(|(f, t)| t > f);
            let sg = if o == [0.0, -1.0] || o == [1.0, 0.0] { 1 } else { -1 };
            for l in 0..lines {
                let mut k = 0;
                while k < n {
                    let Some(v) = get(l, k) else { k += 1; continue };
                    let mut e = k;
                    while e < n && get(l, e) == Some(v) { e += 1 }
                    let g0 = if sg > 0 { k } else { e };
                    let p = if along_x { [self.gx[g0 as usize], self.gy[l as usize]] } else { [self.gx[l as usize], self.gy[g0 as usize]] };
                    let d = if along_x { [sg as f64, 0.0] } else { [0.0, sg as f64] };
                    let end = |k: i64| { let (f, t) = pair(l, k); if f >= v.1 { -1.0 } else if t >= v.1 { 0.0 } else { 1.0 } };
                    let ends = if sg > 0 { [end(k - 1), end(e)] } else { [end(e), end(k - 1)] };
                    out.push(Run { at: Line { p, d, o }, n: (e - k) as usize, pt: if along_x { self.px } else { self.py }, f0: v.0, f1: v.1, along_x, g0, sg, ends });
                    k = e;
                }
            }
        }
        out
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, floors) = (lot.w, lot.d, lot.floors as i64);
    let hh = floors as f64 * FL;
    let q = Plan::new(w, d, floors);
    let topf = round_even(0.925 * floors as f64) as i64;
    let mut area = (0..q.nx).flat_map(|i| (0..q.ny).map(move |j| (i, j))).map(|(i, j)| q.at(i, j) as f64).sum::<f64>() * q.px * q.py;
    walls(m, &q, topf, hh);
    piers(m, &q);
    terraces(m, &q);
    area += crown(m, &q, topf as f64 * FL, hh);
    let (x0, x1, y0, y1) = (q.gx[0], q.gx[q.nx as usize], q.gy[0], q.gy[q.ny as usize]);
    front(m, &q, Line { p: [x0, y0], d: [1.0, 0.0], o: [0.0, -1.0] }, x1 - x0, q.nx, q.px);
    front(m, &q, Line { p: [x1, y0], d: [0.0, 1.0], o: [1.0, 0.0] }, y1 - y0, q.ny, q.py);
    front(m, &q, Line { p: [x1, y1], d: [-1.0, 0.0], o: [0.0, 1.0] }, x1 - x0, q.nx, q.px);
    front(m, &q, Line { p: [x0, y1], d: [0.0, -1.0], o: [-1.0, 0.0] }, y1 - y0, q.ny, q.py);
    let zb = q.b as f64 * FL;
    let (x, y) = (w / 2.0, d / 2.0);
    if m.l == 2 { m.quad("Pave", [-x, -y, 0.04], [x, -y, 0.04], [x, y, 0.04], [-x, y, 0.04]) }
    if m.mid() {
        m.quad("Pave", [-x, -y, 0.04], [x, -y, 0.04], [x, y, 0.04], [-x, y, 0.04]);
        let (x, y) = (x - 0.2, y - 0.2);
        m.quad("Pale", [-x, y, zb - 1.0], [x, y, zb - 1.0], [x, -y, zb - 1.0], [-x, -y, zb - 1.0]); // the arcade's ceiling
    }
    Info { area, ..Default::default() }
}

/// Half the width of the pier on a grid point: a main one where two even lines cross, never in the pale strips.
fn half(q: &Plan, i: i64, j: i64) -> (f64, bool) {
    let (a, b) = (i.min(q.nx - i), j.min(q.ny - j));
    let pale = strip(i, q.nx, q.c) && b <= q.sy || strip(j, q.ny, q.c) && a <= q.sx;
    (if !pale && a % 2 == 0 && b % 2 == 0 { 0.44 } else { 0.23 }, pale)
}
/// grid line i of n has a raised rib on every wall it meets
fn ribbed(i: i64, n: i64, c: i64) -> bool { i.min(n - i) % 2 == 0 && !strip(i, n, c) }
/// Glass between the piers with an upright bar to a bay, a solid head and parapet over it, the ribs on the piers.
fn walls(m: &mut Mesh, q: &Plan, topf: i64, hh: f64) {
    for r in q.runs() {
        let (z0, z1, l, t) = (r.f0 as f64 * FL, r.f1 as f64 * FL, r.n as f64 * r.pt, r.at);
        let nn = if r.along_x { q.nx } else { q.ny };
        let bay = |k: usize| if r.sg > 0 { r.g0 + k as i64 } else { r.g0 - k as i64 - 1 }; // its number on the front
        if m.l == 2 {
            let (zh, zc) = (z1 - 0.45 * FL, z1 + HEAD);
            // a short and low stretch has its glass and bars in one tone
            let low = r.n <= 4 && r.f1 - r.f0 <= 9 && !(0..r.n).any(|k| mid(bay(k), nn, q.c));
            if low { t.face(m, "WallF", 0.0, l, -GL, z0, zh) } else {
                m.glass("Glass", t.p, t.xy(l, 0.0), z0, zh, hh * 1.05, GL, 0.0, None);
                for k in 0..r.n {
                    let u = (k as f64 + 0.5) * r.pt;
                    // (the pale bars are flat, and wider for the side they lack, where their strip is a small part of the front)
                    if !mid(bay(k), nn, q.c) { t.fin(m, "Tip", u - 0.07, u + 0.07, GL, 0.14, z0, zh) }
                    else if 3 * q.c < nn { t.face(m, "Pale", u - 0.26, u + 0.26, 0.2, z0, zc) }
                    else { t.fin(m, "Pale", u - 0.17, u + 0.17, GL, 0.34, z0, zc) }
                }
            }
            t.face(m, "Stone", 0.0, l, 0.1, zh, zc);
            t.face(m, "CrestF", -OUT * r.ends[0], l + OUT * r.ends[1], OUT, zc, z1 + CREST);
            continue
        }
        m.glass("Glass", t.p, t.xy(l, 0.0), z0, z1 - 0.4 * FL, hh * 1.05, GL, 0.0, None);
        // the glass stands inside the pier line: the lower roof runs on to it (the script left a slot there; the middle
        // level's roofs do so by themselves). On the street fronts the base's cornice covers it
        let inner = if r.along_x { t.p[1].abs() < q.gy[q.ny as usize] - 0.01 } else { t.p[0].abs() < q.gx[q.nx as usize] - 0.01 };
        if inner && m.near() { let z = z0 + 0.04; m.quad("Pave", t.at(0.0, 0.0, z), t.at(l, 0.0, z), t.at(l, -GL, z), t.at(0.0, -GL, z)) }
        // solid head and parapet, and its coping
        let zp = z1 + PAR;
        if m.near() {
            t.slab(m, "Stone", 0.0, l, 0.3, 0.10, z1 - 0.45 * FL, zp, "blr");
            t.slab(m, "Pale", 0.0, l, 0.36, 0.2, zp - 0.02, zp + 0.2, "blr");
        } else {
            t.slab(m, "Stone", 0.0, l, 0.3, 0.10, z1 - 0.45 * FL, zp + 0.1, "blrt");
            m.quad("Pale", t.at(0.0, 0.2, zp + 0.2), t.at(l, 0.2, zp + 0.2), t.at(l, -0.36, zp + 0.2), t.at(0.0, -0.36, zp + 0.2));
        }
        // raised ribs on the main piers; further off they are part of the pier
        for k in 0..if m.near() { r.n + 1 } else { 0 } {
            let gi = r.g0 + r.sg * k as i64;
            if !ribbed(gi, nn, q.c) { continue }
            let u = k as f64 * r.pt;
            // where the pier behind is a slim one the rib reaches back to it (the script left it 7 cm off)
            let line = |p: f64, g: &[f64]| g.iter().position(|x| (x - p).abs() < 1e-6).unwrap_or(0) as i64;
            let w = if r.along_x { half(q, gi, line(t.p[1], &q.gy)) } else { half(q, line(t.p[0], &q.gx), gi) }.0;
            t.slab(m, "Stone", u - 0.15, u + 0.15, if w < 0.3 { -0.2 } else { -0.3 }, 0.55, z0, zp - 0.75, "bk");
        }
        // clipped hedge behind the parapet
        if r.n >= 3 && r.f1 < topf && !mid(r.g0, nn, q.c) { t.slab(m, "Green", 1.2, l - 1.2, 1.2, -0.5, z1, z1 + 0.85, if m.near() { "b" } else { "blr" }) }
        for k in 0..r.n {
            let u = (k as f64 + 0.5) * r.pt;
            if mid(bay(k), nn, q.c) { t.slab(m, "Pale", u - 0.17, u + 0.17, 0.1, 0.34, z0, zp + 0.7, if m.near() { "b" } else { "bk" }) }
            else { t.slab(m, "Tip", u - 0.07, u + 0.07, 0.1, 0.14, z0, z1 - 0.45 * FL, "bkt") }
        }
    }
}
/// White metal cap: a pier's last storey, then a thinner blade that ends it.
fn tip(m: &mut Mesh, x: f64, y: f64, z: f64, w: f64) {
    // further off a slim pier's is a plain spike
    if m.l == 1 && w < 0.7 { let p = ngon(x, y, w * 0.95, 3, 0.25); for k in 0..3 { m.poly("Tip", &[at(p[k], z), at(p[(k + 1) % 3], z), [x, y, z + 3.2]]) } return }
    m.obox("Tip", [x, y, z], X3, Y3, Z3, w, w, m.pick(1.9, 2.15, 0.0), "b");
    if m.near() { m.obox("Tip", [x, y, z + 1.9], X3, Y3, Z3, w * 0.68, w * 0.68, 0.45, "b") }
}
/// One pier a grid point, from the lowest roof beside it to above the highest.
fn piers(m: &mut Mesh, q: &Plan) {
    for i in 0..=q.nx { for j in 0..=q.ny {
        let c4 = [q.at(i - 1, j - 1), q.at(i, j - 1), q.at(i, j), q.at(i - 1, j)];
        let (lo, hi) = (*c4.iter().min().unwrap(), *c4.iter().max().unwrap());
        if lo == hi { continue }
        let (h, pale) = half(q, i, j);
        let (x, y) = (q.gx[i as usize], q.gy[j as usize]);
        let (z0, zt) = (lo as f64 * FL, hi as f64 * FL + PAR);
        let mat = if pale { "Pale" } else { "Stone" };
        // further off, without the sides that stand inside the building
        let l = m.l;
        let hid = |k: usize| l > 0 && c4[k] == hi && c4[(k + 1) % 4] == hi;
        if m.l == 2 || m.l == 1 && !pale {
            // the pier and its ribs in one block, far off up into the band of the parapet: it reaches forward where a wall
            // with a rib on this grid line looks that way
            let (rx, ry) = (!pale && ribbed(j, q.ny, q.c), !pale && ribbed(i, q.nx, q.c));
            let z1 = if m.l == 2 { hi as f64 * FL + HEAD } else { zt - 0.6 };
            if let (2, Some(k)) = (m.l, (0..4).find(|k| c4[*k] < hi && c4[(k + 1) % 4] < hi && hid((k + 2) % 4))) {
                // far off and on a straight wall it is flat, and wider for the side it lacks
                let o = [[0.0, -1.0], [1.0, 0.0], [0.0, 1.0], [-1.0, 0.0]][k];
                let rib = if k % 2 == 0 { ry } else { rx };
                let (w, e) = if h > 0.3 { (0.55, 0.4) } else if rib { (0.34, 0.4) } else { (0.28, 0.23) };
                Line { p: [x, y], d: [-o[1], o[0]], o }.face(m, mat, -w, w, e, z0, z1);
                continue
            }
            let [a, b, c, d] = c4;
            let (w, reach) = if m.l == 1 { (h, 0.46) } else if h > 0.3 { (0.46, 0.46) } else if rx || ry { (0.2, 0.5) } else { (h, h) };
            let e = |rib: bool| if rib { reach } else { w };
            let p = rect(x - e(rx && (b > a || c > d)), y - e(ry && (d > a || c > b)), x + e(rx && (a > b || d > c)), y + e(ry && (a > d || b > c)));
            for k in 0..4 { if !hid(k) { let (u, v) = (p[k], p[(k + 1) % 4]); m.quad(mat, at(u, z0), at(v, z0), at(v, z1), at(u, z1)) } }
            if m.l == 1 { tip(m, x, y, z1, 2.0 * h + 0.05) }
            continue
        }
        let skip: String = "bt".chars().chain("frkl".chars().enumerate().filter(|(k, _)| hid(*k)).map(|(_, c)| c)).collect();
        m.obox(mat, [x, y, z0], X3, Y3, Z3, 2.0 * h, 2.0 * h, zt - z0 - 0.6, &skip);
        tip(m, x, y, zt - 0.6, 2.0 * h + 0.05);
    } }
}
/// Pale paving, and clipped hedges in the corner bays. Further off the bays of one height are roofed in one piece.
fn terraces(m: &mut Mesh, q: &Plan) {
    let far = m.l == 2;
    let crown = |i: i64, j: i64| i >= q.sx && i < q.nx - q.sx && j >= q.sy && j < q.ny - q.sy;
    let mut done = vec![false; (q.nx * q.ny) as usize];
    let id = |i: i64, j: i64| (j * q.nx + i) as usize;
    // what stands beside a bay to its west, east, south and north: 1 a wall, -1 a parapet, 0 more of the same roof
    let side = |i: i64, j: i64| { let h = q.at(i, j); [q.at(i - 1, j), q.at(i + 1, j), q.at(i, j - 1), q.at(i, j + 1)].map(|k| (k - h).signum()) };
    for i in 0..q.nx { for j in 0..q.ny {
        if !far && crown(i, j) || done[id(i, j)] { continue }
        let h = q.at(i, j);
        let corner = i.min(q.nx - 1 - i) + j.min(q.ny - 1 - j) == 0;
        // further off, one face for all bays of one roof that make a rectangle, with the same beside each of its sides
        let (mut e, mut f) = (i + 1, j + 1);
        if m.l > 0 {
            let u = side(i, j);
            let free = |a: i64, b: i64| a < q.nx && b < q.ny && crown(a, b) == crown(i, j) && !done[id(a, b)] && q.at(a, b) == h;
            while free(i, f) && side(i, f)[..2] == u[..2] { f += 1 }
            while (j..f).all(|k| free(e, k) && side(e, k)[1] == side(e, j)[1]) && side(e, j)[2] == u[2] && side(e, f - 1)[3] == side(i, f - 1)[3] { e += 1 }
            for a in i..e { for b in j..f { done[id(a, b)] = true } }
        }
        // it runs on under a wall beside it to the glass, and far off to the outside of a parapet
        let (u, v) = (side(i, j), side(e - 1, f - 1));
        let run = |s: i64| match m.l { 0 => 0.0, _ if s > 0 => GL, 2 if s < 0 => OUT, _ => 0.0 };
        let (x0, x1, y0, y1) = (q.gx[i as usize] - run(u[0]), q.gx[e as usize] + run(v[1]), q.gy[j as usize] - run(u[2]), q.gy[f as usize] + run(v[3]));
        let z = h as f64 * FL + 0.04;
        if !far {
            m.quad("Pave", [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
            if corner { let e = 0.5; m.bx("Green", q.gx[i as usize] + e, q.gy[j as usize] + e, z, q.gx[i as usize + 1] - e, q.gy[j as usize + 1] - e, z + 0.75, "b") }
            continue
        }
        if corner { let z = z + 0.2; m.quad("Pale", [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]); continue }
        // far off a roof and the backs of its parapets are one slope: up to their edge at every corner with a parapet, down
        // to the foot of the wall behind at the others. The deck round the crown is level
        let zt = h as f64 * FL + CREST;
        let deck = |i: i64, j: i64| i >= q.sx && i <= q.nx - q.sx && j >= q.sy && j <= q.ny - q.sy;
        let low = |i: i64, j: i64| {
            let c = [q.at(i - 1, j - 1), q.at(i, j - 1), q.at(i, j), q.at(i - 1, j)];
            let edge = (0..4).any(|k| c[k].min(c[(k + 1) % 4]) < h && c[k].max(c[(k + 1) % 4]) == h);
            !edge || deck(i, j) && c.iter().filter(|k| **k == h).count() > 1
        };
        // (its corners; on the deck, and where a slope meets it, a parapet's back leans: its foot is well inside the wall below)
        let (p, s) = (rect(x0, y0, x1, y1), [u[2], v[1], v[3], u[0]]);
        let down = if crown(i, j) { [true; 4] } else { [low(i, j), low(e, j), low(e, f), low(i, f)] };
        let foot = |k: usize| {
            let g = |s: i64| if s < 0 { OUT + 0.4 } else { 0.0 };
            let (a, b) = [(3, 0), (1, 0), (1, 2), (3, 2)][k];
            [p[k][0] + if a == 3 { g(s[3]) } else { -g(s[1]) }, p[k][1] + if b == 0 { g(s[0]) } else { -g(s[2]) }, z]
        };
        let c: Vec<V3> = (0..4).map(|k| if down[k] { foot(k) } else { at(p[k], zt) }).collect();
        // folded through the corner that stands apart from its neighbours
        match (0..4).find(|k| down[*k] != down[(k + 1) % 4] && down[*k] != down[(k + 3) % 4]) {
            Some(k) => for t in [1, 2] { m.poly("RoofF", &[c[k], c[(k + t) % 4], c[(k + t + 1) % 4]]) },
            None => m.poly("RoofF", &c),
        }
        for k in 0..4 {
            let n = (k + 1) % 4;
            if s[k] >= 0 || !down[k] && !down[n] { continue }
            let mut g = vec![c[n], c[k]];
            if down[k] { g.push(at(p[k], zt)) }
            if down[n] { g.push(at(p[n], zt)) }
            m.poly("RoofF", &g);
        }
    } }
}
/// n points evenly round a rounded rectangle with half sides a, b, from the middle of the south side, each with its
/// outward normal.
fn rrect(a: f64, b: f64, r: f64, n: usize) -> Vec<(V2, V2)> {
    // straight from p to q, or a quarter turn round p from an angle in degrees
    enum S { Go(V2, V2), Turn(V2, f64) }
    use S::*;
    let segs = [Go([0.0, -b], [a - r, -b]), Turn([a - r, -b + r], -90.0), Go([a, -b + r], [a, b - r]), Turn([a - r, b - r], 0.0), Go([a - r, b], [-a + r, b]),
        Turn([-a + r, b - r], 90.0), Go([-a, b - r], [-a, -b + r]), Turn([-a + r, -b + r], 180.0), Go([-a + r, -b], [0.0, -b])];
    let ln = segs.iter().map(|s| match s { Go(p, q) => (q[0] - p[0]).hypot(q[1] - p[1]), Turn(..) => r * PI / 2.0 }).collect::<Vec<_>>();
    let all: f64 = ln.iter().sum();
    (0..n).map(|k| {
        let mut t = all * (k as f64 + 0.5) / n as f64;
        let mut i = 0;
        while i + 1 < segs.len() && t > ln[i] { t -= ln[i]; i += 1 }
        match &segs[i] {
            Go(p, q) => { let d = [(q[0] - p[0]) / ln[i], (q[1] - p[1]) / ln[i]]; ([p[0] + d[0] * t, p[1] + d[1] * t], [d[1], -d[0]]) }
            Turn(p, g) => { let g = (g + 90.0 * t / ln[i]) * PI / 180.0; ([p[0] + r * g.cos(), p[1] + r * g.sin()], [g.cos(), g.sin()]) }
        }
    }).collect()
}
/// Three fluted drums with rounded corners, open at the top over a hipped glass roof. Gives back their floor area.
fn crown(m: &mut Mesh, q: &Plan, zc: f64, hh: f64) -> f64 {
    let top = 1.055 * hh;
    let (x0, x1, y0, y1) = (q.gx[q.sx as usize], q.gx[(q.nx - q.sx) as usize], q.gy[q.sy as usize], q.gy[(q.ny - q.sy) as usize]);
    let z = zc + 0.04;
    if m.mid() { m.quad("Pave", [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]) }
    let (ha, hb) = ((x1 - x0) / 2.0, (y1 - y0) / 2.0);
    let zs = [zc, zc + (top - zc) * 0.40, zc + (top - zc) * 0.72, top];
    let small = q.c == 3;
    let fw = if small { 0.40 } else { 0.5 };
    let mut area = 0.0;
    for k in 0..3 {
        let (a, b) = (ha - 0.55 - ha * 0.17 * k as f64, hb - 0.55 - hb * 0.17 * k as f64);
        let r = a.min(b) * 0.62;
        let per = 4.0 * (a + b) - 8.0 * r + 2.0 * PI * r;
        let n = 16.max(4 * round_even(per / 4.0 / if small { 0.92 } else { 1.15 }) as usize);
        let ring = rrect(a, b, r, n);
        let (z0, z1, last) = (zs[k], zs[k + 1], k == 2);
        let zg = z1 - if last { 1.6 } else { 0.6 };
        // the wall itself: at the near level a facet from flute to flute, further off the plain outline
        let wall = match m.l { 0 => ring.clone(), 1 => outline(a, b, r, 3), _ => outline(a + 0.4, b + 0.4, 0.78 * (r + 0.4), 2) };
        let inn: Vec<V2> = wall.iter().map(|(p, o)| [p[0] - o[0] * 0.35, p[1] - o[1] * 0.35]).collect();
        for i in 0..wall.len() {
            let j = (i + 1) % wall.len();
            let (p, e) = (wall[i].0, wall[j].0);
            let l = (e[0] - p[0]).hypot(e[1] - p[1]);
            if m.l == 2 {
                if !last { continue }
                m.quad("Pale", at(p, zg), at(e, zg), at(e, z1 + 0.4), at(p, z1 + 0.4));
                m.quad("Pale", at(p, z1 + 0.4), at(e, z1 + 0.4), at(inn[j], z1 + 0.4), at(inn[i], z1 + 0.4));
                m.quad("Pale", at(inn[j], zg + 0.5), at(inn[i], zg + 0.5), at(inn[i], z1 + 0.4), at(inn[j], z1 + 0.4));
                continue
            }
            m.quad_uv("Glass", at(p, z0), at(e, z0), at(e, zg), at(p, zg), [[0.0, z0], [l, z0], [l, zg], [0.0, zg]], [l, hh * 1.06]);
            m.quad("Pale", at(p, zg), at(e, zg), at(e, z1), at(p, z1));
            m.quad("Pale", at(p, z1), at(e, z1), at(inn[j], z1), at(inn[i], z1));
            if last { m.quad("Pale", at(inn[j], zg - 0.5), at(inn[i], zg - 0.5), at(inn[i], z1), at(inn[j], z1)) }
        }
        if m.l == 2 {
            // the same flutes, three times as large and as far apart: glass shows between them face on, none from the side
            let n = 4 * (ring.len() as f64 / 12.0).round().max(2.0) as usize;
            let k = ring.len() as f64 / n as f64;
            let (w, e, g) = (fw / 2.0 * k, 0.4, 0.4 - 0.4 * k);
            let p = rrect(a, b, r, n);
            let zt = if last { zg + 0.1 } else { z1 + 0.4 };
            let q2 = |i: usize, s: f64, e: f64| { let (p, o) = p[i % n]; [p[0] - o[1] * s + o[0] * e, p[1] + o[0] * s + o[1] * e] };
            for i in 0..n {
                let c = [q2(i, -w, g), q2(i, -w, e), q2(i, w, e), q2(i, w, g), q2(i + 1, -w, g)];
                for s in c[..4].windows(2) { m.quad("Pale", at(s[0], z0), at(s[1], z0), at(s[1], zt), at(s[0], zt)) }
                let l = (c[4][0] - c[3][0]).hypot(c[4][1] - c[3][1]);
                m.quad_uv("Glass", at(c[3], z0), at(c[4], z0), at(c[4], zt), at(c[3], zt), [[0.0, z0], [l, z0], [l, zt], [0.0, zt]], [l, hh * 1.06]);
            }
        }
        // the flutes, and their tips
        if m.mid() { for (p, o) in &ring {
            let (ax, ay) = ([-o[1], o[0], 0.0], [-o[0], -o[1], 0.0]);
            // (the script left their tops open)
            m.obox("Pale", at(*p, z0), ax, ay, Z3, fw, 0.8, z1 - z0 + 0.35, if m.near() { "b" } else { "bk" });
            if m.near() { m.obox("Tip", [p[0] + o[0] * 0.1, p[1] + o[1] * 0.1, z1 + 0.35], ax, ay, Z3, fw * 0.7, 0.45, 0.5, "b") }
        } }
        if !last { let z = if m.l == 2 { z1 + 0.4 } else { z1 - 0.05 }; let p: Vec<V3> = wall.iter().map(|(p, _)| at(*p, z)).collect(); m.poly(if m.l == 2 { "RoofF" } else { "Pave" }, &p) }
        else {
            // hipped glass roof with pale ribs
            let (zr, ry) = (z1 - 0.9, (b - a).max(0.0));
            let ridge = |p: V2| [0.0, cl(p[1], -ry, ry), z1 + 2.6];
            for i in 0..inn.len() {
                let (p, e) = (inn[i], inn[(i + 1) % inn.len()]);
                let (f, g) = (ridge(p), ridge(e));
                let l = (e[0] - p[0]).hypot(e[1] - p[1]);
                if i % 2 == 0 && m.near() {
                    let (s, t) = (at(p, zr + 0.03), [f[0], f[1], f[2] + 0.03]);
                    let u = norm(sub(t, s));
                    let sd = norm(cross(u, Z3));
                    m.obox("Tip", s, sd, cross(u, sd), u, 0.16, 0.16, dot(sub(t, s), sub(t, s)).sqrt(), "bt");
                }
                let mut f4 = vec![at(p, zr), at(e, zr)];
                if (f[1] - g[1]).abs() > 1e-3 { f4.push(g) }
                f4.push(f);
                let uv: Vec<V2> = f4.iter().map(|p| [p[0], p[2]]).collect();
                m.poly_uv(if m.l == 2 { "BarsF" } else { "Glass" }, &f4, &uv, [l, hh * 1.06]);
            }
            if m.l == 1 { for (p, o) in ring.iter().step_by(2) {
                let p = [p[0] - o[0] * 0.35, p[1] - o[1] * 0.35];
                let f = ridge(p);
                let (s, t) = (at(p, zr + 0.12), [f[0], f[1], f[2] + 0.12]);
                let d = mul(norm(cross(sub(t, s), Z3)), 0.11);
                m.quad("Tip", sub(s, d), add(s, d), add(t, d), sub(t, d));
            } }
            if ry > 0.0 { m.bx("Tip", -0.15, -ry, z1 + 2.55, 0.15, ry, z1 + 2.8, "b") }
        }
        area += 4.0 * a * b * (z1 - z0) / FL * 0.9;
    }
    area
}
/// The outline of a rounded rectangle with `seg` straight pieces to a corner, each point with its outward normal.
fn outline(a: f64, b: f64, r: f64, seg: usize) -> Vec<(V2, V2)> {
    [(a - r, -b + r, -90.0), (a - r, b - r, 0.0), (-a + r, b - r, 90.0), (-a + r, -b + r, 180.0f64)].iter().flat_map(|&(x, y, g)| (0..=seg).map(move |k| {
        let g = (g + 90.0 * k as f64 / seg as f64).to_radians();
        ([x + r * g.cos(), y + r * g.sin()], [g.cos(), g.sin()])
    })).collect()
}

/// the arcade stands this far outside the pier line
const F: f64 = 0.45;
/// A piece of the base: wall u0..u1 up to zt with an arched opening oa..ob springing at sp, its face at e, t deep.
#[allow(clippy::too_many_arguments)]
fn arch(m: &mut Mesh, f: Line, mat: &str, u0: f64, u1: f64, oa: f64, ob: f64, sp: f64, zt: f64, e: f64, t: f64, seg: usize) {
    f.face(m, mat, u0, oa, e, 0.0, zt);
    f.face(m, mat, ob, u1, e, 0.0, zt);
    let (c, r) = ((oa + ob) / 2.0, (ob - oa) / 2.0);
    let p = |k: usize| { let g = PI * k as f64 / seg as f64; (c - r * g.cos(), sp + r * g.sin()) };
    for k in 0..seg {
        let ((ua, za), (ub, zb)) = (p(k), p(k + 1));
        m.quad(mat, f.at(ua, e, za), f.at(ub, e, zb), f.at(ub, e, zt), f.at(ua, e, zt));
        m.quad(mat, f.at(ua, e - t, za), f.at(ub, e - t, zb), f.at(ub, e, zb), f.at(ua, e, za));
    }
    m.quad(mat, f.at(oa, e, 0.0), f.at(oa, e - t, 0.0), f.at(oa, e - t, sp), f.at(oa, e, sp));
    m.quad(mat, f.at(ob, e - t, 0.0), f.at(ob, e, 0.0), f.at(ob, e, sp), f.at(ob, e - t, sp));
}
/// The same wall from behind, at e.
#[allow(clippy::too_many_arguments)]
fn arch_back(m: &mut Mesh, f: Line, mat: &str, u0: f64, u1: f64, oa: f64, ob: f64, sp: f64, zt: f64, e: f64, seg: usize) {
    let mut wall = |ua: f64, za: f64, ub: f64, zb: f64| if ub > ua { m.quad(mat, f.at(ub, e, zb), f.at(ua, e, za), f.at(ua, e, zt), f.at(ub, e, zt)) };
    wall(u0, 0.0, oa, 0.0);
    wall(ob, 0.0, u1, 0.0);
    let (c, r) = ((oa + ob) / 2.0, (ob - oa) / 2.0);
    for k in 0..seg {
        let (g, h) = (PI * k as f64 / seg as f64, PI * (k + 1) as f64 / seg as f64);
        wall(c - r * g.cos(), sp + r * g.sin(), c - r * h.cos(), sp + r * h.sin());
    }
}
/// The same front further off: real openings, but with straight lintels whose ends are cut as an arch would.
fn front_far(m: &mut Mesh, q: &Plan, f: Line, l: f64, a: f64, lines: &[Vec<f64>; 2]) {
    let small = q.c == 3;
    let zb = q.b as f64 * FL;
    let pw = if small { 1.15 } else { 1.5 };
    let b = l - a;
    // a wall from u0 to u1 with openings that spring at sp, its face at e, t deep
    let screen = |m: &mut Mesh, mat: &str, u0: f64, u1: f64, open: &[(f64, f64)], sp: f64, zt: f64, e: f64, t: f64| {
        let mut u = u0;
        let r = (open[0].1 - open[0].0) / 2.0;
        let zl = sp + r * 0.95;
        f.face(m, mat, u0, u1, e, zl, zt);
        for &(oa, ob) in open {
            f.face(m, mat, u, oa, e, 0.0, zl);
            // (a pier between two arches has a back: it is seen through the arches round the corner)
            if u > u0 { m.quad(mat, f.at(oa, e - t, 0.0), f.at(u, e - t, 0.0), f.at(u, e - t, zl), f.at(oa, e - t, zl)) }
            m.quad(mat, f.at(oa, e, 0.0), f.at(oa, e - t, 0.0), f.at(oa, e - t, zl), f.at(oa, e, zl));
            m.quad(mat, f.at(ob, e - t, 0.0), f.at(ob, e, 0.0), f.at(ob, e, zl), f.at(ob, e - t, zl));
            let k = r * 0.6;
            m.poly(mat, &[f.at(oa, e, zl - k), f.at(oa + k, e, zl), f.at(oa, e, zl)]);
            m.poly(mat, &[f.at(ob, e, zl - k), f.at(ob, e, zl), f.at(ob - k, e, zl)]);
            u = ob;
        }
        f.face(m, mat, u, u1, e, 0.0, zl);
    };
    let open = |ls: &Vec<f64>| ls.windows(2).map(|p| (p[0] + pw / 2.0, p[1] - pw / 2.0)).collect::<Vec<_>>();
    // (just as deep as a corner pier is wide: its two jambs close it)
    screen(m, "Stone", -F, a - 0.5, &open(&lines[0]), zb * 0.66, zb - 0.8, F, F + pw / 2.0);
    screen(m, "Stone", b + 0.5, l + F, &open(&lines[1]), zb * 0.66, zb - 0.8, F, F + pw / 2.0);
    f.slab(m, "Pale", -0.62, l + 0.62, 0.55, 0.66, zb - 0.8, zb + 0.25, "bklr");
    m.glass("Lobby", f.xy(2.3, 0.0), f.xy(l - 2.3, 0.0), 0.0, zb - 1.0, zb, 2.3, 0.0, None);
    // the portal; far off its glass and bars are one tone
    let (e, zt) = (0.72, zb + 1.8 * FL);
    let jw = if small { 1.05 } else { 1.7 };
    let (oa, ob) = (a + jw - 0.3, b - jw + 0.3);
    let r = (ob - oa) / 2.0;
    let sp = zt - r - 1.7;
    let (u0, u1, i) = (a - 0.5, b + 0.5, e - 1.5);
    screen(m, "Pale", u0, u1, &[(oa, ob)], sp, zt, e, 1.5);
    m.quad("Pale", f.at(u0, i, 0.0), f.at(u0, e, 0.0), f.at(u0, e, zt), f.at(u0, i, zt));
    m.quad("Pale", f.at(u1, i, zt), f.at(u1, e, zt), f.at(u1, e, 0.0), f.at(u1, i, 0.0));
    m.quad("Pale", f.at(u0, e, zt), f.at(u1, e, zt), f.at(u1, -0.1, zt), f.at(u0, -0.1, zt));
    if m.mid() {
        m.glass("Lobby", f.xy(oa, 0.0), f.xy(ob, 0.0), 0.0, sp + r, zt, 0.6, 0.0, None);
        let k = if small { 4 } else { 6 };
        for i in 1..k { let u = oa + (ob - oa) * i as f64 / k as f64; f.face(m, "Tip", u - 0.12, u + 0.12, -0.35, 0.0, sp + r) }
    } else { f.face(m, "BarsF", oa, ob, -0.4, 0.0, sp + r) }
    f.slab(m, "Tip", oa, ob, 0.4, 0.5, 3.2, 3.75, "bklr");
    f.slab(m, "Tip", oa, ob, 0.4, -0.2, sp, sp + 0.3, "bklr");
    for u in [a + 0.05, b - 0.05] { f.slab(m, "Tip", u - 0.5, u + 0.5, 0.1, e, zt, zt + 3.0, "bk") }
}
/// One front of the base: an arcade, two bays to an arch, on both sides of a tall pale portal.
fn front(m: &mut Mesh, q: &Plan, f: Line, l: f64, n: i64, pt: f64) {
    let small = q.c == 3;
    let zb = q.b as f64 * FL;
    let side = (n - q.c) / 2;
    let pw = if small { 1.15 } else { 1.5 };
    let left: Vec<f64> = (0..=side).step_by(2).map(|k| k as f64 * pt).collect();
    let right: Vec<f64> = left.iter().rev().map(|u| l - u).collect();
    if !m.near() { return front_far(m, q, f, l, side as f64 * pt, &[left, right]) }
    let nseg = 10;
    for ls in [&left, &right] {
        for p in ls.windows(2) {
            let (a, b) = (p[0], p[1]);
            let (u0, u1) = (if a > 0.01 { a } else { -F }, if b < l - 0.01 { b } else { l + F });
            let (oa, ob, sp) = (a + pw / 2.0, b - pw / 2.0, zb * 0.66);
            arch(m, f, "Stone", u0, u1, oa, ob, sp, zb, F, 1.25, nseg);
            // near the corners the back of the arcade wall is seen through the other front's arches (the script left it open)
            if a < 1.5 * pt || b > l - 1.5 * pt { arch_back(m, f, "Stone", u0 + 1.25, u1 - 1.25, oa, ob, sp, zb - 1.0, F - 1.25, 6) }
            // the corner pier's two jambs stand a hand past each other: that edge from behind
            let (e0, e1) = (F - 1.25, -pw / 2.0);
            if a < 0.01 { m.quad("Stone", f.at(oa, e0, 0.0), f.at(oa, e1, 0.0), f.at(oa, e1, sp), f.at(oa, e0, sp)) }
            if b > l - 0.01 { m.quad("Stone", f.at(ob, e1, 0.0), f.at(ob, e0, 0.0), f.at(ob, e0, sp), f.at(ob, e1, sp)) }
            // raised archivolt
            let (c, r) = ((oa + ob) / 2.0, (ob - oa) / 2.0);
            let r1 = r + 0.38;
            let v = |g: f64, rr: f64, e: f64| f.at(c - rr * g.cos(), e, sp + rr * g.sin());
            for k in 0..nseg {
                let (g0, g1) = (PI * k as f64 / nseg as f64, PI * (k + 1) as f64 / nseg as f64);
                m.quad("Pale", v(g0, r + 0.02, F + 0.1), v(g1, r + 0.02, F + 0.1), v(g1, r1, F + 0.1), v(g0, r1, F + 0.1));
                m.quad("Pale", v(g0, r1, F + 0.1), v(g1, r1, F + 0.1), v(g1, r1, F), v(g0, r1, F));
            }
        }
        for &u in ls.iter() { if u > 0.01 && u < l - 0.01 { f.slab(m, "Stone", u - 0.33, u + 0.33, 0.0, F + 0.16, 0.0, zb - 0.9, "bk") } }
    }
    f.slab(m, "Pale", -0.62, l + 0.62, 0.3, 0.66, zb - 0.8, zb + 0.25, "k");
    let inn = 2.3;
    m.glass("Lobby", f.xy(inn, 0.0), f.xy(l - inn, 0.0), 0.0, zb - 1.0, zb, inn, 0.0, None);
    // the portal
    let (a, b, e, zt) = (side as f64 * pt, (side + q.c) as f64 * pt, 0.72, zb + 1.8 * FL);
    let jw = if small { 1.05 } else { 1.7 };
    let (oa, ob) = (a + jw - 0.3, b - jw + 0.3);
    let r = (ob - oa) / 2.0;
    let sp = zt - r - 1.7;
    arch(m, f, "Pale", a - 0.5, b + 0.5, oa, ob, sp, zt, e, 1.5, 16);
    let (u0, u1) = (a - 0.5, b + 0.5);
    m.quad("Pale", f.at(u0, 0.0, 0.0), f.at(u0, e, 0.0), f.at(u0, e, zt), f.at(u0, 0.0, zt));
    m.quad("Pale", f.at(u1, 0.0, zt), f.at(u1, e, zt), f.at(u1, e, 0.0), f.at(u1, 0.0, 0.0));
    m.quad("Pale", f.at(u0, e, zt), f.at(u1, e, zt), f.at(u1, -0.1, zt), f.at(u0, -0.1, zt));
    m.glass("Lobby", f.xy(oa - 0.1, 0.0), f.xy(ob + 0.1, 0.0), 0.0, sp + r, zt, 0.6, 0.0, None);
    for u in [a + 0.05, b - 0.05] {
        // the portal's two piers end in the same white caps as the tower's
        f.slab(m, "Pale", u - 0.5, u + 0.5, -0.1, e, zt, zt + 1.6, "bt");
        f.slab(m, "Tip", u - 0.53, u + 0.53, -0.1, e + 0.02, zt + 1.6, zt + 3.2, "b");
    }
    let k = if small { 4 } else { 6 };
    for i in 1..k {
        let u = oa + (ob - oa) * i as f64 / k as f64;
        let zz = sp + (r * r - (u - (oa + ob) / 2.0).powi(2)).max(0.0).sqrt();
        f.slab(m, "Tip", u - 0.09, u + 0.09, 0.6, -0.35, 0.0, zz, "bkt");
    }
    for z in [3.2, sp] { f.slab(m, "Tip", oa, ob, 0.6, -0.3, z, z + 0.3, "klr") }
    f.slab(m, "Tip", oa + 0.3, ob - 0.3, 0.6, 0.55, 3.5, 3.75, "k");
}
