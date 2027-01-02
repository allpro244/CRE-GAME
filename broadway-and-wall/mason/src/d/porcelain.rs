//! Sun breakers with splayed noses. Each group grows from shallow to deep
//! and back to shallow before the corner. Full depth through the parapet.
use super::{profiles, unit::*};
use crate::{curtain::*, kit::*, mesh::*, Info, Lot};
const GH: f64 = 5.4;
const FL: f64 = 3.65;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let c = outline_for(&lot);
    let ts = mass(&lot, 1.03, c, 1.62);
    foot(
        &mut k,
        &ts[0].ring,
        c,
        &Foot { column: "Face", bay: 4.85, pier: 0.4, thick: 0.23, head: 0.5, ..FOOT },
        lot.ground,
        1,
        0.08,
    );
    for (j, t) in ts.iter().enumerate() {
        let fs = fronts(&t.ring, 1.62, false);
        let (lo, hi) = (t.f[0].max(1), t.f[1]);
        let (base, top) = (k.z(lo), k.z(hi));
        let under = j + 1 < ts.len();
        let h = if under || lot.under { 1.04 } else { 2.5 };
        screen(&mut k, t, &fs, h, under);
        for f in &fs {
            let s = &f.s;
            lights(&mut k, f, [lo, hi], [0.48, 0.17]);
            let runs = (f.n as f64 / 9.0).round().max(1.0);
            for i in 1..f.n {
                let peak = (std::f64::consts::PI * runs * i as f64 / f.n as f64).sin().powi(2);
                let d = 0.22 + peak * 0.79;
                let z = [base, top + h];
                post(&mut k, s, profiles::VANE, f.u(i), z, [0.07 + 0.082 * peak, d], "Face");
            }
            // A short mitred end to the screen keeps the corners slender.
            for u in [[s.u0(0.16), 0.14], [s.l - 0.14, s.u1(0.16)]] {
                k.bx(s, "Face", u, [-0.06, 0.16], [base, top + h], "k");
            }
        }
        let ss = sides(&t.ring);
        k.steps(&ss, "Face", base - 0.21, 0.0, &[[0.25, 0.96]]);
        k.steps(&ss, "Face", top + h - 0.09, 0.0, &[[0.18, 1.0]]);
    }
    k.info
}
