//! A SMALL PLANTED PLACE AT STREET LEVEL, of any outline that bulges everywhere: what a building leaves free of its lot, as
//! the tip of a wedge, and the way between the halves of a long one. Paved to its edges, with beds behind a kerb people
//! sit on, trees and low planting; it wears the palette of the rooftop with the same number.
use super::*;

const WALK: f64 = 1.4; // metres of paving along a building
const RIM: f64 = 0.45; // and along the lot line
const SEAT: f64 = 0.42; // the kerb's height

/// `p` runs counter-clockwise, in metres from its own middle, and its first side lies along the building; `two`: so does
/// the side across from it. z = 0 is the top of the pavement round it.
pub fn yard(p: &[V2], two: bool, number: u64, level: u8) -> Mesh {
    let (mut lo, mut hi) = ([f64::MAX; 2], [f64::MIN; 2]);
    for q in p { for k in 0..2 { lo[k] = lo[k].min(q[k]); hi[k] = hi[k].max(q[k]) } }
    let (mut r, pal) = begin(hi[0] - lo[0], hi[1] - lo[1], number, None, level);
    r.flat("Paver", p, -0.045);
    let long = (0..p.len()).map(|i| along(p[i], p[(i + 1) % p.len()])).max_by(|a, b| a.1.total_cmp(&b.1)).unwrap().0;
    let bed = inward(p, |i| if i == 0 || (two && i == 2) { WALK } else { RIM });
    let (a, b) = reach(&bed, long);
    let n = if bed.len() > 2 { count(b - a, 12.0) } else { 0 };
    for i in 0..n {
        // (a way through between two beds)
        let gap = |open: bool| if open { 1.0 } else { 0.0 };
        let (u, v) = (a + (b - a) * i as f64 / n as f64 + gap(i > 0), a + (b - a) * (i + 1) as f64 / n as f64 - gap(i + 1 < n));
        r.bed(&cut(&cut(&bed, long, v), [-long[0], -long[1]], -u), long);
    }
    done(r, pal, level)
}
/// How far an outline reaches along `n`: from, to.
fn reach(p: &[V2], n: V2) -> (f64, f64) { p.iter().fold((f64::MAX, f64::MIN), |(a, b), q| { let v = q[0] * n[0] + q[1] * n[1]; (a.min(v), b.max(v)) }) }
/// An outline with side i moved in by `by(i)`, or nothing.
fn inward(p: &[V2], by: impl Fn(usize) -> f64) -> Vec<V2> {
    let mut q = p.to_vec();
    for i in 0..p.len() {
        let (d, l) = along(p[i], p[(i + 1) % p.len()]);
        if l < 0.05 || q.len() < 3 { continue }
        let n = [d[1], -d[0]];
        q = cut(&q, n, p[i][0] * n[0] + p[i][1] * n[1] - by(i));
    }
    q
}
/// How far inside an outline a point lies.
fn depth(p: &[V2], x: f64, y: f64) -> f64 {
    (0..p.len()).fold(f64::MAX, |m, i| { let (d, l) = along(p[i], p[(i + 1) % p.len()]); if l < 0.05 { m } else { m.min((y - p[i][1]) * d[0] - (x - p[i][0]) * d[1]) } })
}
impl R {
    fn bed(&mut self, p: &[V2], long: V2) {
        if p.len() < 3 || area(p) < 2.0 { return }
        let side = [-long[1], long[0]];
        let ((a, b), (c, e)) = (reach(p, long), reach(p, side));
        if (b - a).min(e - c) < 0.8 { return }
        self.block("Stone", "Stone", p, -0.05, SEAT + 0.05);
        let soil = inward(p, |_| 0.3);
        if soil.len() < 3 { return }
        let wild = self.look.plan % 3 == 0; // planted all over, not a lawn
        self.flat(match (wild, self.far()) { (true, false) => "Soil", (true, true) => "Bed0~", (false, false) => "Lawn", _ => "Lawn~" }, &soil, SEAT + 0.02);
        // trees where there is most room, and not on top of each other
        let mut spots: Vec<(f64, f64, f64)> = vec![];
        let (n, m) = (count(b - a, 1.1), count(e - c, 0.9));
        for i in 0..=n { for j in 0..=m {
            let (t, s) = (a + (b - a) * i as f64 / n as f64, c + (e - c) * j as f64 / m as f64);
            let (x, y) = (long[0] * t + side[0] * s, long[1] * t + side[1] * s);
            let room = depth(p, x, y);
            if room > 0.42 { spots.push((room.min(2.4), x, y)) }
        } }
        spots.sort_by(|a, b| b.0.total_cmp(&a.0));
        let mut trees: Vec<(f64, f64, f64)> = vec![];
        for s in spots { if trees.len() < 12 && trees.iter().all(|t| (t.1 - s.1).hypot(t.2 - s.2) > 3.1 + 0.55 * (t.0 + s.0)) { trees.push(s) } }
        for (room, x, y) in &trees {
            let mut q = self.dice(x * 1.3, y * 2.1);
            let kind = if q.f() < 0.75 { [0, 1, 4, 6, 0][self.look.tree] } else { [1, 0, 0, 0, 4, 1][self.look.tree2] };
            self.wood(kind, *x, *y, SEAT, (1.0 + room * 0.42) * q.u(0.9, 1.1));
        }
        // low planting between them
        let bx = p.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, q| [b[0].min(q[0]), b[1].min(q[1]), b[2].max(q[0]), b[3].max(q[1])]);
        let n = ((bx[2] - bx[0]) * (bx[3] - bx[1]) * if wild { 0.8 } else { 0.45 }) as usize;
        let sorts: &[&str] = if wild { &["Green", "Green2", "Grass", "Flower", "Green3"] } else { &["Green", "Flower", "Green2"] };
        self.scatter(bx, n.min(90), sorts, SEAT, [0.3, 0.6], |x, y| depth(p, x, y) > 0.55);
    }
}
