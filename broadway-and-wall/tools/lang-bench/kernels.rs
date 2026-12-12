use std::collections::HashMap;
use std::time::Instant;
struct Rng(u32);
impl Rng { fn next(&mut self) -> f64 { let mut x = self.0; x ^= x << 13; x ^= x >> 17; x ^= x << 5; self.0 = x; x as f64 / 4294967296.0 } }
const GAP: f64 = 0.25; const DECAY: f64 = 0.35;
struct Lease { w: f64, yrs: f64 }
struct Stream { noi_pre: f64, stab_pre: f64, vac: f64, let_y: f64, flat_gap: f64, flat_k: f64, g_base: f64, b0: f64, leases: Vec<Lease> }
fn make_streams(n: usize) -> Vec<Stream> { let mut r = Rng(7); (0..n).map(|_| { let nl = (r.next() * 8.0).floor() as usize; let leases = (0..nl).map(|_| { let w = r.next(); Lease { w, yrs: r.next() * 12.0 } }).collect();
  // same draw order as JS: noiPre..b0 drawn after leases? no: JS draws nl, leases, then fields
  Stream { noi_pre: 1e6 * r.next(), stab_pre: 1e6 * r.next(), vac: 1e5 * r.next(), let_y: r.next() * 3.0, flat_gap: 5e4 * r.next(), flat_k: 0.1 + 0.5 * r.next(), g_base: 0.02 * r.next(), b0: 0.02 * r.next() - 0.01, leases } }).collect() }
fn turn(k: f64) -> f64 { if k > 0.0 && k < 1.0 { (0.01f64).ln() / (1.0 - k).ln() } else { 0.0 } }
fn gap_years(st: &Stream, n: f64) -> usize { let mut mx: f64 = 0.0; for l in &st.leases { mx = mx.max(l.yrs); }
  let h = st.let_y.max(if st.leases.is_empty() { turn(GAP) } else { mx }).max(if st.flat_gap != 0.0 { turn(st.flat_k) } else { 0.0 }) - n; (h.max(0.0).ceil() as usize).min(60) }
fn noi_path(st: &Stream, years: usize, noi: &mut Vec<f64>) { noi.clear(); noi.push(0.0); let mut g = 1.0; let gc = st.noi_pre - st.stab_pre + st.vac - st.flat_gap; let wsum: f64 = st.leases.iter().map(|l| l.w).sum();
  for t in 1..=years { let tf = t as f64; if t > 1 { g *= 1.0 + st.g_base + st.b0 * (-DECAY * (tf - 2.0)).exp(); } let flet = (st.let_y - (tf - 1.0)).min(1.0).max(0.0);
    let flease = if !st.leases.is_empty() && wsum > 0.0 { st.leases.iter().map(|l| l.w * (l.yrs - (tf - 1.0)).min(1.0).max(0.0)).sum::<f64>() / wsum } else { (1.0 - GAP).powf(tf - 1.0) };
    noi.push(g * (st.stab_pre - st.vac * flet + gc * flease + st.flat_gap * (1.0 - st.flat_k).powf(tf - 1.0))); } }
fn price(st: &Stream, noi: &mut Vec<f64>) -> f64 { let years = 10; let h = gap_years(st, years as f64); noi_path(st, years + 1 + h, noi); let mut p = 0.0;
  for it in 0..4 { let rate = 0.07 + 0.005 * it as f64 + p * 1e-12; let (mut pv, mut d) = (0.0, 1.0); for t in 1..=years { d /= 1.0 + rate; pv += noi[t] * d; } pv += d * noi[years + 1] / (rate - st.g_base).max(0.01); p = pv; } p }
struct Row { lender: String, firm: String, balance: f64, share: f64 }
fn make_rows(n: usize) -> Vec<Row> { let mut r = Rng(11); (0..n).map(|_| { let lender = format!("bank{}", (r.next() * 40.0).floor() as u32); let firm = format!("r{}", (r.next() * 300.0).floor() as u32); let balance = (r.next() * 5e7).round(); Row { lender, firm, balance, share: r.next() } }).collect() }
fn main() {
  let streams = make_streams(100000); let rows = make_rows(20000); let mut buf = Vec::with_capacity(128);
  let t = Instant::now(); let mut a = 0.0; for _ in 0..5 { for st in &streams { a += price(st, &mut buf); } } let t1 = t.elapsed().as_millis();
  let t = Instant::now(); let mut b = 0.0; for _ in 0..300 { let mut lines: HashMap<&str, Vec<(&str, f64)>> = HashMap::new(); let mut firms: HashMap<&str, f64> = HashMap::new();
    for x in &rows { lines.entry(&x.lender).or_default().push((&x.firm, x.balance * x.share)); *firms.entry(&x.firm).or_insert(0.0) += x.balance; }
    for v in lines.values() { for y in v { b += y.1 * 1e-9; } } b += firms.len() as f64; } let t2 = t.elapsed().as_millis();
  // data-oriented
  let mut li: HashMap<&str, usize> = HashMap::new(); let mut fi: HashMap<&str, usize> = HashMap::new();
  let (mut l, mut f) = (Vec::new(), Vec::new()); for x in &rows { let n = li.len(); l.push(*li.entry(&x.lender).or_insert(n)); let n = fi.len(); f.push(*fi.entry(&x.firm).or_insert(n)); }
  let bs: Vec<f64> = rows.iter().map(|x| x.balance).collect(); let ss: Vec<f64> = rows.iter().map(|x| x.share).collect();
  let t = Instant::now(); let mut c = 0.0; for _ in 0..300 { let mut ls = vec![0.0; li.len()]; let mut fm = vec![0.0; fi.len()]; let mut nf = 0;
    for i in 0..rows.len() { ls[l[i]] += bs[i] * ss[i]; if fm[f[i]] == 0.0 { nf += 1; } fm[f[i]] += bs[i]; } for v in &ls { c += v * 1e-9; } c += nf as f64; } let t3 = t.elapsed().as_millis();
  println!("rust  kernel1 {} ms ({:.6e})  kernel2 {} ms ({:.6e})  kernel2b {} ms ({:.6e})", t1, a, t2, b, t3, c);
}
