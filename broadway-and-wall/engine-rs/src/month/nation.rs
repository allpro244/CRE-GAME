//! market.ts tickNation: the national economy's month — the neutral rate, supply
//! shocks, spending (spendNation), the credit cycle, households' homes
//! (tickHouseholds), the recession clock, Okun, the Phillips curve,
//! credibility, the chair (centralBankChair), the committee (bankStep), the
//! national credit window, the term premium and the loan index
//! (expectedPolicyAvg). Every draw is on the "nation" stream, as in TypeScript.
use crate::fmath::{cos, exp, expm1, log, pow, tanh};
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{max, min, round, to_int32};
use crate::rng::{channel_seed, mulberry32_step, RNG_CHANNELS};
use crate::state::types::{Alert, AlertKind, AlertTone, Econ, EconNat, EconNatChair, EconNatDem, GameState, NewsItem, NewsItemKind};
use crate::state::JsNum;
use super::appr::js_num;
use super::market::{clamp, unshift_news};
use super::tables::*;

/// `x ?? d` on an optional number.
fn o(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
fn some(x: f64) -> Option<JsNum> { Some(JsNum(x)) }

/// rng(s, channel) (market.ts): one draw on a named stream.
pub fn draw(s: &mut GameState, ch: &str) -> f64 {
    let rng0 = s.rng.0;
    let seed = s.seed.0;
    let Some(st) = s.streams.as_mut() else {
        let (state, value) = mulberry32_step(rng0);
        s.rng = JsNum(state);
        return value;
    };
    let cur = match st.get(ch) {
        Some(v) => v.0,
        None => if ch != "econ" && RNG_CHANNELS.contains(&ch) { channel_seed(seed, ch) } else { rng0 },
    };
    let (state, value) = mulberry32_step(cur);
    st.set(ch, JsNum(state));
    if ch == "econ" { s.rng = JsNum(state); }
    value
}
/// rrange(s, a, b, "nation").
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * draw(s, "nation") }
fn rng(s: &mut GameState) -> f64 { draw(s, "nation") }

/// Math.sign.
fn sign(x: f64) -> f64 { if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { x } }

/// pushNews (market.ts): no `why`.
fn push_news(s: &mut GameState, kind: NewsItemKind, text: &str) {
    let item = NewsItem { q: s.month, kind, text: text.into(), bbl: None, why: None, lease: None };
    unshift_news(s, item);
}

/// A gaussian from two draws: `Math.sqrt(-2 * Math.log(Math.max(1e-9, rng))) * Math.cos(2 * Math.PI * rng)`.
fn gauss(s: &mut GameState) -> f64 {
    let a = (-2.0 * log(max(1e-9, rng(s)))).sqrt();
    a * cos(2.0 * std::f64::consts::PI * rng(s))
}

/// driftInflTarget (regime.ts).
fn drift_infl_target(n: &mut EconNat, rnd: f64) {
    if n.inflTarget.is_none() { n.inflTarget = some(0.02); }
    let t = n.inflTarget.unwrap().0;
    let cred = n.credibility.0;
    let drag = (1.0 - cred) * 0.010;
    let anchor = cred * 0.004;
    n.inflTarget = some(max(0.012, min(0.060, t + drag * (n.inflExp.0 - t) + anchor * (0.02 - t) + (rnd - 0.5) * 0.00035)));
}

/// shortIndexFor (regime.ts).
pub fn short_index_for(policy: f64, credit_idx: f64) -> f64 {
    js_num(&to_fixed(max(0.05, policy + 0.15 + 0.75 * max(0.0, 1.0 - credit_idx)), 2))
}

/// corpSpreadNew (market.ts), on a nation that exists.
fn corp_spread_new(n: &EconNat, e: &Econ) -> f64 {
    100.0 * (0.015 + e.natSw.as_ref().map_or(0.0, |w| w.sp.0) + SPREAD_U * (n.unemp.0 - SPREAD_U_MEAN))
}

/// natUnempRise12 (market.ts) with the nation held apart from the economy.
fn nat_unemp_rise12(e: &Econ, n: &EconNat) -> f64 {
    if let Some(u) = n.uHist.as_ref() {
        if u.len() >= 2 { return u[u.len() - 1].0 - u[0].0; }
    }
    let h = &e.history;
    let then = if h.len() >= 12 { h[h.len() - 12].natUnemp } else { None };
    match then { Some(t) => n.unemp.0 - t.0, None => 0.0 }
}

/// isMeetingMonth (market.ts).
fn is_meeting_month(m: f64) -> bool {
    let k = ((m % 12.0) + 12.0) % 12.0;
    FOMC.iter().any(|x| *x == k)
}

/// bankStep (market.ts): one meeting's decision.
fn bank_step(gap: f64, restoring: bool, pressured: bool, u_rise6: f64) -> f64 {
    let abs = gap.abs();
    let mut step = 0.0;
    if abs >= 0.15 {
        let frightened = abs > 7.0 || restoring;
        let mut unit = if restoring { max(1.5, 0.25 * abs) } else if frightened { 0.75 } else if abs > 3.0 { 0.50 } else { 0.25 };
        if gap < 0.0 && !restoring && u_rise6 >= 0.005 { unit = max(unit, if u_rise6 >= 0.01 { 0.75 } else { 0.5 }); }
        step = sign(gap) * unit;
        if step.abs() > abs { step = gap; }
    }
    if pressured && step > 0.0 { step = if gap > 1.0 { 0.25 } else { 0.0 }; }
    step
}

/// expectedPolicyAvg (market.ts): the policy rate the bond market expects over the index's life.
fn expected_policy_avg(n: &EconNat, want: f64, restoring: bool, month: f64) -> f64 {
    let policy = n.policy.0;
    let dev0 = match n.ruleShadow { Some(r) => policy - r.0, None => 0.0 };
    let mut dev_decay = 1.0;
    let tgt = o(n.inflTarget, 0.02);
    let cred = n.credibility.0;
    let long_run = 100.0 * (n.neutralReal.0 + cred * tgt + (1.0 - cred) * n.inflExp.0) + o(n.endShift, 0.0);
    let gap0 = want - long_run;
    let (mut p, mut sum, mut decay) = (policy, 0.0, 1.0);
    let pressure = o(n.pressureM, 0.0);
    let mut h = 1.0;
    while h <= INDEX_HORIZON_M {
        decay *= RULE_GAP_RHO;
        dev_decay *= RULE_DEV_RHO;
        if is_meeting_month(month + h) {
            let gap = long_run + gap0 * decay + dev0 * dev_decay - p;
            let mut st = bank_step(gap, restoring && gap.abs() > 3.0, h < pressure, 0.0);
            if st < 0.0 && p + st < 0.0 { st *= exp((p + st) / 0.35); }
            p += st;
        }
        sum += p;
        h += 1.0;
    }
    sum / INDEX_HORIZON_M
}

/// termPremBase (market.ts).
fn term_prem_base(credibility: f64, credit_idx: f64, infl_exp: f64, target: f64) -> f64 {
    let upside = max(0.25, min(1.0, 1.0 + (infl_exp - target) / 0.01));
    0.6 + 4.4 * (1.0 - credibility) * upside + 1.85 * max(0.0, 1.0 - credit_idx)
}

/// erfN (market.ts): Abramowitz & Stegun 7.1.26.
fn erf_n(x: f64) -> f64 {
    let t = 1.0 / (1.0 + 0.3275911 * x.abs());
    let y = 1.0 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x);
    if x >= 0.0 { y } else { -y }
}

/// chairStance (market.ts).
pub(crate) fn chair_stance(resolve: f64) -> &'static str { if resolve > 1.25 { "hawk" } else if resolve < 0.8 { "dove" } else { "centrist" } }

/// raiseAlert (types.ts).
fn raise_alert(s: &mut GameState, kind: AlertKind, tone: AlertTone, title: String, body: String, detail: Option<String>) {
    let id = o(s.nextAlertId, 1.0);
    s.nextAlertId = some(id + 1.0);
    let text = format!("{}. {}", title, body);
    let alerts = s.alerts.get_or_insert_with(Vec::new);
    alerts.push(Alert { id: JsNum(id), q: s.month, kind, tone, title, body, detail, bbl: None, why: None, stops: None });
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind: if tone == AlertTone::Bad { NewsItemKind::Warn } else { NewsItemKind::Event }, text, bbl: None, why: None, lease: None });
    let alerts = s.alerts.as_mut().unwrap();
    if alerts.len() > 8 { let k = alerts.len() - 8; alerts.drain(..k); }
}

/// centralBankChair (market.ts): the sitting chair; a new one drawn when the term is up. Returns the resolve.
fn central_bank_chair(s: &mut GameState, n: &mut EconNat) -> f64 {
    let month = s.month.0;
    if n.chair.as_ref().map_or(true, |c| month >= c.untilM.0) {
        let first = n.chair.is_none();
        let u1 = max(1e-9, rng(s));
        let u2 = rng(s);
        let z = (-2.0 * log(u1)).sqrt() * cos(2.0 * std::f64::consts::PI * u2);
        let resolve = js_num(&to_fixed(exp(0.30 * z), 3));
        let term = 48.0 + (rng(s) * 97.0).floor();
        let name = CHAIR_NAMES[(rng(s) * CHAIR_NAMES.len() as f64).floor() as usize];
        n.chair = Some(EconNatChair { untilM: JsNum(month + term), resolve: JsNum(resolve), name: Some(name.into()), sinceM: some(month) });
        if !first {
            let stance = chair_stance(resolve);
            let infl = to_fixed(n.infl.0 * 100.0, 1);
            let pol = to_fixed(n.policy.0, 2);
            let body = match stance {
                "hawk" => format!("Seen as a hawk. Inflation is running {infl}% and the policy rate is {pol}%. Expect higher rates, higher cap rates and slower lending."),
                "dove" => format!("Seen as a dove. Inflation is running {infl}% and the policy rate is {pol}%. Expect lower rates for now and a higher risk of inflation."),
                _ => format!("Seen as a centrist. Inflation is running {infl}% and the policy rate is {pol}%. Little change in policy expected."),
            };
            let detail = format!("The term runs to {}. The bank's stance, target rate and credibility are on the Economy page under Central bank.",
                number_to_string(2000.0 + ((month + term) / 12.0).floor()));
            raise_alert(s, AlertKind::Fed, if stance == "hawk" { AlertTone::Bad } else { AlertTone::Good },
                format!("{name} named chair of the central bank"), body, Some(detail));
        }
    }
    n.chair.as_ref().unwrap().resolve.0
}

/// tickHouseholds (market.ts): homes and mortgages.
fn tick_households(e: &Econ, n: &mut EconNat) {
    let mort = e.indexRate.0 / 100.0 + 0.017;
    if n.mortCoupon.is_none() { n.mortCoupon = some(mort); }
    let mc = n.mortCoupon.unwrap().0;
    let mc = mc + (mort - mc) * (if mort < mc { 1.0 / 24.0 } else { 1.0 / 180.0 });
    n.mortCoupon = some(mc);
    n.mortRef = some(o(n.mortRef, mc) + (mc - o(n.mortRef, mc)) / 60.0);
    let real_pay = exp(0.4 * o(n.lnY, 0.0));
    if n.hpi.is_none() { n.hpi = some(1.0); }
    if n.hpiPay0.is_none() { n.hpiPay0 = some(real_pay); }
    let g3 = o(n.hpiG3, 0.0);
    // hhUserCost
    let user_cost = max(0.035, mort + 0.025 - 0.3 * max(-0.03, min(0.05, g3)) - n.inflExp.0);
    if n.hpiUc0.is_none() { n.hpiUc0 = some(user_cost); }
    let fundamental = (real_pay / n.hpiPay0.unwrap().0) * pow(n.hpiUc0.unwrap().0 / user_cost, HPI_UC_ELAST)
        * (1.0 + 0.5 * max(-0.2, min(0.2, o(n.credGap, 0.0))));
    let hpi = n.hpi.unwrap().0;
    let prev = o(n.hpiPrev, hpi);
    n.hpiPrev = some(hpi);
    let hpi = max(0.2, hpi + (fundamental - hpi) / HPI_CHASE_M);
    n.hpi = some(hpi);
    n.hpiG3 = some(g3 + ((hpi / max(1e-6, prev) - 1.0) * 12.0 - g3) / 36.0);
    n.hpiTrend = some(o(n.hpiTrend, hpi) + (hpi - o(n.hpiTrend, hpi)) / 120.0);
}

struct SpendIn { r_avg: f64, r_star: f64, corp_rate: f64, corp_neutral: f64, shock: f64, lb_tools: f64 }

/// spendNation (market.ts): the nation's spending, and the output gap it makes.
fn spend_nation(s: &mut GameState, n: &mut EconNat, x: SpendIn) -> f64 {
    let x0 = 1.0 - (DEM_C0 + DEM_I0 + DEM_IH0 + DEM_G0) * (1.0 - DEM_IMP);
    let k0 = DEM_I0 / (DEM_DELTA + DEM_GROW);
    if n.dem.is_none() {
        let y = 1.0 + o(n.gap, 0.0);
        n.dem = Some(EconNatDem {
            C: JsNum(DEM_C0 * y), K: JsNum(k0 * y), I: JsNum(DEM_I0 * y), Ih: JsNum(DEM_IH0 * y), N: JsNum(DEM_NU * y),
            Yp: JsNum(y * (1.0 - DEM_TAX)), Ye: JsNum(y), Se: JsNum(y), f: JsNum(0.0), Y: JsNum(y), sup: JsNum(0.0), uH: Vec::new(),
            rr: None, ws: None, cc: None, kc: None, cMood: None, wr: None, q: None, qx: None, qm: None, unmet: None,
        });
    }
    let mut d = n.dem.take().unwrap();
    let y_prev = d.Y.0;
    let u = n.unemp.0;
    let infl = n.inflExp.0;
    let u_star = o(n.uStar, NAT_U_STAR);
    // HOUSEHOLDS
    let yd = y_prev * (1.0 - DEM_TAX) + DEM_TR_U * (u - u_star);
    d.Yp = JsNum(d.Yp.0 + (yd - d.Yp.0) / DEM_YP_M);
    d.uH.push(JsNum(u));
    if d.uH.len() > 7 { d.uH.remove(0); }
    let du6 = u - d.uH[0].0;
    let hpi1 = o(n.hpi, 1.0);
    let ln_h = log(hpi1 / n.hpiTrend.or(n.hpi).map_or(1.0, |v| v.0));
    let refi = n.mortRef.or(n.mortCoupon).map_or(0.0, |v| v.0) - n.mortCoupon.or(n.mortRef).map_or(0.0, |v| v.0);
    let cred_flow = (o(n.credGap, 0.0) - n.credGapPrev.or(n.credGap).map_or(0.0, |v| v.0)) * 12.0;
    let panic = s.econ.panic.as_ref().map_or(0.0, |p| p.force.0);
    let sw = s.econ.natSw.clone();
    let sw_c = sw.as_ref().map_or(0.0, |w| w.c.0);
    let zc = gauss(s);
    let zk = gauss(s);
    let cc = DEM_CONF_RHO * o(d.cc, 0.0) + DEM_CONF_SIG * zc;
    d.cc = some(cc);
    let kc = DEM_CONF_RHO * o(d.kc, 0.0) + DEM_INV_SIG * zk;
    d.kc = some(kc);
    let rr = o(d.rr, 0.0) + ((x.r_avg - x.r_star) - o(d.rr, 0.0)) / DEM_RR_M;
    d.rr = some(rr);
    d.cMood = some(cc - DEM_C_RATE * rr - 0.03 * panic + sw_c);
    let c_t = DEM_C0 / (1.0 - DEM_TAX) * ((1.0 - DEM_C_NOW) * d.Yp.0 + DEM_C_NOW * yd)
        * exp(cc - DEM_C_RATE * rr + 0.088 * ln_h + 0.6 * refi - DEM_PREC * max(0.0, du6) - 0.03 * panic + sw_c)
        + DEM_CRED_C * cred_flow;
    d.C = JsNum(d.C.0 + (c_t - d.C.0) / DEM_TAU_C);
    // FIRMS
    d.Ye = JsNum(d.Ye.0 + (y_prev - d.Ye.0) / DEM_YE_M);
    let uc = max(0.03, x.corp_rate - infl + DEM_DELTA);
    let uc0 = max(0.03, x.corp_neutral - infl + DEM_DELTA);
    // WHAT DEAR OR SCARCE CREDIT DOES TO INVESTMENT IS IN THE LOAN'S PRICE (`uc`: the spread widens with unemployment,
    // SPREAD_U) AND IN WHAT IS LENT (`cred_flow`: lenders' caution slows it, CRED_PER_WINDOW), and a slump already cuts what firms want (`Ye`).
    // Lenders' caution, which is nearly all the last year's rise in unemployment, was taken off the capital firms want a second time on
    // top: three points on the policy rate took 29% off investment in two years, against 9% in the Federal Reserve's own model
    // (Reifschneider, Tetlow and Williams 1999, table 3). "Changes in lending standards" have to be stripped of what the
    // outlook explains before they say anything of credit (Bassett, Chosak, Driscoll and Zakrajsek, FEDS 2012-24). A panic is no such answer to
    // the outlook, and stays. (The two years before the game opens are lived the old way: what a town opens at is on hold.)
    let played = s.month.0 >= 0.0;
    let fin = (if played { 1.0 } else { 1.0 + DEM_WIN_K * (o(n.creditNat, 1.0) - 1.0) }) * (1.0 - 0.2 * panic);
    let ws = o(d.ws, 0.0) + (DEM_WS_U * (u_star - u) - o(d.ws, 0.0)) / DEM_WS_M;
    d.ws = some(ws);
    let k_star = k0 * (1.0 + DEM_YE_W * (d.Ye.0 - 1.0)) * pow(uc0 / uc, DEM_SIGMA_K) * fin
        * exp(kc - DEM_PROF * ws + sw.as_ref().map_or(0.0, |w| w.k.0));
    let dep = (DEM_DELTA + DEM_GROW) * d.K.0;
    let i_want = max(dep * 0.35, dep + (k_star - d.K.0) / (DEM_TAU_K / 12.0)) + DEM_CRED_I * cred_flow;
    d.I = JsNum(d.I.0 + (i_want - d.I.0) / DEM_I_LAG);
    d.K = JsNum(d.K.0 + (d.I.0 - dep) / 12.0);
    // HOMES
    let mort_now = s.econ.indexRate.0 / 100.0 + 0.017;
    let ih_t = DEM_IH0 * pow(hpi1 / n.hpiTrend.or(n.hpi).map_or(1.0, |v| v.0), 1.5) * exp(-DEM_IH_RATE * (mort_now - o(n.mortRef, mort_now)));
    d.Ih = JsNum(d.Ih.0 + (ih_t - d.Ih.0) / DEM_IH_M);
    // GOVERNMENT
    let g = DEM_G0 + (if o(n.pressureM, 0.0) > 0.0 && x.shock != 0.0 { 0.6 * x.shock.abs() } else { 0.0 }) + 0.009 * x.lb_tools + sw.as_ref().map_or(0.0, |w| w.g.0);
    // THE WORLD
    let z = gauss(s);
    let wr = o(d.wr, 0.0) + (ROW_POL * d.f.0 - o(d.wr, 0.0)) / ROW_POL_M;
    d.wr = some(wr);
    d.f = JsNum(ROW_RHO * d.f.0 - ROW_RATE * wr + ROW_SIG * z);
    let home_real = n.policy.0 / 100.0 - n.inflExp.0 - n.neutralReal.0;
    let q = o(d.q, 0.0) + (ROW_UIP * (home_real - wr) + sw.as_ref().map_or(0.0, |w| w.q.0) - o(d.q, 0.0)) / ROW_Q_M;
    d.q = some(q);
    // TRADE FOLLOWS THE DOLLAR OVER YEARS: buyers abroad change suppliers as their contracts end. With the dollar 10% dearer exports are
    // 2.9, 5.7 and 7.1% lower after one, two and three years and imports 2.1, 3.9 and 3.9% higher (Gruber, McCallum and
    // Vigfusson, IFDP Notes 2016, table 3: the third year's effect in full, and the lag nearest to the
    // first two's). All of it came at once.
    let slow = |past: Option<JsNum>, m: f64| if played { past.map_or(q, |v| v.0 + (q - v.0) / m) } else { q };
    let (qx, qm) = (slow(d.qx, ROW_X_M), slow(d.qm, ROW_M_M));
    let (ex, em) = if played { (d.qx, d.qm) = (some(qx), some(qm)); (ROW_X_DOLLAR, ROW_M_DOLLAR) } else { (ROW_X_PRICE, ROW_M_PRICE) };
    let xx = x0 * exp(ROW_X_INC * (d.f.0 + sw.as_ref().map_or(0.0, |w| w.f.0)) - ex * qx + sw.as_ref().map_or(0.0, |w| w.x.0));
    let m = DEM_IMP * (d.C.0 + d.I.0 + d.Ih.0 + g) * exp(em * qm);
    let sales = d.C.0 + d.I.0 + d.Ih.0 + g + xx - m;
    // INVENTORIES
    d.Se = JsNum(d.Se.0 + (sales - d.Se.0) / 3.0);
    let inv_inv = max(-0.06, min(0.06, (DEM_NU * d.Se.0 - d.N.0) / (DEM_TAU_N / 12.0)));
    d.N = JsNum(d.N.0 + inv_inv / 12.0);
    // SUPPLY
    let sup_shock = if o(n.pressureM, 0.0) > 0.0 { 0.0 } else { x.shock };
    d.sup = JsNum(d.sup.0 + (0.5 * sup_shock - d.sup.0) / 6.0);
    // CAPACITY
    let want = sales + inv_inv - d.sup.0 - 1.0;
    let (g0, gm) = (CAPACITY_LINEAR, CAPACITY_CEILING);
    let made = if want <= g0 { want } else { g0 + (gm - g0) * tanh((want - g0) / (gm - g0)) };
    d.unmet = some(want - made);
    d.Y = JsNum(1.0 + made);
    let out = d.Y.0 - 1.0;
    n.dem = Some(d);
    out
}

fn new_nation() -> EconNat {
    serde_json::from_str(r#"{"infl":0.021,"inflExp":0.02,"unemp":0.052,"policy":4.2,"neutralReal":0.019,"shockM":0,"shockSev":0,"credibility":0.8,"recM":0,"expM":0,"deep":false,"pressureM":0}"#)
        .expect("a new nation")
}

/// tickNation (market.ts): the nation, one month.
pub fn tick_nation(s: &mut GameState) {
    let mut n = s.econ.nat.take().unwrap_or_else(new_nation);
    nation_month(s, &mut n);
    s.econ.nat = Some(n);
}

fn nation_month(s: &mut GameState, n: &mut EconNat) {
    if n.neutralAnchor.is_none() { n.neutralAnchor = Some(n.neutralReal); }
    let na = n.neutralAnchor.unwrap().0;
    let na = clamp(na + 0.0023 * (0.014 - na) + rrange(s, -0.0013, 0.0013), f64::NEG_INFINITY, f64::INFINITY);
    n.neutralAnchor = some(na);
    let nr = n.neutralReal.0;
    n.neutralReal = JsNum(clamp(nr + 0.004 * (na - nr) + rrange(s, -0.00020, 0.00020), f64::NEG_INFINITY, f64::INFINITY));
    let rnd = mulberry32_step((to_int32(s.seed.0) ^ to_int32(s.month.0 * 625341585.0)) as f64).1;
    drift_infl_target(n, rnd);

    // SUPPLY SHOCKS
    if n.shockClusterM.is_none() { n.shockClusterM = some(0.0); }
    if n.shockClusterM.unwrap().0 > 0.0 { n.shockClusterM = some(n.shockClusterM.unwrap().0 - 1.0); }
    let shock_haz = SUPPLY_SHARE * (0.006 + if n.shockClusterM.unwrap().0 > 0.0 { 0.0050 } else { 0.0 });
    if n.shockM.0 > 0.0 {
        n.shockM = JsNum(n.shockM.0 - 1.0);
    } else if rng(s) < shock_haz {
        n.shockM = JsNum(round(rrange(s, 10.0, 26.0)));
        n.shockClusterM = some(round(rrange(s, 60.0, 130.0)));
        let adverse = rng(s) < 0.42 / SUPPLY_SHARE;
        n.shockSev = JsNum((if adverse { 1.0 } else { -0.7 }) * rrange(s, 0.012, 0.055));
        if adverse {
            push_news(s, NewsItemKind::Warn, "National supply shock: prices rising without demand; rate cuts will not help.");
        } else {
            push_news(s, NewsItemKind::Event, "Favorable supply shock: input costs falling nationally; room for rate cuts.");
        }
    }
    let shock = if n.shockM.0 > 0.0 { n.shockSev.0 } else { 0.0 };

    let real_policy = n.policy.0 / 100.0 - n.infl.0;
    let r_star = n.neutralReal.0;
    let ex_ante = n.policy.0 / 100.0 - n.inflExp.0;
    let rh = n.rHist.get_or_insert_with(Vec::new);
    rh.push(JsNum(ex_ante));
    if rh.len() > 13 { rh.remove(0); }
    let r_avg = if rh.len() > 1 {
        let mut acc = 0.0;
        for v in &rh[..rh.len() - 1] { acc += v.0; }
        acc / (rh.len() - 1) as f64
    } else { ex_ante };
    let long_rate = s.econ.indexRate.0 / 100.0;
    let short_rate = n.policy.0 / 100.0;
    if n.corpFixed.is_none() { n.corpFixed = some(long_rate + 0.015); }
    let sw_sp = s.econ.natSw.as_ref().map_or(0.0, |w| w.sp.0) + SPREAD_U * (n.unemp.0 - SPREAD_U_MEAN);
    let cf = n.corpFixed.unwrap().0;
    let cf = cf + (long_rate + corp_spread_new(n, &s.econ) / 100.0 - cf) / CORP_LADDER_M;
    n.corpFixed = some(cf);
    let corp_rate = CORP_FLOAT * (short_rate + 0.02 + sw_sp) + (1.0 - CORP_FLOAT) * cf;
    n.corpRate = some(corp_rate);
    let corp_neutral = r_star + n.inflExp.0 + CORP_FLOAT * 0.02 + (1.0 - CORP_FLOAT) * 0.015;
    if n.gap.is_none() { n.gap = some(-2.0 * (n.unemp.0 - o(n.uStar, NAT_U_STAR))); n.gap1 = n.gap; }
    let y1 = n.gap.unwrap().0;
    let policy = n.policy.0;
    let lb_tools = if policy <= 0.5 { min(5.0, max(0.0, policy - o(n.ruleRate, policy) - 1.0)) } else { 0.0 };
    n.gap1 = some(y1);
    let gap = spend_nation(s, n, SpendIn { r_avg, r_star, corp_rate, corp_neutral, shock, lb_tools });
    n.gap = some(gap);
    // THE CREDIT CYCLE
    {
        let g0 = o(n.credGap, 0.0);
        n.credGapPrev = some(g0);
        let build = CRED_PER_EASY_PT * max(-3.0, min(4.0, (r_star - r_avg) * 100.0))
            + CRED_PER_WINDOW * (o(n.creditNat, 1.0) - 1.0)
            + CRED_PER_GAP * max(0.0, y1);
        let write_off = CRED_RECESSION_WRITEOFF * max(0.0, n.unemp.0 - o(n.uStar, NAT_U_STAR) - 0.01) / 0.02;
        n.credGap = some(g0 + build - write_off - g0 / CRED_TREND_M);
    }
    tick_households(&s.econ, n);
    let ir = s.econ.indexRate.0;
    n.curveSm = some(o(n.curveSm, ir - n.policy.0) + ((ir - n.policy.0) - o(n.curveSm, 0.0)) / 12.0);
    let ln_y = o(n.lnY, 0.0) + 0.02 / 12.0 + (gap - y1);
    n.lnY = some(ln_y);
    if !(o(n.recM, 0.0) > 0.0) {
        n.expM = some(o(n.expM, 0.0) + 1.0);
        n.yPeak = some(max(o(n.yPeak, ln_y), ln_y));
        if ln_y < o(n.yPeak, ln_y) - REC_DROP {
            n.recM = some(1.0); n.uStart = Some(n.unemp); n.uPeak = Some(n.unemp); n.yTrough = some(ln_y); n.deep = Some(false);
            push_news(s, NewsItemKind::Warn, "National recession: output falling, payrolls next.");
        }
    } else {
        n.recM = some(o(n.recM, 0.0) + 1.0);
        n.yTrough = some(min(o(n.yTrough, ln_y), ln_y));
        if ln_y > o(n.yTrough, ln_y) + 0.005 {
            n.recM = some(0.0); n.expM = some(0.0); n.deep = Some(false); n.yPeak = some(ln_y);
            push_news(s, NewsItemKind::Event, "National recession officially over; recovery not yet felt.");
        }
    }

    // Okun's law
    let okun_raw = o(n.uStar, NAT_U_STAR) - gap / OKUN;
    let u_target = if okun_raw >= 0.035 { okun_raw } else { 0.025 + 0.01 * exp((okun_raw - 0.035) / 0.01) };
    let u0 = n.unemp.0;
    let u_move = (u_target - u0) * (if u_target > u0 { U_UP_SPEED } else { U_DOWN_SPEED });
    let kick = if shock > 0.02 && !(o(n.pressureM, 0.0) > 0.0) { 0.0003 } else { 0.0 };
    n.unemp = JsNum(clamp(u0 + u_move + kick + rrange(s, -0.0004, 0.0004), 0.0, 1.0));
    let unemp = n.unemp.0;
    if o(n.recM, 0.0) > 0.0 {
        n.uPeak = some(max(o(n.uPeak, unemp), unemp));
        if !n.deep.unwrap_or(false) && unemp - o(n.uStart, unemp) >= 0.05 {
            n.deep = Some(true);
            push_news(s, NewsItemKind::Warn, "Deep national recession: payrolls falling sharply.");
        }
    }

    // inflation
    let uh = n.uHist.get_or_insert_with(Vec::new);
    uh.push(JsNum(unemp));
    if uh.len() > 13 { uh.remove(0); }
    let u_star = o(n.uStar, NAT_U_STAR);
    let n_gap = u_star - unemp;
    let phillips = if n_gap > 0.0 { 0.38 * n_gap + 4.5 * n_gap * n_gap } else { 0.20 * n_gap };
    if n.easeEma.is_none() { n.easeEma = some(0.0); }
    let ee = n.easeEma.unwrap().0;
    let ee = ee + (1.0 / EASE_LAG_M) * ((n.neutralReal.0 - (n.policy.0 / 100.0 - n.inflExp.0)) - ee);
    n.easeEma = some(ee);
    let pass_through = exp(-max(0.0, unemp - u_star) / 0.02);
    let cut_share = |pi: f64| 0.5 * (1.0 + erf_n(-pi / WAGE_CHANGE_SD / std::f64::consts::SQRT_2));
    let rigid = min(1.0, cut_share(max(0.0, n.infl.0)) / cut_share(0.02));
    let dear = 1.0 - 0.5 * rigid;
    let easy = 0.55 * (if ee >= 0.0 { ee * pass_through } else { dear * ee });
    let down = min(0.0, phillips) + min(0.0, easy);
    let bend = if n.infl.0 >= 0.01 { 1.0 } else { exp((n.infl.0 - 0.01) / 0.01) };
    let infl_raw = n.inflExp.0 + (phillips - min(0.0, phillips)) + (easy - min(0.0, easy)) + down * bend
        + shock + s.econ.natSw.as_ref().map_or(0.0, |w| w.infl.0) + rrange(s, -0.004, 0.004);
    n.infl = JsNum(if infl_raw >= 0.0 { infl_raw } else { -DEFLATION_FLOOR * (1.0 - exp(infl_raw / DEFLATION_FLOOR)) });

    // credibility
    let tgt_now = o(n.inflTarget, 0.02);
    let infl_seen = o(n.inflSm, n.infl.0);
    let miss = if infl_seen >= tgt_now { infl_seen - tgt_now } else { min(0.0, infl_seen - min(tgt_now, 0.02)) };
    let am = miss.abs();
    let c = n.credibility.0;
    let resolve0 = n.chair.as_ref().map_or(1.0, |ch| ch.resolve.0);
    n.credibility = JsNum(c + if am < 0.010 {
        (0.0035 + if real_policy > 0.03 { 0.0022 } else { 0.0 }) * resolve0 * (1.0 - c) / (1.0 - c + 0.02)
    } else {
        c * expm1(-(0.003 + 0.20 * (am - 0.010)) / (c + 0.02))
    });
    let cred = n.credibility.0;
    let anchor_pull = 0.034 * cred;
    let ie = n.inflExp.0;
    n.inflExp = JsNum(clamp(ie + (1.0 - 0.70 * cred) * 0.08 * (n.infl.0 - ie) - anchor_pull * (ie - 0.02), f64::NEG_INFINITY, f64::INFINITY));

    // the reaction function
    if n.inflSm.is_none() { n.inflSm = Some(n.infl); }
    let ism = n.inflSm.unwrap().0;
    let ism = ism + 0.085 * (n.infl.0 - ism);
    n.inflSm = some(ism);
    let ssm = o(n.shockSm, 0.0) + 0.085 * (shock - o(n.shockSm, 0.0));
    n.shockSm = some(ssm);
    let seen = ism - 0.45 * ssm;
    if n.uStarBelief.is_none() { n.uStarBelief = some(u_star); }
    let usb = n.uStarBelief.unwrap().0;
    n.uStarBelief = some(clamp(usb + 0.006 * (u_star - usb) + 0.011 * 0.045 * tanh((ism - 0.02) / 0.045) + rrange(s, -0.0018, 0.0018), 0.005, f64::INFINITY));
    let okun_gap = -2.0 * (unemp - n.uStarBelief.unwrap().0);
    let resolve = central_bank_chair(s, n);
    let restore = if cred < 0.55 && seen > 0.045 { (0.55 - cred) * 10.5 * resolve } else { 0.0 };
    let tgt = o(n.inflTarget, 0.02);
    let rule_gap = if seen >= tgt { seen - tgt } else { min(0.0, seen - min(tgt, 0.02)) };
    let want = 100.0 * (n.neutralReal.0 + seen + 0.5 * rule_gap + 0.5 * okun_gap) + restore;
    n.ruleRate = some(js_num(&to_fixed(want, 3)));
    let meeting = is_meeting_month(s.month.0);
    if n.pressureM.is_none() { n.pressureM = some(0.0); }
    if n.pressureM.unwrap().0 > 0.0 {
        if o(n.inflSm, n.infl.0) > 0.10 { n.pressureM = some(1.0); }
        n.pressureM = some(n.pressureM.unwrap().0 - 1.0);
        if n.pressureM.unwrap().0 == 0.0 {
            push_news(s, NewsItemKind::Event, "Central bank independence restored; expect rate rises to catch up on inflation.");
        }
    }
    let pressured = n.pressureM.unwrap().0 > 0.0;
    if meeting {
        let u_rise6 = match &n.uHist { Some(h) if h.len() >= 7 => n.unemp.0 - h[h.len() - 7].0, _ => 0.0 };
        let mut step = bank_step(want - n.policy.0, restore > 0.0, pressured, u_rise6);
        if step < 0.0 && n.policy.0 + step < 0.0 && rng(s) > exp((n.policy.0 + step) / 0.35) { step = 0.0; }
        let was = n.policy.0;
        n.policy = JsNum(n.policy.0 + step);
        let hold = n.policyHold.clone();
        if let Some(h) = &hold {
            n.policy = JsNum(min(o(h.hi, f64::INFINITY), max(o(h.lo, f64::NEG_INFINITY), n.policy.0)));
            let sh = o(n.ruleShadow, was);
            n.ruleShadow = some(sh + bank_step(want - sh, restore > 0.0, pressured, u_rise6));
        } else if n.ruleShadow.is_some() {
            n.ruleShadow = None;
        }
        if step.abs() >= 0.01 {
            let up = step > 0.0;
            let infl = to_fixed(o(n.inflSm, n.infl.0) * 100.0, 1);
            let un = to_fixed(n.unemp.0 * 100.0, 1);
            let turn = match n.lastStep { Some(l) => l.0 != 0.0 && sign(l.0) != sign(step), None => false };
            let title = format!("The central bank {} rates {} to {}%{}", if up { "raises" } else { "cuts" }, to_fixed(step.abs(), 2), to_fixed(n.policy.0, 2),
                if turn { format!(", the first {} of a new cycle", if up { "hike" } else { "cut" }) } else { String::new() });
            let body = format!("{} from {}%, with inflation at {}% and unemployment at {}%. Floating loans reset next month, subject to any rate cap. SOFR is now {}%. {}",
                if up { "Up" } else { "Down" }, to_fixed(was, 2), infl, un,
                to_fixed(short_index_for(n.policy.0, s.econ.creditIdx.0), 2),
                if up { "Cap rates and lending react first, rents later." } else { "Refinancing and land bids react first, rents later." });
            let q = s.month;
            s.news.insert(0, NewsItem { q, kind: NewsItemKind::Info, text: format!("{title}. {body}"), bbl: None, why: None, lease: None });
            n.lastStep = some(step);
        }
    }

    // the national credit window
    {
        let ir = s.econ.indexRate.0;
        let curve_n = 0.04 * ((ir - n.policy.0) - 1.2);
        let force = s.econ.panic.as_ref().map_or(0.0, |p| p.force.0);
        let tgt = max(CREDIT_SHUT, 1.0 - 14.0 * max(0.0, nat_unemp_rise12(&s.econ, n)) + curve_n - 0.7 * force);
        let cn = o(n.creditNat, 1.0);
        n.creditNat = some(cn + (if tgt < cn { 0.16 } else { 0.055 }) * (tgt - cn));
    }
    let prem_base = term_prem_base(n.credibility.0, o(n.creditNat, 1.0), n.inflExp.0, o(n.inflTarget, 0.02));
    if n.termPrem.is_none() { n.termPrem = some(prem_base); }
    let tp = n.termPrem.unwrap().0;
    n.termPrem = some(tp + 0.10 * (prem_base - tp) + rrange(s, -0.30, 0.30));
    {
        let cr = n.credibility.0;
        let tg = o(n.inflTarget, 0.02);
        let model_lr = 100.0 * (n.neutralReal.0 + cr * tg + (1.0 - cr) * n.inflExp.0);
        n.endShift = some(o(n.endShift, 0.0) + (n.policy.0 - model_lr - o(n.endShift, 0.0)) / 144.0);
    }
    let path = expected_policy_avg(n, want, restore > 0.0, s.month.0);
    s.econ.indexRate = JsNum(path + n.termPrem.unwrap().0);
    s.econ.shortIndex = some(short_index_for(n.policy.0, s.econ.creditIdx.0));
    s.econ.rateRegime = some(path + prem_base);
}
