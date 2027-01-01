//! LIMESTONE SPIRE, after the Empire State Building, 350 Fifth Avenue, New York, 1931: a base on the whole plot, one tall
//! shaft of limestone with dark window strips running its whole height between metal fins, corners that end a few floors
//! before the middle, and a glazed metal lantern with a dome and a mast on top, on a plot longer than wide over a
//! penthouse. One shape, one street level; as a wing (`Lot::under`) the same street level and shaft, straight up to a
//! parapet. Each volume is a plan rectangle and a height in floors; walls, strips, parapets and terraces follow from which
//! volume is on top where (`hm`). Every size goes by the shaft's narrow side, never by the height: a taller one has a
//! longer shaft.
use crate::mesh::*;
use crate::{Foot, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
const GH: f64 = 5.2;
/// parapet above a roof
const PAR: f64 = 1.05;
/// the floors behind the tall bays of the street level: the same in the smallest and the tallest, and in a wing
const TALL: i32 = 2;
/// how high its own paving lies
const PV: f64 = 0.14;

/// the level of floor `h` (0 the ground floor)
fn zf(h: i32) -> f64 { if h <= 0 { 0.0 } else { GH + FL * (h - 1) as f64 } }
/// the carved band over the tall bays: from, to
fn band() -> V2 { [zf(TALL) - 0.55, zf(TALL) + 0.45] }

/// A volume: plan corners, height in floors, window strips on its south and north faces, on its east and west faces.
struct Vol { x0: f64, y0: f64, x1: f64, y1: f64, h: i32, s: Vec<V2>, e: Vec<V2> }
/// The rules of one tower. h = its height without the lantern, n = its floors, k = the scale of its parts, b0 = floors of the
/// base, xb yb = half the base, ww = how wide the shaft is, tw tl = half the narrow and the long side of the roof the lantern
/// stands on, up = the floors of the penthouse under it on a long plot, lean = so big and tall that the shelves of its upper spandrels are left out, fins = the floor up to which the
/// spandrels have fins, pt and cop = parapet thickness and coping height, gx gy = every plan line of the volumes, wing = a
/// plain block beside a tower.
struct T { w: f64, d: f64, h: f64, n: i32, k: f64, b0: i32, xb: f64, yb: f64, ww: f64, tw: f64, tl: f64, pent: i32, lean: bool, fins: i32, pt: f64, cop: f64, v: Vec<Vol>, gx: Vec<f64>, gy: Vec<f64>, wing: bool }

fn neg(s: &[V2]) -> Vec<V2> { s.iter().rev().map(|q| [-q[1], -q[0]]).collect() }
fn or(c: bool, a: f64, b: f64) -> f64 { if c { a } else { b } }

/// A wall frame: u along the wall, e outward from its plane, z up. side 0 south, 1 east, 2 north, 3 west.
#[derive(Clone, Copy)]
struct Wall { k: usize, pl: f64 }
impl Wall {
    fn p(&self, u: f64, e: f64, z: f64) -> V3 {
        let p = self.pl;
        match self.k { 0 => [u, p - e, z], 1 => [p + e, u, z], 2 => [-u, p + e, z], _ => [p - e, -u, z] }
    }
    /// a face looking out
    fn f(&self, m: &mut Mesh, mat: &str, u0: f64, u1: f64, e: f64, z0: f64, z1: f64) { self.g(m, mat, u0, u1, e, z0, z1, [0.0; 2]) }
    /// the same as glass: uv2 = its length and the height of the building
    #[allow(clippy::too_many_arguments)]
    fn g(&self, m: &mut Mesh, mat: &str, u0: f64, u1: f64, e: f64, z0: f64, z1: f64, uv2: V2) {
        if u1 - u0 > 1e-3 && z1 - z0 > 1e-3 { m.quad_uv(mat, self.p(u0, e, z0), self.p(u1, e, z0), self.p(u1, e, z1), self.p(u0, e, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], uv2) }
    }
    /// faces that look in, to +u, to -u
    fn b(&self, m: &mut Mesh, mat: &str, u0: f64, u1: f64, e: f64, z0: f64, z1: f64) { m.quad(mat, self.p(u1, e, z0), self.p(u0, e, z0), self.p(u0, e, z1), self.p(u1, e, z1)) }
    fn r(&self, m: &mut Mesh, mat: &str, u: f64, ei: f64, eo: f64, z0: f64, z1: f64) { m.quad(mat, self.p(u, eo, z0), self.p(u, ei, z0), self.p(u, ei, z1), self.p(u, eo, z1)) }
    fn l(&self, m: &mut Mesh, mat: &str, u: f64, ei: f64, eo: f64, z0: f64, z1: f64) { m.quad(mat, self.p(u, ei, z0), self.p(u, eo, z0), self.p(u, eo, z1), self.p(u, ei, z1)) }
    /// faces that look up and down; v0, v1 = the ends of the inner edge
    #[allow(clippy::too_many_arguments)]
    fn t(&self, m: &mut Mesh, mat: &str, u0: f64, u1: f64, ei: f64, eo: f64, z: f64, v0: f64, v1: f64) { m.quad(mat, self.p(u0, eo, z), self.p(u1, eo, z), self.p(v1, ei, z), self.p(v0, ei, z)) }
    #[allow(clippy::too_many_arguments)]
    fn d(&self, m: &mut Mesh, mat: &str, u0: f64, u1: f64, ei: f64, eo: f64, z: f64, v0: f64, v1: f64) { m.quad(mat, self.p(v0, ei, z), self.p(v1, ei, z), self.p(u1, eo, z), self.p(u0, eo, z)) }
    /// a box; skip letters as Mesh::obox: f front, k back, l r ends, t b
    #[allow(clippy::too_many_arguments)]
    fn bx(&self, m: &mut Mesh, mat: &str, u0: f64, u1: f64, ei: f64, eo: f64, z0: f64, z1: f64, skip: &str) {
        let (d, o) = match self.k { 0 => ([1.0, 0.0, 0.0], [0.0, 1.0, 0.0]), 1 => ([0.0, 1.0, 0.0], [-1.0, 0.0, 0.0]), 2 => ([-1.0, 0.0, 0.0], [0.0, -1.0, 0.0]), _ => ([0.0, -1.0, 0.0], [1.0, 0.0, 0.0]) };
        m.obox(mat, self.p((u0 + u1) / 2.0, (ei + eo) / 2.0, z0), d, o, [0.0, 0.0, 1.0], u1 - u0, eo - ei, z1 - z0, skip)
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    m.soft.push("Dome".into());
    if lot.w > lot.d {
        // the tower is drawn deeper than wide: on a wide lot the same tower a quarter turn round (every front has its portal)
        let from = m.pts.len();
        let mut info = build(m, Lot { w: lot.d, d: lot.w, ..lot });
        for p in &mut m.pts[from..] { *p = [-p[1], p[0], p[2]] }
        for p in &mut info.doors { *p = [-p[1], p[0]] }
        for t in &mut info.trays { *t = Tray { x0: -t.y1, x1: -t.y0, y0: t.x0, y1: t.x1, z: t.z } }
        info.doors = street(&info.doors);
        return info;
    }
    let t = T::new(lot);
    t.walls(m);
    let doors = t.base(m);
    t.pave(m);
    let mut trays = vec![];
    if t.wing { let i = t.pt + 0.2; trays.push(Tray { x0: i - t.xb, y0: i - t.yb, x1: t.xb - i, y1: t.yb - i, z: t.h + 0.07 }) } else { t.lantern(m) }
    let mut area = 0.0;
    for x in t.gx.windows(2) { for y in t.gy.windows(2) { area += (x[1] - x[0]) * (y[1] - y[0]) * t.hm((x[0] + x[1]) / 2.0, (y[0] + y[1]) / 2.0).min(t.n) as f64 } }
    Info { area, trays, pave: PV, doors, eaves: t.h, foot: Foot { floors: TALL as u32, z: zf(TALL), each: FL }, ..Default::default() }
}
/// The doors on the two streets, south before east, of those of all four fronts.
fn street(all: &[V2]) -> Vec<V2> {
    let mut d = all.to_vec();
    d.sort_by(|a, b| a[1].total_cmp(&b[1]));
    let south = d.remove(0);
    d.sort_by(|a, b| b[0].total_cmp(&a[0]));
    let mut v = vec![south, d[0]];
    v.extend(&d[1..]);
    v
}

impl T {
    // ---------------------------------------------------------------- the volumes: half plan in metres, height in floors
    fn new(lot: Lot) -> T {
        let (w, d, n, wing) = (lot.w, lot.d, (lot.floors as i32).max(TALL), lot.under);
        let k = cl((w / 23.4).sqrt(), 0.9, 1.45);
        let bi = cl(0.034 * w, 0.45, 1.05); // paving in front of the base
        let (xb, yb) = (w / 2.0 - bi, d / 2.0 - bi);
        let h = zf(n);
        // window strips between u0 and u1, with c of wall left at the ends
        let auto = |u0: f64, u1: f64, c: f64| strips(u0, u1, c, c, 1.85 * k, 0.98 * k);
        // as many of these as fit on a face that ends at u, the last one narrower if need be
        let fit = |s: &[V2], u: f64, c: f64| -> Vec<V2> { let e = u - c; s.iter().filter_map(|q| { let r = [q[0].max(-e), q[1].min(e)]; if r[1] - r[0] > 0.9 * k { Some(r) } else { None } }).collect() };
        let mut v = vec![];
        let (b0, ww, mut tw, mut tl);
        let mut pent = 0;
        if wing {
            b0 = TALL;
            let c = |l: f64| (0.95 * k).min(l * 0.3);
            let (s, e) = (auto(-xb, xb, c(xb)), auto(-yb, yb, c(yb)));
            v.push(Vol { x0: -xb, y0: -yb, x1: xb, y1: yb, h: TALL, s: s.clone(), e: e.clone() });
            v.push(Vol { x0: -xb, y0: -yb, x1: xb, y1: yb, h: n, s, e });
            (ww, tw, tl) = (2.0 * xb, xb, yb);
        } else {
            b0 = if n < 30 { 3 } else if n < 55 { 4 } else { 5 };
            // the shaft: the plot less one step, and on a tall broad one a low shoulder in between
            let step = cl(0.052 * w, 1.15, 3.2);
            let slim = h / (2.0 * (xb - step));
            let side = if w > 27.0 && slim > 4.0 && n > 44 { cl(0.055 * w, 1.6, 3.4) } else { 0.0 };
            let ends = if side > 0.0 { side + cl(0.12 * (d - w), 0.0, 2.6) } else { 0.0 };
            let (a, b) = (xb - step - side, yb - step - ends);
            ww = 2.0 * a;
            // a corner is as wide on both of its fronts; the middle between two of them stands back by the first step
            let cw = cl(0.56 * a, 3.4, 9.6);
            let (r, ry) = (a - cw, b - cw);
            let c = 1.25 * k;
            // the steps at the top, in floors, from the lowest up: shorter and shorter, and few on a slender or a low one
            let slender = h > 6.0 * ww;
            let fl = |t: f64, lo: f64, hi: f64| cl(ww * t / FL, lo, hi);
            let mut up = if n < 30 { vec![fl(0.40, 3.0, 5.0)] } else if n < 50 || slender && ww < 30.0 { vec![fl(0.60, 4.0, 8.0), fl(0.34, 3.0, 4.0)] } else { vec![fl(0.75, 5.0, 9.0), fl(0.48, 4.0, 6.0), fl(0.28, 3.0, 4.0)] };
            // (on a plot longer than wide the penthouse stands for the last of them)
            let long = yb > 1.28 * xb;
            if long && up.len() > 1 { up.pop(); }
            let sum: f64 = up.iter().sum();
            let less = (0.27 * n as f64 / sum).min(1.0);
            for u in &mut up { *u = (*u * less).round().max(3.0) }
            let (t1, t2) = (if n < 30 { cl(0.078 * ww, 1.3, 2.5) } else { cl(0.05 * ww, 1.1, 2.4) }, cl(0.066 * ww, 1.4, 3.0));
            let ht = n - up.iter().sum::<f64>() as i32;
            // the columns of windows: one set for a front, and every volume has those that fit it
            let front = |a: f64, r: f64| { let s = auto(r, a, c); let mut v = neg(&s); v.extend(strips(-r, r, 0.35 * k, 0.35 * k, 1.85 * k, 0.98 * k)); v.extend(&s); v };
            let (s, e) = (front(a, r), front(b, ry));
            v.push(Vol { x0: -xb, y0: -yb, x1: xb, y1: yb, h: b0, s: vec![], e: vec![] });
            if side > 0.0 {
                // (higher at the two ends than along the sides)
                let up = |t: f64, most: f64| b0 + (cl(ww * t / FL, 6.0, most * n as f64).round() as i32 - b0).max(5);
                let (hs, he) = (up(1.9, 0.23), up(1.15, 0.15));
                let (xs, ys) = (a - 0.5 * c, b - 0.5 * c);
                let (long, short) = (fit(&s, xs, 0.5 * c), fit(&e, ys, 0.5 * c));
                let out = |l: f64, o: f64| strips(l, l + o, 0.9 * k, 0.9 * k, 1.85 * k, 0.98 * k);
                for j in [1.0, -1.0] {
                    let (e, s) = (out(b, ends), out(a, side));
                    v.push(Vol { x0: -xs, y0: (ry * j).min((b + ends) * j), x1: xs, y1: (ry * j).max((b + ends) * j), h: hs, s: long.clone(), e: if j > 0.0 { e } else { neg(&e) } });
                    v.push(Vol { x0: (r * j).min((a + side) * j), y0: -ys, x1: (r * j).max((a + side) * j), y1: ys, h: he, s: if j > 0.0 { s } else { neg(&s) }, e: short.clone() })
                }
            }
            for i in [1.0, -1.0] { for j in [1.0, -1.0] {
                let one = |s: &[V2], r: f64, i: f64| -> Vec<V2> { let q: Vec<V2> = s.iter().filter(|q| q[0] > r).copied().collect(); if i > 0.0 { q } else { neg(&q) } };
                v.push(Vol { x0: (r * i).min(a * i), y0: (ry * j).min(b * j), x1: (r * i).max(a * i), y1: (ry * j).max(b * j), h: ht, s: one(&s, r, i), e: one(&e, ry, j) })
            } }
            let (mut at, mut inn) = (ht, 0.0);
            for (i, u) in up.iter().enumerate() {
                at += *u as i32;
                inn += if i == 0 { t1 } else { t2 };
                v.push(Vol { x0: inn - a, y0: inn - b, x1: a - inn, y1: b - inn, h: at, s: fit(&s, a - inn, 0.75 * k), e: fit(&e, b - inn, 0.75 * k) })
            }
            (tw, tl) = (a - inn, b - inn);
            // on a plot longer than wide a penthouse in the wall of the shaft, so that the lantern is not lost on a long flat roof
            if long {
                pent = if n < 40 { 1 } else { 2 };
                (tw, tl) = ((0.62 * tw).max(0.27 * ww + 0.6).min(tw - 1.2), 0.6 * tl);
                v.push(Vol { x0: -tw, y0: -tl, x1: tw, y1: tl, h: n + pent, s: fit(&s, tw, 0.75 * k), e: fit(&e, tl, 0.75 * k) })
            }
        }
        let grid = |f: &dyn Fn(&Vol) -> V2| {
            let mut g: Vec<f64> = v.iter().flat_map(|q| f(q)).map(|c| (c * 1e5).round() / 1e5).collect();
            g.sort_by(|a, b| a.total_cmp(b));
            g.dedup();
            g
        };
        let (gx, gy) = (grid(&|q| [q.x0, q.x1]), grid(&|q| [q.y0, q.y1]));
        // the near level of the very big ones has fewer of the shelves and fins between the windows; run = floors of window
        // strip in all, fins = pairs of fins on the spandrels up to floor 16 (some 3.6 and 20 triangles each)
        let run: usize = v.iter().map(|q| (q.s.len() + q.e.len()) * q.h as usize).sum();
        let fins: i32 = v.iter().map(|q| q.s.iter().chain(&q.e).map(|c| 2.max(round_even((c[1] - c[0]) / k) as i32)).sum::<i32>() * (q.h.min(16) - b0)).sum();
        let lean = (w + d) * n as f64 > 6500.0 || run > 4400;
        let fins = if lean || 3.6 * run as f64 + 20.0 * fins as f64 > 43_000.0 { 11 } else { 16 };
        T { w, d, h, n, k, b0, xb, yb, ww, tw, tl, pent, lean, fins, pt: 0.42 * k.sqrt(), cop: 0.34 * k.sqrt(), v, gx, gy, wing }
    }
    /// How many floors stand over this point.
    fn hm(&self, x: f64, y: f64) -> i32 { self.v.iter().filter(|q| q.x0 < x && x < q.x1 && q.y0 < y && y < q.y1).map(|q| q.h).max().unwrap_or(0) }
    /// Where a wall that stands on a roof of `h` floors begins: a wing's stands on the carved band.
    fn low(&self, h: i32) -> f64 { if self.wing { band()[1] } else { zf(h) } }

    // ---------------------------------------------------------------- one window strip, from its foot to the metal crest in the parapet
    fn strip(&self, m: &mut Mesh, w: Wall, u0: f64, u1: f64, lo: i32, h: i32) {
        let k = self.k;
        let g = 0.55 * k;
        let (z0, z1) = (self.low(lo), zf(h));
        // (a wing's strip stands on the band, and the crest of a very low one is smaller)
        let (zc, head, zs, j, wd, mm) = (z1 + PAR, z1 - (0.55 * FL).min(0.25 * (z1 - z0)), z0 + or(self.wing, 0.35, 0.95), 0.20 * k, u1 - u0, 0.32 * k);
        if head < zs + 0.8 { return w.f(m, "Stone", u0, u1, 0.0, z0, zc + or(m.l == 2, self.cop, 0.0)) }
        let first = TALL + ((zs + 0.6 - zf(TALL)) / FL).ceil() as i32;
        let n = 2.max(round_even(wd / k) as i32);
        let top = zc - 0.16 - head;
        let gg = (wd - 2.0 * j) / n as f64;
        let nf = 2 * n + 1;
        let f = (wd - 0.3) / nf as f64;
        let peak = |i: i32| { let mid = (nf - 1) as f64 / 2.0; 1.0 - (i as f64 - mid).abs() / (mid + 0.6) };
        let glass = [wd, self.h * 1.02];
        if m.l == 2 {
            // The fins stay deep blades, which hide the glass from the side and not from the front. The glass is one sheet, less
            // the share the spandrels take of it, which shows as a dark edge on either side. Back = the reveals, frame and stone
            let (open, back) = (gg * n as f64 - (n - 1) as f64 * mm, g + 0.12);
            let (c, e) = ((u0 + u1) / 2.0, (0.69 * open + (n - 1) as f64 * mm) / 2.0);
            w.f(m, "Spandrel", u0, u1, -back, z0, head);
            w.g(m, "Glass", c - e, c + e, -g, z0, head, glass);
            for i in 1..n {
                let c = u0 + j + gg * i as f64;
                w.f(m, "Metal", c - mm / 2.0, c + mm / 2.0, -0.06, z0, head);
                w.r(m, "Metal", c + mm / 2.0, -g, -0.06, z0, head);
                w.l(m, "Metal", c - mm / 2.0, -g, -0.06, z0, head)
            }
            w.r(m, "Back", u0, -back, 0.0, z0, head);
            w.l(m, "Back", u1, -back, 0.0, z0, head);
            m.quad("Trim", w.p(u0, 0.0, z0), w.p(u1, 0.0, z0), w.p(u1, -back, zs), w.p(u0, -back, zs)); // the sill as a slope, which closes the foot
            w.f(m, "Crest", u0, u1, 0.0, head, zc + self.cop);
            return;
        }
        if m.l == 1 {
            // the same faces, less those that look along the wall or down
            w.f(m, "Trim", u0, u1, 0.03, z0, zs);
            w.t(m, "Trim", u0, u1, -g, 0.03, zs, u0, u1);
            w.g(m, "Glass", u0, u1, -g, zs, head + 0.3, glass);
            w.r(m, "Stone", u0, -0.20, 0.0, z0, zc);
            w.l(m, "Stone", u1, -0.20, 0.0, z0, zc);
            w.r(m, "Spandrel", u0 + j, -g, -0.20, zs, head);
            w.l(m, "Spandrel", u1 - j, -g, -0.20, zs, head);
            w.f(m, "Stone", u0, u1, -0.16, head, zc);
            w.f(m, "Spandrel", u0, u0 + j, -0.20, zs, head);
            w.f(m, "Spandrel", u1 - j, u1, -0.20, zs, head);
            let mut q = first;
            while zf(q) < head - 0.6 { w.f(m, "Spandrel", u0 + j, u1 - j, -g + 0.14, zf(q) - or(q < 16, 0.44, 0.52), zf(q) + 0.48); q += 1 } // (the lower ones are darkened by their fins)
            for i in 1..n { let c = u0 + j + gg * i as f64; w.bx(m, "Metal", c - mm / 2.0, c + mm / 2.0, -g, -0.06, zs, head, "bkt") }
            for i in 0..nf { let c = u0 + 0.15 + f * (i as f64 + 0.5); w.f(m, "Metal", c - f * 0.33, c + f * 0.33, -0.03, head - 0.25, head + top * (0.35 + 0.65 * peak(i))) }
            return;
        }
        w.bx(m, "Trim", u0, u1, -g, 0.03, z0 - 0.1, zs, "bk"); // sill, closes the foot of the strip
        w.g(m, "Glass", u0, u1, -g, zs, head, glass);
        w.r(m, "Stone", u0, -g, 0.0, z0, head);
        w.l(m, "Stone", u1, -g, 0.0, z0, head);
        w.r(m, "Stone", u0, -0.16, 0.0, head, zc);
        w.l(m, "Stone", u1, -0.16, 0.0, head, zc);
        w.d(m, "Stone", u0, u1, -g, -0.16, head, u0, u1);
        w.f(m, "Stone", u0, u1, -0.16, head, zc);
        w.bx(m, "Spandrel", u0, u0 + j, -g, -0.20, zs, head, "bklt");
        w.bx(m, "Spandrel", u1 - j, u1, -g, -0.20, zs, head, "bkrt");
        let mut q = first;
        while zf(q) < head - 0.6 {
            let (zb, zt) = (zf(q) - 0.52, zf(q) + 0.48);
            w.f(m, "Spandrel", u0 + j, u1 - j, -g + 0.14, zb, zt);
            if q < 16 || !self.lean {
                w.t(m, "Spandrel", u0 + j, u1 - j, -g, -g + 0.14, zt, u0 + j, u1 - j);
                w.d(m, "Spandrel", u0 + j, u1 - j, -g, -g + 0.14, zb, u0 + j, u1 - j)
            }
            if q < self.fins {
                m.close_up(|m| for i in 0..n { for v in [0.32, 0.68] { let c = u0 + j + (wd - 2.0 * j) * (i as f64 + v) / n as f64; w.bx(m, "Spandrel", c - 0.07, c + 0.07, -g + 0.14, -g + 0.22, zb + 0.12, zt - 0.12, "bk") } })
            }
            q += 1;
        }
        for i in 1..n { let c = u0 + j + gg * i as f64; w.bx(m, "Metal", c - mm / 2.0, c + mm / 2.0, -g, -0.06, zs, head, "bkt") }
        // the crest: flutes, highest in the middle
        for i in 0..nf { let c = u0 + 0.15 + f * (i as f64 + 0.5); w.bx(m, "Metal", c - f * 0.33, c + f * 0.33, -0.16, -0.03, head - 0.25, head + top * (0.35 + 0.65 * peak(i)), "k") }
    }

    // ---------------------------------------------------------------- all walls of all volumes above the base
    /// The visible stretches of one face, each as [(u0, u1, floor it stands on)], and the ends of the whole face.
    fn cut(&self, w: Wall, q: &Vol) -> (Vec<Vec<(f64, f64, i32)>>, f64, f64) {
        let (lo, hi) = match w.k { 0 => (q.x0, q.x1), 1 => (q.y0, q.y1), 2 => (-q.x1, -q.x0), _ => (-q.y1, -q.y0) };
        let g = if w.k % 2 == 0 { &self.gx } else { &self.gy };
        let g: Vec<f64> = if w.k < 2 { g.clone() } else { g.iter().rev().map(|v| -v).collect() };
        let mut c = vec![lo];
        c.extend(g.iter().filter(|v| lo + 1e-3 < **v && **v < hi - 1e-3));
        c.push(hi);
        let mut runs: Vec<Vec<(f64, f64, i32)>> = vec![];
        for t in c.windows(2) {
            let (u, v) = (t[0], t[1]);
            if v - u < 1e-3 { continue }
            let (p, i) = (w.p((u + v) / 2.0, 0.01, 0.0), w.p((u + v) / 2.0, -0.01, 0.0));
            let n = self.hm(p[0], p[1]);
            if n < q.h && self.hm(i[0], i[1]) == q.h {
                match runs.last_mut() { Some(r) if (r[r.len() - 1].1 - u).abs() < 1e-3 => r.push((u, v, n)), _ => runs.push(vec![(u, v, n)]) }
            }
        }
        (runs, lo, hi)
    }
    /// A coping of its own height and overhang from ua to ub, mitred at a corner (k0, k1).
    #[allow(clippy::too_many_arguments)]
    fn coping(&self, m: &mut Mesh, w: Wall, ua: f64, ub: f64, k0: bool, k1: bool, z: f64, eo: f64, ei: f64, hh: f64) {
        let (o0, i0) = if k0 { (ua - eo, ua - ei) } else { (ua - 0.4, ua - 0.4) };
        let (o1, i1) = if k1 { (ub + eo, ub + ei) } else { (ub + 0.4, ub + 0.4) };
        m.quad("Trim", w.p(o0, eo, z), w.p(o1, eo, z), w.p(o1, eo, z + hh), w.p(o0, eo, z + hh));
        w.t(m, "Trim", o0, o1, ei, eo, z + hh, i0, i1);
        w.b(m, "Trim", i0, i1, ei, z, z + hh);
        if m.l > 0 { return }
        w.d(m, "Trim", o0, o1, 0.0, eo, z, or(k0, ua, o0), or(k1, ub, o1));
    }
    /// A whole parapet for the far level, its front left to the wall: the top and the inner face, from the roof z0 to z.
    #[allow(clippy::too_many_arguments)]
    fn rim(&self, m: &mut Mesh, w: Wall, ua: f64, ub: f64, k0: bool, k1: bool, z0: f64, z: f64) {
        let e = self.pt + 0.07;
        let (i0, i1) = (ua + or(k0, e, 0.0), ub - or(k1, e, 0.0));
        w.t(m, "Trim", ua - or(k0, 0.12, 0.0), ub + or(k1, 0.12, 0.0), -e, 0.12, z, i0, i1);
        w.b(m, "Stone", i0, i1, -e, z0, z);
    }
    fn walls(&self, m: &mut Mesh) {
        let (k, pt) = (self.k, self.pt);
        let far = m.l == 2;
        for q in &self.v[1..] {
            let (z1, h) = (zf(q.h), q.h);
            let zc = z1 + PAR;
            let ze = or(far, zc + self.cop, zc); // far: the wall runs up over the coping
            for side in 0..4 {
                let w = Wall { k: side, pl: [q.y0, q.x1, q.y1, q.x0][side] };
                let st = if side % 2 == 0 { &q.s } else { &q.e };
                let st = if side > 1 { neg(st) } else { st.clone() };
                let (runs, lo, hi) = self.cut(w, q);
                for run in runs {
                    let (ua, ub) = (run[0].0, run[run.len() - 1].1);
                    let (k0, k1) = ((ua - lo).abs() < 1e-3, (ub - hi).abs() < 1e-3);
                    let ss: Vec<V2> = st.iter().filter(|s| s[0] > ua - 1e-3 && s[1] < ub + 1e-3).copied().collect();
                    let on = |u0: f64, u1: f64| run.iter().filter(move |c| c.1.min(u1) - c.0.max(u0) > 1e-3).map(|c| c.2);
                    // the piers between the strips
                    for i in 0..=ss.len() {
                        let u0 = if i == 0 { ua } else { ss[i - 1][1] };
                        let u1 = if i == ss.len() { ub } else { ss[i][0] };
                        let cv = (k0 && u0 == ua) || (k1 && u1 == ub);
                        let ls: Vec<i32> = on(u0, u1).collect();
                        if !far && cv && u1 - u0 > 1.25 * k && ls.len() == 1 && !ss.is_empty() && h - ls[0] > 5 {
                            // a corner pier with one deep flute
                            let (c, gw, dg) = ((u0 + u1) / 2.0, 0.15 * k, 0.26);
                            let zl = self.low(ls[0]);
                            let (za, zb) = (zl + 2.2, z1 - 0.9);
                            w.f(m, "Stone", u0, c - gw, 0.0, zl, zc);
                            w.f(m, "Stone", c + gw, u1, 0.0, zl, zc);
                            w.f(m, "Stone", c - gw, c + gw, 0.0, zl, za);
                            w.f(m, "Stone", c - gw, c + gw, 0.0, zb, zc);
                            w.f(m, "Stone", c - gw, c + gw, -dg, za, zb);
                            w.r(m, "Stone", c - gw, -dg, 0.0, za, zb);
                            w.l(m, "Stone", c + gw, -dg, 0.0, za, zb);
                            w.t(m, "Stone", c - gw, c + gw, -dg, 0.0, za, c - gw, c + gw);
                            w.d(m, "Stone", c - gw, c + gw, -dg, 0.0, zb, c - gw, c + gw);
                            continue;
                        }
                        if m.l > 0 {
                            // one face down to the lowest roof it meets: what stands in front of it hides the rest
                            if let Some(l) = ls.iter().min() { w.f(m, "Stone", u0, u1, 0.0, self.low(*l), ze) }
                            continue;
                        }
                        for &(c0, c1, l) in &run {
                            let (mut m0, mut m1) = (u0.max(c0), u1.min(c1));
                            if m1 - m0 < 1e-3 { continue }
                            if m0 == ua && !k0 { m0 -= 0.03 }
                            if m1 == ub && !k1 { m1 += 0.03 }
                            w.f(m, "Stone", m0, m1, 0.0, self.low(l), ze)
                        }
                    }
                    for s in &ss { if let Some(l) = on(s[0], s[1]).min() { self.strip(m, w, s[0], s[1], l, h) } }
                    if far { self.rim(m, w, ua, ub, k0, k1, z1, ze) } else {
                        self.coping(m, w, ua, ub, k0, k1, zc, 0.10, -(pt + 0.07), self.cop);
                        w.b(m, "Stone", ua + or(k0, pt, -0.4), ub - or(k1, pt, -0.4), -pt, z1, zc)
                    }
                }
            }
        }
    }
    /// Every flat roof, in strips of one height; at the thinner levels strips that go on in the next row are one.
    fn pave(&self, m: &mut Mesh) {
        let mut open: Vec<(usize, usize, i32, f64)> = vec![]; // from, to, floors, where it began
        let put = |m: &mut Mesh, (i, e, h, y0): (usize, usize, i32, f64), y1: f64| if h > 0 { let (z, a, b) = (zf(h) + 0.05, self.gx[i], self.gx[e + 1]); m.quad("Pave", [a, y0, z], [b, y0, z], [b, y1, z], [a, y1, z]) };
        for y in self.gy.windows(2) {
            let r: Vec<i32> = self.gx.windows(2).map(|x| self.hm((x[0] + x[1]) / 2.0, (y[0] + y[1]) / 2.0)).collect();
            let mut now = vec![];
            let mut i = 0;
            while i < r.len() {
                let mut e = i;
                while e + 1 < r.len() && r[e + 1] == r[i] { e += 1 }
                let go = open.iter().position(|o| m.l > 0 && (o.0, o.1, o.2) == (i, e, r[i]));
                now.push((i, e, r[i], go.map_or(y[0], |g| open.remove(g).3)));
                i = e + 1
            }
            for o in std::mem::replace(&mut open, now) { put(m, o, y[0]) }
        }
        for o in open { put(m, o, self.gy[self.gy.len() - 1]) }
    }
    // ---------------------------------------------------------------- the base: tall bays, a carved band, an attic, a portal a front
    /// Returns the doors of its four fronts: south, east, north, west.
    fn base(&self, m: &mut Mesh) -> Vec<V2> {
        let (k, pt, wing) = (self.k, self.pt, self.wing);
        let zt = zf(self.b0);
        let [za, zb] = band();
        // (a wing goes on straight up from the band)
        let zc = if wing { zb } else { zt + 1.15 };
        let (dp, hd, g) = ((0.85 * k).min(1.1), zt - 0.35, PV);
        m.bx("Pave", -self.w / 2.0, -self.d / 2.0, 0.0, self.w / 2.0, self.d / 2.0, g, "b"); // paving to the lot line
        let mut doors = vec![];
        for side in 0..4 {
            let w = Wall { k: side, pl: [-self.yb, self.xb, self.yb, -self.xb][side] };
            let hl = [self.xb, self.yb][side % 2];
            // half the opening of the portal, a pylon beside it; a wing has bays only, and a door in one of them
            let (op, pw) = if wing { (0.0, 0.0) } else { ((3.0 * k).min(hl * 0.30), 1.25 * k) };
            let pe = op + pw;
            let s: Vec<V2> = if wing { let q = if side % 2 == 0 { &self.v[0].s } else { &self.v[0].e }; if side > 1 { neg(q) } else { q.clone() } }
                else { let bays = strips(pe, hl, 0.75 * k, 1.7 * k, 2.15 * k, 1.15 * k); let mut s = neg(&bays); s.extend(&bays); s };
            let way = if wing { s.len() / 2 } else { usize::MAX };
            let p = w.p(if wing { (s[way][0] + s[way][1]) / 2.0 } else { 0.0 }, 0.0, 0.0);
            doors.push([p[0], p[1]]);
            // the stretches of wall beside the portal: from, to
            let ends: Vec<(f64, f64, bool, bool)> = if wing { vec![(-hl, hl, true, true)] } else { vec![(-hl, -pe, true, false), (pe, hl, false, true)] };
            if m.l == 2 { self.base_far(m, w, hl, op, pw, zc, &s, &ends); continue }
            for i in 0..=s.len() {
                let u0 = if i == 0 { -hl } else { s[i - 1][1] };
                let u1 = if i == s.len() { hl } else { s[i][0] };
                for (m0, m1) in if wing { [(u0, u1), (0.0, 0.0)] } else { [(u0, u1.min(-pe)), (u0.max(pe), u1)] } {
                    if m1 - m0 < 1e-3 { continue }
                    w.f(m, "Stone", m0, m1, 0.0, g, zc);
                    // the plinth: the south and north fronts own the corners
                    let (own0, own1) = (side % 2 == 1 && m0 < -hl + 1e-3, side % 2 == 1 && m1 > hl - 1e-3);
                    let l = if !wing && (m0 - pe).abs() < 1e-3 { m0 } else if own0 { m0 + 0.3 } else { m0 - 0.12 };
                    let r = if !wing && (m1 + pe).abs() < 1e-3 { m1 } else if own1 { m1 - 0.3 } else { m1 + 0.12 };
                    w.bx(m, "Granite", l, r, -0.3, 0.12, g, m.pick(1.15, 1.32, 0.0), m.pick("b", "bk", ""));
                    if m.near() { w.bx(m, "Granite", l + or(own0, 0.0, 0.05), r - or(own1, 0.0, 0.05), -0.25, 0.07, 1.15, 1.32, "b") }
                }
            }
            for (at, &[u0, u1]) in s.iter().enumerate() {
                let wd = u1 - u0;
                let n = 2.max(round_even(wd / (1.1 * k)) as i32);
                let mm = 0.16 * k;
                w.r(m, "Stone", u0, -dp, 0.0, g, za);
                w.l(m, "Stone", u1, -dp, 0.0, g, za);
                w.d(m, "Trim", u0, u1, -dp, 0.0, za, u0, u1);
                w.g(m, "Lobby", u0, u1, -dp, g + if at == way { 0.0 } else { 0.55 }, za, [wd, self.h]);
                if at == way {
                    // a wing's door: two leaves under a small metal hood
                    let c = (u0 + u1) / 2.0;
                    w.bx(m, "Bronze", c - 0.05, c + 0.05, -dp, -dp + 0.17, g, 3.0, "bkt");
                    w.bx(m, "Bronze", u0, u1, -dp, -dp + 0.14, g, g + 0.28, "bklr");
                    w.bx(m, "Metal", u0 + 0.02, u1 - 0.02, -dp, 0.55, 3.0, 3.34, "k");
                } else { w.bx(m, "Granite", u0, u1, -dp, -dp + 0.3, g, g + 0.55, "bklr") }
                for i in 0..=n {
                    let c = u0 + mm / 2.0 + (wd - mm) * i as f64 / n as f64;
                    w.bx(m, "Bronze", c - mm / 2.0, c + mm / 2.0, -dp, -dp + 0.24, if at == way && i > 0 && i < n { 3.3 } else { g + if at == way { 0.0 } else { 0.55 } }, za, if i == 0 { "bktl" } else if i == n { "bktr" } else { "bkt" })
                }
                for (z, hh, e) in [(4.0, 0.5, 0.34), (zf(1) - 0.15, 0.8, 0.16)] { w.bx(m, "Bronze", u0, u1, -dp, -dp + e, z, z + hh, "klr") }
                // carved band, then the attic windows with metal fins
                let g2 = 0.5 * k;
                w.f(m, "Stone", u0, u1, 0.0, za, zb);
                if wing { continue }
                w.bx(m, "Trim", u0 - 0.06, u1 + 0.06, -g2, 0.07, zb, zb + 0.3, "k");
                w.r(m, "Stone", u0, -g2, 0.0, zb, hd);
                w.l(m, "Stone", u1, -g2, 0.0, zb, hd);
                w.d(m, "Stone", u0, u1, -g2, 0.0, hd, u0, u1);
                w.f(m, "Stone", u0, u1, 0.0, hd, zc);
                w.g(m, "Glass", u0, u1, -g2, zb + 0.3, hd, [wd, self.h * 1.02]);
                for q in TALL + 1..self.b0 { let z = zf(q); w.bx(m, "Spandrel", u0, u1, -g2, -g2 + 0.14, z - 0.45, z + 0.45, "klr") }
                for i in 1..n { let c = u0 + wd * i as f64 / n as f64; w.bx(m, "Metal", c - 0.12 * k, c + 0.12 * k, -g2, -0.08, zb + 0.3, hd, "bkt") }
            }
            if m.near() { m.close_up(|m| for &(q0, q1, _, _) in &ends {
                // a carved band of diamond studs
                let (u0, u1, z0, z1) = (q0 + 0.25, q1 - 0.25, za + 0.30, za + 0.86);
                let n = 1.max(round_even((u1 - u0) / (0.80 * k)) as i32);
                let (g, zc) = ((u1 - u0) / n as f64, (z0 + z1) / 2.0);
                for i in 0..n {
                    let (a, b) = (u0 + g * i as f64 + 0.05, u0 + g * (i + 1) as f64 - 0.05);
                    let c = (a + b) / 2.0;
                    let (q, t) = ([w.p(a, 0.0, zc), w.p(c, 0.0, z0), w.p(b, 0.0, zc), w.p(c, 0.0, z1)], w.p(c, 0.14, zc));
                    for j in 0..4 { m.poly("Trim", &[q[j], q[(j + 1) % 4], t]) }
                }
            }) }
            for &(q0, q1, k0, k1) in &ends {
                if m.near() { for z in [za + 0.08, za + 0.96] { self.coping(m, w, q0, q1, k0, k1, z, 0.09, 0.0, 0.14) } } else { for z in [za + 0.02, za + 0.92] { w.f(m, "Trim", q0, q1, 0.06, z, z + 0.2) } }
                if wing { continue }
                self.coping(m, w, q0, q1, k0, k1, zc, 0.24, -(pt + 0.07), 0.42);
                w.b(m, "Stone", q0 + or(k0, pt, 0.0), q1 - or(k1, pt, 0.0), -pt, zt, zc);
                if m.near() { self.coping(m, w, q0, q1, k0, k1, zt + 0.22, 0.10, 0.0, 0.22) }
            }
            if !wing { self.portal(m, w, op, pw, zc, za) }
        }
        doors
    }
    /// One front of the base for the far level: piers, bays one step deep, the portal as its pylons, its fan and its dark opening.
    #[allow(clippy::too_many_arguments)]
    fn base_far(&self, m: &mut Mesh, w: Wall, hl: f64, op: f64, pw: f64, zc: f64, s: &[V2], ends: &[(f64, f64, bool, bool)]) {
        let (k, zt, wing, [za, zb]) = (self.k, zf(self.b0), self.wing, band());
        let (pe, ze, zg, g, dp) = (op + pw, or(wing, zc, zc + 0.42), 1.32, PV, (0.85 * k).min(1.1));
        for i in 0..=s.len() {
            let u0 = if i == 0 { -hl } else { s[i - 1][1] };
            let u1 = if i == s.len() { hl } else { s[i][0] };
            for (m0, m1) in if wing { [(u0, u1), (0.0, 0.0)] } else { [(u0, u1.min(-pe)), (u0.max(pe), u1)] } { w.f(m, "Granite", m0, m1, 0.0, g, zg); w.f(m, "Stone", m0, m1, 0.0, zg, ze) }
        }
        for &[u0, u1] in s {
            w.r(m, "Stone", u0, -dp, 0.0, g, za);
            w.l(m, "Stone", u1, -dp, 0.0, g, za);
            w.g(m, "Lobby", u0, u1, -dp, g, za, [u1 - u0, self.h]);
            w.f(m, "Bays", u0, u1, -dp + 0.2, 3.6, 3.6 + (za - 3.6) * 0.45);
            w.f(m, "Stone", u0, u1, 0.0, za, zb + 0.25);
            if wing { continue }
            w.g(m, "Glass", u0, u1, 0.0, zb + 0.25, zt - 0.35, [u1 - u0, self.h * 1.02]);
            let c = (u0 + u1) / 2.0;
            w.f(m, "Bar", c - (u1 - u0) * 0.25, c + (u1 - u0) * 0.25, 0.1, zb + 0.25, zt - 0.35);
            w.f(m, "Stone", u0, u1, 0.0, zt - 0.35, ze);
        }
        for &(q0, q1, k0, k1) in ends { w.f(m, "Trim", q0, q1, 0.10, za + 0.15, zb - 0.05); if !wing { self.rim(m, w, q0, q1, k0, k1, zt, ze); w.f(m, "Trim", q0, q1, 0.12, zc - 0.1, ze) } }
        if wing { return }
        let (de, zp, hz, mid) = (1.5 * k, za + 0.55, zc + 1.2 * k + 0.32, op + pw * 0.52);
        for s in [-1.0, 1.0] {
            for (a, b, e, top) in [(op, mid, 0.50, zc + 1.9 * k + 0.6), (mid, pe, 0.33, zc + 0.9 * k + 0.3)] { w.bx(m, "Stone", (s * a).min(s * b), (s * a).max(s * b), -de - 0.25, e, g, top, if a == op { "bt" } else if s > 0.0 { "blt" } else { "brt" }); let (u0, u1) = ((s * a).min(s * b), (s * a).max(s * b)); w.t(m, "Trim", u0, u1, -de - 0.25, e, top, u0, u1) }
            w.f(m, "Granite", (s * op).min(s * pe), (s * op).max(s * pe), 0.62, g, 1.5);
        }
        w.bx(m, "Stone", -op, op, -de - 0.25, 0.15, zp, hz, "blrt");
        w.t(m, "Trim", -op, op, -de - 0.25, 0.15, hz, -op, op);
        let (u, z, f) = ((op - 0.35 * k) * 0.9, zp + 0.75, hz - zp - 1.6);
        m.poly("Fan", &[w.p(-u, 0.3, z), w.p(u, 0.3, z), w.p(u, 0.3, z + f * 0.35), w.p(0.0, 0.3, z + f), w.p(-u, 0.3, z + f * 0.35)]);
        w.g(m, "Lobby", -op, op, -de, 0.5, zp, [2.0 * op, self.h]);
        w.f(m, "Bays", -op, op, -de + 0.2, 4.2, 4.2 + (zp - 4.2) * 0.6);
        w.bx(m, "Metal", -op, op, -de, 0.72, 3.7, 4.2, "bklr");
        w.bx(m, "Trim", -op, op, -de, 0.4, g, 0.5, "bklr");
    }
    fn portal(&self, m: &mut Mesh, w: Wall, op: f64, pw: f64, zc: f64, za: f64) {
        let k = self.k;
        let (pe, g, de, pj, zp, ph) = (op + pw, PV, 1.5 * k, 0.50, za + 0.55, 0.46);
        let back = -de - 0.25;
        // pylons, stepping up to the middle
        for s in [-1.0, 1.0] {
            let span = |a: f64, b: f64| ((s * a).min(s * b), (s * a).max(s * b));
            let mid = op + pw * 0.52;
            let top1 = zc + 1.9 * k;
            let (u0, u1) = span(op, mid);
            w.bx(m, "Stone", u0, u1, back, pj, g, top1, "b");
            w.bx(m, "Trim", u0 - 0.08, u1 + 0.08, back - 0.08, pj + 0.08, top1, top1 + 0.3, "");
            w.bx(m, "Trim", u0 + 0.16, u1 - 0.16, back + 0.3, pj - 0.16, top1 + 0.3, top1 + 0.75, "b");
            let (u0, u1) = span(mid, pe);
            let top2 = zc + 0.9 * k;
            w.bx(m, "Stone", u0, u1, back, pj - 0.17, g, top2, "b");
            w.bx(m, "Trim", u0 - or(s < 0.0, 0.08, -0.02), u1 + or(s > 0.0, 0.08, -0.02), back - 0.08, pj - 0.09, top2, top2 + 0.3, "");
            let (u0, u1) = span(op, pe);
            w.bx(m, "Granite", u0 - or(s < 0.0, 0.1, 0.05), u1 + or(s > 0.0, 0.1, 0.05), -0.3, pj + 0.12, g, 1.5, "b");
            // a lamp on each pylon, flutes above it
            let c = s * (op + pw * 0.30);
            w.bx(m, "Bronze", c - 0.24, c + 0.24, pj, pj + 0.42, 3.0, 3.25, "k");
            w.bx(m, "Lamp", c - 0.17, c + 0.17, pj + 0.06, pj + 0.36, 3.25, 4.75, "bt");
            w.bx(m, "Bronze", c - 0.24, c + 0.24, pj, pj + 0.42, 4.75, 5.0, "k");
            w.bx(m, "Bronze", c - 0.13, c + 0.13, pj + 0.08, pj + 0.32, 5.0, 5.35, "b");
            for i in 0..3 {
                let c = s * (op + pw * 0.52 * (0.22 + 0.28 * i as f64));
                w.bx(m, "Trim", c - 0.07 * k, c + 0.07 * k, pj, pj + 0.09, 6.2, top1 - 0.9 - (i as f64 - 1.0).abs() * 0.7, "k")
            }
        }
        // the header: stone, with a stepped metal fan
        let hz = zc + 1.2 * k;
        w.bx(m, "Stone", -op, op, back, 0.12, zp, hz, "lr");
        w.bx(m, "Trim", -op, op, back - 0.08, 0.22, hz, hz + 0.32, "lr");
        w.bx(m, "Trim", -op, op, 0.12, 0.24, zp, zp + 0.42, "klr");
        let f = (2.0 * op - 0.7 * k) / 11.0;
        for i in 0..11 {
            let c = -op + 0.35 * k + f * (i as f64 + 0.5);
            let t = 1.0 - (i as f64 - 5.0).abs() / 5.6;
            w.bx(m, "Metal", c - f * 0.32, c + f * 0.32, 0.12, 0.24 + 0.10 * t, zp + 0.75, zp + 0.75 + (hz - zp - 1.15) * (0.30 + 0.70 * t), m.pick("k", "bkrl", ""))
        }
        // steps, then the glass wall with bronze frames
        for (i, (e, z)) in [(0.74, g + 0.16), (0.32, g + 0.31), (-0.14, ph + 0.14)].into_iter().enumerate() { w.bx(m, "Trim", -op, op, if i == 2 { -de } else { -0.2 }, e, g, z, if i > 0 { "bklr" } else { "bk" }) }
        let (z0, n, dh) = (ph + 0.14, 5, 3.1);
        w.g(m, "Lobby", -op, op, -de, z0, zp, [2.0 * op, self.h]);
        for i in 0..=n {
            let c = -op + 2.0 * op * i as f64 / n as f64;
            let mm = 0.17 * k;
            w.bx(m, "Bronze", (-op).max(c - mm), op.min(c + mm), -de, -de + 0.42, z0, zp, if i == 0 { "bktl" } else if i == n { "bktr" } else { "bkt" })
        }
        for t in [0.33, 0.62] { let z = z0 + dh + 0.75 + (zp - z0 - dh) * t; w.bx(m, "Bronze", -op, op, -de, -de + 0.25, z, z + 0.3, "klr") }
        for i in 0..n {
            // doors
            let (a, b) = (-op + 2.0 * op * i as f64 / n as f64 + 0.17 * k, -op + 2.0 * op * (i + 1) as f64 / n as f64 - 0.17 * k);
            let c = (a + b) / 2.0;
            w.bx(m, "Bronze", c - 0.05, c + 0.05, -de, -de + 0.17, z0, z0 + dh, "bkt");
            w.bx(m, "Bronze", a, b, -de, -de + 0.14, z0, z0 + 0.28, "bklr");
            m.close_up(|m| for s in [-1.0, 1.0] { w.bx(m, "Metal", c + s * 0.14 - 0.03, c + s * 0.14 + 0.03, -de, -de + 0.26, z0 + 0.8, z0 + 1.9, "k") });
        }
        // canopy, two metal tiers with a lit edge
        let z = z0 + dh;
        w.bx(m, "Metal", -op + 0.02, op - 0.02, -de, 0.72, z, z + 0.36, "k");
        w.bx(m, "Lamp", -op + 0.25, op - 0.25, 0.72, 0.76, z + 0.08, z + 0.2, "k");
        w.bx(m, "Metal", -op + 0.02, op - 0.02, -de, 0.38, z + 0.36, z + 0.62, "bk");
    }

    // ---------------------------------------------------------------- the lantern
    /// A stone plinth of two steps, a glazed drum between winged buttresses, a gallery, a dome, a mast. All of it goes by the
    /// width of the shaft: to the top of the dome it is some 0.6 as high, and its foot is about half as wide, on a low tower too.
    fn lantern(&self, m: &mut Mesh) {
        let l = m.l as usize;
        let zp = zf(self.n + self.pent) + 0.05;
        // up to the top of the dome, and the mast: a quarter of the whole on a low tower, two fifths on a tall one
        let up = (0.60 * self.ww).min(self.h * 0.155 - 0.5 * self.pent as f64 * FL);
        let share = cl(0.25 + 0.004 * (self.n - 20) as f64, 0.25, 0.40);
        let hc = up / (1.0 - share);
        let plinth = up * or(self.pent > 0, 0.10, 0.17);
        let body = up - plinth;
        // the drum, and how far its buttresses reach: no farther than the roof lets them
        let room = self.tw - self.pt - 0.4;
        let r0 = (0.152 * self.ww).min(self.tw * 0.42).min(body / 2.9);
        let lim = (0.29 * self.ww).min(2.05 * r0).min(1.22 * (room - 0.7));
        let k = r0 / 3.4; // the scale of its rings
        let hd = r0 * 0.95; // the dome
        let gal = body * 0.17; // the gallery under it
        // (on a plot a little longer than wide the plinth is longer too)
        let more = or(self.pent > 0, 0.0, (self.tl - self.tw) * 0.72);
        let octo = |a: f64, c: f64| { let b = a + more; vec![[-a + c, -b], [a - c, -b], [a, -b + c], [a, b - c], [a - c, b], [-a + c, b], [-a, b - c], [-a, -b + c]] };
        let q2 = (0.52 * self.tw).max(lim / 1.22);
        let q = (q2 * 1.16).max(q2 + 0.7).min(room);
        let z0 = zp + plinth;
        if l == 2 { m.prism("Stone", &octo(q, q * 0.16), zp, z0, Some("Trim"), None) } else {
            m.prism("Stone", &octo(q, q * 0.16), zp, zp + plinth * 0.62, Some("Trim"), None);
            m.prism("Stone", &octo(q2, q2 * 0.18), zp + plinth * 0.62, z0, Some("Trim"), None)
        }
        let z1 = z0 + body - hd - gal;
        if l < 2 { turn(m, "Copper", &[[r0 * 1.12, z0], [r0 * 1.12, z0 + 0.5 * k], [r0, z0 + 0.8 * k]], 16 >> l, 0.5, true, false) }
        self.drum(m, r0 * 0.93, if l < 2 { z0 + 0.8 * k } else { z0 }, z1, r0 * 0.13);
        for t in [0.36, 0.68] {
            let z = z0 + (z1 - z0) * t;
            match l {
                0 => turn(m, "Copper", &[[r0, z - 0.22 * k], [r0 * 1.03, z - 0.16 * k], [r0 * 1.03, z + 0.16 * k], [r0 * 0.93, z + 0.22 * k]], 16, 0.5, false, false),
                1 => turn(m, "Copper", &[[r0 * 1.03, z - 0.2 * k], [r0 * 1.03, z + 0.16 * k], [r0 * 0.93, z + 0.22 * k]], 8, 0.5, false, false),
                _ => turn(m, "Copper", &[[r0 * 1.06, z - 0.25 * k], [r0 * 1.06, z + 0.25 * k]], 8, 0.5, false, false),
            }
        }
        // winged buttresses on the diagonals: three metal feathers with rounded shoulders
        let hz = z1 - z0;
        let round = [6, 2, 1][l];
        for i in 0..4 {
            let t = PI / 4.0 + i as f64 * PI / 2.0;
            let (o, s) = ([t.cos(), t.sin()], [-t.sin(), t.cos()]);
            let rs = [r0 * 0.90, r0 + (lim - r0) * 0.34, r0 + (lim - r0) * 0.68, lim];
            for i in 0..3 {
                let (a0, a1, zt, w) = (or(i == 0, rs[0], rs[i] - 0.02), rs[i + 1], [z1 + 0.02 * hz, z0 + hz * 0.74, z0 + hz * 0.44][i], [0.95, 0.75, 0.55][i] * k / 2.0);
                let rad = (a1 - a0).min(hz * 0.18) * 0.96;
                let p = |r: f64, e: f64, z: f64| [o[0] * r + s[0] * e, o[1] * r + s[1] * e, z];
                // from the foot out, then up and in round the shoulder
                let mut pr: Vec<V2> = vec![[a0, z0 - 0.1], [a1, z0 - 0.1]];
                pr.extend((0..=round).map(|j| { let t = j as f64 * PI / 2.0 / round as f64; [a1 - rad * (1.0 - t.cos()), zt - rad * 1.9 * (1.0 - t.sin())] }));
                if pr[pr.len() - 1][0] > a0 + 0.02 { pr.push([a0, zt]) }
                let side: Vec<V3> = pr.iter().map(|q| p(q[0], -w, q[1])).collect();
                m.poly("Copper", &side);
                let side: Vec<V3> = pr.iter().rev().map(|q| p(q[0], w, q[1])).collect();
                m.poly("Copper", &side);
                for c in pr[1..].windows(2) { m.quad("Copper", p(c[0][0], -w, c[0][1]), p(c[0][0], w, c[0][1]), p(c[1][0], w, c[1][1]), p(c[1][0], -w, c[1][1])) }
            }
        }
        // balcony ring, glazed gallery, dome
        let n = m.pick(24, 12, 8);
        let ph = m.pick(0.0, 0.0, 0.5);
        if l < 2 { turn(m, "Copper", &[[r0, z1 - 0.3 * k], [r0 * 1.26, z1 + 0.15 * k], [r0 * 1.26, z1 + 0.55 * k], [r0 * 1.16, z1 + 0.55 * k], [r0 * 1.16, z1 + 0.25 * k]], n, ph, true, false) }
        else { turn(m, "Copper", &[[r0 * 1.26, z1], [r0 * 1.26, z1 + 0.5 * k]], n, ph, true, false) }
        let z2 = z1 + 0.25 * k;
        let z3 = z1 + gal - 0.42 * k;
        self.drum(m, r0 * 0.86, z2, z3, r0 * 0.11);
        if l < 2 { turn(m, "Copper", &[[r0 * 0.90, z3 - 0.05], [r0 * 1.04, z3 + 0.05], [r0 * 1.04, z3 + 0.35 * k], [r0 * 0.92, z3 + 0.42 * k]], n, ph, true, false) }
        let z4 = if l < 2 { z3 + 0.42 * k } else { z3 };
        let hd = hd + z3 + 0.42 * k - z4;
        let nd = [7, 4, 3][l];
        let mut dome: Vec<V2> = (0..=nd).map(|j| { let t = j as f64 / nd as f64 * PI * 7.0 / 16.0; [r0 * 0.90 * t.cos(), z4 + hd * t.sin()] }).collect();
        if l == 2 { dome[0][0] = r0 }
        turn(m, "Dome", &dome, n, ph, true, false);
        if l == 0 {
            for i in 0..8 {
                // ribs over the dome
                let t = 2.0 * PI * i as f64 / 8.0;
                let o = [t.cos(), t.sin()];
                let arc = |j: usize| j as f64 * PI / 14.0;
                let path: Vec<V3> = (0..7).map(|j| { let c = r0 * 0.91 * arc(j).cos(); [o[0] * c, o[1] * c, z4 + hd * 1.01 * arc(j).sin()] }).collect();
                let outs: Vec<V3> = (0..7).map(|j| [o[0] * arc(j).cos(), o[1] * arc(j).cos(), arc(j).sin()]).collect();
                let ww = 0.055 * r0;
                m.sweep("Copper", &path, &[[-ww, -0.02], [ww, -0.02], [ww, 0.07 * k], [-ww, 0.07 * k]], &outs, false, None)
            }
        }
        // ringed mast
        let z = z4 + hd * 0.94;
        let top = zp + hc;
        let (r, zz) = (r0 * 0.27, top - z);
        if l < 2 {
            let n = [12, 6][l];
            turn(m, "Copper", &[[r * 1.35, z - 0.25 * k], [r * 1.35, z + 0.05 * zz], [r, z + 0.06 * zz], [r * 0.86, z + 0.36 * zz]], n, 0.0, true, false);
            turn(m, "Copper", &[[r * 0.62, z + 0.36 * zz], [r * 0.50, z + 0.66 * zz]], [10, 5][l], 0.0, true, false);
            turn(m, "Copper", &[[r * 0.30, z + 0.66 * zz], [r * 0.12, top]], [8, 4][l], 0.0, true, false);
            for (t, q, hh) in [(0.16, 1.45, 0.03), (0.355, 1.35, 0.03), (0.655, 0.9, 0.025)] {
                let za = z + zz * t;
                if l == 0 { turn(m, "Copper", &[[r * q * 0.8, za - 0.01 * zz], [r * q, za], [r * q, za + hh * zz], [r * q * 0.7, za + hh * zz + 0.01 * zz]], n, 0.0, true, true) }
                else { turn(m, "Copper", &[[r * q, za - 0.005 * zz], [r * q, za + (hh + 0.005) * zz]], n, 0.0, true, true) }
            }
        } else {
            // the rings as a little more girth, and a tenth more because a square is narrower than a round of its radius
            let r = r * 1.1;
            turn(m, "Copper", &[[r * 1.35, z - 0.25 * k], [r * 1.2, z + 0.39 * zz], [r * 0.7, z + 0.40 * zz], [r * 0.6, z + 0.68 * zz], [r * 0.33, z + 0.69 * zz], [r * 0.14, top]], 4, 0.0, true, false)
        }
    }
    /// A sixteen-sided glazed drum with a metal rib on every corner; fewer sides further off, the ribs then flat on its faces.
    fn drum(&self, m: &mut Mesh, rad: f64, za: f64, zb: f64, rw: f64) {
        let n = m.pick(16, 8, 8);
        let p = ngon(0.0, 0.0, rad, n, 0.5);
        let u = 2.0 * rad * (PI / n as f64).sin();
        for k in 0..n {
            let (a, b, uk) = (p[k], p[(k + 1) % n], u * k as f64);
            m.quad_uv("Glass", at(a, za), at(b, za), at(b, zb), at(a, zb), [[uk, za], [uk + u, za], [uk + u, zb], [uk, zb]], [u * n as f64, self.h * 1.4]);
            if m.near() {
                let t = 2.0 * PI * (k as f64 + 0.5) / n as f64;
                m.obox("Copper", [a[0] * 1.02, a[1] * 1.02, za], [-t.sin(), t.cos(), 0.0], [-t.cos(), -t.sin(), 0.0], [0.0, 0.0, 1.0], rw, rw * 1.3, zb - za, "bkt");
                continue;
            }
            let w = rw * 1.3 / u; // a rib's share of this face
            let ribs: &[(f64, f64)] = if m.l == 1 { &[(0.25, 1.0), (0.75, 1.0)] } else { &[(0.5, 2.2)] };
            for (c, q) in ribs { let (a, b) = (lerp2(a, b, c - w * q / 2.0), lerp2(a, b, c + w * q / 2.0)); let o = |p: V2, z: f64| [p[0] * 1.04, p[1] * 1.04, z]; m.quad("Copper", o(a, za), o(b, za), o(b, zb), o(a, zb)) }
        }
    }
}
/// Window strips p wide and q apart that fill u0 to u1, less c0 and c1 at the ends.
fn strips(u0: f64, u1: f64, c0: f64, c1: f64, p: f64, q: f64) -> Vec<V2> {
    let m = u1 - u0 - c0 - c1;
    if m < 0.8 { return vec![] }
    let n = 1.max(round_even((m + q) / (p + q)) as i32);
    let w = (m - (n - 1) as f64 * q) / n as f64;
    (0..n).map(|i| { let u = u0 + c0 + i as f64 * (w + q); [u, u + w] }).collect()
}
/// A turned shape from (radius, height) pairs, bottom to top.
fn turn(m: &mut Mesh, mat: &str, prof: &[V2], n: usize, ph: f64, top: bool, bottom: bool) {
    let s: Vec<Vec<V3>> = prof.iter().map(|q| ngon(0.0, 0.0, q[0], n, ph).iter().map(|p| at(*p, q[1])).collect()).collect();
    for w in s.windows(2) { for k in 0..n { let j = (k + 1) % n; m.quad(mat, w[0][k], w[0][j], w[1][j], w[1][k]) } }
    if top { m.poly(mat, &s[s.len() - 1]) }
    if bottom { let r: Vec<V3> = s[0].iter().rev().copied().collect(); m.poly(mat, &r) }
}
