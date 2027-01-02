//! Long open terraces with a folded slab edge and a dark, recessed guard.
//! Alternate the sheltered end by apartment stack, never by a random pane.
use super::{profiles, unit::*};
use crate::{curtain::*, kit::*, mesh::*, Info, Lot};
const GH: f64 = 5.4;
const FL: f64 = 3.65;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let c = outline_for(&lot);
    let gap = if lot.step() { 0.88 } else { 1.48 };
    let ts = mass(&lot, gap, c, 1.6);
    foot(
        &mut k,
        &ts[0].ring,
        c,
        &Foot {
            bay: 4.7,
            pier: 0.56,
            head: 0.56,
            door: Entry { lamps: true, frame: "Brass", cover: Cover::Cloth("Awning"), ..FOOT.door },
            ..FOOT
        },
        lot.ground,
        1,
        0.16,
    );
    for (j, t) in ts.iter().enumerate() {
        let fs = fronts(&t.ring, 1.62, true);
        let (lo, hi) = (t.f[0].max(1), t.f[1]);
        let (base, top) = (k.z(lo), k.z(hi));
        let under = j + 1 < ts.len();
        screen(&mut k, t, &fs, if under || lot.under { 1.14 } else { 2.34 }, under);
        let ss = sides(&t.ring);
        for floor in lo..=hi {
            let z = k.z(floor);
            if k.m.mid() {
                k.steps(&ss, "Face", z - 0.24, 0.0, &[[0.08, 0.31], [0.20, 0.38]]);
            } else {
                for s in &ss {
                    k.quad(s, "Face", s.span(0.14), [z - 0.29, z + 0.04], 0.14);
                }
            }
        }
        for f in &fs {
            lights(&mut k, f, [lo, hi], [0.42, 0.11]);
            caps(&mut k, f, [base, top], 0);
            if f.n < 4 || f.s.cut() {
                continue;
            }
            let count = (f.s.l / 19.5).round().max(1.0) as usize;
            for bay in 0..count {
                let a = f.n * bay / count;
                let b = f.n * (bay + 1) / count;
                let left = bay * 2 < count;
                let span = ((b - a) as f64 * 0.55).round().clamp(2.0, 7.0) as usize;
                let i = if left { a } else { b - span };
                let u = [f.u(i) + 0.10, f.u(i + span) - 0.10];
                let out = if f.s.street() { gap + 0.35 } else { (gap - 0.11).max(1.04) };
                for floor in lo..hi {
                    terrace(&mut k, &f.s, u, out, floor, left);
                }
                if k.m.mid() {
                    k.bx(&f.s, "Face", u, [0.31, out], [top - 0.24, top + 0.04], "k");
                }
            }
        }
    }
    k.info
}

fn terrace(k: &mut Kit, s: &Side, u: V2, out: f64, floor: i32, left: bool) {
    let z = k.z(floor);
    if k.m.l == 2 {
        k.quad(s, "Guard", u, [z + 0.03, z + 0.39], 0.15);
        return;
    }
    k.bx(s, "Face", u, [0.30, out], [z - 0.24, z + 0.035], "k");
    let end = if left { u[1] - 0.23 } else { u[0] + 0.23 };
    k.bx(s, "Stone", [end - 0.18, end + 0.18], [0.03, out - 0.19], [z, k.z(floor + 1) - 0.20], "kbt");
    // Model the metal shoe, joints and cap of a clear guard. Between them
    // the doors and planting stay visible without a transparent draw pass.
    let rim = out - 0.14;
    let side = if left { u[0] + 0.04 } else { u[1] - 0.04 };
    k.bx(s, "Guard", u, [rim - 0.065, rim], [z + 0.035, z + 0.26], "b");
    k.quad(s, "Rail", u, [z + 1.03, z + 1.10], rim);
    if !k.m.near() {
        return;
    }
    k.bx(s, "Rail", u, [rim - 0.065, rim], [z + 1.03, z + 1.10], "f");
    k.bx(s, "Rail", [side - 0.035, side + 0.035], [0.01, rim], [z + 1.03, z + 1.10], "kf");
    k.bx(s, "Rail", [side - 0.025, side + 0.025], [rim - 0.05, rim], [z + 0.24, z + 1.03], "bt");
    let n = ((u[1] - u[0]) / 1.5).round() as usize;
    for i in 1..n {
        let x = u[0] + (u[1] - u[0]) * i as f64 / n as f64;
        k.quad(s, "Rail", [x - 0.019, x + 0.019], [z + 0.26, z + 1.03], rim);
    }
    if k.lean == 0 {
        // A rolled lip with the same cross-section on the sheltered returns.
        for pair in profiles::SILL.windows(2) {
            let pt = |x: f64, p: V2| s.at(x, out + 0.065 * p[1], z - 0.095 + 0.118 * p[0]);
            k.m.quad("Face", pt(u[0], pair[0]), pt(u[1], pair[0]), pt(u[1], pair[1]), pt(u[0], pair[1]));
        }
    }
    if (floor + if left { 1 } else { 0 }) % 3 != 0 {
        let x = end + if left { -0.68 } else { 0.68 };
        k.bx(s, "Foot", [x - 0.47, x + 0.47], [rim - 0.62, rim - 0.08], [z + 0.04, z + 0.62], "b");
        for (dx, h) in [(-0.26, 1.33), (0.03, 1.73), (0.27, 1.41)] {
            k.bx(s, "Leaves", [x + dx - 0.23, x + dx + 0.21], [rim - 0.56, rim - 0.10], [z + 0.61, z + h], "b");
        }
    }
}
