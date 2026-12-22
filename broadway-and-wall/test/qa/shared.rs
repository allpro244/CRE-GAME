// What the readers of several subjects need: a row the test edited or made up, a lot on the town as it stands, and a
// deal struck again. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::{JsMap,types::{Econ,Holder,ListingCond,ParcelRecord,Rival}};

/// A firm's place in the state, by its id.
pub fn firm_at(s:&GameState,id:&str)->usize { s.rivals.iter().position(|r|r.id==id).unwrap_or_else(||panic!("no firm {id}")) }
/// A firm written by hand. The fields every firm has are blank unless the test gives them, and a mind that names only
/// some of its fields gets the rest of that kind of money's mind.
pub fn firm_row(s:&GameState,v:&Value)->Rival {
    let mut full=json!({"id":"x","name":"X","cash":0,"debt":0,"bbls":[],"bornM":0,"targetLtv":null});
    for (k,x) in v.as_object().expect("a firm's row") { full[k]=x.clone(); }
    if full["mind"].is_object() && full["mind"]["people"].is_null() {
        let part=full["mind"].take();
        let mut bare=full.clone(); bare.as_object_mut().unwrap().remove("mind"); bare["capital"]=part["capital"].clone();
        let mut mind=json!(mind::found_mind(s,&serde_json::from_value(bare).expect("a firm's row")));
        for (k,x) in part.as_object().unwrap() { mind[k]=x.clone(); }
        full["mind"]=mind;
    }
    serde_json::from_value(full).expect("a firm's row")
}
/// `f` on the state and the firm handed over, at its place there: an id is the state's own row; a whole row stands in
/// for it, or joins the street, for this one read (shared.mjs firm).
pub fn with_firm<R>(s:&GameState,v:&Value,f:impl FnOnce(&GameState,usize)->R)->R {
    if let Some(id)=v.as_str() { return f(s,firm_at(s,id)); }
    let r=firm_row(s,v);
    let mut g=s.clone();
    let i=match g.rivals.iter().position(|x|x.id==r.id) { Some(i)=>{g.rivals[i]=r;i}, None=>{g.rivals.push(r);g.rivals.len()-1} };
    f(&g,i)
}
/// A holder as the test holds it, which may name only the fields the rule reads.
pub fn holder_row(v:&Value)->Holder {
    let mut full=json!({"id":"q","name":"","kind":"local","tier":"small","since":0,"note":""});
    for (k,x) in v.as_object().expect("a holder") { full[k]=x.clone(); }
    serde_json::from_value(full).expect("a holder")
}
pub fn grade(v:&Value)->Option<&'static str> { v.as_str().map(|g|ListingCond::from_js(g).expect("a grade").as_str()) }
pub fn sale_why(v:&Value)->seller::SaleWhy {
    match v.as_str() { Some("duress")=>seller::SaleWhy::Duress, Some("forced")=>seller::SaleWhy::Forced, Some("voluntary")=>seller::SaleWhy::Voluntary, x=>panic!("no such sale {x:?}") }
}
/// The held economy with the fields handed over in place of its own (null: the economy has none).
pub fn econ_with(s:&GameState,v:&Value)->Econ {
    let mut e=s.econ.clone();
    macro_rules! put { ($x:expr)=>{ serde_json::from_value($x.clone()).expect("an economy's field") } }
    for (k,x) in v.as_object().expect("economy") { match k.as_str() {
        "stock"=>e.stock=put!(x),"occupied"=>e.occupied=put!(x),"rentIdx"=>e.rentIdx=put!(x),
        "darkSf"=>e.darkSf=put!(x),"pool"=>e.pool=put!(x),"turnMeas"=>e.turnMeas=put!(x),"effRentIdx"=>e.effRentIdx=put!(x),
        "rentFilt"=>e.rentFilt=put!(x),"comps"=>e.comps=put!(x),"tierCtx"=>e.tierCtx=put!(x),
        _=>panic!("no fixture for econ.{k}")
    }}
    e
}
/// a lot's record as the state holds it, not as a test holds it
pub fn rec_of(p:&JsMap<ParcelRecord>,s:&GameState,bbl:&str)->ParcelRecord { lots::resolve_rec(p,s,&mut lots::TownSnap::new(s,p),bbl).unwrap_or_else(||panic!("no lot {bbl}")) }
pub fn rec_at(s:&GameState,bbl:&str)->ParcelRecord { lots::with_parcels(|p|rec_of(p,s,bbl)) }
/// `f` at a market's land prices
pub fn on_land<R>(e:&Econ,f:impl FnOnce(&value::LandPx)->R)->R { let mk=land::market_of(e); f(&value::LandPx::new(e,mk.as_ref())) }
/// `f` on one lot of the town as it stands: the town, the land price, the lots resolved, a lot's schemes, its record.
pub fn on_town<R>(s:&GameState,bbl:&str,f:impl for<'l> FnOnce(&maturities::Town,&value::LandPx,room::Recs,&dyn Fn(&ParcelRecord)->Option<firmplans::Lot<'l>>,&ParcelRecord)->R)->R {
    lots::with_parcels(|p|{
        let t=maturities::Town::new(s,p);
        let rec=t.rec(s,bbl).unwrap_or_else(||panic!("no lot {bbl} in the town"));
        t.read(s,|lp,recs,lot_for|f(&t,lp,recs,lot_for,&rec))
    })
}
/// A deal view and the price it reads the deed at, struck again on what it was struck on (shared.mjs struckOn): an
/// owner's own read of its deed ({holder}), or the deed at a price ({price, cond, condIdx}), `outside` when read as a
/// firm on the street reads the player's.
pub fn view_of(s:&GameState,lp:&value::LandPx,rec:&ParcelRecord,v:&Value)->Option<(dealview::DealView,f64)> {
    if let Some(h)=v.get("holder") { return holderfloor::holder_view(s,lp,rec,&rec.bbl,h.as_str()); }
    let price=v["price"].as_f64().expect("a view's price");
    let strike=||dealview::deal_view(s,lp,rec,&rec.bbl,price,grade(&v["cond"]),v["condIdx"].as_f64(),false,false,false,false);
    (if v["outside"]==true {dealview::as_outsider(strike)} else {strike()}).map(|x|(x,price))
}
pub fn view_json(v:&dealview::DealView)->Value {
    let mut out=json!({"k":v.k,"cond":v.cond,"condIdx":v.cond_idx,"noiPre":v.noi_pre,"stabPre":v.stab_pre,"tau":v.tau,"leaseCap":v.lease_cap,"cx":v.cx,
        "catchUp":v.catch_up,"debtA":v.debt_a,"occ":v.occ,"land":v.land});
    if let Some(x)=v.abate { out["abate"]=json!(x); }
    out
}
