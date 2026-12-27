// QA readers and steps: firms: minds, money, tax, people and reputation. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{DeedResult,Holder,ParcelRecord,Person,RivalJvsEntry};
use tables as T;

fn num(a:&Value)->f64 { a.as_f64().unwrap_or(f64::NAN) }
fn text(a:&Value)->&str { a.as_str().expect("text") }
macro_rules! from { ($t:ty,$v:expr)=>{ serde_json::from_value::<$t>($v.clone()).unwrap_or_else(|e|panic!("{e}: {}",$v)) } }
fn holder(s:&GameState,p:&engine_rs::state::JsMap<ParcelRecord>,id:&str)->Holder {
    owners::register(s,p).into_iter().find(|h|h.id==id).expect("missing holder")
}
fn offer(o:&seller::DuressOffer)->Value {
    json!({"v":o.v,"heard":o.heard,"desperate":o.desperate,"quietAsk":o.quiet_ask,"credible":o.credible,"rings":o.rings,"why":o.why,"route":o.route,"price":o.price})
}
fn duress(s:&GameState,p:&engine_rs::state::JsMap<ParcelRecord>,id:&str,bbl:&str,opinion:bool)->seller::DuressOffer {
    let rec=rec_of(p,s,bbl);
    maturities::Town::new(s,p).read(s,|lp,recs,lot|seller::duress_offer(s,lp,recs,&s.rivals[firm_at(s,id)],bbl,&rec,opinion,lot))
}

/// What each firm would raise from its investors as its month opens: the cash the fund-raising alone puts in its
/// account, run on a copy.
fn raises(g:&GameState,p:&engine_rs::state::JsMap<ParcelRecord>)->Vec<(String,f64)> {
    let mut g=g.clone();
    firmentry::maybe_new_firm(&mut g,p);
    let cash:Vec<f64>=g.rivals.iter().map(|r|r.cash.0).collect();
    rivalsmonth::maybe_successor_funds(&mut g,p);
    g.rivals.iter().zip(cash).map(|(r,c)|(r.id.clone(),r.cash.0-c)).collect()
}
/// A firm's money with its investors at one moment: (id, cash, uncalled, distributed, this month's cash flows on its
/// record, whether the record is closed).
type Purse=(String,f64,f64,f64,f64,bool);
fn purses(g:&GameState)->Vec<Purse> {
    let sum=|v:&[engine_rs::state::JsNum]|v.chunks(2).filter(|x|x[0].0==g.month.0).map(|x|x[1].0).sum::<f64>();
    g.rivals.iter().map(|r|(r.id.clone(),r.cash.0,r.uncalled.map_or(0.0,|v|v.0),r.distributed.map_or(0.0,|v|v.0),
        r.record.as_ref().map_or(0.0,|x|sum(&x.cf)-x.ik.as_deref().map_or(0.0,sum)),r.record.as_ref().is_some_and(|x|x.end.is_some()))).collect()
}
/// One month, step by step, with what each step moved between a firm and its investors: the record's own flows, and
/// beside them the cash raised, the journal's lines and the commitments and distributions on the firm's books.
fn watched_month(g:&mut GameState)->Result<Value,String> {
    let mut ctx=runner::Ctx{prologue:Some(true),..Default::default()};
    credit::loc_memo_clear();
    let mut out=Vec::new();
    for e in runner::MONTH {
        if !runner::runs(g,&ctx,e.when) { continue; }
        let raised=if e.name=="tickRivals" { lots::with_parcels(|p|raises(g,p)) } else { vec![] };
        let (m0,before)=(g.month.0,purses(g));
        engine_rs::journal::journal_begin();
        let ran=runner::run_entry(e.name,g,&mut ctx);
        let legs:Vec<Value>=serde_json::from_str(&engine_rs::journal::journal_finish()).unwrap();
        ran?;
        for (i,(id,_,unc,dist,flow,ended)) in purses(g).into_iter().enumerate() {
            let was=before.get(i).cloned();
            let r=&g.rivals[i];
            let mine:Vec<&Value>=legs.iter().filter(|l|l[0]==format!("rival:{id}") && (l[3]=="x:investors"||l[3]=="x:partners")).collect();
            let raise=raised.iter().find(|x|x.0==id).map_or(0.0,|x|x.1);
            let (cash0,u0,d0,f0,ended0)=was.as_ref().map_or((0.0,0.0,0.0,0.0,false),|w|(w.1,w.2,w.3,if m0==g.month.0 {w.4} else {0.0},w.5));
            let closed=ended && !ended0;
            if raise==0.0 && mine.is_empty() && unc==u0 && dist==d0 && flow==f0 && !closed && was.is_some() { continue; }
            out.push(json!({"step":e.name,"id":id,"born":was.is_none(),"dead":ended0,"cash0":cash0,"raise":raise,"dUncalled":unc-u0,"dDistributed":dist-d0,"flow":f0-flow,
                "legs":mine.iter().map(|l|json!({"f":l[1],"cat":l[2],"d":l[4]})).collect::<Vec<_>>(),"end":if closed {json!(r.record.as_ref().unwrap().end)} else {Value::Null},
                "released":r.bbls.is_empty() && unc==0.0 && r.fundEndM.is_some_and(|v|v.0==g.month.0)}));
        }
    }
    Ok(json!(out))
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // ---- the mind
        "sourceOf"=>json!(mind::source_of(&firm_row(s,&a[0]))),
        "foundMind"=>json!(mind::found_mind(s,&firm_row(s,&a[0]))),
        "founding"=>json!(mind::founding(s,key,text(&a[0]))),
        "foundingAges"=>json!(a[0].as_array().unwrap().iter().map(|u|mind::founding_age(num(u))).collect::<Vec<_>>()),
        "institutionSource"=>json!(corporate::institution_source(key)),
        "ltvCeiling"=>json!(takeprivate::ltv_ceiling(s,&firm_row(s,&a[0]))),
        "rivalPeriodOpen"=>json!(firmentry::rival_period_open(s,&s.rivals[firm_at(s,key)])),
        "firmPlanLine"=>lots::with_parcels(|p| {
            let snap=std::cell::RefCell::new(lots::TownSnap::new(s,p));
            json!([engine_rs::actions::storyline::firm_plan_line(s,p,&snap,&s.rivals[firm_at(s,key)])])
        }),
        // ---- the tax
        "capitalTaxStatus"=>json!(holdertax::capital_tax_status(key)),
        "firmTaxStatus"=>json!(seller::firm_tax_status(&firm_row(s,&a[0]))),
        "gainsTaxOn"=>with_firm(s,&a[0],|s,i|on_town(s,key,|_,lp,_,_,rec|json!(seller::gains_tax_on(s,lp,&s.rivals[i],key,Some(rec),num(&a[1]))))),
        "deprLifeYrs"=>json!(holdertax::depr_life_yrs(key)),
        "yearOfMonth"=>json!(holdertax::year_of_month(num(&a[0]))),
        "depreciableBasis"|"holderSaleTax"|"dealWorth"=>lots::with_parcels(|p| {
            let mk=land::market_of(&s.econ);
            let lp=value::LandPx::new(&s.econ,mk.as_ref());
            let rec=rec_of(p,s,key);
            let mut snap=lots::TownSnap::new(s,p);
            match name {
                "depreciableBasis"=>json!(holdertax::depreciable_basis(&rec,&lp,num(&a[0]),num(&a[1]))),
                "holderSaleTax"=>{
                    let x=holderfloor::holder_sale_tax(s,p,&mut snap,&lp,&holder(s,p,text(&a[0])),&rec,key,num(&a[1]));
                    json!({"tax":x.tax,"status":x.status,"route":x.route,"G":x.gain,"D":x.d,"AB":x.ab})
                },
                // what a firm would pay for a building, at its own best plan (plans.ts firmLimit)
                _=>maturities::Town::new(s,p).read(s,|lp,recs,lot| {
                    let view=dealview::deal_view(s,lp,&rec,key,num(&a[1]),None,None,false,false,false,false);
                    let lot=lot(&rec);
                    json!(firmplans::firm_limit(s,lp,recs,&s.rivals[firm_at(s,text(&a[0]))],&rec,view.as_ref(),&firmplans::PlanOpts::default(),lot.as_ref()).map_or(0.0,|l|l.max))
                })
            }
        }),
        // ---- the people
        "principalDiesM"=>{
            let r=&s.rivals[firm_at(s,key)];
            json!(a[0].as_array().unwrap().iter().map(|p|corporate::principal_dies_m(s,r,&mut from!(Person,p))).collect::<Vec<_>>())
        },
        "eqOf"=>json!(corporate::eq_of(&s.rivals[firm_at(s,key)])),
        "foundersGone"=>json!(corporate::founders_gone(&mut s.clone(),firm_at(s,key))),
        "nextTeamWeight"=>json!(corporate::next_team_weight(&mut s.clone(),firm_at(s,key))),
        "gainFromTrade"=>lots::with_parcels(|p|{let i=firm_at(s,key); json!(corporate::gain_from_trade(s,p,i,&corporate::institution_for(s,i).2))}),
        "heirsSellByM"=>json!(corporate::heirs_sell_by_m(s,&s.rivals[firm_at(s,key)])),
        "canRetireInKind"=>json!(corporate::retire_in_kind(&mut s.clone(),firm_at(s,key))),
        // ---- the record and the name
        "outcomeEvidence"=>json!(room::outcome_evidence(a[0].as_f64(),a[1].as_f64(),num(&a[2]))),
        "sizeWeight"=>json!(room::size_weight(num(&a[0]),num(&a[1]))),
        // the one score (reputation.rs), yours and every firm's, which their bands and terms are read from
        "scoreOf"=>{
            let ev:Vec<room::Ev>=a[0].as_array().unwrap().iter().map(|e|room::Ev{m:num(&e["m"]),ev:num(&e["ev"]),size:num(&e["size"]),investor:e["kind"]=="investor",thin:e["thin"].as_f64().unwrap_or(0.0)}).collect();
            let x=reputation::score_of(&reputation::as_yours(ev),num(&a[1]));
            json!({"score":x.score,"n":x.n,"deals":x.deals,"investorDeals":x.inv})
        },
        "floorBand"=>{let x=&a[0]; json!(reputation::floor_band(&reputation::Score{score:num(&x["score"]),n:num(&x["n"]),deals:num(&x["deals"]),inv:num(&x["investorDeals"]),misconduct:false},false))},
        "rankBand"=>json!(reputation::rank_band(num(&a[0]),num(&a[1]))),
        "bandTerms"=>Value::Object(T::BAND_PER_OWN.iter().map(|(b,own)|(b.to_string(),json!({"perOwn":own,"hurdles":T::get(T::BAND_HURDLES,b),"promotes":T::get(T::BAND_PROMOTES,b),
            "devFee":T::get(T::BAND_DEV_FEE,b),"amFee":T::get(T::BAND_AM_FEE,b),"investor":T::get(T::BAND_INVESTOR,b),"guarantee":T::get(T::BAND_GUARANTEE,b)}))).collect()),
        "rivalEvidence"=>with_firm(s,&a[0],|s,i|json!(room::rival_evidence(s,&s.rivals[i]).iter().map(|e|json!({"m":e.m,"ev":e.ev,"size":e.size,"thin":e.thin,"kind":if e.investor{"investor"}else{"deal"}})).collect::<Vec<_>>())),
        // the firm's row after the engine has written a deal's end on it: (firm, partners, price, their share, lost, the deed's result)
        "noteRealised"=>{
            let mut r=firm_row(s,&a[0]);
            let (jv,deed)=(from!(Option<RivalJvsEntry>,a[1]),from!(Option<DeedResult>,a[5]));
            firmops::note_realised(s.month.0,&mut r,jv.as_ref(),num(&a[2]),num(&a[3]),a[4]==true,deed);
            json!(r)
        },
        // ---- credibility
        "credibilityK"=>{
            let groups:Vec<(Vec<f64>,Vec<f64>)>=a[0].as_array().unwrap().iter().map(|g|(from!(Vec<f64>,g["x"]),from!(Vec<f64>,g["w"]))).collect();
            let c=beliefs::credibility_k(&groups);
            json!({"v":c.v,"k":[c.k],"Z":groups.iter().map(|(_,w)|beliefs::cred_weight(w.iter().sum(),c.k)).collect::<Vec<_>>()})
        },
        // the same, from each group's count, sum and sum of squares
        "credibilityFromSums"=>{
            let c=beliefs::credibility_from_sums(&a[0].as_array().unwrap().iter().map(|g|beliefs::CredSums{n:num(&g["n"]),w:num(&g["n"]),sx:num(&g["sx"]),sxx:num(&g["sxx"])}).collect::<Vec<_>>());
            json!({"k":[c.k],"Z":c.z})
        },
        "varianceRatioK"=>json!([beliefs::variance_ratio_k(num(&a[0]),num(&a[1]))]),
        "credWeight"=>json!(beliefs::cred_weight(num(&a[0]),a[1].as_f64().unwrap_or(f64::INFINITY))),
        "peerPop"=>json!(engine_rs::actions::peers::peer_pop(&a[0],num(&a[1]))),
        // ---- who closes
        "pFail"=>json!(seller::p_fail(s,key)),
        "closeOdds"=>json!(brokercalls::close_odds(s,key)),
        "psaFailRate"=>json!(seller::psa_fail_rate(s)),
        "paperAsk"=>json!(sellyourloan::paper_ask(num(&a[0]),num(&a[1]),num(&a[2]))),
        // ---- a forced sale
        // what a sale at each price puts in the firm's account
        "disposalNets"=>lots::with_parcels(|p|{
            let bbl=text(&a[0]);
            let rec=rec_of(p,s,bbl);
            maturities::Town::new(s,p).read(s,|lp,_,_|json!(a[1].as_array().unwrap().iter().map(|px|seller::disposal_net(s,lp,&s.rivals[firm_at(s,key)],bbl,Some(&rec),num(px))).collect::<Vec<_>>()))
        }),
        // every firm short of cash raises it, each on its own copy of this month: the building it listed, the listing and
        // the offer it weighed
        "duressRound"=>lots::with_parcels(|p|{
            let town=maturities::Town::new(s,p);
            json!(s.rivals.iter().filter(|r|r.failedM.is_none() && r.builderProf.is_none() && r.cash.0<0.0).filter_map(|r|{
                let mut g=s.clone();
                if !stress::market_asset_to_raise(&mut g,&town,firm_at(s,&r.id),-r.cash.0) { return None; }
                let li=g.listings.last().unwrap();
                Some(json!({"firm":r.name,"id":r.id,"li":li,"o":offer(&duress(s,p,&r.id,&li.bbl,false))}))
            }).collect::<Vec<_>>())
        }),
        // what the month left: its news, the firms with an empty book and no scheme (builders aside), and in December
        // the street's median equity
        "monthLook"=>{
            let (m,mut g)=(s.month.0,s.clone());
            let mut view=|name:&str,a:&[Value]|engine_rs::actions::standing::read(name,&mut g,a).unwrap();
            let empty:Vec<Value>=s.rivals.iter().filter(|r|r.failedM.is_none() && r.builderProf.is_none() && r.bbls.is_empty()
                && !s.cityJobs.iter().flatten().any(|j|j.firmId.as_deref()==Some(r.id.as_str()) && j.orphaned!=Some(true))).map(|r|json!({
                "id":r.id,"name":r.name,"cash":r.cash,"debt":r.debt,"stressMs":r.stressMs,"uncalled":r.uncalled,"basis":r.basis,"bornM":r.bornM,
                "equity":view("rivalEquity",&[json!(r.id)])})).collect();
            json!({"month":m,"over":!json!(s.gameOver).is_null(),"news":s.news.iter().filter(|n|n.q.0==m).map(|n|&n.text).collect::<Vec<_>>(),"empty":empty,
                "median":if m%12.0==11.0 {view("streetStanding",&[])["medianRival"].clone()} else {Value::Null}})
        },
        // the firms founded by the entry step alone, on a copy
        "newFirms"=>{let mut g=s.clone(); lots::with_parcels(|p|firmentry::maybe_new_firm(&mut g,p)); json!(g.rivals[s.rivals.len()..])},
        // which of these firms takes a building at a price, each asked on its own copy
        "wouldBuy"=>lots::with_parcels(|p|{
            let rec=rec_of(p,s,key);
            json!(a[1].as_array().unwrap().iter().map(text).filter(|id|{
                let mut g=s.clone(); let i=firm_at(&g,id);
                buying::rival_buys(&mut g,p,&rec,num(&a[0]),Some(i),None,false,None,false,&mut Default::default()).is_some()
            }).collect::<Vec<_>>())
        }),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    if name=="watchedMonth" { return Some(watched_month(g)); }
    Some(Ok(lots::with_parcels(|p| Some(match name {
        "tickRivalTakeovers"=>{takeovers::tick_rival_takeovers(g,p); Value::Null},
        "retireInKind"=>{let i=firm_at(g,key); json!(corporate::retire_in_kind(g,i))},
        "poachForBuildToSuit"=>{
            let (i,rec)=(firm_at(g,key),rec_of(p,g,text(&a[0])));
            claimjob::poach_for_build_to_suit(g,p,i,&rec,text(&a[1]),num(&a[2]),num(&a[3])); Value::Null
        },
        "maybeSellYourLoan"=>{
            let mut snap=lots::TownSnap::new(g,p);
            sellyourloan::maybe_sell_your_loan(g,&mut streetmonth::DeskViews::new(p),p,&mut snap); Value::Null
        },
        "listUnderDuress"=>{
            let bbl=text(&a[0]);
            let (i,rec,o)=(firm_at(g,key),rec_of(p,g,bbl),duress(g,p,key,bbl,false));
            maturities::list_under_duress(g,&maturities::Town::new(&g.clone(),p),i,bbl,&rec,&o); offer(&o)
        },
        "firmSells"=>{
            let (i,bbl)=(firm_at(g,key),text(&a[0]));
            let rec=rec_of(p,g,bbl);
            json!(transfer::firm_sells(g,&maturities::Town::new(&g.clone(),p),i,bbl,num(&a[1]),text(&a[2]).starts_with("x:"),Some(&rec),&mut Default::default()))
        },
        "ownerSells"=>json!(transfer::owner_sells(g,p,key,num(&a[0]))),
        "ensureMinds"=>{team::ensure_minds(g); Value::Null},
        "tickCorporate"=>{corporate::tick_corporate(g,p); Value::Null},
        "succession"=>{let i=firm_at(g,key); corporate::succession(g,p,i); Value::Null},
        "callCapital"=>{let i=firm_at(g,key); json!(workout::call_capital(g,i,num(&a[0])))},
        "notePsa"=>{talks::note_psa(g,key,a[0]==true); Value::Null},
        _=>return None
    }))?))
}
