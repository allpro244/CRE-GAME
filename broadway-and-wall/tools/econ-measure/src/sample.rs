fn pick(m: &Map<String, Value>, ks: &[&str]) -> Value { let mut o = Map::new(); for k in ks { if let Some(x) = m.get(*k) { o.insert(k.to_string(), x.clone()); } } Value::Object(o) }
fn q(xs: &mut Vec<f64>, p: f64) -> Value { xs.retain(|x| x.is_finite()); if xs.is_empty() { return Value::Null; } xs.sort_by(|a, b| a.partial_cmp(b).unwrap()); json!(xs[((xs.len() - 1) as f64 * p) as usize]) }
macro_rules! put { ($o:ident, $e:expr, $($f:ident),*) => { $( $o.insert(stringify!($f).to_string(), v(&$e.$f)); )* } }
fn sample(f: &mut impl Write, secs: f64) {
    engine_rs::month::with_held(|s| {
        let m = s.month.0;
        let e = &s.econ;
        let mut o = Map::new();
        o.insert("m".into(), json!(m)); o.insert("secs".into(), json!(secs));
        put!(o, e, indexRate, shortIndex, population, jobs, unemployment, wageIdx, cpi, phase, landIdx, capRate, retExp, growthExp, rentIdx, effRentIdx,
            structTight, concIdx, creditIdx, creditIdxMean, employIdx, stock, occupied, cityVac, streetVac, absorb12, pipeline, starts, sitePencil, siteHurdle,
            startOwed, completions12, brokeMonth, decidedMonth, filed, costIdx, costAnchorReal, crewUtil, crewIdx, bidPremium, landMkt, landBelief, landQueueW, landSigma, landDrift,
            rentExp, capExp, ltcNow, ltcUsual, capRead, darkSf, offMapSf, turnMeas, vacWorst, postedPkg, inPlaceReal, landIx, merchantTotals, panic, taxMult, opexIdx, constructionAppetite, buildEma, scarcity, sectorMom, debtShut, offMap, exitAvg, landQueue);
        o.insert("nat".into(), { let n = v(&e.nat); if let Value::Object(n) = n { pick(&n, &["infl","inflExp","unemp","policy","credibility","gap","credGap","hpi","creditNat","termPrem","recM","ruleRate"]) } else { Value::Null } });
        // sales this month
        let sales: Vec<Value> = s.comps.iter().flatten().filter(|c| c.m.0 == m).map(|c| v(c)).collect();
        o.insert("sales".into(), Value::Array(sales));
        o.insert("landTape".into(), Value::Array(s.landTape.iter().flatten().filter(|c| c.m.0 == m).map(|c| v(c)).collect()));
        // tape
        let mut asks: Map<String, Value> = Map::new();
        asks.insert("n".into(), json!(s.listings.len())); asks.insert("distress".into(), json!(s.listings.iter().filter(|l| l.distress == Some(true)).count()));
        o.insert("listings".into(), Value::Object(asks));
        // lenders
        o.insert("lenders".into(), Value::Array(s.lenders.iter().flatten().map(|l| json!({"n": l.name, "k": v(&l.kind), "book": l.book.0, "cap": l.capital.0, "app": l.appetite.0, "co": l.chargeOffsTotal.0, "dq": l.delinquent.0, "ni": l.netIncomeYr.0, "failedM": l.failedM.map(|x| x.0), "px": if m % 12.0 == 0.0 { v(&l.px) } else { Value::Null }, "cb": if m % 12.0 == 0.0 { v(&l.classBook) } else { Value::Null } })).collect()));
        o.insert("creditBook".into(), v(&s.creditBook)); o.insert("bankApp".into(), v(&s.bankApp));
        o.insert("fcl".into(), json!(s.bankFcls.iter().flatten().count()));
        // loans
        let mut orig: Vec<Value> = vec![]; let (mut n, mut bal, mut val, mut arr) = (0, 0.0, 0.0, 0); let mut ltvs = vec![]; let mut rates = vec![]; let mut dscr = vec![]; let mut st: std::collections::BTreeMap<String, i32> = Default::default();
        if let Some(sl) = &s.streetLoans { for (_, l) in sl.0.iter() { n += 1; bal += l.balance.0; val += l.value.0; if l.arrearsMs.0 > 0.0 { arr += 1; } ltvs.push(l.balance.0 / l.value.0); rates.push(l.ratePct.0); dscr.push(l.noiYr.0 / (l.balance.0 * l.ratePct.0 / 100.0)); *st.entry(v(&l.status).as_str().unwrap_or("?").to_string()).or_default() += 1;
            if l.originM.0 == m { orig.push(json!([l.klass, l.balance.0, l.value.0, l.ratePct.0, l.noiYr.0, l.product, "S"])); } } }
        o.insert("sl".into(), json!({"n": n, "bal": bal, "val": val, "arr": arr, "ltv50": q(&mut ltvs, 0.5), "ltv90": q(&mut ltvs, 0.9), "ltv99": q(&mut ltvs, 0.99), "rate50": q(&mut rates, 0.5), "icr10": q(&mut dscr, 0.1), "icr50": q(&mut dscr, 0.5), "st": st}));
        let (mut n, mut bal, mut val, mut arr) = (0, 0.0, 0.0, 0); let mut ltvs = vec![]; let mut st: std::collections::BTreeMap<String, i32> = Default::default();
        if let Some(sl) = &s.cityLoans { for (_, l) in sl.0.iter() { n += 1; bal += l.balance.0; val += l.origValue.0; if l.arrearsMs.map_or(false, |x| x.0 > 0.0) { arr += 1; } ltvs.push(l.balance.0 / l.origValue.0); *st.entry(v(&l.status).as_str().unwrap_or("?").to_string()).or_default() += 1;
            if l.originM.0 == m { orig.push(json!([l.klass, l.balance.0, l.origValue.0, l.ratePct.0, 0, l.product, "C"])); } } }
        o.insert("cl".into(), json!({"n": n, "bal": bal, "val": val, "arr": arr, "ltv50": q(&mut ltvs, 0.5), "ltv90": q(&mut ltvs, 0.9), "st": st}));
        o.insert("orig".into(), Value::Array(orig));
        // jobs
        o.insert("broke".into(), Value::Array(s.cityJobs.iter().flatten().filter(|j| j.startM.0 == m).map(|j| json!({"bbl": j.bbl, "sf": j.sf.0, "fl": j.floors.0, "mix": v(&j.mix), "p": j.product, "yoc": v(&j.yoc), "cost": v(&j.cost), "debt": v(&j.commitment), "firm": j.firmId, "b": j.builderId, "merch": j.merchant.is_some(), "due": j.deliverM.0, "gl": j.groundLease})).collect()));
        o.insert("jobsN".into(), json!(s.cityJobs.iter().flatten().count()));
        o.insert("orphans".into(), json!(s.cityJobs.iter().flatten().filter(|j| j.orphaned == Some(true)).count()));
        o.insert("mlog".into(), Value::Array(e.merchantLog.iter().flatten().map(|x| v(x)).filter(|x| x["m"].as_f64() == Some(m)).collect()));
        // builders
        if let Some(bs) = &s.builders { o.insert("builders".into(), json!({"live": bs.iter().filter(|b| b.failedM.is_none()).count(), "cap": bs.iter().filter(|b| b.failedM.is_none()).map(|b| b.capital.0).sum::<f64>(), "born": bs.iter().filter(|b| b.bornM.0 == m).count(), "failed": bs.iter().filter(|b| b.failedM.map_or(false, |x| x.0 == m)).map(|b| v(b)).collect::<Vec<_>>()})); }
        // firms
        let live: Vec<&Rival> = s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none() && r.takenOverBy.is_none()).collect();
        o.insert("firms".into(), json!({"n": live.len(), "all": s.rivals.len(), "cash": live.iter().map(|r| r.cash.0).sum::<f64>(), "debt": live.iter().map(|r| r.debt.0).sum::<f64>(), "aum": live.iter().map(|r| r.aum.map_or(0.0, |x| x.0)).sum::<f64>(), "deeds": live.iter().map(|r| r.bbls.len()).sum::<usize>(), "stress": live.iter().filter(|r| r.stressMs.map_or(false, |x| x.0 > 0.0)).count(),
            "born": s.rivals.iter().filter(|r| r.bornM.0 == m).map(|r| json!([r.id, r.name, v(&r.capital)])).collect::<Vec<_>>(),
            "failed": s.rivals.iter().filter(|r| r.failedM.map_or(false, |x| x.0 == m)).map(|r| json!([r.id, r.name, v(&r.capital), v(&r.endReason), r.bornM.0, v(&r.peakEq)])).collect::<Vec<_>>()}));
        if m % 12.0 == 0.0 { o.insert("firmRows".into(), Value::Array(live.iter().map(|r| json!({"id": r.id, "name": r.name, "cap": v(&r.capital), "born": r.bornM.0, "cash": r.cash.0, "debt": r.debt.0, "aum": v(&r.aum), "n": r.bbls.len(), "stress": v(&r.stressMs), "uncalled": v(&r.uncalled), "fund": v(&r.fundSize), "ltvT": r.targetLtv.0, "occ": v(&r.occ), "noi": v(&r.markNoi), "tax": v(&r.taxPaid), "dist": v(&r.distributed), "rec": r.record.as_ref().map(|x| json!([x.nav.0, x.fIn.0, x.fOut.0, x.idx.0, x.openM.0]))})).collect())); }
        o.insert("flog".into(), Value::Array(s.firmLog.iter().flatten().filter(|x| x.m.0 == m).map(|x| json!([x.firmId, v(&x.kind), x.text, x.bbl])).collect()));
        o.insert("fails".into(), Value::Array(s.bankFails.iter().flatten().filter(|x| x.m.0 == m).map(|x| v(x)).collect()));
        o.insert("deliv".into(), json!(s.cityBuilt.len())); o.insert("demo".into(), v(&s.demolished)); o.insert("psa".into(), json!(s.psaTape.iter().flatten().count()));
        o.insert("cash".into(), json!(s.cash.0));
        writeln!(f, "{}", Value::Object(o)).map_err(|e| e.to_string())
    }).unwrap();
}
