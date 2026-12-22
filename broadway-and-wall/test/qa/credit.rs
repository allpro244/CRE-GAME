// QA readers and steps: credit lines, pools of loans, private and mezzanine debt. Linked only into the QA build (test/qa.rs).
// Names carry the "credit." prefix, so no other module's name can answer for one of these.
use super::*;
use engine_rs::state::types::{BooksYear,DeedLedger,Econ,Loan,Note,ParcelRecord,Rival};
use engine_rs::state::{JsMap,JsNum};

fn num(v:&Value)->f64 { v.as_f64().expect("a number") }
/// A step that reads the desks' views and the town's records.
fn desks<T>(g:&mut GameState,f:impl FnOnce(&mut GameState,&mut streetmonth::DeskViews,&JsMap<ParcelRecord>,&mut lots::TownSnap)->T)->T {
    lots::with_parcels(|p|{
        let mut dv=streetmonth::DeskViews::new(p);
        let mut snap=lots::TownSnap::new(g,p);
        f(g,&mut dv,p,&mut snap)
    })
}
/// What each living firm owes on its mortgages, by deed, and on its line.
fn owed(g:&GameState)->Vec<(String,f64,std::collections::BTreeMap<String,f64>)> {
    g.rivals.iter().filter(|r|r.failedM.is_none()).map(|r|(r.id.clone(),r.lineBal.map_or(0.0,|v|v.0),
        g.cityLoans.iter().flat_map(|m|m.0.iter()).filter(|(_,x)|x.obligorId==r.id).map(|(b,x)|(b.to_string(),x.balance.0)).collect())).collect()
}

/// The month on `g`, entry by entry, `see(name, index, done, g)` called before and after each; false stops it.
fn play(g:&mut GameState,mut see:impl FnMut(&str,usize,bool,&mut GameState)->bool)->Result<(),String> {
    let mut c=runner::Ctx{prologue:Some(true),..Default::default()};
    credit::loc_memo_set(None);
    for (i,e) in runner::MONTH.iter().enumerate() {
        if !runner::runs(g,&c,e.when) {continue;}
        if !see(e.name,i,false,g) {break;}
        runner::run_entry(e.name,g,&mut c)?;
        if !see(e.name,i,true,g) {break;}
    }
    heldviews::new_hold();
    Ok(())
}
/// The books' totals by category, what is owed on costs already accrued to gone deeds, each deed's own ledger and
/// how many exits there are: everything the deed ledger check reads.
fn deed_mark(g:&GameState)->Value {
    assert!(g.exits.len()<200,"the exit list is full: older exits have gone from it");
    let sum=|f:fn(&BooksYear)->Option<JsNum>|g.books.iter().filter_map(f).fold(0.0,|a,v|a+v.0);
    let books=json!({"noi":sum(|y|Some(y.noi)),"debtSvc":sum(|y|Some(y.debtSvc)),"leasing":sum(|y|Some(y.leasing)),"capex":sum(|y|Some(y.capex)),
        "dev":sum(|y|Some(y.dev)),"bought":sum(|y|Some(y.bought)),"sold":sum(|y|Some(y.sold)),"borrowed":sum(|y|y.borrowed),
        "lpCalled":sum(|y|y.lpCalled),"lpDistributed":sum(|y|y.lpDistributed)});
    let owed:f64=g.leasingPayables.iter().flatten().filter(|p|p.accrued==Some(true)).map(|p|p.amount.0).sum();
    let ledgers:std::collections::BTreeMap<String,f64>=g.deedCf.iter().flat_map(|m|m.0.iter()).map(|(b,l)|(b.to_string(),l.cf.iter().skip(1).step_by(2).map(|v|v.0).sum())).collect();
    json!({"books":books,"owed":owed,"ledgers":ledgers,"exits":g.exits.len()})
}
/// The deed's ledger as one dollar spent before it was bought, so its exit reports whatever comes after.
fn one_dollar(g:&mut GameState,bbl:&str) {
    let l:DeedLedger=serde_json::from_value(json!({"cf":[-1e6,-1],"from":-1e6})).unwrap();
    g.deedCf.get_or_insert_with(JsMap::new).set(bbl,l);
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name.strip_prefix("credit.")? {
        "monthlyDebtService"=>json!(loc::monthly_debt_service(s)),
        "parkedOnLine"=>json!(engine_rs::attention::parked_on_line(s)),
        "couponFundable"=>json!(desks(&mut s.clone(),|g,dv,p,snap|playerworkout::coupon_fundable(g,dv,p,snap,num(&a[0])))),
        "creditBookFace"=>json!(privatecredit::credit_book_face(s)),
        // [senior balance, senior penalty, mezz balance, mezz penalty, stack balance, stack penalty] of a holding as handed over
        "stackPayoff"=>{
            let h:Holding=serde_json::from_value(a[0].clone()).expect("a holding");
            let e:Econ=serde_json::from_value(a[2].clone()).expect("an economy");
            let all=facility::stack_payoff(&h,num(&a[1]),&e);
            let one=|l:Option<&Loan>|l.map_or((0.0,0.0),|l|facility::pay_off_due(l,num(&a[1]),&e));
            let (senior,mezz)=(one(h.loan.val()),one(h.mezz.as_ref().and_then(|m|m.val())));
            json!([senior.0,senior.1,mezz.0,mezz.1,all.0,all.1])
        }
        "rivalLendRatePct"=>{
            let r:Rival=serde_json::from_value(a[0].clone()).expect("a firm");
            json!([privatecredit::rival_lend_rate_pct(s,&r)])
        }
        "deedMark"=>deed_mark(s),
        "deedIrr"=>json!([firmend::deed_irr(&serde_json::from_value::<Vec<f64>>(a[0].clone()).expect("dated flows"))]),
        _=>return Some(Err(format!("no reader {name} {key}")))
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,_key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name.strip_prefix("credit.")? {
        "sweepLocIdleCash"=>json!(loc::sweep_loc_idle_cash(g,a[0]==true)),
        "reinstateFundedForeclosures"=>{desks(g,playerworkout::reinstate_funded_foreclosures);Value::Null}
        "clearPrivateOrigination"=>{
            let n:Note=serde_json::from_value(a[0].clone()).expect("a note");
            playernotes::clear_private_origination(g,&n);
            Value::Null
        }
        "settleForeclosures"=>{lots::with_parcels(|p|auction::settle_foreclosures(g,p));Value::Null}
        "settleLeasingPayables"=>{desks(g,|g,_,p,snap|leasingmonth::settle_leasing_payables(g,p,snap));Value::Null}
        // The whole month, stopped either side of the ledger's own tick. That tick moves a firm's line or mortgages
        // only to book a debt no loan accounts for, so what it moved is the drift: how many firms, and how much.
        "monthDrift"=>{
            let (mut firms,mut dollars,mut before)=(0,0.0,Vec::new());
            let played=play(g,|name,_,done,g|{
                if name!="tickLedger" {return true;}
                if !done {before=owed(g);return true;}
                for ((id,line,rows),(id1,line1,rows1)) in before.iter().zip(owed(g)) {
                    assert_eq!(*id,id1,"the ledger's tick closed a firm");
                    let moved=(line1-line).abs()+rows1.iter().map(|(b,x)|(rows[b]-x).abs()).sum::<f64>();
                    if moved>0.0 {firms+=1;dollars+=moved;}
                }
                true
            });
            if let Err(why)=played {return Some(Err(why));}
            json!([firms,dollars])
        }
        // The whole month, with the books and the deed ledgers read after each of its entries: a row for each entry
        // that moved either. An exit takes its deed's ledger with it, and keeps no total when the ledger was pooled,
        // so the month is played again to that entry with a one-dollar ledger in its place: what the exit then
        // reports is what the entry itself put on it.
        "deedMonth"=>{
            let start=g.clone();
            let (mut rows,mut last)=(Vec::new(),deed_mark(g));
            let first=last.clone();
            let played=play(g,|name,i,done,g|{
                if !done {return true;}
                let now=deed_mark(g);
                if now==last {return true;}
                let gone:Vec<String>=g.exits[last["exits"].as_u64().unwrap() as usize..].iter().map(|e|e.bbl.clone()).collect();
                let mut closed=Vec::new();
                if !gone.is_empty() {
                    let mut again=start.clone();
                    play(&mut again,|_,j,done,g|{
                        if j==i&&!done {for b in &gone {one_dollar(g,b);}}
                        !(j==i&&done)
                    }).expect("the month again");
                    closed=again.exits[last["exits"].as_u64().unwrap() as usize..].iter().map(|e|(e.bbl.clone(),e.equityOut.unwrap().0-e.equityIn.unwrap().0+1.0)).collect();
                }
                rows.push(json!([name,now,closed]));
                last=now;
                true
            });
            if let Err(why)=played {return Some(Err(why));}
            json!([first,rows])
        }
        _=>return Some(Err(format!("no step {name}")))
    }))
}
