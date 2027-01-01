// QA readers and steps: ground leases, taxes, banks and the city. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{BudgetLines, CreditRecord, DeskPx, Econ, GroundLease, HoldingGroundRentOut, Lender, ParcelRecord, PortfolioListing};

/// an argument as an engine type
macro_rules! get { ($t:ty,$v:expr)=>{ serde_json::from_value::<$t>($v.clone()).unwrap_or_else(|e|panic!("{}: {e}",stringify!($t))) } }
fn num(a:&Value,i:usize)->f64 { a[i].as_f64().unwrap_or_else(||panic!("argument {i} is not a number")) }
fn sheet(id:&Value)->quote::Product { quote::product_by_id(id.as_str().expect("product id")).expect("unknown product") }

/// a lease's terms as JSON and back
fn terms_out(t:&appraise::GroundTerms)->Value {
    json!({"rentYr":t.rent_yr,"stepFrac":t.step_frac,"stepEvery":t.step_every,"yrsToStep":t.yrs_to_step,"yrsLeft":t.yrs_left,
        "resetEvery":t.reset_every,"yrsToReset":t.yrs_to_reset,"improvementSf":t.improvement_sf,"cap":t.cap})
}
fn terms_in(v:&Value)->appraise::GroundTerms {
    let n=|k:&str|v[k].as_f64().unwrap_or_else(||panic!("terms without {k}"));
    appraise::GroundTerms { rent_yr:n("rentYr"),step_frac:n("stepFrac"),step_every:n("stepEvery"),yrs_to_step:n("yrsToStep"),yrs_left:n("yrsLeft"),
        reset_every:v["resetEvery"].as_f64(),yrs_to_reset:n("yrsToReset"),improvement_sf:n("improvementSf"),cap:get!(Option<(f64,f64,f64)>,v["cap"]) }
}
/// one desk's offer in a contest: a row without `room` is not limited by it
fn contest(q:&Value)->quote::Contest {
    quote::Contest { lender:tables::LENDER_NAMES.iter().copied().find(|n|q["lender"]==**n).expect("unknown desk"),
        product:q["product"].as_str().map_or("",|id|sheet(&json!(id)).id),
        rate_pct:q["ratePct"].as_f64().expect("rate"),principal:q["principal"].as_f64().unwrap_or(0.0),room:q["room"].as_f64(),over:q["over"].as_f64().unwrap_or(0.0) }
}
fn contests(v:&Value)->Vec<quote::Contest> { v.as_array().expect("offers").iter().map(contest).collect() }
fn at_econ(s:&GameState,e:&Value)->GameState { let mut g=s.clone(); g.econ=get!(Econ,e); g }

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    let klass=|i:usize|a[i].as_str();
    Some(Ok(match name {
        // ---- the land under a building
        "land.groundYield"=>json!(appraise::ground_yield_pct(&get!(Econ,a[0]))),
        "land.growth"=>json!(dealview::underwritten_growth_pct(&get!(Econ,a[0]))),
        "land.rentRate"=>json!(appraise::ground_rent_rate(&get!(Econ,a[0]),num(a,1),num(a,2),num(a,3))),
        "land.leaseTerms"=>terms_out(&credit::ground_lease_terms(&get!(GroundLease,a[0]),&get!(Econ,a[1]),num(a,2),num(a,3))),
        "land.leaseholdTerms"=>terms_out(&appraise::leasehold_terms(&get!(HoldingGroundRentOut,a[0]),num(a,1),num(a,2))),
        "land.leasePv"=>json!(appraise::ground_lease_pv(&terms_in(&a[0]),num(a,1),&get!(Econ,a[2]))),
        "land.leaseholdPv"=>json!(appraise::leasehold_ground_pv(&get!(HoldingGroundRentOut,a[0]),&get!(Econ,a[1]),num(a,2),num(a,3),num(a,4))),
        // a lot's price and a leased fee's on the record handed over, not the one the lot resolves to
        "land.lotValue"|"land.feeValue"=>{
            let bare=get!(ParcelRecord,a[0]);
            let e=get!(Econ,a[1]);
            let mk=land::market_of(&e);
            let lp=value::LandPx::new(&e,mk.as_ref());
            if name=="land.lotValue" {json!(lp.value(&bare))}
            else {json!(credit::leased_fee_value(&get!(GroundLease,a[2]),&lp,&bare,&e,num(a,3),num(a,4)))}
        }
        // [what the lessee may build, its floors], or [] when it builds nothing
        "land.lesseeProgram"=>lots::with_parcels(|p|{
            let mut snap=lots::TownSnap::new(s,p);
            let Some((sf,floors))=groundlease::ground_lessee_buildable_sf(s,p,&mut snap,key,klass(0).expect("use")) else {return json!([])};
            json!([sf,floors])
        }),
        "land.propertyCf"=>lots::with_parcels(|p|json!(summary::portfolio_property_monthly_cf(s,p,&mut lots::TownSnap::new(s,p)))),
        "reo.reservation"=>json!(engine_rs::actions::portfolio::book_reservation(&get!(PortfolioListing,a[0]))),

        // ---- the desks
        "bank.pricing"=>json!(pricing::desk_pricing(s,&get!(Lender,a[0]))),
        "bank.economicCost"=>json!(pricing::economic_cost(&get!(DeskPx,a[0]),key,a[1].as_f64())),
        "bank.loanEl"=>json!([quote::loan_el(s,&sheet(&json!(key)),num(a,0),klass(1),num(a,2))]),
        "bank.minDscr"=>json!(sheet(&json!(key)).min_dscr),
        "bank.deskQuotes"=>json!(quote::desk_quotes(s,num(a,0),num(a,1),klass(2),None,klass(3)).iter()
            .map(|q|json!({"lender":q.lender,"product":q.product,"ratePct":q.rate_pct,"termM":q.term_m,"principal":q.principal,"over":q.over})).collect::<Vec<_>>()),
        // what every lender offers a private owner on the loan it has on this building, as its renewal reads them
        "bank.ownerQuotes"=>lots::with_parcels(|p|{
            let x=s.streetLoans.as_ref().and_then(|l|l.get(key)).expect("a private loan");
            let read=lots::resolve_rec(p,s,&mut lots::TownSnap::new(s,p),key).map_or_else(Default::default,|r|engine_rs::month::balloon::read_of(s,&r,Some(engine_rs::month::flats::grade_of(s,&r))));
            let who=engine_rs::month::holderlife::keeper_by_id(s,p,&x.holderId);
            json!(streetloans::shop_offers(s,&x.holderId,&who,x.value.0,x.noiYr.0,x.balance.0,Some(&x.klass),read,None).iter()
                .map(|q|json!({"lender":q.lender,"product":q.product,"ratePct":q.rate_pct,"principal":q.principal,"over":q.over})).collect::<Vec<_>>())
        }),
        "bank.matchedRate"=>json!(quote::matched_rate(s,&contest(&a[0]),&contests(&a[1]),num(a,2),num(a,3),klass(4))),
        "bank.streetRateAt"=>json!(dealview::street_rate_at(s,&sheet(&json!(key)),num(a,0),klass(1))),
        "bank.relDiscountAt"=>json!(rivaldebt::rel_discount_at(s,&sheet(&json!(key)),get!(Option<CreditRecord>,a[0]).as_ref())),
        "bank.regularOff"=>json!(lenderfile::Regular::firm(s,key).off(klass(0).expect("lender"))),
        "bank.deskRoom"=>json!([rivaldebt::desk_room(s,&get!(Lender,a[0]),key,a[1]==true)]),
        "bank.nameLimit"=>json!([rivaldebt::name_limit(s,&get!(Lender,a[0]))]),
        "bank.hasRoom"=>json!(streetloans::desk_has_room(s,key,klass(0).expect("holder"),num(a,1),&get!(std::collections::HashMap<String,f64>,a[2]),num(a,3),
            get!(Option<std::collections::HashMap<String,f64>>,a[4]).as_ref())),
        "bank.parentOf"=>json!([lenders::parent_of(key)]),
        "bank.capitalFloor"=>json!(lenders::capital_floor(key,klass(0).expect("kind"),num(a,1))),

        // ---- City Hall
        "city.totals"=>{let l=get!(BudgetLines,a[0]);json!([citygov::rev_total(&l.rev),citygov::spend_total(&l.spend)])}
        "city.renewalAsk"=>json!(flats::renewal_ask(&at_econ(s,&a[0]),num(a,1),num(a,2),num(a,3))),
        "city.flatRollStep"=>json!(holding::flat_roll_step(&get!(Econ,a[0]),num(a,1),num(a,2),num(a,3))),
        "city.hereRel"=>json!(households::here_rel(&households::X::of(&at_econ(s,&a[0])))),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        "land.tickLeaseholds"=>lots::with_parcels(|p|{let mut snap=lots::TownSnap::new(g,p);leasingmonth::tick_leaseholds(g,p,&mut snap);Value::Null}),
        "land.tickTaxAppeals"=>lots::with_parcels(|p|{let mut snap=lots::TownSnap::new(g,p);leasingmonth::tick_tax_appeals(g,p,&mut snap);Value::Null}),
        "land.tickGroundLeases"=>lots::with_parcels(|p|{groundlease::tick_ground_leases(g,p);Value::Null}),
        "land.leaseOffBook"=>{auction::transfer_ground_lease_off_book(g,key);Value::Null}
        "land.leaseDefault"=>lots::with_parcels(|p|{
            let mut dv=streetmonth::DeskViews::new(p);
            let mut snap=lots::TownSnap::new(g,p);
            groundlease::default_ground_lease(g,&mut dv,p,&mut snap,key);
            Value::Null
        }),
        "reo.open"=>lots::with_parcels(|p|{portfolios::open_reo_portfolio(g,p,key,&get!(Vec<String>,a[0]),a[1].as_str(),a[2].as_f64());Value::Null}),
        // one package deed settled with its desk at `price`, off the package's own book
        "reo.settle"=>{
            let bk=g.portfolios.iter().flatten().find(|x|x.id==a[0]).and_then(|x|x.reoBooks.as_ref()).and_then(|m|m.get(key)).cloned().expect("a deed on the package's book");
            let desk=a[1].as_str().expect("desk");
            portfolios::settle_reo_sale(g,key,Some(desk),Some(bk.reoBook.0),bk.reoLoss.map(|v|v.0),bk.reoShare.map(|v|v.0),num(a,2));
            Value::Null
        }
        "bank.priceDesks"=>{lenders::price_desks(g);Value::Null}
        "bank.noteShutOut"=>{let won=contest(&a[0]);quote::note_shut_out(g,&won,&contests(&a[1]),num(a,2));Value::Null}
        "bank.pickDesk"=>{
            let o=rivaldebt::Ask{klass:a[3].as_str(),stab:None,read:a[4].as_str().into(),opening:a[5]==true,record:a[6]==true,..Default::default()};
            let w=rivaldebt::pick_desk(g,key,num(a,0),num(a,1),num(a,2),o,get!(Option<CreditRecord>,a[7]).as_ref());
            w.map_or(Value::Null,|w|json!({"lender":w.lender,"product":w.product,"ratePct":w.rate_pct,"termM":w.term_m,"amount":w.amount}))
        }
        "bank.tickStreetLoans"=>lots::with_parcels(|p|{streetloans::tick_street_loans(g,p);Value::Null}),
        _=>return None
    }))
}
