//! Slender bronze-faced piers, in pairs with a deep black joint. The crown and
//! the transfer above the lobby share a folded fascia.
use super::{profiles, unit::*};
use crate::{curtain::*, kit::*, mesh::*, Info, Lot};
const GH: f64 = 5.4;
const FL: f64 = 3.65;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    // Each player-drawn tier cuts and caps the piers again. Keep their full
    // projection, using the rectangular section on those shorter runs.
    if lot.step() {
        k.lean = 2;
    }
    let c = outline_for(&lot);
    let ts = mass(&lot, 0.56, c, 1.52);
    foot(
        &mut k,
        &ts[0].ring,
        c,
        &Foot {
            bay: 4.56,
            pier: 0.64,
            head: 0.5,
            stone: "Face",
            door: Entry { stone: "Face", frame: "Brass", lamps: true, cover: Cover::Metal("Face"), ..FOOT.door },
            round: false,
            ..FOOT
        },
        lot.ground,
        1,
        0.14,
    );
    for (j, t) in ts.iter().enumerate() {
        let fs = bays(&t.ring, 4.56, 3);
        let (lo, hi) = (t.f[0].max(1), t.f[1]);
        let (base, top) = (k.z(lo), k.z(hi));
        let under = j + 1 < ts.len();
        let h = if under || lot.under { 1.05 } else { 2.25 };
        screen(&mut k, t, &fs, h, under);
        for f in &fs {
            let s = &f.s;
            lights(&mut k, f, [lo, hi], [0.52, 0.28]);
            caps(&mut k, f, [base, top], 3);
            for i in (3..f.n).step_by(3) {
                let x = f.u(i);
                if k.m.l == 2 {
                    k.quad(s, "Face", [x - 0.275, x + 0.275], [base, top + h], 0.08);
                    continue;
                }
                k.bx(s, "Slot", [x - 0.18, x + 0.18], [0.0, 0.23], [base, top + h], "k");
                for x in [x - 0.16, x + 0.16] {
                    post(&mut k, s, profiles::REVEAL, x, [base, top + h], [0.134, 0.395], "Face");
                }
            }
            // Both returns of the corner cover the depth of the adjoining pier.
            for u in [[s.u0(0.29), 0.32], [s.l - 0.32, s.u1(0.29)]] {
                k.bx(s, "Face", u, [-0.06, 0.29], [base, top + h], "k");
            }
            if k.m.mid() {
                for i in lo + 1..hi {
                    let z = k.z(i);
                    k.quad(s, "Metal", s.span(0.036), [z - 0.12, z + 0.035], 0.036);
                }
            }
        }
        let ss = sides(&t.ring);
        for z in [base, top + h] {
            k.steps(&ss, "Face", z - 0.3, 0.0, &[[0.08, 0.50], [0.16, 0.42], [0.08, 0.50]]);
        }
    }
    k.info
}
