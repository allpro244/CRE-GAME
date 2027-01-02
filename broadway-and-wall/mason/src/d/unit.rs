//! Common joints of the unitized walls. One span per floor, one extrusion per
//! post, continuous over storeys. Everything goes into Mason's two existing
//! surface groups. The wall shader supplies the narrow seams at a distance.
use super::profiles;
use crate::{curtain::*, kit::*, mesh::*, Lot};

/// Place a Blender section in a front. The back is bedded into the glazing,
/// so its last edge can be omitted. At a distance keep the return that casts
/// the shadow, then only a line of the same apparent weight.
pub fn post(k: &mut Kit, s: &Side, section: &[V2], x: f64, z: V2, size: V2, mat: &str) {
    let [h, d] = size;
    let u = [x - h, x + h];
    if k.m.l == 2 {
        if h > 0.06 {
            k.quad(s, mat, [x - h.max(0.11), x + h.max(0.11)], z, 0.075);
        }
    } else if !k.m.near() || k.lean == 2 || (h < 0.05 && k.lean > 0) {
        if k.m.near() || d > 0.17 {
            k.bx(s, mat, u, [-0.065, d], z, "k");
        }
    } else {
        let points: Vec<_> = section.iter().map(|p| s.p(x + p[0] * h, -0.065 + p[1] * (d + 0.065))).collect();
        // The outline runs left to right round the nose. Split the caps into
        // strips too: the centre of the graphite rib is recessed.
        let slim = h < 0.05;
        k.m.fine = slim;
        for pair in points.windows(2) {
            let (a, b) = (pair[0], pair[1]);
            k.m.quad(mat, at(a, z[0]), at(b, z[0]), at(b, z[1]), at(a, z[1]));
        }
        if !slim {
            let foot = |p: V2| s.p((p[0] - s.a[0]) * s.d[0] + (p[1] - s.a[1]) * s.d[1], -0.065);
            for pair in points.windows(2) {
                let (a, b) = (pair[0], pair[1]);
                let (c, d) = (foot(a), foot(b));
                if (c[0] - d[0]).hypot(c[1] - d[1]) < 0.00001 {
                    continue;
                }
                k.m.quad(mat, at(c, z[1]), at(a, z[1]), at(b, z[1]), at(d, z[1]));
                k.m.quad(mat, at(d, z[0]), at(b, z[0]), at(a, z[0]), at(c, z[0]));
            }
        }
        k.m.fine = false;
    }
}

/// The lengths of two adjoining fronts can differ. Choose a whole number
/// of structural bays independently on each, subdividing each into panes.
pub fn bays(ring: &[V2], width: f64, panes: usize) -> Vec<Front> {
    let mut first = 0;
    sides(ring)
        .into_iter()
        .map(|s| {
            let count = (s.l / width).round().max(1.0) as usize;
            let n = count * panes.min((s.l / 1.15).floor().max(1.0) as usize);
            let f = Front { s, n, first };
            first += n;
            f
        })
        .collect()
}

/// Recessed vision lights, flush shadow boxes and an uninterrupted gasket.
/// c is the depth of the band below and above the floor line, in metres.
pub fn lights(k: &mut Kit, f: &Front, floors: [i32; 2], c: V2) {
    let [lo, hi] = floors;
    if lo >= hi {
        return;
    }
    let s = &f.s;
    let glass = [0, f.n];
    let v = |i: i32| 3.55 * i as f64;
    if !k.m.near() {
        // Centre the shader's 0.78 m joint under the actual spandrel.
        let shift = 0.39 + 0.5 * (c[0] - c[1]) * 3.55 / k.fl;
        sheet(k, f, "Glass", glass, [k.z(lo), k.z(hi)], [v(lo) + shift, v(hi) + shift], -0.035);
    }
    for i in lo..=hi {
        let y = k.z(i);
        let head = [if i == lo { y } else { y - c[0] }, if i == hi { y } else { y + c[1] }];
        sheet(k, f, "Span", glass, head, [v(i) + 1.0, v(i) + 2.8], 0.0);
        if !k.m.near() {
            continue;
        }
        if i < hi {
            sheet(k, f, "Glass", glass, [head[1] - 0.04, k.z(i + 1) - c[0] + 0.04], [v(i) + 0.8, v(i) + 3.46], -0.055);
            k.strip(s, "Metal", None, -0.055, 0.0, head[1], true);
        }
        if i > lo {
            k.strip(s, "Slot", None, -0.055, 0.0, head[0], false);
        }
        if k.lean == 0 && i < hi {
            k.quad(s, "Metal", s.span(0.005), [head[1] - 0.038, head[1]], 0.005);
        }
    }
    for i in [0, f.n] {
        let (w, lip) = if f.bend() { (0.035, 0.036) } else { (0.07, 0.085) };
        let a = if i == 0 { [s.u0(w), lip] } else { [s.l - lip, s.u1(w)] };
        let z = [k.z(lo), k.z(hi)];
        k.quad(s, "Metal", a, z, w);
        if k.m.mid() {
            k.bx(s, "Metal", a, [-0.06, w], z, "fbkt");
        }
    }
}

/// Thin caps between the larger members. Each run is cut only at terraces.
pub fn caps(k: &mut Kit, f: &Front, z: V2, every: usize) {
    if !k.m.near() {
        return;
    }
    for i in 1..f.n {
        if every == 0 || i % every != 0 {
            post(k, &f.s, profiles::CAP, f.u(i), z, [0.025, 0.045], "Metal");
        }
    }
}

pub fn outline_for(lot: &Lot) -> Corner {
    if lot.shape == 3 {
        cut((lot.w.min(lot.d) * 0.18).clamp(1.9, 5.5))
    } else {
        Corner::default()
    }
}

pub fn mass(lot: &Lot, gap: f64, c: Corner, pane: f64) -> Vec<Tier> {
    tiers(lot, gap, c, if lot.shape == 2 { back(lot) } else { 0.0 }, pane)
}

/// A narrow band of air intakes behind the projecting members, the rest
/// of the mechanical enclosure is the parapet. No rooftop area is occupied.
pub fn screen(k: &mut Kit, t: &Tier, fs: &[Front], h: f64, under: bool) {
    let z = k.z(t.f[1]);
    k.roof(&t.ring, z, h, "Edge", "Metal", "Roof", under);
    for f in fs {
        let s = &f.s;
        if h > 1.65 {
            louvres(k, s, "Louvre", "Slot", [z + 0.15, z + h - 0.29]);
            k.quad(s, "Face", s.span(0.06), [z + h - 0.28, z + h], 0.06);
        }
    }
    k.area(&t.ring, t.f[1] - t.f[0]);
}
