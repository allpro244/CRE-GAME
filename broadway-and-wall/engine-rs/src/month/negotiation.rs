//! ONE NEGOTIATION RULEBOOK (RUST_PORT_PLAN.md phase 3, item 6): negotiation.ts,
//! the pure rules every sale on the street is struck by — the price tick, the
//! seller's line and answer, an owner's answer, the deadline round, the buyer's
//! line, its wait and its answer, the posted opening. No state is read.

use crate::fmath::{exp, log, pow};
use crate::jsnum::{max, min, round};
use super::mind::norm_cdf;
use super::tables as T;

pub const PRICE_TICK: f64 = 1000.0;
pub fn tick_up(x: f64) -> f64 { (x / PRICE_TICK - 1e-9).ceil() * PRICE_TICK }
pub fn tick_down(x: f64) -> f64 { (x / PRICE_TICK + 1e-9).floor() * PRICE_TICK }

/// partyKey
pub fn party_key(k: &str, id: Option<&str>) -> String { if k == "player" { "player".into() } else { format!("{k}:{}", id.unwrap_or("")) } }
/// negId
pub fn neg_id(bbl: &str, buyer_key: &str) -> String { format!("{bbl}|{buyer_key}") }

pub fn seller_walk_away(f: f64, o: Option<f64>) -> f64 { match o { Some(o) if o > 0.0 => max(f, o + PRICE_TICK), _ => f } }
/// The most a seller answers an offer with: what it asks, to the dollar, or the least it takes where that is more.
pub fn most_asked(ask: f64, l: f64) -> f64 { if ask >= l { ask } else { tick_up(l) } }
pub fn seller_target(l: f64, rho: f64) -> f64 { max(l, rho) }
/// The months a seller's prices are planned over: a listing agreement's term.
const PLAN_M: usize = T::LISTING_TERM_M as usize;
/// WHAT AN OWNER ASKS FIRST AND LAST FOR A BUILDING IT NEED NOT SELL: `f` the least it takes, `rho` what it believes the
/// market pays. It does not know what the best buyer would pay: its read misses by VALUATION_SD, as a buyer's does. A
/// price nobody has taken says every buyer is under it, so a seller with n months to sell starts over its read and comes
/// down, each month's price the best against the buyers still possible (Lazear, 1986, "Retail Pricing and Clearance
/// Sales", American Economic Review 76). At price a_k with the next one a_(k+1), and the least it takes after the last:
///   P(a_(k-1)) = P(a_k) + p(a_k) (a_k - a_(k+1)),   P(a_0) = 1
/// solved from the last price up. With a lowest price 6% under its read an owner opens 8% to 9% over it and ends about 4%
/// under. Nobody set those: CoStar's sales close at 92% to 93% of the ask (FINDINGS_REAL_FIGURES.md, source 1).
pub fn ask_plan(f: f64, rho: f64) -> (f64, f64) {
    if !(rho > 0.0) { return (f, f); }
    let unit = rho * T::VALUATION_SD;
    let (z, over) = plan_z((max(0.0, f) - rho) / unit);
    (max(f, rho + (z[0] + over) * unit), max(f, rho + (z[1] + over) * unit))
}
/// What holding out is worth to that owner with `left` more months to ask in: the prices still to come, each by its chance
/// that no buyer is left under the one before, and the least it takes if none sells. An offer worth more is taken today.
pub fn holding_out(f: f64, rho: f64, left: f64) -> f64 {
    if !(rho > 0.0) { return f; }
    let unit = rho * T::VALUATION_SD;
    let (z, over) = plan_z((max(0.0, f) - rho) / unit);
    let k = PLAN_M - 1 - (max(0.0, left) as usize).min(PLAN_M - 1);
    max(f, rho + (z[2 + k] + over) * unit)
}
/// ask_plan's first and last price and what holding out is worth after each month's price, in spreads of the read, by how
/// many spreads over it the lowest price is (and a shift for one past the end): solved every tenth of a spread once, and
/// read off between them. (A lowest price far under is never reached; one far over is asked with next to nothing on top.)
type Plan = [f64; 2 + PLAN_M];
fn plan_z(f: f64) -> (Plan, f64) {
    // [M: where the table starts and how fine it is, not a number in the rule: a finer one gives the same prices]
    const LO: f64 = -8.0;
    // [M: the same]
    const STEP: f64 = 0.1;
    static SOLVED: std::sync::OnceLock<Vec<Plan>> = std::sync::OnceLock::new();
    let t = SOLVED.get_or_init(|| (0..=130).map(|i| solve_plan(LO + STEP * i as f64)).collect());
    let (x, end) = (max(0.0, (f - LO) / STEP), t.len() - 1);
    if x >= end as f64 { return (t[end], f - (LO + STEP * end as f64)); }
    let i = x.floor() as usize;
    let w = x - i as f64;
    (std::array::from_fn(|k| t[i][k] + (t[i + 1][k] - t[i][k]) * w), 0.0)
}
fn solve_plan(f: f64) -> Plan {
    // where the share of buyers under a price is `q`, from one under it: Newton's step, halved back where it leaves the bracket
    let quantile = |q: f64, from: f64| {
        let (mut lo, mut hi, mut z) = (from, 9.0, from);
        for _ in 0..60 {
            let d = norm_cdf(z) - q;
            if d.abs() < 1e-15 { break; }
            if d < 0.0 { lo = z; } else { hi = z; }
            let n = z - d / norm_pdf(z);
            let next = if n > lo && n < hi { n } else { (lo + hi) / 2.0 };
            if (next - z).abs() < 1e-12 { break; }
            z = next;
        }
        z
    };
    // the prices from the last one up, and the share of buyers under the first's own upper end (None: past them all)
    let up = |last: f64| -> Option<([f64; PLAN_M], f64)> {
        let (mut next, mut z, mut at) = (f, last, [0.0; PLAN_M]);
        for k in (0..PLAN_M).rev() {
            at[k] = z;
            let q = norm_cdf(z) + norm_pdf(z) * (z - next);
            if k == 0 { return Some((at, q)); }
            if q >= 1.0 - 1e-7 { return None; }
            (next, z) = (z, quantile(q, z));
        }
        None
    };
    let (mut lo, mut hi) = (f, max(f, 0.0) + 8.0);
    for _ in 0..40 { let m = (lo + hi) / 2.0; if up(m).is_none_or(|x| x.1 >= 1.0) { hi = m; } else { lo = m; } }
    let at = up(lo).map_or([lo; PLAN_M], |x| x.0);
    let mut out = [0.0; 2 + PLAN_M];
    (out[0], out[1]) = (at[0], at[PLAN_M - 1]);
    // after the k-th price, with every buyer under it: the later prices by their chances, then the lowest
    let mut worth = f;
    for k in (0..PLAN_M).rev() {
        out[2 + k] = worth;
        if k > 0 { let here = norm_cdf(at[k]) / max(1e-12, norm_cdf(at[k - 1])); worth = (1.0 - here) * at[k] + here * worth; }
    }
    out
}
/// askAt: the seller's line from its opening down to its target by its deadline.
pub fn ask_at(a0: f64, g: f64, t0: f64, t_end: f64, t: f64) -> f64 {
    if !t_end.is_finite() { return tick_up(a0); }
    if t <= t0 || t_end <= t0 { return tick_up(if t <= t0 { a0 } else { g }); }
    if t >= t_end { return tick_up(g); }
    tick_up(g + (a0 - g) * (1.0 - (t - t0) / (t_end - t0)))
}
/// SellerBook. `wait`: what holding out is worth to a seller with a plan (holding_out).
#[derive(Clone, Copy, Debug)]
pub struct SellerBook { pub a0: f64, pub t0: f64, pub t_end: f64, pub f: f64, pub rho: f64, pub wait: Option<f64> }
/// StandingBid (with an owner's own fields for ownerAnswer)
#[derive(Clone, Debug, Default)]
pub struct StandingBid { pub id: String, pub price: f64, pub p_fail: Option<f64>, pub counter: Option<f64>, pub line: Option<(f64, f64)>,
    pub f: Option<f64>, pub ask: Option<Option<f64>>, pub name_at: Option<f64> }
/// A seller's or an owner's move: (kind, id, price, final).
#[derive(Clone, Debug, PartialEq)]
pub struct Move { pub kind: &'static str, pub id: String, pub price: f64, pub fin: bool }

fn best_other(bids: &[(String, f64)], id: &str) -> Option<f64> {
    let mut o: Option<f64> = None;
    for (bid, ev) in bids { if bid != id && o.is_none_or(|v| *ev > v) { o = Some(*ev); } }
    o
}
/// What a bid is worth to the seller: its price if it closes, and the building back, worth its floor `f`, if it does not. The deposit it
/// keeps then is for the months and the second marketing a failed contract costs (liquidated damages, which the law holds to the loss), so a
/// buyer who fails never leaves a seller better off than one who closes.
pub fn bid_ev(price: f64, p_fail: f64, f: f64) -> f64 {
    let p = max(0.0, min(1.0, p_fail));
    (1.0 - p) * price + p * f
}
/// `xs.reduce((a, x) => x beats a ? x : a)` on (ev, price, id): the best bid.
fn best_of(evs: &[(f64, f64, &str)]) -> usize {
    let mut a = 0;
    for (k, x) in evs.iter().enumerate().skip(1) {
        let b = &evs[a];
        if x.0 > b.0 || (x.0 == b.0 && (x.1 > b.1 || (x.1 == b.1 && x.2 < b.2))) { a = k; }
    }
    a
}
/// sellerAnswer: (moves, expired).
pub fn seller_answer(book: &SellerBook, t: f64, bids: &[StandingBid]) -> (Vec<Move>, bool) {
    if t > book.t_end { return (Vec::new(), true); }
    let last = t >= book.t_end;
    let live: Vec<(&StandingBid, f64)> = bids.iter().filter(|b| b.price > 0.0).map(|b| (b, bid_ev(b.price, b.p_fail.unwrap_or(0.0), book.f))).collect();
    let evs: Vec<(String, f64)> = live.iter().map(|(b, ev)| (b.id.clone(), *ev)).collect();
    let per: Vec<(f64, f64)> = live.iter().map(|(b, _)| {
        let l = seller_walk_away(book.f, best_other(&evs, &b.id));
        let g = seller_target(l, book.rho);
        let next = ask_at(b.line.map_or(book.a0, |x| x.0), g, b.line.map_or(book.t0, |x| x.1), book.t_end, if last { book.t_end } else { t + 1.0 });
        let held = match b.counter { Some(c) => min(c, next), None => next };
        // (never over the price already named, where that covers the least it takes: rounding up to the thousand asked $1,000
        // of a buyer who had offered the $539 a lot was asking)
        let price = max(tick_up(book.f), held);
        (match b.counter { Some(c) if c >= book.f => min(price, c), _ => price }, 0.0)
    }).collect();
    if per.is_empty() { return (Vec::new(), false); }
    let key: Vec<(f64, f64, &str)> = live.iter().map(|(b, ev)| (*ev, b.price, b.id.as_str())).collect();
    let bi = best_of(&key);
    let (bb, bev) = live[bi];
    let mut moves = Vec::new();
    let takes = bb.price >= per[bi].0 || ((last || book.wait.is_some_and(|w| bev >= w)) && bb.price >= book.f && bev >= max(book.f, best_other(&evs, &bb.id).unwrap_or(0.0)));
    if takes { moves.push(Move { kind: "accept", id: bb.id.clone(), price: bb.price, fin: false }); }
    if !last {
        let fin = t + 1.0 >= book.t_end;
        for (k, (b, _)) in live.iter().enumerate() { if !(takes && k == bi) { moves.push(Move { kind: "counter", id: b.id.clone(), price: per[k].0, fin }); } }
    }
    (moves, false)
}
/// ownerAnswer: o = (F, ask, nameAt, room, cover).
pub fn owner_answer(of: f64, oask: Option<f64>, name_at: f64, room: f64, cover: Option<f64>, bids: &[StandingBid]) -> Vec<Move> {
    let live: Vec<(&StandingBid, f64, f64)> = bids.iter().filter(|b| b.price > 0.0).map(|b| { let f = b.f.unwrap_or(of); (b, f, bid_ev(b.price, b.p_fail.unwrap_or(0.0), f)) }).collect();
    if live.is_empty() { return Vec::new(); }
    let key: Vec<(f64, f64, &str)> = live.iter().map(|(b, _, ev)| (*ev, b.price, b.id.as_str())).collect();
    let bi = best_of(&key);
    let evs: Vec<(String, f64)> = live.iter().map(|(b, _, ev)| (b.id.clone(), *ev)).collect();
    let other = best_other(&evs, &live[bi].0.id).unwrap_or(0.0);
    let (bb, bf, bev) = live[bi];
    let takes = bb.price >= bf && bev >= max(max(bf, other), cover.unwrap_or(0.0));
    let mut moves = Vec::new();
    for (k, (b, f, _)) in live.iter().enumerate() {
        if takes && k == bi { moves.push(Move { kind: "accept", id: b.id.clone(), price: b.price, fin: false }); continue; }
        let ask = match b.ask { Some(a) => a, None => oask };
        if let Some(a) = ask { moves.push(Move { kind: "hold", id: b.id.clone(), price: a, fin: false }); }
        else if b.price >= f / (1.0 + room) { moves.push(Move { kind: "name", id: b.id.clone(), price: b.name_at.unwrap_or(name_at), fin: false }); }
        else { moves.push(Move { kind: "decline", id: b.id.clone(), price: f64::NAN, fin: false }); }
    }
    moves
}

/// A bidder in a deadline round.
#[derive(Clone, Debug, Default)]
pub struct Finalist { pub price: f64, pub walk: f64, pub dropped: bool, pub player: bool, pub finalist: bool }
/// deadlineRound: the bidders in `xs` ranked, the top `finalists` asked for their best, re-sorted (mutates `xs`, returns the order).
pub fn deadline_round(xs: &mut [Finalist], finalists: usize) -> Vec<usize> {
    let rank = |a: &Finalist, b: &Finalist| -> f64 {
        let o: f64 = (if a.dropped { 1.0 } else { 0.0 }) - (if b.dropped { 1.0 } else { 0.0 });
        if o != 0.0 && !o.is_nan() { return o; }
        let o = b.price - a.price; if o != 0.0 && !o.is_nan() { return o; }
        let o = b.walk - a.walk; if o != 0.0 && !o.is_nan() { return o; }
        (if a.player { 1.0 } else { 0.0 }) - (if b.player { 1.0 } else { 0.0 })
    };
    let mut live: Vec<usize> = (0..xs.len()).filter(|&k| !xs[k].dropped).collect();
    super::firmops::js_sort_by(&mut live, |&a, &b| rank(&xs[a], &xs[b]));
    let fin: Vec<usize> = live.iter().take(finalists).copied().collect();
    for &f in &fin { xs[f].finalist = true; if xs[f].walk < xs[f].price { xs[f].dropped = true; } }
    let standing: Vec<usize> = live.iter().copied().filter(|&k| !xs[k].dropped).collect();
    let before: Vec<(usize, f64, f64)> = standing.iter().map(|&k| (k, xs[k].price, xs[k].walk)).collect();
    for &f in &fin {
        if xs[f].dropped { continue; }
        let mut cover = 0.0;
        for &(o, p, w) in &before { if o != f { cover = max(cover, if xs[o].finalist { w } else { p }); } }
        // (one tick over the best of the others: at their price it would win nothing)
        xs[f].price = round(max(xs[f].price, min(xs[f].walk, cover + PRICE_TICK)));
    }
    let mut order: Vec<usize> = (0..xs.len()).collect();
    super::firmops::js_sort_by(&mut order, |&a, &b| rank(&xs[a], &xs[b]));
    order
}

/// SellerLineRead
#[derive(Clone, Copy, Debug)]
pub struct Line { pub a0: f64, pub t0: f64, pub t_end: f64, pub g: f64 }
/// BuyerBook
#[derive(Clone, Copy, Debug, Default)]
pub struct BuyerBook { pub w: f64, pub rho_f: f64, pub b0: f64, pub t0: f64, pub tb: f64, pub top: Option<f64>, pub h: f64, pub rivals: Option<f64>,
    pub seller: Option<(f64, f64)>, pub alt: Option<f64>, pub fin: bool, pub line: Option<Line> }
/// readLine
pub fn read_line(a0: f64, t0: f64, t_end: f64, c: Option<f64>, m: f64, prior: f64) -> Line {
    let g = match c {
        Some(c) if c > 0.0 => {
            if !t_end.is_finite() || t_end <= t0 { c } else {
                let f = (m + 1.0 - t0) / (t_end - t0);
                if !(f > 0.0) { prior } else if f >= 1.0 { c } else { (c - a0 * (1.0 - f)) / f }
            }
        }
        _ => prior,
    };
    let top = match c { Some(c) if c > 0.0 => c, _ => a0 };
    Line { a0, t0, t_end, g: max(0.0, min(top, g)) }
}
pub fn line_at(l: &Line, a: f64, x: f64) -> f64 {
    if !l.t_end.is_finite() || l.t_end <= l.t0 { return a; }
    let f = min(1.0, max(0.0, (x - l.t0) / (l.t_end - l.t0)));
    min(a, l.g + (l.a0 - l.g) * (1.0 - f))
}
pub fn still_there(h: f64) -> f64 { exp(-max(0.0, h)) }
pub fn room_still(w: f64, a: f64, m: f64, sigma: f64) -> f64 {
    if !(m > 0.0) || !(w > 0.0) || !(a > 0.0) { return 1.0; }
    let p = norm_cdf(log(w / a) / (sigma * std::f64::consts::SQRT_2));
    pow(1.0 - p, m)
}
pub fn kept_for(bk: &BuyerBook, a: f64) -> f64 { match bk.rivals { Some(r) if r > 0.0 => room_still(bk.w, a, r, T::VALUATION_SD), _ => still_there(bk.h) } }
pub fn wait_on_line(bk: &BuyerBook, t: f64, a: f64) -> f64 {
    let l = bk.line.unwrap();
    if !l.t_end.is_finite() { return 0.0; }
    let top = min(bk.w, bk.top.unwrap_or(bk.w));
    let mut best = 0.0;
    let mut x = t + 1.0;
    while x <= l.t_end && x <= t + 60.0 {
        let ak = line_at(&l, a, x);
        if !(x > bk.tb && ak > top) {
            let s = match bk.rivals { Some(r) if r > 0.0 => room_still(bk.w, ak, r, T::VALUATION_SD), _ => exp(-max(0.0, bk.h) * (x - t)) };
            best = max(best, s * max(0.0, bk.w - ak));
        }
        x += 1.0;
    }
    best
}
pub fn bid_at(bk: &BuyerBook, t: f64) -> f64 {
    let top = min(bk.w, bk.top.unwrap_or(bk.w));
    let b0 = min(bk.b0, top);
    if t <= bk.t0 || bk.tb <= bk.t0 { return tick_down(if t <= bk.t0 { b0 } else { top }); }
    if t >= bk.tb { return tick_down(top); }
    tick_down(b0 + (top - b0) * (t - bk.t0) / (bk.tb - bk.t0))
}
/// buyerAnswer: (kind, price, final, why).
pub fn buyer_answer(bk: &BuyerBook, t: f64, a: f64, pursuit: bool) -> (&'static str, f64, bool, &'static str) {
    if pursuit { return ("walk", f64::NAN, false, "pursuit"); }
    let top = tick_down(min(bk.w, bk.top.unwrap_or(bk.w)));
    if t >= bk.tb {
        if a <= top || (bk.fin && a <= bk.w) { return ("accept", a, false, ""); }
        if a > bk.w { return ("walk", f64::NAN, false, "past-limit"); }
        return ("counter", top, true, "");
    }
    let next = bid_at(bk, t + 1.0);
    let p = match bk.seller {
        Some((rhat, sigma)) if rhat > 0.0 && next > 0.0 => if sigma > 0.0 { norm_cdf((log(next) - log(rhat)) / sigma) } else if next >= rhat { 1.0 } else { 0.0 },
        _ => 1.0,
    };
    let wait = if bk.line.is_some() { wait_on_line(bk, t, a) } else { kept_for(bk, a) * p * max(0.0, bk.w - next) };
    if a <= next || (a <= bk.w && bk.w - a >= wait) { return ("accept", a, false, ""); }
    if let Some(alt) = bk.alt { if alt > wait { return ("walk", f64::NAN, false, "pursuit"); } }
    ("counter", next, false, "")
}
fn norm_pdf(z: f64) -> f64 { exp(-0.5 * z * z) / (2.0 * std::f64::consts::PI).sqrt() }
/// postedOpening: the opening that maximises the buyer's expected surplus against the seller's read.
pub fn posted_opening(w: f64, rhat: f64, sigma: f64) -> f64 {
    if !(w > 0.0) || !(rhat > 0.0) || !(sigma > 0.0) { return 0.0; }
    let foc = |b: f64| { let z = (log(b) - log(rhat)) / sigma; (w - b) * norm_pdf(z) - b * sigma * norm_cdf(z) };
    let (mut lo, mut hi) = (log(min(w, rhat) * exp(-8.0 * sigma)), log(w));
    if foc(exp(lo)) <= 0.0 { return tick_down(exp(lo)); }
    let mut i = 0;
    while i < 80 && hi - lo > 1e-9 {
        let mid = (lo + hi) / 2.0;
        if foc(exp(mid)) > 0.0 { lo = mid; } else { hi = mid; }
        i += 1;
    }
    tick_down(exp(lo))
}
