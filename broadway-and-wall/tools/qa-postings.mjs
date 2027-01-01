// THE MONEY POSTINGS the audit reads (test/money-audit.mjs), one row per place the engine moves a tracked balance:
// [file, the engine's own line, legs]. qa-observer.mjs writes them in front of that line in the disposable QA copy, and
// refuses to build when the line is not there exactly once. A leg says whose balance, which one, what for, who was on
// the other side and how much, from the terms of the deal. Never from the change in the balance: that is what is audited.
const at=(who)=>`&format!("rival:{}",${who}.id)`;
const R=(i)=>at(`s.rivals[${i}]`), r=at("r");
const holder=(id)=>`&format!("holder:{}",${id})`, bank=(name)=>`&format!("bank:{}",${name})`;
const lit=(x)=>x.startsWith("&")?x:JSON.stringify(x);
/** [owner, balance, category, other side, amount, deed] */
export const post=([a,f,cat,cp,d,deed='""'])=>`crate::journal::post(${lit(a)},"${f}","${cat}",${lit(cp)},${d},${deed});`;
const LP="x:investors", FEES="x:fees";

export const POSTINGS=[
 // ---- firms born, funded and closed
 ["founders","s.rivals.push(r);",[[r,"cash","raise",LP,"r.cash.0"]],"all"],
 ["heirfirm","s.rivals.push(firm);",[[at("firm"),"cash","raise",LP,"firm.cash.0"]]],
 ["firmentry","fn push_rival(s: &mut GameState, v: serde_json::Value) -> usize {",[],"after",
  `{ let r: Rival=serde_json::from_value(v.clone()).unwrap();
     ${post([r,"cash","raise",LP,"r.cash.0"])} ${post([r,"uncalled","commit",LP,"r.uncalled.map_or(0.0,|v|v.0)"])} }`],
 ["firmentry","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + (equity - uncalled));",[[R("i"),"cash","raise",LP,"equity-uncalled"]]],
 ["firmentry","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + take);",[[R("i"),"cash","raise",LP,"take"]]],
 // a competitor's deal pays its investors out of its rent and its refinancing
 ["dealcash","r.cash = JsNum(r.cash.0 - to_them);",[[r,"cash","jvShare","x:partners","-to_them","&bbl"]]],
 ["workout","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + got);",[[R("i"),"cash","call",LP,"got"]]],
 ["workout","s.rivals[i].uncalled = Some(JsNum(round(unc - from_uncalled)));",[[R("i"),"uncalled","call",LP,"round(unc-from_uncalled)-unc"]]],
 ["founders","bm.capital = JsNum(bm.capital.0 - free);",[["&format!(\"builder:{}\",bm.id)","capital","founding","x:founders","-free"]]],
 ["founders","r.cash = JsNum(0.0); r.uncalled = Some(JsNum(0.0)); r.aum = Some(JsNum(0.0));",[
   [r,"cash","windUp","x:founders","-r.cash.0"],[r,"uncalled","release","x:founders","-r.uncalled.map_or(0.0,|v|v.0)"]]],
 ["payout","if empty { r.uncalled = Some(JsNum(0.0)); }",[[r,"uncalled","release",LP,"if empty {-r.uncalled.map_or(0.0,|v|v.0)} else {0.0}"]]],
 ["corporate","if empty && r.uncalled.map_or(0.0, |v| v.0) > 0.0 { r.uncalled = Some(JsNum(0.0)); }",[[r,"uncalled","release",LP,"if empty {-r.uncalled.map_or(0.0,|v|v.0)} else {0.0}"]]],
 // a family firm that keeps its buildings pays its debt and leaves the street
 ["corporate","x.cash = JsNum(x.cash.0 - x.debt.0);",[[at("x"),"cash","repay","x:credit","-x.debt.0"],[at("x"),"line","repay","x:facility","-x.lineBal.map_or(0.0,|v|v.0)"]]],
 ["corporate","x.debt = JsNum(0.0); x.cash = JsNum(0.0);",[
   [at("x"),"cash","windUp",LP,"-x.cash.0"],[at("x"),"uncalled","release",LP,"-x.uncalled.map_or(0.0,|v|v.0)"]]],

 // the contractors' capital and the city's opening reserve
 ["contractors","for &i in &live { let f = &mut b.firms[i]; f.cash = JsNum(tb::CAPITAL_YEARS * 12.0 * f.share.0 * cap * unit); }",[],"inline",
  `for &i in &live { let f = &mut b.firms[i]; ${post(["&format!(\"gc:{}\",f.id.0)","cash","opening","x:opening","tb::CAPITAL_YEARS*12.0*f.share.0*cap*unit-f.cash.0"])} f.cash = JsNum(tb::CAPITAL_YEARS * 12.0 * f.share.0 * cap * unit); }`],
 // (an older save's contractors stood behind the town's crews alone: the same backing a crew, on the region's)
 ["contractors","for &i in &live { let f = &mut b.firms[i]; f.cash = JsNum(f.cash.0 * cap / was); }",[],"inline",
  `for &i in &live { let f = &mut b.firms[i]; ${post(["&format!(\"gc:{}\",f.id.0)","cash","opening","x:opening","f.cash.0*(cap/was-1.0)"])} f.cash = JsNum(f.cash.0 * cap / was); }`],
 ["citygov","g.mayor.name = name;",[["city","cash","opening","x:opening","g.cash.0"]]],

 // ---- companies that change hands
 ["corporate","if let Some(l) = s.cityLoans.as_mut() { for (_, x) in l.0.iter_mut() { if x.obligorId == fid { x.obligorId = tid.clone(); } } }",[],"before",
  `for (_, x) in s.cityLoans.iter().flat_map(|l| l.0.iter()) { if x.obligorId == fid {
     ${post(['&format!("rival:{fid}")',"debt","assumed",'&format!("rival:{tid}")',"-x.balance.0","&x.bbl"])}
     ${post(['&format!("rival:{tid}")',"debt","assumed",'&format!("rival:{fid}")',"x.balance.0","&x.bbl"])} } }
   for j in s.cityJobs.iter().flatten() { if j.firmId.as_deref() == Some(fid.as_str()) { let d=j.debt.map_or(0.0,|v|v.0);
     ${post(['&format!("rival:{fid}")',"debt","assumed",'&format!("rival:{tid}")',"-d","&j.bbl"])}
     ${post(['&format!("rival:{tid}")',"debt","assumed",'&format!("rival:{fid}")',"d","&j.bbl"])} } }`],
 ["corporate","if lb > 0.0 { rivaldebt::add_to_line(s, to, lb); s.rivals[from].lineBal = Some(JsNum(0.0)); }",[
   ['&format!("rival:{fid}")',"line","assumed",'&format!("rival:{tid}")',"-lb"],['&format!("rival:{fid}")',"debt","assumed",'&format!("rival:{tid}")',"-lb"]]],
 ["corporate","s.rivals[into].cash = JsNum(s.rivals[into].cash.0 + fc);",[[R("into"),"cash","absorbed",R("from"),"fc"],[R("from"),"cash","absorbed",R("into"),"-fc"]]],
 ["corporate","if let Some(u) = s.rivals[from].uncalled { s.rivals[into].uncalled",[],"before",
  `{ let u=s.rivals[from].uncalled.map_or(0.0,|v|v.0); ${post([R("into"),"uncalled","absorbed",R("from"),"u"])} ${post([R("from"),"uncalled","absorbed",R("into"),"-u"])} }`],
 ["takeovers","s.rivals[ri].cash = JsNum(s.rivals[ri].cash.0 + (q.cash - price - fees));",[
   [R("ri"),"cash","takeover",R("ti"),"q.cash"],[R("ri"),"cash","takeoverPrice",LP,"-price"],[R("ri"),"cash","closing",FEES,"-(fees-q.early)"],[R("ri"),"cash","prepay","x:credit","-q.early"]]],
 ["takeovers","s.rivals[ri].cash = JsNum(s.rivals[ri].cash.0 - (new_fees + rest));",[
   [R("ri"),"cash","loanFee","x:credit","-new_fees"],[R("ri"),"cash","repay","x:credit","-rest"]]],
 ["takeovers","t.debt = JsNum(0.0); t.cash = JsNum(0.0);",[
   [at("t"),"cash","takeover",'&format!("rival:{rid}")',"-t.cash.0"],[at("t"),"uncalled","release",LP,"-t.uncalled.map_or(0.0,|v|v.0)"]]],

 // ---- building: the site, the works and the loan drawn for them
 ["orphans","r.cash = JsNum(r.cash.0 - wreck);",[[r,"cash","demolition","x:contractors","-wreck","&j.bbl"]]],
 // the lot's own loan repaid when its building's closes: from the new loan's first draw, the rest and the early charge in cash
 ["cityjobs","s.cityLoans.as_mut().unwrap().remove(bbl);",[],"before",
  `{ let a=${R("ri").slice(1)}; let old=format!("bank:{}",s.cityLoans.as_ref().unwrap().get(bbl).unwrap().lender);
     ${post(["&a","debt","constructionDraw",'&format!("bank:{lender}")',"first_draw","bbl"])}
     ${post(["&a","debt","refinanced","&old","-first_draw","bbl"])}
     ${post(["&a","cash","repay","&old","-own","bbl"])}
     ${post(["&a","cash","loanFee","&old","-early","bbl"])} }`],
 ["groundbreak","r.cash = JsNum(r.cash.0 - day_one);",[[r,"cash","construction","x:jobs","-day_one","bbl"]]],
 ["cityjobs","j.debt = Some(JsNum(o(j.debt, 0.0) + from_debt));\n            super::rivaldebt::sync_debt(s, ri);",[],"before",`{ let a=format!("rival:{}",j.firmId.as_deref().unwrap_or("")); ${post(["&a","debt","constructionDraw",'&format!("bank:{}",j.lender.as_deref().unwrap_or("?"))',"from_debt","&bbl"])} }`],
 ["cityjobs","j.debt = Some(JsNum(o(j.debt, 0.0) + cap));",[],"before",`{ let a=format!("rival:{}",j.firmId.as_deref().unwrap_or("")); ${post(["&a","debt","interestCapitalised",'&format!("bank:{}",j.lender.as_deref().unwrap_or("?"))',"cap","&bbl"])} }`],
 ["cityjobs","j.debt = Some(JsNum(o(j.debt, 0.0) + capitalised));",[],"before",`{ let a=format!("rival:{}",j.firmId.as_deref().unwrap_or("")); ${post(["&a","debt","interestCapitalised",'&format!("bank:{}",j.lender.as_deref().unwrap_or("?"))',"capitalised","&bbl"])} }`],
 // the letting budget the construction loan pays over on opening day, and the lender's fee the day it closes
 ["cityjobs","r.cash = JsNum(r.cash.0 + advance);",[[r,"cash","lettingBudget","x:builtLoan","advance"],[r,"debt","lettingBudget","x:builtLoan","advance"]]],
 ["cityjobs","r.cash = JsNum(r.cash.0 - points);",[[r,"cash","loanFee",FEES,"-points","bbl"]]],
 // the building opens: its construction loan becomes the mortgage, which is written at whole dollars
 ["deliveries","{ let j = &mut s.cityJobs.as_mut().unwrap()[i]; (j.debt, j.commitment) = (Some(JsNum(0.0)), None); }",[['&format!("rival:{firm_id}")',"debt","takeoutRounding","x:round","cdebt-s.cityJobs.as_ref().unwrap()[i].debt.map_or(0.0,|v|v.0)","bbl"]]],
 ["deliveries","b.capital = JsNum(round(b.capital.0 + result));",[['&format!("builder:{}",b.id)',"capital","schemeResult","x:build","round(b.capital.0+result)-b.capital.0"]]],
 ["orphans","(j.firmId.take().unwrap(), max(0.0, j.debt.replace(JsNum(0.0)).map_or(0.0, |v| v.0)), j.lender.clone(), j.share)",[],"before",
  `{ let a=format!("rival:{}",j.firmId.as_deref().unwrap_or("")); let d=max(0.0,j.debt.map_or(0.0,|v|v.0));
     ${post(["&a","debt","stalledSold",'&format!("bank:{}",j.lender.as_deref().unwrap_or("?"))',"-max(0.0,d-max(0.0,paid))","bbl"])} }`],
 // a foreclosure or a receiver's sale pays the construction lender first: that part of the loan is repaid, not lost
 ["maturities","super::orphans::release_frame(s, &bbl, to_lien);",[['&format!("rival:{id}")',"debt","stalledPaid","x:lender","-to_lien","&bbl"]]],
 ["portfolios","super::orphans::release_frame(s, b, share_of(b));",[],"before",
  `if let Some(id)=s.cityJobs.iter().flatten().find(|j|&j.bbl==b && j.groundLease!=Some(true)).and_then(|j|j.firmId.clone()).filter(|f|!f.is_empty()) {
     ${post(['&format!("rival:{id}")',"debt","stalledPaid","x:lender","-super::orphans::frame_lien(s,&id,b).min(max(0.0,share_of(b)))","b"])} }`],
 ["assembly","r.cash = JsNum(r.cash.0 - cost);",[[r,"cash","assembly",FEES,"-cost","&parent"]]],
 ["ownsites","r.cash = JsNum(r.cash.0 - cost);",[[r,"cash","capex","x:property","-cost","&x.bbl"]]],
 ["planning","if s.rivals[i].cash.0 >= case.against { s.rivals[i].cash.0 -= case.against; spend = Some(case.against); }",[[R("i"),"cash","counsel",FEES,"if s.rivals[i].cash.0>=case.against {-case.against} else {0.0}","&bbl"]]],
 ["streetmonth","if fee > 0.0 { s.rivals[lord].cash.0 -= fee;",[[R("lord"),"cash","leasing","x:brokers","-fee"]],"all"],
 // a deposit moves between the two at once, one way or the other
 ["firmreview","s.rivals[ri].cash = JsNum(s.rivals[ri].cash.0 - amt);",[[R("ri"),"cash","deposit",holder("holder"),"-amt"],[holder("holder"),"cash","deposit",R("ri"),"amt"]]],

 // ---- the loans: renewed, drawn, paid down, handed over
 ["maturities","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + surplus);",[[R("i"),"cash","foreclosureSurplus","x:market","surplus","&bbl"]]],
 ["maturities","if s.rivals[i].cash.0 >= fee {",[],"before",
  `{ let a=format!("rival:{}",s.rivals[i].id); let b=format!("bank:{}",s.cityLoans.as_ref().and_then(|l|l.get(&bbl)).map_or("?",|x|x.lender.as_str()));
     if s.rivals[i].cash.0>=fee { ${post(["&a","cash","loanFee","&b","-fee","&bbl"])} } else { ${post(["&a","debt","feeCapitalised","&b","fee","&bbl"])} } }`],
 ["maturities","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + (take - cost));",[[R("i"),"cash","draw",bank("row.lender"),"take","&bbl"],[R("i"),"cash","loanFee",bank("row.lender"),"-cost","&bbl"]]],
 ["maturities","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - gap);",[[R("i"),"cash","repay",bank("x.lender"),"-gap","&bbl"]],"all"],
 ["maturities","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - due);",[[R("i"),"cash","repay",bank("x.lender"),"-due","&bbl"]],"all"],
 ["maturities","rivaldebt::add_to_line(s, i, gap);",[[R("i"),"debt","movedToLine",bank("x.lender"),"-gap","&bbl"]]],
 ["maturities","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paid);",[[R("i"),"cash","repay",bank("desk"),"-down","&bbl"],[R("i"),"cash","loanFee",bank("desk"),"down-paid","&bbl"]]],
 // the next rate cap, bought when the last one runs out
 ["ratecap","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - cost);",[[R("i"),"cash","rateCap","x:hedge","-cost","&bbl"]]],
 ["maturities","let until = month + T::EXTENSION_M;",[[R("i"),"debt","feeCapitalised",bank("desk"),"bal-x.balance.0+down","&bbl"]]],
 ["auction","s.rivals[ri].cash = JsNum(s.rivals[ri].cash.0 + over);",[[R("ri"),"cash","foreclosureSurplus","x:market","over","&bbl"]]],
 // a payment missed goes back to the firm and onto the loan, with the default interest; made up later, it comes off both
 ["rivaldebt","r.cash = JsNum(r.cash.0 + miss);",[[r,"cash","missedPayment",bank("x.lender"),"miss","&x.bbl"]]],
 ["rivaldebt","row.balance = JsNum(row.balance.0 + (miss + penalty));",[[R("i"),"debt","missedPayment",bank("x.lender"),"miss","&x.bbl"],[R("i"),"debt","defaultInterest",bank("x.lender"),"penalty","&x.bbl"]]],
 ["rivaldebt","r.cash = JsNum(r.cash.0 - due);",[],"before",
  `{ let b=s.cityLoans.as_ref().and_then(|l|l.get(bbl)).map_or("x:lender".to_string(),|x|format!("bank:{}",x.lender)); ${post([r,"cash","repay","&b","-due","bbl"])} }`],
 ["rivaldebt","r.cash = JsNum(r.cash.0 - own);",[[r,"cash","shortfall",bank("lender"),"-own","bbl"]]],
 ["auction","if let Some(i) = ri { s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + excess); }",[],"before",`if let Some(i)=ri { ${post([R("i"),"cash","foreclosureSurplus","player","excess","&n.bbl"])} }`],

 ["rivaltests","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paid);",[],"before",
  `{ let b=s.cityLoans.as_ref().and_then(|l|l.get(bbl)).map_or("x:lender".to_string(),|x|format!("bank:{}",x.lender)); ${post([R("i"),"cash","repay","&b","-paid","bbl"])} }`],

 // ---- paper bought and sold
 ["paper","s.rivals[b].cash = JsNum(s.rivals[b].cash.0 - equity);",[[R("b"),"cash","notePurchase",bank("o.lender"),"-equity","&o.bbl"]]],
 ["paper","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paydown);",[[R("i"),"cash","notePaydown","player","-paydown","&n.bbl"]]],
 ["paper","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - px);",[[R("i"),"cash","notePurchase","player","-px","&n.bbl"]]],
 ["notesmonth","s.rivals[bi].cash = JsNum(s.rivals[bi].cash.0 - px);",[[R("bi"),"cash","notePurchase",bank("o.lender"),"-px","&o.bbl"]]],
 ["notesmonth","s.rivals[bi].cash = JsNum(s.rivals[bi].cash.0 - equity);",[[R("bi"),"cash","notePurchase",bank("o.lender"),"-equity","&o.bbl"]]],
 ["sellyourloan","s.rivals[bi].cash = crate::state::JsNum(s.rivals[bi].cash.0 - equity);",[[R("bi"),"cash","notePurchase",bank("bank"),"-equity","&w.bbl"]]],
 ["fund","{ let r = &mut s.rivals[fi]; r.cash = JsNum(r.cash.0 + got); }",[],"inline",
  `{ let r = &mut s.rivals[fi]; ${post([r,"cash","heldLoanPayment","player","got","&x.bbl"])} r.cash = JsNum(r.cash.0 + got); }`],
 ["fund","r.cash = JsNum(r.cash.0 + x.payoff.map_or(x.bal.0, |p| if p.0.is_nan() { x.bal.0 } else { p.0 }));",[[r,"cash","heldLoanRepaid","player","x.payoff.map_or(x.bal.0,|p| if p.0.is_nan() {x.bal.0} else {p.0})","&x.bbl"]]],
 ["playernotes","s.rivals[k].cash = JsNum(s.rivals[k].cash.0 - own);\n            rivaldebt::add_to_line(s, k, amt - own);",[[R("k"),"cash","noteRepaid","player","-own","&n.bbl"]]],
 ["playernotes","s.rivals[k].cash = JsNum(s.rivals[k].cash.0 - own);\n                rivaldebt::add_to_line(s, k, reinstate - own);",[[R("k"),"cash","noteArrears","player","-own","&n.bbl"]]],
 ["playernotes","tr.cash = JsNum(tr.cash.0 - price);",[[at("tr"),"cash","foreclosurePurchase",'&format!("rival:{}",rn.firmId)',"-face","&rn.bbl"],[at("tr"),"cash","foreclosurePurchase",'&format!("rival:{}",fr_id)',"-(price-face)","&rn.bbl"]]],
 ["playernotes","s.rivals[from] = fr;\n            rivaldebt::drop_deed(s, from, &rn.bbl);\n            {",[],"before","let fr_id=fr.id.clone();"],
 ["playernotes","s.rivals[to].cash = JsNum(s.rivals[to].cash.0 + face);",[[R("to"),"cash","heldLoanRepaid",R("t"),"face","&rn.bbl"]]],
 ["playernotes","s.rivals[from].cash = JsNum(s.rivals[from].cash.0 + surplus);",[[R("from"),"cash","foreclosureSurplus",R("t"),"surplus","&rn.bbl"]]],
 ["privatecredit","r.cash = JsNum(r.cash.0 + net_to_borrower);",[[r,"cash","draw","player","ask.face.0","&ask.bbl"],[r,"cash","loanFee","player","-points_cost","&ask.bbl"]]],
 ["privatecredit","s.rivals[li].cash = JsNum(s.rivals[li].cash.0 - net_to_you);",[[R("li"),"cash","privateLend","player","-net_to_you","&q.bbl"]]],
 // a loan that leaves the record: the lender has the building, or the loan was one the player wrote
 ["rivaldebt","s.cityLoans.as_mut().unwrap().remove(bbl);\n    sync_debt(s, i);\n    bal",[['&format!("rival:{id}")',"debt","deedLost","x:lender","-bal","bbl"]]],
 ["ledgerbook","for bbl in &gone { loans.remove(bbl); }",[],"before",
  `for bbl in &gone { let x=loans.get(bbl).unwrap(); ${post(['&format!("rival:{}",x.obligorId)',"debt","deedLost",bank("x.lender"),"-x.balance.0","bbl"])} }`],

 // a loan written for less than the buyer counted on: the rest is its own money
 ["buying","r.cash = JsNum(r.cash.0 - short);",[[r,"cash","draw","x:acquisitionLoan","-short","&bbl"]]],
 ["package","r.cash = JsNum(r.cash.0 - short);",[[r,"cash","draw","x:acquisitionLoan","-short","bbl"]]],
 // ---- buildings taken back, sold as packages, and what is left over
 ["portfolios","r.cash = JsNum(r.cash.0 + amt);",[[r,"cash","foreclosureSurplus","x:receiver","amt","bbl"]]],
 ["portfolios","cash.set(id, JsNum(was + amt));",[[holder("id"),"cash","foreclosureSurplus","x:receiver","amt","bbl"]]],
 ["portfolios","s.rivals[pv].cash = JsNum(s.rivals[pv].cash.0 + (share - relief - cost - penalty - theirs));",[
   [R("pv"),"cash","jvShare","x:partners","-theirs","b"],
   [R("pv"),"cash","sale",R("w"),"share","b"],[R("pv"),"cash","notePayoff","x:credit","-relief","b"],[R("pv"),"cash","closing",FEES,"-cost","b"],[R("pv"),"cash","prepay","x:credit","-penalty","b"],[R("w"),"cash","purchase",R("pv"),"-share","b"]]],
 ["../actions/portfolio","s.rivals[wi].cash = JsNum(s.rivals[wi].cash.0 - (fin_equity + closing));",[
   [R("wi"),"cash","purchase","player","-price"],[R("wi"),"cash","draw","x:acquisitionLoan","fin_debt"],[R("wi"),"cash","closing",FEES,"-closing"]]],
 // ---- closings: the buyer named to the seller's side (journal.rs begin_close), and its own payment booked beside it
 ["orphans","if !held && s.holdings.get(&j.bbl).is_none()",[],"before",
  `let qa_owner=s.rivals.iter().position(|r| r.bbls.iter().any(|b| *b == j.bbl));
   let mut qa_payee=super::buying::seller_key(s,&j.bbl,qa_owner); let qa_buyer=format!("rival:{}",s.rivals[t].id); crate::journal::begin_close(qa_buyer,&j.bbl);`],
 ["orphans","super::transfer::owner_sells(s, p, &j.bbl, price);",[],"inline","qa_payee=super::transfer::owner_sells(s, p, &j.bbl, price);"],
 ["orphans","r.cash = JsNum(r.cash.0 - price);",[[r,"cash","purchase","&qa_payee","-price","&j.bbl"]]],
 ["orphans","super::transfer::transfer_deed(s, &town, &j.bbl, t, price, true, Some(&rec_j), memo);",[],"after","crate::journal::end_close();"],
 ["orphans","jm.orphaned = Some(false);\n        jm.firmId = Some(taker_id);",[],"before",
  `{ let d=jm.debt.map_or(0.0,|v|v.0); let from=jm.firmId.as_ref().map_or("x:orphan".to_string(),|id|format!("rival:{id}")); let to=format!("rival:{taker_id}");
     if from!="x:orphan" { ${post(["&from","debt","assumed","&to","-d","&j.bbl"])} } ${post(["&to","debt","assumed","&from","d","&j.bbl"])} }`],
 // a building site: each owner is paid for its own lot, by the firm's cheque
 ["landclose","transfer::owner_sells(s, p, &pl.bbl, max(0.0, owed - others));",[],"inline",
  `{ let qa_buyer=format!("rival:{}",s.rivals[fi].id); crate::journal::begin_close(qa_buyer.clone(),&pl.bbl); let qa_payee=transfer::owner_sells(s, p, &pl.bbl, max(0.0, owed - others));
     ${post(["&qa_buyer","cash","purchase","&qa_payee","-(owed-others)","&pl.bbl"])} crate::journal::end_close(); ${post(["&qa_buyer","cash","legal",FEES,"-round(folded.legal)","&pl.bbl"])} }`],
 ["landclose","for (k, px) in &folded.lots { transfer::owner_sells(s, p, k, round(*px)); }",[],"inline",
  `for (k, px) in &folded.lots { let qa_buyer=format!("rival:{}",s.rivals[fi].id); crate::journal::begin_close(qa_buyer.clone(),k); let qa_payee=transfer::owner_sells(s, p, k, round(*px));
     ${post(["&qa_buyer","cash","purchase","&qa_payee","-round(*px)","k"])} crate::journal::end_close(); }`],
 // a package: each firm in it is paid its deed's share; a receiver, a desk or you are paid the rest
 ["portfolios","let share_of = |b: &str| shares.iter().find(|x| x.0 == b).map_or(0.0, |x| x.1);",[],"after","let mut qa_firms=0.0;"],
 ["portfolios","let relief = super::rivaldebt::settle_sale(s, pv, b, share, cost + early + theirs);",[],"before","qa_firms+=share;"],
 ["portfolios","s.rivals[w].cash = JsNum(s.rivals[w].cash.0 - win_eq);",[],"before",
  `{ let to=if pf.player==Some(true) {"player"} else {"x:receiver"}; ${post([R("w"),"cash","purchase","&to","-(ask-qa_firms)"])} ${post([R("w"),"cash","draw","x:acquisitionLoan","win_debt"])}
     ${post([R("w"),"cash","closing",FEES,"-(win_eq-(ask-win_debt))"])} }`],
 // you buy: from a firm, or from a private owner
 ["../actions/purchase","crate::month::transfer::firm_sells(n, &town, i, bbl, price, false, Some(&rec), &mut memo);",[],"inline",
  `let qa_to=format!("rival:{}",n.rivals[i].id); crate::journal::begin_close("player".into(),bbl); ${post(["player","cash","purchase","&qa_to","-price","bbl"])}
   crate::month::transfer::firm_sells(n, &town, i, bbl, price, false, Some(&rec), &mut memo); crate::journal::end_close();`],
 ["../actions/purchase","crate::month::transfer::owner_sells(n, p, bbl, price);",[],"inline",
  `crate::journal::begin_close("player".into(),bbl); let qa_to=crate::month::transfer::owner_sells(n, p, bbl, price); ${post(["player","cash","purchase","&qa_to","-price","bbl"])} crate::journal::end_close();`],
 // a private owner buys, from a firm, another owner, a receiver or you (privatebuyers.rs)
 ["privatebuyers",'if from == "x:owner" { transfer::owner_sells(s, p, &bbl, price); }',[],"inline",
  `let mut qa_payee=from.clone(); crate::journal::begin_close(format!("holder:{who}"),&bbl); if from == "x:owner" { qa_payee=transfer::owner_sells(s, p, &bbl, price); }
   if from == "player" { ${post(["player","cash","sale","x:unverifiedBuyer","price","&bbl"])} }`],
 ["privatebuyers","put_by(s, who, lent - price - costs - aside, None);",[[holder("who"),"cash","purchase","&qa_payee","-price","&bbl"]]],
 ["privatebuyers","put_by(s, who, lent - price - costs - aside, None);",[],"after",
  `crate::journal::end_close(); { let closing=closingcost::paid(s, price); let fee=costs-closing; let desk=sheet.as_ref().map_or("x:lender".to_string(),|l|format!("bank:{}",l.loan.lender));
     ${post([holder("who"),"cash","draw","&desk","lent","&bbl"])} ${post([holder("who"),"cash","closing",FEES,"-closing","&bbl"])} ${post([holder("who"),"cash","loanFee","&desk","-fee","&bbl"])} }`],
 // one private owner to another, or to a buyer the register meets for the first time: the new owner's mortgage and its
 // own people's money pay the price (streetLoans.ts, 2026-11-30)
 ["streetloans","(Some(o), _) => owner_closes(s, p, &mut snap, &lp, o, x.clone(), bbl, px),",[],"inline",
  `(Some(o), _) => { let qa_new=format!("holder:{}",h.id); let qa_old=format!("holder:{o}"); crate::journal::begin_close(qa_new.clone(),bbl);
     owner_closes(s, p, &mut snap, &lp, o, x.clone(), bbl, px); ${post(["&qa_new","cash","purchase","&qa_old","-max(0.0,round(px))","bbl"])} crate::journal::end_close(); }`],
 ["streetloans","let ltv = buyer_advance(s, h, dirt);",[],"before",
  `if old.is_none() { ${post([holder("h.id"),"cash","purchase","x:market","-max(0.0,round(px))","bbl"])} }
   ${post([holder("h.id"),"cash","equity","x:proprietors","max(0.0,round(px))","bbl"])}`],
 ["streetloans","let term = loan.maturityM.0 - loan.originM.0;\n            s.streetLoans.as_mut().unwrap().set(&d.bbl, loan);\n            rivaldebt::note_loan_closed(s, None, term);\n        }\n    }\n    // what each",[],"before",
  `${post([holder("loan.holderId"),"cash","draw",bank("loan.lender"),"loan.balance.0","&d.bbl"])} ${post([holder("loan.holderId"),"cash","equity","x:proprietors","-loan.balance.0","&d.bbl"])}`],
 ["streetloans","owner_closes(s, p, &mut snap, &lp, &id, x, &bbl, px);\n        }\n        s.streetDeedHolder",[],"before",
  `crate::journal::name_buyer(if s.merged.as_ref().and_then(|m|m.get(&bbl)).is_some_and(|v|!v.is_empty()) {"x:assembly"} else if s.civicLand.as_ref().is_some_and(|m|m.get(&bbl).is_some()) {"x:city"}
     else if s.holdings.get(&bbl).is_some() {"x:unrecorded:player"} else if s.rivals.iter().any(|r|r.bbls.iter().any(|b|*b==bbl)) {"x:unrecorded:firm"} else {"x:unrecorded"},&bbl);`],
 ["streetloans","owner_closes(s, p, &mut snap, &lp, &id, Some(x), &bbl, px);",[],"before",'crate::journal::name_buyer("x:assembly",&bbl);'],
 // a loan nobody lends on again, repaid by an owner that has the money
 ["streetloans","super::privatebuyers::spend(s, &x.holderId, x.balance.0);",[[holder("x.holderId"),"cash","repay",bank("x.lender"),"-x.balance.0","&x.bbl"]]],
 // more time from the lender: what it wants repaid, and its fee, from the owner's cash or onto the loan
 ["streetloans","super::privatebuyers::spend(s, &x.holderId, paid);",[
   [holder("x.holderId"),"cash","repay",bank("x.lender"),"-down","&x.bbl"],[holder("x.holderId"),"cash","loanFee",bank("x.lender"),"down-paid","&x.bbl"],
   [holder("x.holderId"),"debt","feeCapitalised",bank("x.lender"),"round(x.balance.0-down+if paid>down {0.0} else {fee})-x.balance.0+down","&x.bbl"]]],
 ["streetloans","s.holderCash.as_mut().unwrap().set(&x.holderId, JsNum(left));",[[holder("x.holderId"),"cash","rateCap","x:hedge","left-cash_of(s, &x.holderId)","&x.bbl"]]],
 ["streetloans","x.balance = JsNum(x.balance.0 + cap_cost);",[[holder("x.holderId"),"debt","feeCapitalised",bank("x.lender"),"cap_cost","&x.bbl"]]],
 ["streetloans","let loss_why = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == x.lender).and_then(|l| l.lossWhy);",[[holder("x.holderId"),"debt","foreclosure",bank("x.lender"),"-x.balance.0","&x.bbl"]]],
 ["streetloans","let net = price - firmplans::street_sale_cost(price, s);\n    if net < x.balance.0 {",[[holder("x.holderId"),"debt","retiredUnpaid",bank("x.lender"),"-x.balance.0","&x.bbl"]]],
 // your fund closes: its investors' first cheque and yours, and what they still owe it
 ["fundraise","s.fund = Some(crate::state::Nullable::Val(f));",[["fund","cash","call","x:subscribers","lp_called0"],["fund","cash","call","player","gp_called0"],
   ["player","cash","call","fund","-gp_called0"],["fund","uncalled","commit","x:subscribers","lp_commit-lp_called0"]]],
 // ---- private owners
 ["streetloans","x.balance = JsNum(x.balance.0 + penalty);",[[holder("id"),"debt","defaultInterest",bank("x.lender"),"penalty","&x.bbl"]]],
 ["holderevents","super::privatebuyers::spend(s, &id, pay);",[[holder("id"),"cash","partnerNote","x:proprietors","-pay"]]],
 ["holderevents","super::privatebuyers::spend(s, &h.id, from_cash);",[[holder("h.id"),"cash","buyout","x:proprietors","-from_cash"]]],
 ["heirfirm","s.rivals[fi].cash = JsNum(s.rivals[fi].cash.0 + cash);",[[R("fi"),"cash","inheritance",holder("holder_id"),"cash"],[holder("holder_id"),"cash","inheritance",R("fi"),"-cash"]]],
 ["heirfirm","assumed += x.balance.0;",[['&format!("rival:{firm_id}")',"debt","assumed",holder("holder_id"),"x.balance.0","bbl"],[holder("holder_id"),"debt","assumed",'&format!("rival:{firm_id}")',"-x.balance.0","bbl"]]],
 ["talks","if let Some(r) = s.rivals.iter_mut().find(|r| r.bbls.iter().any(|b| b == &t.bbl)) { r.cash = JsNum(r.cash.0 + dep); return; }",[],"before",`if let Some(r) = s.rivals.iter().find(|r| r.bbls.iter().any(|b| b == &t.bbl)) { ${post([r,"cash","forfeit","player","dep","&t.bbl"])} }`],
 ["talks","cash.set(id, JsNum(v));",[[holder("id"),"cash","forfeit","player","v-cash.get(id).map_or(0.0,|v|v.0)"]]],
 ["listings","cash.set(holder_id, JsNum(round(c0 + add - cost)));",[
   [holder("holder_id"),"cash","draw",bank("q.lender"),"add","&d.0"],[holder("holder_id"),"cash","loanFee",bank("q.lender"),"-cost","&d.0"],[holder("holder_id"),"cash","round","x:round","round(c0+add-cost)-(c0+add-cost)","&d.0"]]],
 // a desk that reopens with new owners' money
 ["lenders","l.capital = JsNum(round(max(l.book.0 * cr, capital_floor(&l.name, kind, price_level)) * 1.15));",[[bank("l.name"),"capital","recap","x:newOwners","round(max(l.book.0*cr,capital_floor(&l.name,kind,price_level))*1.15)-l.capital.0"]]],
];
