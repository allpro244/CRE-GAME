//! Low-iron ribbons. Broad radiused corners and a flush glass upstand in
//! front of the roof. A narrow double reveal marks the transfer slab.
use super::unit::*;
use crate::{curtain::*, kit::*, mesh::*, Info, Lot};
const GH: f64 = 5.4;
const FL: f64 = 3.65;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let r = (lot.w.min(lot.d) * 0.245).clamp(1.65, 8.0);
    let c = if lot.shape == 3 { Corner::default() } else { round(k.m, r) };
    let ts = mass(&lot, 0.38, c, 1.86);
    let b = Foot {
        bay: 5.2,
        pier: 0.24,
        head: 0.42,
        stone: "Metal",
        door: Entry { head: 0.75, cover: Cover::Metal("Face"), ..FOOT.door },
        ..FOOT
    };
    if lot.ground == 1 {
        // Only the straight front has doors. The tangent of a broad corner can
        // point almost due south and otherwise get a second entrance of its own.
        k.foot(1);
        for s in sides(&ts[0].ring) {
            hall(&mut k, &s, &b, 1, 0.0, s.o[1] < -0.9999);
            k.strip(&s, b.metal, None, -0.10, 0.0, GH, true);
        }
    } else {
        foot(&mut k, &ts[0].ring, c, &b, lot.ground, 1, 0.0);
    }
    for (j, t) in ts.iter().enumerate() {
        let fs = fronts(&t.ring, 1.86, false);
        let (lo, hi) = (t.f[0].max(1), t.f[1]);
        let (base, top) = (k.z(lo), k.z(hi));
        let under = j + 1 < ts.len();
        let h = if under || lot.under { 1.05 } else { 1.55 + (hi as f64 * 0.12).min(3.0) };
        k.roof(&t.ring, top, h, "Edge", "Metal", "Roof", under);
        for f in &fs {
            lights(&mut k, f, [lo, hi], [0.27, 0.115]);
            caps(&mut k, f, [base, top + h], 0);
            sheet(&mut k, f, "Span", [0, f.n], [top, top + h], [1.0, 3.0], 0.022);
            if k.m.mid() {
                let s = &f.s;
                k.quad(s, "Face", s.span(0.044), [top + h - 0.14, top + h], 0.044);
            }
        }
        let ss = sides(&t.ring);
        for i in lo..hi {
            if i == lo || (i - lo) % 16 == 0 && hi - i >= 5 {
                k.steps(&ss, "Face", k.z(i) - 0.19, 0.0, &[[0.11, 0.34], [0.12, 0.10], [0.11, 0.34]]);
            }
        }
        k.area(&t.ring, t.f[1] - t.f[0]);
    }
    k.info
}
