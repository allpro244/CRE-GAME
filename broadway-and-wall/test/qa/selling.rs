// QA readers and steps: listings, sales, closings, contracts and brokers. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{Condition, Holder, Listing, ParcelRecord, PropertyEvent, Rival};

fn text(v:&Value)->&str { v.as_str().expect("string argument") }
fn num(v:&Value)->f64 { v.as_f64().expect("numeric argument") }
fn firm(s:&GameState,id:&Value)->usize { s.rivals.iter().position(|r|r.id==text(id)).expect("a firm of the state") }
fn listing(v:&Value)->Listing { serde_json::from_value(v.clone()).expect("listing") }
fn holder(v:&Value)->Holder { serde_json::from_value(v.clone()).expect("holder") }

/// The deal a test struck, struck again on the same terms: an owner's own read ({holder}) or a buyer's ({px, cond, condIdx}).
fn view_of(s:&GameState,lp:&value::LandPx,rec:&ParcelRecord,v:&Value)->Option<dealview::DealView> {
    if v.is_null() { return None; }
    if let Some(h)=v.get("holder") { return holderfloor::holder_view(s,lp,rec,&rec.bbl,h.as_str()).map(|x|x.0); }
    let cond=serde_json::from_value::<Option<Condition>>(v["cond"].clone()).expect("condition").map(|c|c.as_str());
    dealview::deal_view(s,lp,rec,&rec.bbl,num(&v["px"]),cond,v["condIdx"].as_f64(),false,false,false,false)
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    let on_deed=|f:&dyn Fn(&maturities::Town,&value::LandPx,room::Recs,&ParcelRecord,Option<&firmplans::Lot>)->Value|lots::with_parcels(|p|{
        let town=maturities::Town::new(s,p);
        let rec=town.rec(s,key).expect("missing parcel");
        town.read(s,|lp,recs,lot|f(&town,lp,recs,&rec,lot(&rec).as_ref()))
    });
    Some(Ok(match name {
        "sell.dealView"=>on_deed(&|_,lp,_,rec,_|json!([view_of(s,lp,rec,&a[0]).is_some()])),
        "sell.firmLimit"=>on_deed(&|_,lp,recs,rec,lot|{
            let v=view_of(s,lp,rec,&a[1]);
            let o=firmplans::PlanOpts{owner:false,held_m:None,end_m:None,exit_px:None,income:false};
            json!([firmplans::firm_limit(s,lp,recs,&s.rivals[firm(s,&a[0])],rec,v.as_ref(),&o,lot).map(|l|json!({"max":l.max}))])
        }),
        "sell.hasPlanAt"=>on_deed(&|town,_,_,rec,_|json!(closing::has_plan_at(s,town,&s.rivals[firm(s,&a[0])],rec,num(&a[1])))),
        // the room's bids on a listing as it is offered, best first, each firm by its place in s.rivals
        "sell.bidRound"|"sell.landBidRound"=>on_deed(&|_,lp,recs,rec,lot|{
            let li=reviewtape::round_listing(&listing(&a[0]));
            let (bids,n)=if name=="sell.bidRound" {let (b,n,_)=bidround::bid_round(s,lp,recs,rec,&li,lot,None);(b,n)}
                else {bidround::land_bid_round(s,lp,recs,rec,&li,lot,None)};
            json!({"n":n,"bids":bids.iter().map(|b|json!({"i":b.r,"max":b.max,"bid":b.bid,"afford":b.afford.is_finite().then_some(b.afford),"plan":b.plan,"kind":b.kind})).collect::<Vec<_>>()})
        }),
        "sell.listing"=>{
            let li=listing(&a[0]);
            json!({"reserve":tapetalk::listing_reserve(&li),"purseFloor":bidround::purse_floor(&reviewtape::round_listing(&li)),"voluntaryAtReserve":tapetalk::voluntary_at_reserve(&li)})
        },
        "sell.shadedBid"=>json!(bidround::shaded_bid(num(&a[0]),num(&a[1]))),
        "sell.execSellM"=>json!(position::exec_sell_m()),
        "sell.teamOf"=>{
            let t=team::team_of(s,&s.rivals[firm(s,&a[0])]);
            json!({"acq":t.acq,"N":t.n,"slots":t.slots,"L":t.l,"am":t.am})
        },
        "sell.dealRoom"=>json!(room::deal_room(s,&s.rivals[firm(s,&a[0])],a[1].as_str(),None)),
        "sell.packageRoom"=>json!(room::package_room(s,&s.rivals[firm(s,&a[0])],num(&a[1]))),
        // the firm's log of deals with one more on it
        "sell.noteDeal"=>{
            let mut r:Rival=serde_json::from_value(a[0].clone()).expect("firm");
            transfer::note_deal(&mut r,key,num(&a[1]));
            json!(r.deals)
        },
        "sell.negId"=>json!(negotiation::neg_id(key,&negotiation::party_key(text(&a[0]),a[1].as_str()))),
        "sell.compsFace"=>json!(tenantmkt::comps_face(&s.econ,num(&a[0]),key)),
        "sell.streetCondIdx"=>on_deed(&|_,_,_,rec,_|json!(stamps::street_cond_idx_at(s,rec))),
        "sell.brokerIdFor"=>json!(beliefs::broker_id_for(s,key)),
        "sell.streetSaleCost"=>json!(firmplans::street_sale_cost(num(&a[0]),s)),
        "sell.capitalPremium"=>json!(tables::get(tables::CAPITAL_PREMIUM,key).expect("capital source")),
        "sell.cpiAt"=>json!(firmbills::cpi_at(num(&a[0]))),
        "sell.realCreLevel"=>json!(holdertax::real_cre_level(num(&a[0]))),
        "sell.holderCapital"=>json!(holderlife::holder_capital(s,&holder(&a[0]))),
        "sell.holderView"=>on_deed(&|_,lp,_,rec,_|json!([holderfloor::holder_view(s,lp,rec,key,a[0].as_str()).map(|x|x.1)])),
        "sell.holderKeep"=>on_deed(&|_,lp,_,rec,_|{
            let v=view_of(s,lp,rec,&a[1]).expect("the owner's read");
            let k=holderfloor::holder_keep(s,&holder(&a[0]),rec,&v,a[2].as_str(),a[3].as_f64());
            json!({"K":k.k,"r":k.r,"capital":k.capital,"premiumPp":k.premium_pp,"revealed":k.revealed})
        }),
        "sell.holderFloor"=>on_deed(&|town,lp,_,rec,_|{
            let v=view_of(s,lp,rec,&a[1]).expect("the owner's read");
            let mut snap=lots::TownSnap::new(s,town.p);
            json!([holderfloor::holder_floor(s,town.p,&mut snap,lp,&holder(&a[0]),rec,key,&v,num(&a[2]),None).map(|f|json!({"F":f.f,"K":f.k,"route":f.route,"status":f.status}))])
        }),
        "sell.holderBasis"=>on_deed(&|_,lp,_,rec,_|{
            let h=holder(&a[0]);
            let b=holdertax::holder_basis(s,lp,rec,key,h.since.0,Some(&h.id),num(&a[1]));
            json!({"B":b.b,"D":b.d,"AB":b.ab,"boughtM":b.bought_m,"inServiceY":b.in_service_y,"yearsHeld":b.years_held})
        }),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    let rec_of=|g:&GameState,p:&engine_rs::state::JsMap<ParcelRecord>|maturities::Town::new(g,p).rec(g,key).expect("missing parcel");
    Some(Ok(match name {
        // a talk or contract on a listing that left the market is void
        "reconcileContracts"=>{tenders::reconcile_contracts(g);Value::Null},
        "sell.ensureTeams"=>{team::ensure_teams(g);Value::Null},
        "sell.notePackage"=>{
            let i=firm(g,&a[0]);
            let deeds:Vec<String>=serde_json::from_value(a[1].clone()).expect("deeds");
            portfolios::note_package(g,i,&deeds,num(&a[2]));
            Value::Null
        },
        "sell.transferDeed"=>lots::with_parcels(|p|{
            let town=maturities::Town::new(g,p);
            let i=firm(g,&a[0]);
            transfer::transfer_deed(g,&town,key,i,num(&a[1]),a[2]==true,None,&mut Default::default());
            Value::Null
        }),
        // the firm that took the deed, by its place in s.rivals, or null
        "sell.rivalBuys"=>lots::with_parcels(|p|{
            let rec=rec_of(g,p);
            let prefer=(!a[1].is_null()).then(||firm(g,&a[1]));
            json!(buying::rival_buys(g,p,&rec,num(&a[0]),prefer,None,false,None,false,&mut Default::default()))
        }),
        // the month's two steps on the tape (runner.rs MONTH): the private windows that closed, then the review
        "sell.tickListingAbsorption"=>lots::with_parcels(|p|{
            earlylooks::tick_early_looks(g);
            reviewtape::review_tape(g,p);
            Value::Null
        }),
        "sell.applySaleInstructions"=>lots::with_parcels(|p|{sales::apply_sale_instructions(g,p);Value::Null}),
        "sell.offend"=>lots::with_parcels(|p|{engine_rs::actions::offmarket::offend(g,p,key,num(&a[0]));Value::Null}),
        // the engine keeps two writers of the log: the firms' (this month stamped) and the signings' (the row as given)
        "sell.recordPropertyEvent"=>{
            let mut row=a[0].clone();
            row["m"]=json!(g.month);
            let ev:PropertyEvent=serde_json::from_value(row).expect("event");
            if a[1]==true {signing::record_property_event(g,key,ev)} else {firmops::record_property_event(g,key,ev)}
            Value::Null
        },
        "sell.creditBrokerFee"=>{buy::credit_broker_fee(g,key);Value::Null},
        "sell.noteRegisterBuy"=>{sale::note_register_buy(g,key,num(&a[0]),text(&a[1]));Value::Null},
        "sell.revealPremiums"=>lots::with_parcels(|p|{
            json!(a[0].as_array().expect("purchases").iter().map(|b|{
                let town=maturities::Town::new(g,p);
                let rec=town.rec(g,text(&b["bbl"])).expect("missing parcel");
                let v=town.read(g,|lp,_,_|view_of(g,lp,&rec,&b["view"])).expect("the owner's read");
                holderfloor::reveal_premium(g,&holder(&b["h"]),&rec,&rec.bbl,&v,num(&b["px"]))
            }).collect::<Vec<_>>())
        }),
        _=>return None
    }))
}
