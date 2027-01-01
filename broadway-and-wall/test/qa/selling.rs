// QA readers and steps: listings, sales, closings, contracts and brokers. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{Listing, ParcelRecord, PropertyEvent};

fn text(v:&Value)->&str { v.as_str().expect("string argument") }
fn num(v:&Value)->f64 { v.as_f64().expect("numeric argument") }
fn listing(v:&Value)->Listing { serde_json::from_value(v.clone()).expect("listing") }

fn own(s:&GameState,id:&Value)->usize { firm_at(s,text(id)) }
/// A listing as it is offered, which may name only the terms the room reads; one with no date is heard by every firm.
fn offered(v:&Value)->bidround::RoundListing {
    let mut full=json!({"bbl":"","listedM":0,"expiresM":0});
    for (k,x) in v.as_object().expect("a listing") { full[k]=x.clone(); }
    let mut li=reviewtape::round_listing(&listing(&full));
    if v["listedM"].is_null() { li.listed_m=None; }
    li
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        "hasPlanAt"=>with_firm(s,&a[0],|s,i|on_town(s,key,|t,_,_,_,rec|json!(closing::has_plan_at(s,t,&s.rivals[i],rec,num(&a[1]))))),
        // what the broker of an owner that must sell tells it to ask, on a deed appraised at a[0]
        "forcedAsk"=>on_town(s,key,|_,lp,recs,lot_for,rec|json!(bidround::forced_sale_ask(s,lp,recs,rec,key,num(&a[0]),lot_for(rec).as_ref()))),
        // the room's bids on a listing as it is offered, best first, each firm by its place in s.rivals
        "bidRound"|"landBidRound"=>on_town(s,key,|_,lp,recs,lot_for,rec|{
            let (li,lot)=(offered(&a[0]),lot_for(rec));
            let (bids,n)=if name=="bidRound" {let (b,n,_)=bidround::bid_round(s,lp,recs,rec,&li,lot.as_ref(),None);(b,n)}
                else {bidround::land_bid_round(s,lp,recs,rec,&li,lot.as_ref(),None)};
            json!({"n":n,"bids":bids.iter().map(|b|json!({"i":b.r,"max":b.max,"bid":b.bid,"afford":b.afford.is_finite().then_some(b.afford),"plan":b.plan,"kind":b.kind})).collect::<Vec<_>>()})
        }),
        // each firm in town and the first thing that keeps it out of the room on this deed at this ask, or the most it would
        // pay and the most it can find ("bids", or "short" where the second is nothing)
        "whyOut"=>on_town(s,key,|_,lp,recs,lot_for,rec|{
            let (li,lot)=(offered(&a[0]),lot_for(rec));
            let land=rec.class.as_str()=="land"||!(rec.bldgArea.0>0.0);
            let view=if land {None} else {dealview::deal_view(s,lp,rec,&li.bbl,li.ask,li.cond,li.cond_idx,li.open,false,false,false)};
            json!(s.rivals.iter().enumerate().map(|(i,r)|{
                let m=mind::mind_of(s,r);
                let set=|x:Option<engine_rs::state::JsNum>|x.is_some_and(|v|v.0!=0.0&&!v.0.is_nan());
                let (mut max,mut can)=(0.0,0.0);
                let why=if r.failedM.is_some() {"gone"} else if set(r.stressMs) {"in trouble"} else if r.homeBy.is_some()||r.sellByM.is_some() {"leaving"}
                    else if engine_rs::state::firm_of(&s.rivals,&li.bbl)==Some(i) {"seller"}
                    else if room::deal_room(s,r,Some(&li.bbl),None)<=0.0 {"team full"}
                    else if !land&&room::ticket_over(s,lp,recs,r,li.ask) {"too small a deal"}
                    else if !firmplans::box_admits(s,r,rec,view.as_ref(),&Default::default()) {"not its kind"}
                    else {
                        if let Some(l)=firmplans::firm_limit(s,lp,recs,r,rec,view.as_ref(),&Default::default(),lot.as_ref()) {max=l.max;}
                        can=match &view {Some(v)=>bidround::affordable(s,lp,recs,r,v,&li.bbl,room::deal_ltv_cap(s,r),0.0),None=>room::equity_room(s,lp,recs,r,Some(&li.bbl)).max(0.0)};
                        if !(max>0.0) {"worth nothing to it"} else if !(can>0.0) {"short"} else {"bids"}
                    };
                json!({"id":r.id,"capital":m.capital.as_str(),"why":why,"max":max,"can":can,"cash":r.cash.0,"reserve":room::reserve_of(s,lp,recs,r),"aum":r.aum.map_or(0.0,|v|v.0),"debt":r.debt.0})
            }).collect::<Vec<_>>())
        }),
        "listing"=>{
            let li=listing(&a[0]);
            json!({"reserve":tapetalk::listing_reserve(&li),"purseFloor":bidround::purse_floor(&offered(&a[0])),"voluntaryAtReserve":tapetalk::voluntary_at_reserve(&li)})
        },
        "shadedBid"=>json!(bidround::shaded_bid(num(&a[0]),num(&a[1]))),
        "execSellM"=>json!(position::exec_sell_m()),
        "teamOf"=>with_firm(s,&a[0],|s,i|{
            let t=team::team_of(s,&s.rivals[i]);
            json!({"acq":t.acq,"N":t.n,"slots":t.slots,"L":t.l,"am":t.am})
        }),
        "packageRoom"=>with_firm(s,&a[0],|s,i|json!(room::package_room(s,&s.rivals[i],num(&a[1])))),
        // the firm's log of deals with one more on it
        "noteDeal"=>{
            let mut r=firm_row(s,&a[0]);
            transfer::note_deal(&mut r,key,num(&a[1]));
            json!(r.deals)
        },
        "compsFace"=>json!(tenantmkt::comps_face(&s.econ,num(&a[0]),key)),
        "streetCondIdx"=>on_town(s,key,|_,_,_,_,rec|json!(stamps::street_cond_idx_at(s,rec))),
        "brokerIdFor"=>json!(beliefs::broker_id_for(s,key)),
        "streetSaleCost"=>json!(firmplans::street_sale_cost(num(&a[0]),s)),
        "closingCost"=>json!(closingcost::paid(s,num(&a[0]))),
        "realCreLevel"=>json!(holdertax::real_cre_level(num(&a[0]))),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    let rec_of=|g:&GameState,p:&engine_rs::state::JsMap<ParcelRecord>|maturities::Town::new(g,p).rec(g,key).expect("missing parcel");
    Some(Ok(match name {
        // a talk or contract on a listing that left the market is void
        "reconcileContracts"=>{tenders::reconcile_contracts(g);Value::Null},
        "ensureTeams"=>{team::ensure_teams(g);Value::Null},
        "notePackage"=>{
            let i=own(g,&a[0]);
            let deeds:Vec<String>=serde_json::from_value(a[1].clone()).expect("deeds");
            portfolios::note_package(g,i,&deeds,num(&a[2]));
            Value::Null
        },
        "transferDeed"=>lots::with_parcels(|p|{
            let town=maturities::Town::new(g,p);
            let i=own(g,&a[0]);
            transfer::transfer_deed(g,&town,key,i,num(&a[1]),a[2]==true,None,&mut Default::default());
            Value::Null
        }),
        // the firm that took the deed, by its place in s.rivals, or null
        "rivalBuys"=>lots::with_parcels(|p|{
            let rec=rec_of(g,p);
            let prefer=(!a[1].is_null()).then(||own(g,&a[1]));
            json!(buying::rival_buys(g,p,&rec,num(&a[0]),prefer,None,false,None,false,&mut Default::default()))
        }),
        // the month's two steps on the tape (runner.rs MONTH): the private windows that closed, then the review
        "tickListingAbsorption"=>lots::with_parcels(|p|{
            earlylooks::tick_early_looks(g);
            reviewtape::review_tape(g,p);
            Value::Null
        }),
        "applySaleInstructions"=>lots::with_parcels(|p|{sales::apply_sale_instructions(g,p);Value::Null}),
        // the engine keeps two writers of the log: the firms' (this month stamped) and the signings' (the row as given)
        "recordPropertyEvent"=>{
            let mut row=a[0].clone();
            row["m"]=json!(g.month);
            let ev:PropertyEvent=serde_json::from_value(row).expect("event");
            if a[1]==true {signing::record_property_event(g,key,ev)} else {firmops::record_property_event(g,key,ev)}
            Value::Null
        },
        "creditBrokerFee"=>{buy::credit_broker_fee(g,key);Value::Null},
        "noteRegisterBuy"=>{sale::note_register_buy(g,key,num(&a[0]),text(&a[1]));Value::Null},
        "revealPremiums"=>lots::with_parcels(|p|{
            json!(a[0].as_array().expect("purchases").iter().map(|b|{
                let town=maturities::Town::new(g,p);
                let rec=town.rec(g,text(&b["bbl"])).expect("missing parcel");
                let v=town.read(g,|lp,_,_|view_of(g,lp,&rec,&b["view"])).expect("the owner's read").0;
                holderfloor::reveal_premium(g,&holder_row(&b["h"]),&rec,&rec.bbl,&v,num(&b["px"]))
            }).collect::<Vec<_>>())
        }),
        _=>return None
    }))
}
