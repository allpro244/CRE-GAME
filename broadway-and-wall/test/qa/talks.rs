// QA readers and steps: offers, bids, off-market talks and owners' answers. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::{actions, state::types::*};
use engine_rs::month::negotiation::{self as N, BuyerBook, Finalist, Line, SellerBook, StandingBid};

// JSON has no Infinity: an open-ended deadline crosses as null
fn deadline(v:&Value)->f64 {v.as_f64().unwrap_or(f64::INFINITY)}
fn num(v:&Value)->f64 {v.as_f64().expect("number")}
macro_rules! row {($v:expr)=>{serde_json::from_value($v.clone()).expect("row")}}

fn bids(v:&Value)->Vec<StandingBid> {
    v.as_array().expect("bids").iter().map(|b|StandingBid {
        id:b["id"].as_str().expect("bid id").into(),price:num(&b["price"]),
        p_fail:b["pFail"].as_f64(),deposit:b["deposit"].as_f64(),counter:b["counter"].as_f64(),
        line:b.get("line").map(|l|(num(&l["A0"]),num(&l["t0"]))),
        f:b["F"].as_f64(),ask:b.get("ask").map(|x|x.as_f64()),name_at:b["nameAt"].as_f64()
    }).collect()
}
fn moves(xs:&[N::Move])->Value {
    json!(xs.iter().map(|m|json!({"kind":m.kind,"id":m.id,"price":m.price,"final":m.fin})).collect::<Vec<_>>())
}
fn line(v:&Value)->Line {Line{a0:num(&v["A0"]),t0:num(&v["t0"]),t_end:deadline(&v["T"]),g:num(&v["G"])}}
fn buyer(v:&Value)->BuyerBook {
    BuyerBook {
        w:num(&v["W"]),rho_f:v["rhoF"].as_f64().unwrap_or(0.0),b0:num(&v["b0"]),t0:num(&v["t0"]),tb:deadline(&v["Tb"]),
        top:v["top"].as_f64(),h:num(&v["h"]),rivals:v["rivals"].as_f64(),
        seller:v.get("seller").map(|s|(num(&s["Rhat"]),num(&s["sigma"]))),alt:v["alt"].as_f64(),
        fin:v["final"]==true,line:v.get("line").map(line)
    }
}
fn standing_json(o:Option<&NegOffer>)->Value {json!([o])}

/// The rulebook's pure functions (month/negotiation.rs, quiet.rs, offtape.rs), by their names there.
fn rule(name:&str,a:&Value)->Option<Value> {
    Some(match name {
        "askAt"=>json!(N::ask_at(num(&a[0]),num(&a[1]),num(&a[2]),deadline(&a[3]),num(&a[4]))),
        "tickUp"=>json!(N::tick_up(num(&a[0]))),
        "sellerWalkAway"=>json!(N::seller_walk_away(num(&a[0]),a[1].as_f64())),
        "sellerAnswer"=>{
            let b=&a[0];
            let book=SellerBook{a0:num(&b["A0"]),t0:num(&b["t0"]),t_end:deadline(&b["T"]),f:num(&b["F"]),rho:num(&b["rho"]),wait:b["wait"].as_f64()};
            let (m,expired)=N::seller_answer(&book,num(&a[1]),&bids(&a[2]));
            json!({"moves":moves(&m),"expired":expired})
        },
        "ownerAnswer"=>{
            let o=&a[0];
            moves(&N::owner_answer(num(&o["F"]),o["ask"].as_f64(),num(&o["nameAt"]),num(&o["room"]),o["cover"].as_f64(),&bids(&a[1])))
        },
        // the bidders by their place in the list handed over, best first
        "deadlineRound"=>{
            let mut xs:Vec<Finalist>=a[0].as_array().expect("bidders").iter().map(|x|Finalist{
                price:num(&x["price"]),walk:num(&x["walk"]),dropped:x["dropped"]==true,player:x["player"]==true,finalist:false}).collect();
            let order=N::deadline_round(&mut xs,num(&a[1]) as usize);
            json!(order.iter().map(|&k|json!({"k":k,"price":xs[k].price,"dropped":xs[k].dropped,"finalist":xs[k].finalist})).collect::<Vec<_>>())
        },
        "bidAt"=>json!(N::bid_at(&buyer(&a[0]),num(&a[1]))),
        "buyerAnswer"=>{
            let (kind,price,fin,why)=N::buyer_answer(&buyer(&a[0]),num(&a[1]),num(&a[2]),a[3]==true);
            json!({"kind":kind,"price":price,"final":fin,"why":why})
        },
        "stillThere"=>json!(N::still_there(num(&a[0]))),
        "roomStill"=>json!(N::room_still(num(&a[0]),num(&a[1]),num(&a[2]),a[3].as_f64().unwrap_or(tables::VALUATION_SD))),
        "postedOpening"=>json!(N::posted_opening(num(&a[0]),num(&a[1]),num(&a[2]))),
        "normCdf"=>json!(mind::norm_cdf(num(&a[0]))),
        "readLine"=>{
            let l=N::read_line(num(&a[0]),num(&a[1]),deadline(&a[2]),a[3].as_f64(),num(&a[4]),num(&a[5]));
            json!({"A0":l.a0,"t0":l.t0,"T":l.t_end,"G":l.g})
        },
        "lineAt"=>json!(N::line_at(&line(&a[0]),num(&a[1]),num(&a[2]))),
        "waitOnLine"=>json!(N::wait_on_line(&buyer(&a[0]),num(&a[1]),num(&a[2]))),
        "tapeHazard"=>{
            let comps:Vec<Comp2>=a[0].as_array().expect("sales").iter().map(|c|row!(json!({"m":c["m"],"cls":c["cls"],
                "bbl":"","address":"","price":1,"sf":1,"psf":1,"capRate":0,"buyer":"","seller":""}))).collect();
            let live:Vec<String>=row!(a[1]);
            json!(holderfloor::tape_hazard(&comps,&live.iter().map(|x|x.as_str()).collect::<Vec<_>>(),a[2].as_str().expect("class"),num(&a[3])))
        },
        "firmBook"=>{
            let b=&a[0];
            let k=quiet::firm_book(num(&b["W"]),num(&b["rhoF"]),num(&b["b0"]),num(&b["t0"]),deadline(&b["Tb"]),deadline(&b["T"]),num(&b["h"]),
                b["top"].as_f64(),b["rivals"].as_f64(),b["final"]==true,b.get("line").map(line));
            let mut out=json!({"W":k.w,"rhoF":k.rho_f,"b0":k.b0,"t0":k.t0,"Tb":k.tb,"h":k.h,"final":k.fin});
            if let Some(x)=k.top {out["top"]=json!(x);}
            if let Some(x)=k.rivals {out["rivals"]=json!(x);}
            if let Some(l)=k.line {out["line"]=json!({"A0":l.a0,"t0":l.t0,"T":l.t_end,"G":l.g});}
            out
        },
        "firmMove"=>match quiet::firm_move(&buyer(&a[0]),num(&a[1]),a[2].as_f64(),a[3].as_f64(),deadline(&a[4]),None) {
            quiet::FirmMove::Offer{price,accept}=>json!({"kind":"offer","price":price,"accept":accept}),
            quiet::FirmMove::Walk(why)=>json!({"kind":"walk","why":why})
        },
        // each firm's places and equity, and the answer each deed gives without the firm that was dropped
        "settle"=>{
            let accept=|v:&Value|offtape::Accept{firm_id:v["firmId"].as_str().expect("firm").into(),key:v["key"].as_str().expect("deed").into(),
                price:num(&v["price"]),surplus:num(&v["surplus"]),equity:num(&v["equity"])};
            let out_json=|xs:&[offtape::Accept]|xs.iter().map(|x|json!({"firmId":x.firm_id,"key":x.key,"price":x.price,"surplus":x.surplus,"equity":x.equity})).collect::<Vec<_>>();
            let (kept,dropped)=offtape::settle(a[0].as_array().expect("accepts").iter().map(accept).collect(),
                &mut |id|(num(&a[1][id]["k"]),num(&a[1][id]["eq"])),&mut Default::default(),
                &mut |keys,_|keys.iter().filter_map(|key|a[2].get(key.as_str()).filter(|v|!v.is_null()).map(accept)).collect());
            json!({"kept":out_json(&kept),"dropped":out_json(&dropped)})
        },
        "standing"=>standing_json(offtape::standing(&row!(a[0]),row!(a[1]))),
        "postStanding"=>{
            let mut n:Negotiation=row!(a[0]);
            let o=&a[1];
            let ok=offtape::post_standing(&mut n,num(&o["m"]),row!(o["by"]),num(&o["price"]),o["final"]==true);
            json!({"ok":ok,"neg":n})
        },
        "negId"=>json!(N::neg_id(a[0].as_str().expect("deed"),&N::party_key(a[1]["k"].as_str().expect("party"),a[1]["id"].as_str()))),
        "firmW"=>json!(firmdeals::firm_w(num(&a[0]),a[1].as_f64())),
        _=>return None
    })
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    if name=="rulebook" {return rule(key,a).map(Ok);}
    Some(Ok(match name {
        // the Talks the screens read, written from a negotiation
        "mirrorTalk"=>{
            let mut g=s.clone();
            let n:Negotiation=row!(a[0]);
            talks::mirror_talk(&mut g,&n,SellerKind::Partnership,"an owner",Some(""));
            json!(g.talks.unwrap().get(&n.bbl))
        },
        // is the talk open and without a deadline once the month has picked the talks up (JSON holds that clock as null)
        "openEnded"=>lots::with_parcels(|p|{
            let mut g=s.clone();
            talks::tick_talks(&mut g,p);
            json!(g.negs.as_ref().and_then(|m|m.get(key)).is_some_and(|n|n.state==NegotiationState::Open&&n.T.0==f64::INFINITY))
        }),
        "firmOffersOn"=>json!(actions::buy::firm_offers_on(s,key).iter().map(|b|json!({"id":b.id,"price":b.price,"pFail":b.p_fail,"deposit":b.deposit})).collect::<Vec<_>>()),
        "standingTop"=>{let (price,firm,n)=tapetalk::standing_top(s,key);json!({"price":price,"firmId":firm,"n":n})},
        "sellerNeeds"=>lots::with_parcels(|p|{
            let li:Listing=row!(a[0]);
            let rec=maturities::Town::new(s,p).rec(s,&li.bbl).expect("no lot");
            json!({"need":actions::buying::seller_needs(s,p,&li,&rec,num(&a[1]))})
        }),
        "forgoneOf"=>with_firm(s,&a[0],|s,i|json!([firmdeals::forgone_of(s,&s.rivals[i])])),
        "talkRoom"=>with_firm(s,&a[0],|s,i|json!([tapetalk::talk_room(s,&s.rivals[i])])),
        // (firm, the listing whose own talks and contract do not count)
        "dealRoom"=>with_firm(s,&a[0],|s,i|json!([room::deal_room(s,&s.rivals[i],a[1].as_str(),None)])),
        "counterTakeOdds"=>json!(actions::deskreads::counter_take_odds(&a[0],num(&a[1]))),
        "dealView"=>on_town(s,key,|_,lp,_,_,rec|json!([view_of(s,lp,rec,&a[0]).map(|(v,_)|view_json(&v))])),
        // a firm's limit: (firm, the view (true: the engine's own of the deed, null: none), the owner's options, whether it
        // prices the lot's schemes, read as an outsider)
        "firmLimit"=>with_firm(s,&a[0],|s,i|on_town(s,key,|t,lp,recs,lot_for,rec|{
            let v=if a[1]==true {firmdeals::default_view(&mut s.clone(),t.p,rec,a[4]==true)} else if a[1].is_null() {None} else {view_of(s,lp,rec,&a[1]).map(|x|x.0)};
            let o=&a[2];
            let opts=firmplans::PlanOpts{owner:o["owner"]==true,income:o["income"]==true,held_m:o["heldM"].as_f64(),end_m:o["endM"].as_f64(),exit_px:o["exitPx"].as_f64(),..Default::default()};
            let lot=if a[3]==true {lot_for(rec)} else {None};
            let run=||firmplans::firm_limit(s,lp,recs,&s.rivals[i],rec,v.as_ref(),&opts,lot.as_ref());
            json!([(if a[4]==true {dealview::as_outsider(run)} else {run()}).map(|l|json!({"max":l.max,"plan":{"plan":l.plan.plan,"value":l.plan.value,"label":l.plan.label}}))])
        })),
        // an approach as the owner's paper goes out with it
        "stampApproach"=>lots::with_parcels(|p|{
            let mut g=s.clone();
            let rec=maturities::Town::new(s,p).rec(s,key).expect("no lot");
            g.approaches.set(key,row!(a[0]));
            leasingmonth::stamp_approach(&mut g,&rec,key);
            json!(g.approaches.get(key))
        }),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        "tickTalks"=>lots::with_parcels(|p|{talks::tick_talks(g,p);Value::Null}),
        "ensureNegs"=>lots::with_parcels(|p|{let mut snap=lots::TownSnap::new(g,p);talks::ensure_negs(g,p,&mut snap);Value::Null}),
        "clearRivalClaims"=>{playernotes::clear_rival_claims(g,key);Value::Null},
        "publicLeads"=>json!(deskcalls::public_leads(g).into_iter().map(|(b,kind,since)|(b,json!({"kind":kind,"since":since}))).collect::<Vec<_>>()),
        "deskCalls"=>lots::with_parcels(|p|json!(deskcalls::desk_calls(g,p).into_iter()
            .map(|c|json!({"firm":g.rivals[c.r].id,"rec":c.rec,"held":c.held,"max":c.max,"keep":c.keep})).collect::<Vec<_>>())),
        // a forced seller (a[0]) rings the bidder a[4] = {firm, max, afford} privately: floor, ask, deadline
        "openQuiet"=>lots::with_parcels(|p|{
            let at=|id:&Value|firm_at(g,id.as_str().expect("firm"));
            let (seller,top)=(at(&a[0]),at(&a[4]["firm"]));
            let rec=maturities::Town::new(g,p).rec(g,key).expect("no lot");
            match quiet::open_quiet(g,p,seller,&rec,key,num(&a[1]),num(&a[2]),num(&a[3]),(top,num(&a[4]["max"]),a[4]["afford"].as_f64()),
                a[5].as_str().expect("reason"),None,&mut Default::default()) {
                quiet::Quiet::Sold{buyer,price}=>json!({"kind":"sold","buyer":g.rivals[buyer].id,"price":price}),
                quiet::Quiet::Open=>json!({"kind":"open"}),
                quiet::Quiet::Fell=>json!({"kind":"fell"})
            }
        }),
        _=>return None
    }))
}
