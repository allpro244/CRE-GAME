//! THE UPPER EDGE of a building, for the gold line that marks a player's own (lot_marks.gd): along each of its four sides,
//! where its walls, gables, vaults and parapets end. It is read off the mesh, so every design has one.
use crate::mesh::{lerp, Mesh, V3};

const CELL: f64 = 0.5; // metres
const LEAST: f32 = 3.2; // what is lower is a garden wall, a parasol or a bench,
const PORCH: f32 = 0.62; // and what is lower than this share of the roofs behind it a porch, an awning or a canopy
const LEAP: f64 = 1.0; // from one step to the next the line follows no more than this, up, down, in or out
const SHORT: f64 = 3.0; // a shorter piece is the top of a chimney or a stair

/// Runs of points in the building's own metres, along its four sides.
pub fn crest(m: &Mesh, w: f64, d: f64) -> Vec<Vec<V3>> {
    // how high the building stands over each cell of its plan, with a cell to spare all round
    let (nx, ny) = ((w / CELL).ceil() as usize + 2, (d / CELL).ceil() as usize + 2);
    let cell = |x: f64, y: f64| ((x + w / 2.0) / CELL + 1.0, (y + d / 2.0) / CELL + 1.0);
    let mut high = vec![0f32; nx * ny];
    let hard: Vec<bool> = m.mats.iter().map(|n| !m.soft.contains(n)).collect();
    for p in m.polys.iter().filter(|p| hard[p.mat as usize] && !p.fine) {
        let q: Vec<V3> = m.pts[p.first as usize..(p.first + p.n) as usize].iter().map(|c| { let (x, y) = cell(c[0], c[1]); [x, y, c[2]] }).collect();
        let mut put = |i: f64, j: f64, z: f64| {
            if i >= 0.0 && j >= 0.0 && i < nx as f64 && j < ny as f64 { let k = j as usize * nx + i as usize; high[k] = high[k].max(z as f32) }
        };
        for i in 0..q.len() {
            let (a, b) = (q[i], q[(i + 1) % q.len()]);
            let n = ((b[0] - a[0]).hypot(b[1] - a[1]) * 2.0).ceil().max(1.0);
            for s in 0..=n as usize { let c = lerp(a, b, s as f64 / n); put(c[0], c[1], c[2]) }
        }
        for i in 1..q.len().saturating_sub(1) {
            let t = [q[0], q[i], q[i + 1]];
            let area = (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1]);
            if area.abs() < 1e-6 { continue }
            let span = |k: usize| (t.iter().fold(f64::MAX, |a, c| a.min(c[k])).floor().max(0.0), t.iter().fold(0.0f64, |a, c| a.max(c[k])).ceil());
            let ((x0, x1), (y0, y1)) = (span(0), span(1));
            for j in y0 as usize..(y1 as usize).min(ny) { for i in x0 as usize..(x1 as usize).min(nx) {
                let (x, y) = (i as f64 + 0.5, j as f64 + 0.5);
                let k = |a: V3, b: V3| ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area;
                let (c, a, b) = (k(t[0], t[1]), k(t[1], t[2]), k(t[2], t[0]));
                if a >= 0.0 && b >= 0.0 && c >= 0.0 { put(x, y, a * t[0][2] + b * t[1][2] + c * t[2][2]) }
            } }
        }
    }
    // (the usual height of what is roofed: a funnel, a chimney or a mast does not count for more than its few cells)
    let usual = |mut v: Vec<f32>| { v.retain(|z| *z >= LEAST); v.sort_by(f32::total_cmp); v.get(v.len() / 2).copied().unwrap_or(0.0) };
    let least = LEAST.max(usual(high.clone()) * 0.35);
    // along each side: the first wall from outside, and its top
    let mut out = vec![];
    for side in 0..4 {
        let (along, deep) = if side % 2 == 0 { (nx, ny) } else { (ny, nx) };
        let at = |s: usize, k: usize| match side { 0 => high[k * nx + s], 1 => high[s * nx + nx - 1 - k], 2 => high[(ny - 1 - k) * nx + s], _ => high[s * nx + k] };
        let half = deep * 9 / 20;
        let seen: Vec<Option<(f64, f64)>> = (0..along).map(|s| {
            let wall = least.max(usual((0..half).map(|k| at(s, k)).collect()) * PORCH);
            (0..half).find(|&k| at(s, k) >= wall).map(|k| (k as f64, at(s, k).max(at(s, k + 1)) as f64))
        }).collect();
        // (the middle one of five, so that a pinnacle, a pole or a pipe does not lift it)
        let calm = |s: usize| {
            seen[s]?;
            let near: Vec<(f64, f64)> = (s.saturating_sub(2)..(s + 3).min(along)).filter_map(|t| seen[t]).collect();
            let mid = |f: fn(&(f64, f64)) -> f64| { let mut v: Vec<f64> = near.iter().map(f).collect(); v.sort_by(f64::total_cmp); v[v.len() / 2] };
            Some((mid(|p| p.0), mid(|p| p.1)))
        };
        let mut run: Vec<V3> = vec![];
        for s in 0..=along {
            let next = if s < along { calm(s) } else { None }.map(|(k, z)| {
                let (s, k) = ((s as f64 - 0.5) * CELL, (k - 0.3) * CELL);
                match side { 0 => [s - w / 2.0, k - d / 2.0, z], 1 => [w / 2.0 - k, s - d / 2.0, z], 2 => [s - w / 2.0, d / 2.0 - k, z], _ => [k - w / 2.0, s - d / 2.0, z] }
            });
            let on = |a: &V3, b: &V3| (a[2] - b[2]).abs() <= LEAP && (a[0] - b[0]).abs().min((a[1] - b[1]).abs()) <= LEAP;
            if let (Some(a), Some(b)) = (run.last(), &next) { if on(a, b) { run.push(*b); continue } }
            if run.len() as f64 * CELL > SHORT { out.push(straight(&run)) }
            run = next.into_iter().collect();
        }
    }
    out
}

/// The points of a run that it cannot do without (within 8 cm).
fn straight(run: &[V3]) -> Vec<V3> {
    let (a, b) = (run[0], run[run.len() - 1]);
    let mut worst = (0.08, 0);
    for (i, p) in run.iter().enumerate() {
        let c = lerp(a, b, i as f64 / (run.len() - 1) as f64);
        let off = (0..3).map(|k| (p[k] - c[k]).powi(2)).sum::<f64>().sqrt();
        if off > worst.0 { worst = (off, i) }
    }
    if worst.1 == 0 { return vec![a, b] }
    let mut left = straight(&run[..=worst.1]);
    left.pop();
    left.extend(straight(&run[worst.1..]));
    left
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Every design has a gold line that goes round most of it, on its walls and not in the air.
    #[test]
    fn follows_the_walls() {
        for d in crate::DESIGNS { for (shape, ground) in [(1, 1), (2, 2), (3, 3)] {
            let (w, l) = (23.4, 33.4);
            let lot = crate::Lot { w, d: l, floors: if ["steps", "precast"].contains(&d.key) { 6 } else { 2 }, shape, ground };
            let (m, _) = crate::building(d.key, lot, "", 2).unwrap();
            let top = m.pts.iter().fold(0.0f64, |a, p| a.max(p[2]));
            let runs = crest(&m, w, l);
            let long: f64 = runs.iter().flat_map(|r| r.windows(2)).map(|s| (s[1][0] - s[0][0]).hypot(s[1][1] - s[0][1])).sum();
            assert!(long > 0.6 * 2.0 * (w + l), "{} {shape} {ground}: {long:.0} m of {:.0}", d.key, 2.0 * (w + l));
            assert!(runs.iter().flatten().all(|p| p[2] >= 1.7 && p[2] <= top + 0.01 && p[0].abs() <= w / 2.0 + 0.6 && p[1].abs() <= l / 2.0 + 0.6), "{} {shape} {ground}", d.key);
            assert!(runs.iter().map(|r| r.len()).sum::<usize>() < 400, "{} {shape} {ground}", d.key);
        } }
    }
}
