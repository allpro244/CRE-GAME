//! A dark fluted buttress at each end of a six-pane bay. A finer pair in
//! the centre stops short of the louvred crown, leaving a stepped skyline.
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
    let ts = mass(&lot, 0.84, c, 1.54);
    foot(
        &mut k,
        &ts[0].ring,
        c,
        &Foot {
            stone: "Edge",
            column: "Metal",
            bay: 5.6,
            pier: 0.74,
            head: 0.94,
            door: Entry { stone: "Face", lamps: true, ..FOOT.door },
            round: false,
            ..FOOT
        },
        lot.ground,
        1,
        0.08,
    );
    for (j, t) in ts.iter().enumerate() {
        let fs = bays(&t.ring, 8.9, 6);
        let (lo, hi) = (t.f[0].max(1), t.f[1]);
        let (base, top) = (k.z(lo), k.z(hi));
        let under = j + 1 < ts.len();
        let h = if under || lot.under { 1.08 } else { (hi as f64 * 0.206).clamp(1.8, 6.3) };
        screen(&mut k, t, &fs, h, under);
        for f in &fs {
            let s = &f.s;
            lights(&mut k, f, [lo, hi], [0.75, 0.25]);
            caps(&mut k, f, [base, top], 3);
            for u in [[s.u0(0.38), 0.52], [s.l - 0.52, s.u1(0.38)]] {
                k.bx(s, "Metal", u, [-0.06, 0.38], [base, top + h], "k");
            }
            for i in (3..f.n).step_by(3) {
                let x = f.u(i);
                if i % 6 == 0 {
                    let t = top + h + if h > 2.0 { 0.8 + (1.0 - (2.0 * x / s.l - 1.0).abs()) * 1.65 } else { 0.0 };
                    k.bx(s, "Metal", [x - 0.54, x + 0.54], [-0.055, 0.32], [base, t], "");
                    for x in [x - 0.32, x + 0.32] {
                        post(&mut k, s, profiles::RIB, x, [base, t], [0.19, 0.76], "Metal");
                        if k.m.mid() {
                            k.quad(s, "Face", [x - 0.05, x + 0.05], [base, t], 0.705);
                        }
                    }
                } else {
                    post(&mut k, s, profiles::RIB, x, [base, top], [0.15, 0.43], "Face");
                }
            }
            // A shadowed air intake between the two banks of lifts.
            if hi - lo >= 24 {
                let y = k.z(lo + (hi - lo) * 2 / 3);
                louvres(&mut k, s, "Metal", "Slot", [y + 0.08, y + FL - 0.12]);
            }
        }
        k.steps(&sides(&t.ring), "Metal", base - 0.32, 0.0, &[[0.37, 0.45]]);
    }
    k.info
}
