// Only used for --qa. Match each posting site exactly once or refuse to build.
// The source checkout is never written. Cargo builds the disposable crate.
//   node tools/qa-observer.mjs      is every posting site still there? (CI's smoke job; nothing is written)
import {existsSync,readFileSync,readdirSync,rmSync,writeFileSync,mkdirSync} from "node:fs";
import {dirname,join,normalize} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {POSTINGS,post} from "./qa-postings.mjs";
/** Every item of a module made public, in the disposable copy only, so a fixture can call the engine's own function
 * instead of keeping a second version of it. Visibility changes no arithmetic (worker-determinism compares the QA
 * month with the shipped one byte for byte). */
export function openUp(code){
 let inside="";
 return code.split("\n").map(line=>{
   if(/^}/.test(line)) inside="";
   else if(/^impl\b/.test(line)) inside=/\bfor\b/.test(line.replace(/for<[^>]*>/g,""))?"":"impl";
   else if(/^(?:pub(?:\([^)]*\))? )?struct \w+(?:<[^>]*>)? \{\s*$/.test(line)) inside="struct";
   const top=line.match(/^(?:pub(?:\([^)]*\))? )?((?:const |unsafe |async )*fn |struct |enum |const |static |type |mod |trait )(.*)$/);
   if(top) return "pub "+top[1]+top[2];
   if(inside==="impl") return line.replace(/^    (?:pub(?:\([^)]*\))? )?((?:const |unsafe )*fn |const )/,"    pub $1");
   if(inside==="struct") return line.replace(/^    (?:pub(?:\([^)]*\))? )?(\w+): /,"    pub $1: ");
   return line;
 }).join("\n");
}
/** Files whose `cash`/`capital` belong to nobody the audit tracks: tenants, households, the statement of a deal. */
const UNTRACKED=new Set(["tenant.rs","economy.rs","households.rs","mark.rs"]);
/** Wrap each assignment to a tracked balance so it reports what it moved and where it stands (journal.rs `wrote`).
 * `original` is the untouched source: the site is its line there. */
const TRACKED=/(^\s*|[;{}]\s*)((?:s|cur|n)\.rivals\[\w+\]|(?!s\.|n\.|cur\.)[a-z]\w*)\.(cash|uncalled|lineBal|capital)(\.0)? ([-+]?=) ([^;]+);/g;
const HOLDER=/(^\s*|[;{}]\s*)(cash|s\.holderCash(?:\.as_mut\(\)\.unwrap\(\)|\.get_or_insert_with\(JsMap::new\)))\.set\(([^,]+), (JsNum\(.*?\))\);/g;
export function traceWrites(name,code,original){
 const used=new Set(), lines=original.split("\n");
 const site=stmt=>{const i=lines.findIndex((l,k)=>l.includes(stmt)&&!used.has(k+stmt)); used.add(i+stmt); return `${name}:${i<0?"?":i+1}`;};
 return code.split("\n").map(line=>/^\s*\/\//.test(line)?line:line
   .replace(TRACKED,(all,pre,o,f,z,op,v)=>{if(f==="capital"&&v.startsWith("Some(")) return all;   // a firm's kind of money, not a balance
     const stmt=all.slice(pre.length); return `${pre}{ let qa_was=crate::journal::Balance::amount(&${o}.${f}); ${stmt} let qa_by=crate::journal::Balance::amount(&${o}.${f})-qa_was; crate::journal::wrote(crate::journal::Account::key(&${o}),"${f}",qa_by,"${site(stmt)}"); }`;})
   .replace(HOLDER,(all,pre,o,k,v)=>`${pre}{ let qa_to=${v}; let qa_k=(${k}).to_string(); let qa_was=${o}.get(&qa_k).map_or(0.0,|v|v.0); ${o}.set(&qa_k, qa_to); crate::journal::wrote(format!("holder:{}",qa_k),"cash",qa_to.0-qa_was,"${site(all.slice(pre.length))}"); }`)).join("\n");
}
export function prepareQA(app,root,write=true){
 const source=join(app,"engine-rs"), dest=join(root,"engine-rs");
 // Edited in memory and written only where the text differs, so cargo sees an unchanged crate as unchanged and a new
 // reader in test/qa.rs costs one link, not a second build of the engine.
 const files=new Map();
 const take=(from,to)=>files.set(to,readFileSync(from,"utf8"));
 const walk=(from,to)=>{for(const e of readdirSync(from,{withFileTypes:true})) e.isDirectory()?walk(join(from,e.name),join(to,e.name)):take(join(from,e.name),join(to,e.name));};
 walk(join(source,"src"),join(dest,"src"));
 for(const name of ["tests/regress.rs","Cargo.toml","Cargo.lock","rust-toolchain.toml"]) take(join(source,name),join(dest,name));
 take(join(app,"src/data/peerCities.json"),join(root,"src/data/peerCities.json"));
 take(join(app,"test/journal.rs"),join(dest,"src/journal.rs"));
 const lib=join(dest,"src/lib.rs");
 files.set(lib,files.get(lib)+"\npub mod journal;\n");
 const source_=new Map(files);
 const get=path=>{const text=files.get(normalize(path)); if(text===undefined) throw Error("no such engine file "+path); return text;};
 const moved=[];
 const there=(file,anchor,n,ok)=>{ if(!ok) moved.push(`  engine-rs/src/month/${file}.rs, found ${n} times: ${anchor}`); return ok; };
 function edit(file,anchor,added,replace=false){
   const path=normalize(join(dest,"src/month",file+".rs")), code=get(path), n=code.split(anchor).length-1;
   if(!there(file,anchor,n,n===1)) return;
   files.set(path,code.replace(anchor,()=>added+(replace?"":"\n"+anchor)));
 }
 edit("streetloans","let (interest, amort) = svc[j];",`
   let who=format!("holder:{}",id); let bank=format!("bank:{}",x.lender);
   if missed[j] {
      crate::journal::post(&who,"debt","capitalizedInterest",&bank,round(x.balance.0+svc[j].0)-x.balance.0,&x.bbl);
   } else {
      crate::journal::post(&who,"cash","interest",&bank,-svc[j].0,&x.bbl);
      crate::journal::post(&who,"cash","amort",&bank,-svc[j].1,&x.bbl);
      crate::journal::post(&who,"debt","principalRounding",&bank,max(0.0,round(x.balance.0-svc[j].1))-x.balance.0+svc[j].1,&x.bbl);
   }`);
 edit("streetloans","s.holderCash.as_mut().unwrap().set(id, JsNum(round(max(0.0, min(c, cap)))));",`
   let who=format!("holder:{}",id);
   crate::journal::post(&who,"cash","operations","x:property",flow.map_or(0.0,|f|f.0/12.0),"");
   crate::journal::post(&who,"cash","rateCap","x:hedge",-caps,"");
   crate::journal::post(&who,"cash","ownerDraw","x:proprietors",min(c,cap)-c,"");
   crate::journal::post(&who,"cash","ownerFunds","x:proprietors",max(0.0,min(c,cap))-min(c,cap),"");
   crate::journal::post(&who,"cash","round","x:round",round(max(0.0,min(c,cap)))-max(0.0,min(c,cap)),"");`);
 // a deposit handed back that its owner has taken home since: its own people pay in what the account lacks
 edit("firmreview","cash.set(holder, JsNum(max(0.0, round(was + amt))));",`
   crate::journal::post(&format!("holder:{}",holder),"cash","ownerFunds","x:proprietors",max(0.0,round(was+amt))-(was+amt),"");`);
 edit("streetloans","                spend(s, &x.holderId, gap);",`
   crate::journal::post(&format!("holder:{}",x.holderId),"cash","repay",&format!("bank:{}",x.lender),-gap,&x.bbl);`);
 edit("streetloans","payoff = min(x.balance.0, px - costs);",`
   let paid=min(x.balance.0,px-costs);
   let bank=format!("bank:{}",x.lender); let who=format!("holder:{}",seller_id);
   crate::journal::post(&who,"cash","notePayoff",&bank,-paid,bbl);
   crate::journal::post(&who,"debt","shortSale",&bank,paid-x.balance.0,bbl);`);
 edit("streetloans","cash.set(seller_id, JsNum(round(was + px - costs - payoff - penalty - tax)));",`
   for (cat,cp,d) in [("sale","x:unverifiedBuyer",px),("closing","x:fees",-costs),("prepay","x:lender",-penalty),("tax","x:tax",-tax)] {
     crate::journal::post(&format!("holder:{}",seller_id),"cash",cat,cp,d,bbl);
   }`);
 edit("rivalbook","s.rivals[i].cash = JsNum(cash0 + moved);",`
   let who=format!("rival:{}",id);
   for (cat,d) in [("operations",mk.cash/12.0),("deposit",on_deposit),("round",moved-(mk.cash/12.0-interest-amort+on_deposit))] {
     crate::journal::post(&who,"cash",cat,"x:operations",d,"");
   }
   let mut coupon=0.0;
   for x in super::firmbills::rows_of(s,&id) {
     let bank=format!("bank:{}",x.lender);
     let amt=x.balance.0*x.ratePct.0/100.0/12.0;
     coupon+=amt;
     crate::journal::post(&who,"cash","interest",&bank,-amt,&x.bbl);
     crate::journal::post(&who,"cash","amort",&bank,-super::firmbills::row_principal(x,s.month.0,x.ratePct.0),&x.bbl);
   }
   crate::journal::post(&who,"cash","lineInterest","x:facility",coupon-interest,"");`);
 for(const [file,anchor,cat,d,cp] of [
   ["firmend","r.cash = JsNum(r.cash.0 - ga_mo);","overhead","-ga_mo","payroll"],
   ["firmend","r.cash = JsNum(r.cash.0 - tax);","tax","-tax","tax"],
   ["cityjobs","r.cash = JsNum(r.cash.0 + lp);","call","lp","investors"],
   ["cityjobs","r.cash = JsNum(r.cash.0 - (spend + carry));","construction","-(spend+carry)","jobs"],
   ["cityjobs","r.cash = JsNum(r.cash.0 - cash_need);","construction","-cash_need","jobs"],
   ["cityjobs","r.cash = JsNum(r.cash.0 - cash_interest);","carry","-cash_interest","jobs"],
   ["assetmgmt","r.cash = JsNum(r.cash.0 - bill);","capex","-bill","property"],
   ["rivaldebt","r.cash = JsNum(r.cash.0 + draw);","draw","draw","facility"]
 ]) edit(file,anchor,`crate::journal::post(&format!("rival:{}",r.id),"cash","${cat}","x:${cp}",${d},"");`);
 edit("contractors","f.cash.0 += profit * unit;",`
   let who=format!("gc:{}",f.id.0);
   crate::journal::post(&who,"cash","construction","x:jobs",booked_of(&work,f.id.0).unwrap_or(0.0)*unit,"");
   crate::journal::post(&who,"cash","maintenance","x:property",tb::MAINT_NET*f.share.0*crew_steady*unit,"");`);
 edit("lenders","l.capital = JsNum(round(l.capital.0 + net + losses));",`
   let who=format!("bank:{}",l.name);
   for (cat,cp,d) in [("interest","x:loanBook",interest),("funding","x:funders",-funding),("otherLoans","x:credit",-others),("opex","x:overhead",-opex),("tax","x:tax",net-pre),("round","x:round",round(l.capital.0+net+losses)-(l.capital.0+net+losses))] {
      crate::journal::post(&who,"capital",cat,cp,d,"");
   }`);
 edit("lenders","l.capital = JsNum(l.capital.0 - div);",'crate::journal::post(&format!("bank:{}",l.name),"capital","dividend","x:equity",-div,"");');
 edit("lenders","l.capital = JsNum(l.capital.0 + want);",'crate::journal::post(&format!("bank:{}",l.name),"capital","call","x:parent",want,"");');
 edit("fund","f.cash = JsNum(f.cash.0 + amt);",`
   // the sponsor's side is the player's cash, which conserve reconciles together with the fund's
   if kind!="dist" {crate::journal::post("fund","cash",kind,match kind {"call"|"buyIn"=>"x:subscribers","purchase"|"sale"|"build"=>"x:market","deposit"=>"x:tenants","interest"=>"x:bank","unpaid"=>"x:creditors","escrow"=>"x:escrow",_=>"x:sponsor"},amt,"");}`);
 edit("fund",'move_fund_cash(f, -want, "dist");',`
   crate::journal::post("fund","cash","dist","player",-w.to_gp-w.promote,"");
   crate::journal::post("fund","cash","dist","x:LP",-w.to_lp,"");`);
 // the cents a closing fund's whole-dollar payouts leave, or are short of: its investors' (settle_fund)
 edit("fund",'move_fund_cash(fm(s), -cents, "dist");','crate::journal::post("fund","cash","dist","x:LP",-cents,"");');
 edit("fund","s.cash = JsNum(s.cash.0 - give);",'crate::journal::post("player","cash","dist","x:LP",-give,"");');
 edit("fund","s.cash = JsNum(s.cash.0 + (w.promote + w.to_gp));",'crate::journal::post("player","cash","dist","fund",w.promote+w.to_gp,"");');
 edit("citygov","g.cash.0 += face;",'crate::journal::post("city","cash","borrow","x:bondholders",face,"");');
 edit("citygov","g.cash.0 -= face;",'crate::journal::post("city","cash","maturity","x:bondholders",-face,"");');
 edit("citygov","g.cash.0 += rev_total(&l.rev) - spend_total(&l.spend);",`
    let r=&l.rev; let x=&l.spend;
    for (cat,d) in [("property",r.property.0),("payroll",r.payroll.0),("sales",r.sales.0),("transfer",r.transfer.0),("fees",r.fees.0),("aid",r.aid.0),("deposit",r.interest.0),("services",-x.services.0),("schools",-x.schools.0),("pensions",-x.pensions.0),("interest",-x.interest.0),("capital",-x.capital.0)] {
        crate::journal::post("city","cash",cat,"x:budget",d,"");
    }`);
 edit("rivalbook","x.balance = JsNum(max(0.0, round(x.balance.0 - p)));",`
   crate::journal::post(&format!("rival:{}",id),"debt","principalRounding",&format!("bank:{}",x.lender),max(0.0,round(x.balance.0-p))-x.balance.0+p,&x.bbl);`);
 edit("rivaldebt","r.lineBal = Some(JsNum(r.lineBal.map_or(0.0, |v| v.0) + draw));",'crate::journal::post(&format!("rival:{}",r.id),"line","draw","x:facility",draw,"");');
 edit("rivaldebt","r.lineBal = Some(JsNum(lb - from_line));",'crate::journal::post(&format!("rival:{}",r.id),"line","repay","x:facility",-from_line,"");');
 edit("deadfirm","r.cash = JsNum(r.cash.0 - from_line);",`
   for f in ["cash","line"] { crate::journal::post(&format!("rival:{}",r.id),f,"repay","x:facility",-from_line,""); }`);
 edit("deadfirm","r.cash = JsNum(r.cash.0 - amt);",'crate::journal::post(&format!("rival:{}",r.id),"cash","estate",&format!("bank:{}",name),-amt,"");');
 for(const [file,sign,d,cat] of [["deadfirm","+","amt","recovery"],["rivaldebt","-","borne","loss"]]){
   const term="if l.kind == LenderKind::Bank { "+d+" * T::BANK_CRE_SHARE } else { "+d+" }";
   edit(file,"l.capital = JsNum(round(l.capital.0 "+sign+" "+term+"));",`
      let exposure=${term};
      let expected=round(l.capital.0 ${sign} exposure);
      crate::journal::post(&format!("bank:{}",l.name),"capital","${cat}","x:credit",expected-l.capital.0,"");`);
 }
 edit("firmentry","r.uncalled = Some(JsNum(max(0.0, r.uncalled.map_or(0.0, |v| v.0)) + uncalled));",'crate::journal::post(&format!("rival:{}",r.id),"uncalled","commit","x:investors",uncalled,"");');
 edit("fund","f.cash = JsNum(f.cash.0 + amt);",'if kind=="call" { crate::journal::post("fund","uncalled","call","x:subscribers",-amt,""); }');
 edit("signing","s.cash = JsNum(s.cash.0 - adv);",'crate::journal::post("player","cash","protectiveAdvance","fund",-adv,"");');
 edit("fund","s.cash = JsNum(s.cash.0 + adv);",'crate::journal::post("player","cash","advRepay","fund",adv,"");');
 edit("lenders","if before > 0.0 { l.capital = JsNum(round(max(floor, l.capital.0 * after / before))); }",`
   if before>0.0 {
      let target=round(max(floor,l.capital.0*after/before));
      crate::journal::post(&format!("bank:{}",l.name),"capital","namedBookReset","x:bookConversion",target-l.capital.0,"");
   }`);
 edit("lenders","l.capital = JsNum(round(c + (l.book.0 * target - max(c, 0.0)) / 12.0 + max(0.0, -c) / 12.0));",`
   crate::journal::post(&format!("bank:{}",l.name),"capital","conduitRaise","x:equity",round(c+(l.book.0*target-max(c,0.0))/12.0+max(0.0,-c)/12.0)-c,"");`);
 edit("stress","let mut loss_by: Vec<(String, f64)> = Vec::new();",'let account=format!("rival:{}",s.rivals[i].id);');
 for(const [anchor,field] of [
   ["r.lineBal = Some(JsNum(lb - cut));","line"],
   ["x.balance = JsNum(x.balance.0 - cut);","row"],
   ["j.debt = Some(JsNum(j.debt.map_or(0.0, |v| v.0) - cut));","job"]
 ]) edit("stress",anchor,`
    crate::journal::post(&account,"debt","chargedOff",&format!("bank:{}",c.lender),-cut,c.bbl.as_deref().unwrap_or(""));
    ${field==="line"?'crate::journal::post(&account,"line","chargedOff",&format!("bank:{}",c.lender),-cut,"");':""}`);
 edit("firmend","r.cash = JsNum(0.0);",'crate::journal::post(&format!("rival:{}",r.id),"cash","dist","x:investors",-r.cash.0,"");');
 edit("firmend","r.uncalled = Some(JsNum(0.0));",'crate::journal::post(&format!("rival:{}",r.id),"uncalled","release","x:investors",-r.uncalled.unwrap().0,"");');
 edit("fund","f.uncalled = JsNum(0.0);",'crate::journal::post("fund","uncalled","release","x:subscribers",-f.uncalled.0,"");');
 edit("rivaldebt","r.lineBal = Some(JsNum(r.lineBal.map_or(0.0, |v| v.0) + amt));",'for f in ["line","debt"] {crate::journal::post(&format!("rival:{}",r.id),f,"nonCashLine","x:facility",amt,"");}');
 edit("rivaldebt","r.lineBal = Some(JsNum(max(0.0, r.lineBal.map_or(0.0, |v| v.0) - from_line)));",'crate::journal::post(&format!("rival:{}",r.id),"line","saleRelief","x:facility",-from_line,"");');
 for(const [file,anchor] of [["rivalsmonth","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paid);"],["payout","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paid);"]]){
    const path=normalize(join(dest,"src/month",file+".rs")), code=get(path), n=code.split(anchor).length-1;
    if(!there(file,anchor,n,n===(file==="payout"?2:1))) continue;
    files.set(path,code.replaceAll(anchor,'crate::journal::post(&format!("rival:{}",s.rivals[i].id),"cash","repay","x:credit",-paid,""); '+anchor));
 }
 edit("payout","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - out);",'crate::journal::post(&format!("rival:{}",s.rivals[i].id),"cash","dist","x:investors",-out,"");');
 // The buyer identifies the payee before the register is cleared. Seller
 // receipts come independently from owner_closes or firm_sells.
 edit("buying",'if payee_key == "x:owner" { transfer::owner_sells(s, p, &bbl, price); }',`
   crate::journal::begin_close(rk(&s.rivals[bi]),&bbl);
   let qa_payee=if payee_key=="x:owner" {
     transfer::owner_sells(s,p,&bbl,price)
   } else {payee_key.clone()};`,true);
 // ...and yours from here: the price of a deed of yours goes into your cash or your fund's at the sale (sales.rs accept_sale_offer)
 edit("buying","let sold = Town::new(s, p);",'if payee_key=="player" {crate::journal::post("player","cash","sale","x:unverifiedBuyer",price,&bbl);}');
 // A sale of yours tried on a copy before it is signed, or closed and found short, moved nothing: its legs go with it.
 const undo="crate::journal::journal_undo(qa_at[0],qa_at[1]);";
 edit("sales","let mut dv = super::streetmonth::DeskViews::new(p);\n    let px = super::sale::sale_proceeds_to_seller(","let qa_at=crate::journal::journal_mark();");
 edit("sales","if let Err(e) = super::credit::settle_short(s, p, before.cash.0) { *s = before; return Err(e); }",
   `if let Err(e) = super::credit::settle_short(s, p, before.cash.0) { *s = before; ${undo} return Err(e); }`,true);
 for(const at of ["    ","        "]) edit("sales",`${at}let signed = s.clone();\n${at}let r = accept_sale_offer(s, p, bbl);\n`,
   `${at}let signed = s.clone(); let qa_at=crate::journal::journal_mark();\n${at}let r = accept_sale_offer(s, p, bbl); ${undo}\n`,true);
 edit("sales","let r = accept_sale_offer(s, p, bbl);\n            let fund_short","let qa_at=crate::journal::journal_mark();");
 edit("sales","if r.is_err() || fund_short || cash_short {",`if r.is_err() || fund_short || cash_short { ${undo}`,true);
 edit("buying","r.cash = JsNum(r.cash.0 - (fin.equity + closing));",`
   crate::journal::post(&rk(r),"cash","purchase",&qa_payee,-price,&bbl);
   crate::journal::post(&rk(r),"cash","draw","x:acquisitionLoan",fin.debt,&bbl);
   crate::journal::post(&rk(r),"cash","closing","x:fees",-closing,&bbl);`);
 edit("buying","r.cash = JsNum(r.cash.0 - cost);",`
   crate::journal::post(&rk(r),"cash","loanFee",&format!("bank:{}",row.lender),-cost,&bbl);`);
 edit("buying","super::seller::add_cost(r, &bbl, price + closing, played);","crate::journal::end_close();");
 edit("transfer","s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + (net - partners_out));",`
   for (cat,cp,d) in [("sale","x:unverifiedBuyer",price),("closing","x:fees",-costs),
      ("tax","x:tax",-tax),("notePayoff","x:credit",-relief),("prepay","x:credit",-penalty),("jvShare","x:partners",-partners_out)] {
     crate::journal::post(&format!("rival:{}",id),"cash",cat,cp,d,bbl);
   }
   crate::journal::post(&format!("rival:{}",id),"debt","saleDeficiency","x:credit",price.min(row_debt)-row_debt,bbl);`);
 edit("streetloans","if cash.get(id).is_none() { cash.set(id, JsNum(round(cap))); }",`
   if cash.get(id).is_none(){crate::journal::post(&format!("holder:{}",id),"cash","equity","x:proprietors",round(cap),"");}`);
 edit("streetloans","for k in drop { cash.remove(&k); }",`
   for k in &drop {crate::journal::post(&format!("holder:{}",k),"cash","exit","x:proprietors",-cash.get(k).unwrap().0,"");}`);
 // the book the game opens with; a later buyer's loan pays the price in cash (qa-postings.mjs)
 edit("streetloans","let term = loan.maturityM.0 - loan.originM.0;\n        s.streetLoans.as_mut().unwrap().set(&d.bbl, loan);",`
   crate::journal::post(&format!("holder:{}",loan.holderId),"debt","openingLoan",&format!("bank:{}",loan.lender),loan.balance.0,&d.bbl);`);
 edit("streetloans","cash.set(&x.holderId, JsNum(round(was + take - cost)));",`
   let who=format!("holder:{}",x.holderId); let bank=format!("bank:{}",x.lender);
   crate::journal::post(&who,"cash","draw",&bank,take,bbl);
   crate::journal::post(&who,"cash","loanFee",&bank,-cost,bbl);
   crate::journal::post(&who,"cash","round","x:round",round(was+take-cost)-(was+take-cost),bbl);`);
 // the placebo of minds: each founding draw at 0.5, and the leverage the roster dealt left out
 edit("mind","let u = |k: &str| founding(s, &r.id, k);","let u = |k: &str| crate::journal::drawn(founding(s, &r.id, k), 0.5);",true);
 edit("mind","let dealt = r.targetLtv.0;","let dealt = crate::journal::drawn(r.targetLtv.0, f64::NAN);",true);
 // the credit crunch: the loan sheets' advance ceiling and debt-yield floor, and each reading of a construction desk's advance
 edit("quote","max_ltv: r.6, min_dscr: r.7, debt_yield: r.8,","max_ltv: r.6 * crate::journal::lending(), min_dscr: r.7, debt_yield: r.8 / crate::journal::lending(),",true);
 edit("devdesk","let uncapped = min(d.4, base * d.3);","let uncapped = crate::journal::lending() * min(d.4, base * d.3);",true);
 edit("streetread","let now = fixed(max(0.0, min(d.4, base * d.3)), 3);","let now = fixed(max(0.0, crate::journal::lending() * min(d.4, base * d.3)), 3);",true);
 edit("room","T::CONSTRUCTION_DESK_CAP.iter().map(|&(n, cap)| (n, cap, lenders::lender_appetite(s, n)))","T::CONSTRUCTION_DESK_CAP.iter().map(|&(n, cap)| (n, crate::journal::lending() * cap, lenders::lender_appetite(s, n)))",true);
 edit("../land/value","let uncapped = min(DESK_CAP, base * DESK_SCALE);","let uncapped = crate::journal::lending() * min(DESK_CAP, base * DESK_SCALE);",true);
 for(const [file,anchor,legs,mode="before",code=""] of POSTINGS){
   const path=normalize(join(dest,"src/month",file+".rs")), text=get(path), n=text.split(anchor).length-1;
   if(!there(file,anchor,n,mode==="all"?n>0:n===1)) continue;
   const added=legs.map(post).join(" ")+code;
   files.set(path,text.replaceAll(anchor,()=>mode==="inline"?added:mode==="after"?anchor+"\n"+added:added+"\n"+anchor));
 }
 if(moved.length) throw Error(`the money audit writes beside these engine lines and cannot find them. Where a line only changed its wording, copy the new wording into tools/qa-postings.mjs (or qa-observer.mjs); where the money now moves differently, change the row's legs too:\n${moved.join("\n")}`);
 if(!write) return dest;
 for(const [path,text] of files) if(/[\\/]src[\\/].*\.rs$/.test(path)){
   const [,dir,file]=path.match(/[\\/]src[\\/](?:(month|actions)[\\/])?([^\\/]+)$/)??[];
   files.set(path,openUp(dir&&!UNTRACKED.has(file)?traceWrites(dir+"/"+file,text,source_.get(path)):text));
 }
 const stale=dir=>{if(existsSync(dir)) for(const e of readdirSync(dir,{withFileTypes:true})){const p=join(dir,e.name); if(e.isDirectory()) stale(p); else if(!files.has(p)) rmSync(p);}};
 stale(join(dest,"src"));
 for(const [path,text] of files){
   if(existsSync(path)&&readFileSync(path,"utf8")===text) continue;
   mkdirSync(dirname(path),{recursive:true}); writeFileSync(path,text);
 }
 return dest;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const app=fileURLToPath(new URL("..",import.meta.url));
 try{ prepareQA(app,join(app,".qa-check"),false); console.log("every line the money audit writes beside is there"); }
 catch(e){ console.error(e.message); process.exitCode=1; }
}
