// Extra observations for headless tests. Linked only into the QA wasm module.
// The desktop and the ordinary typed engine never compile this file.
use engine_rs::{month::*, state::types::Holding};
use serde_json::{json, Value};
use wasm_bindgen::prelude::*;
use engine_rs::state::types::GameState;

#[path="qa/talks.rs"] mod qa_talks;
#[path="qa/selling.rs"] mod qa_selling;
#[path="qa/firms.rs"] mod qa_firms;
#[path="qa/funds.rs"] mod qa_funds;
#[path="qa/holders.rs"] mod qa_holders;
#[path="qa/loans.rs"] mod qa_loans;
#[path="qa/credit.rs"] mod qa_credit;
#[path="qa/ground.rs"] mod qa_ground;
#[path="qa/leasing.rs"] mod qa_leasing;
#[path="qa/tenants.rs"] mod qa_tenants;
#[path="qa/town.rs"] mod qa_town;
#[path="qa/dev.rs"] mod qa_dev;
#[path="qa/market.rs"] mod qa_market;
#[path="qa/economy.rs"] mod qa_economy;
#[path="qa/shocks.rs"] mod qa_shocks;

type Read=fn(&str,&str,&Value,&GameState)->Option<Result<Value,String>>;
type Step=fn(&str,&str,&Value,&mut GameState)->Option<Result<Value,String>>;
const READS:&[Read]=&[qa_talks::read,qa_selling::read,qa_firms::read,qa_funds::read,qa_holders::read,qa_loans::read,qa_credit::read,qa_ground::read,qa_leasing::read,qa_tenants::read,qa_town::read,qa_dev::read,qa_market::read,qa_economy::read,qa_shocks::read];
const STEPS:&[Step]=&[qa_talks::step,qa_selling::step,qa_firms::step,qa_funds::step,qa_holders::step,qa_loans::step,qa_credit::step,qa_ground::step,qa_leasing::step,qa_tenants::step,qa_town::step,qa_dev::step,qa_market::step,qa_economy::step,qa_shocks::step];

#[wasm_bindgen]
pub fn qa_read(name: &str, key: &str, args: &str) -> Result<String, String> {
    let a: Value = serde_json::from_str(args).map_err(|e| e.to_string())?;
    let n = || a[0].as_f64().expect("numeric argument");
    let text = || a[0].as_str().expect("string argument");
    with_held(|s| {
        let rec = || {
            lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), key))
                .expect("missing parcel")
        };
        let h = || s.holdings.get(key).expect("missing holding");
        let out=match name {
            "portfolioDepth"=>lots::with_parcels(|p| {
                let mut game=s.clone();
                let deeds:Vec<String>=serde_json::from_value(a[0].clone()).unwrap();
                json!(portfolio::portfolio_buyers(&mut game,p,&deeds,a[1].as_f64().unwrap()).len())
            }),
            "planLeads"=>json!(tables::PLAN_LEAD_M),
            // each firm's kind of money and the weight it puts on its own forecast, by class
            "firmMinds"=>Value::Object(s.rivals.iter().map(|r|(r.id.clone(),json!({"capital":mind::mind_of(s,r).capital,
                "lambda":r.fc.iter().flat_map(|f|f.e.keys()).map(|k|(k.to_string(),workout::forecast_lambda(r,k))).collect::<std::collections::HashMap<_,_>>()}))).collect()),
            // The player action deliberately supplies cost_mult=None. The
            // residual identity requires the desk's ground-only quote.
            "residualPlan"=>lots::with_parcels(|p| {
                let ask=devplan::Ask {
                    use_:text().into(),floors:a[1].as_f64().unwrap(),coverage:a[2].as_f64().unwrap(),
                    cost_mult:Some(a[3].as_f64().unwrap()),land_basis:Some(a[4].as_f64().unwrap()),
                    lead_m:a[5].as_f64().unwrap(),product:a[6].as_str().map(String::from),
                    spec:0.5,ltc_wanted:None,bts:None,grades:None,mix:None,shell:false,
                    player:Some(devplan::PlayerAsk::default())
                };
                json!([devplan::plan_development(s,p,key,&ask).map(|x|x.hurdle_ratio)])
            }),
            "retailFloors"=>json!(engine_rs::land::value::RETAIL_FLOORS_MAX),
            "majorLease"=>json!(autolease::is_major_lease(&rec(),&serde_json::from_value(a[0].clone()).unwrap())),
            "officeQueue"=>{
                let mut market=land::market_of(&s.econ).unwrap();
                market.landQueue=Some(serde_json::from_value(a[0].clone()).unwrap());
                let points:Vec<f64>=serde_json::from_value(a[1].clone()).unwrap();
                json!(points.into_iter().map(|psf|engine_rs::land::value::queue_factor(&market,engine_rs::land::market::OFFICE,psf)).collect::<Vec<_>>())
            },
            "fundTerms"=>json!({"FUND_GP_COINVEST":fundraise::FUND_GP_COINVEST,
                 "FUND_INVEST_M":tables::FUND_INVEST_M,"FUND_BORROW_CAP":tables::FUND_BORROW_CAP,
                 "RING_RAMP":portfolio::RING_RAMP,"SUCCESSOR_DRY_SHARE":tables::SUCCESSOR_DRY_SHARE}),
            "poolLeft"=>json!(investors::pool_left(investors::investor_pool(&mut s.clone()),key)),
            "playerSources"=>json!(fundraise::player_sources(&mut s.clone())),
            "legalCost"=>json!(engine_rs::actions::fund::raise_legal_cost(s,n())),
            "locRate"=>json!(pricing::loc_rate(s)),
            "deposits"=>json!(deedexit::deposits_on(&serde_json::from_value(a[0].clone()).map_err(|e|e.to_string())?)),
            "fundRead"=>{
                let f=serde_json::from_value(a[0].clone()).map_err(|e|e.to_string())?;
                let amt=a[1].as_f64().unwrap_or_default();
                match key {
                    "waterfall"=>{
                        let w=fund::waterfall(&f,amt);
                        json!({"pref":w.pref,"capital":w.capital,"split":w.split,"promote":w.promote,"toGpCoinvest":w.to_gp,"toLp":w.to_lp})
                    },
                    "gpCapitalShare"=>json!(fund::gp_capital_share(&f)),
                    "lpWouldEndPeriod"=>json!(fund::lp_would_end_period(&f,amt)),
                    "deployed"=>{let d=fund::deployed_of(&f);json!({"deployed":d,"behindM":fund::behind_m(&f,d,amt)})},
                    "successor"=>json!([engine_rs::actions::fund::successor_bar(&f,amt)]),
                    _=>return Err(format!("missing fund read {key}"))
                }
            },
            "mixes"=>json!(engine_rs::actions::portfolio::mixes_vehicles(s,&serde_json::from_value::<Vec<String>>(a[0].clone()).unwrap())),
            "onFund"=>json!(portfolio::on_fund_book(s,key)),
            "deployRamp"|"package"|"canClose"=>lots::with_parcels(|p|{
                let mut g=s.clone();
                let r:engine_rs::state::types::Rival=serde_json::from_value(a[0].clone()).unwrap();
                let i=g.rivals.iter().position(|x|x.id==r.id).unwrap();
                g.rivals[i]=r;
                match name {
                    "package"=>json!(portfolio::package_can_close(&mut g,p,i,&serde_json::from_value::<Vec<String>>(a[1].clone()).unwrap(),a[2].as_f64().unwrap(),false)),
                    "canClose"=>json!(closing::rival_can_close(&mut g,p,i,&rec(),a[1].as_f64().unwrap(),a[2].as_bool().unwrap_or(false))),
                    _=>json!(bidder::deploy_ramp(&g,&g.rivals[i]))
                }
            }),
            "chungSlope"=>json!(corporate::chung_slope(n())),
            "downsFlow"=>json!(firmentry::downs_flow(n())),
            "proRata"=>{
                let pool=|v:&Value| match v.as_str().unwrap(){"local"=>"local","family"=>"family",_=>panic!("unexpected test pool")};
                let wants=serde_json::from_value::<Vec<f64>>(a[0].clone()).unwrap();
                let ids=a[1].as_array().unwrap().iter().map(|row|row.as_array().unwrap().iter().map(pool).collect()).collect::<Vec<Vec<_>>>();
                let order=a[3].as_array().unwrap().iter().map(pool).collect::<Vec<_>>();
                let left=order.iter().map(|id|(*id,a[2][*id].as_f64().unwrap_or(0.0))).collect::<Vec<_>>();
                json!(firmentry::pro_rata_fill(&wants,&ids,&left,&order))
            },
            "returns"=>{
                let mut g=s.clone();
                let template=g.rivals[0].clone();
                g.month.0=a[1].as_f64().unwrap();
                g.rivals=a[0].as_array().unwrap().iter().map(|v|{
                    let mut r=template.clone();
                    r.id=v["id"].as_str().unwrap().into();
                    r.name=r.id.clone();
                    r.record=Some(serde_json::from_value(v["record"].clone()).unwrap());
                    r
                }).collect();
                let at=a[2].as_f64().unwrap_or_default();
                match key {
                    "record"=>json!([firmend::record_return(&g.rivals[0],at)]),
                    "street"=>json!([firmend::street_return(&g,at,&mut Default::default())]),
                    "trailing"=>json!([firmentry::trailing_return(&g.rivals[0])]),
                    "factors"=>{
                        let rows=a[2].as_array().unwrap().iter().enumerate().map(|(i,b)|(i,b.as_f64().unwrap())).collect::<Vec<_>>();
                        json!(firmentry::core_flow_factors(&rows,&g))
                    },
                    _=>return Err("unknown return probe".into())
                }
            },
            "fundCap"=>json!(tables::FUND_BORROW_CAP),
            "investM"=>json!(tables::FUND_INVEST_M),
            "bankShare"=>json!(tables::BANK_CRE_SHARE),
            "gpClaim"=>json!(fund::gp_interest_in_fund(&serde_json::from_value(a[1].clone()).map_err(|e|e.to_string())?,n())),
            "mezz"=> {
                let mut h:Holding=serde_json::from_value(a[1].clone()).map_err(|e|e.to_string())?;
                let all=facility::stack_payoff(&h,n(),&s.econ);
                h.mezz=None;
                let senior=facility::stack_payoff(&h,n(),&s.econ);
                json!({"mezzBal":all.0-senior.0,"mezzPenalty":all.1-senior.1})
            },
            "foreclosure"|"court"=>lots::with_parcels(|p|{
                let town=maturities::Town::new(s,p);
                let rec=town.rec(s,key).expect("collateral");
                let claim=a[1].as_f64().unwrap();
                town.read(s,|lp,recs,lot|{
                    if name=="court" {
                        let (px,top,i)=maturities::courthouse_bid(s,lp,recs,&rec,key,n(),claim,lot(&rec).as_ref());
                        json!({"px":px,"top":top,"r":i.map(|j|&s.rivals[j])})
                    } else {
                        let (px,bid,i)=maturities::foreclosure_sale(s,lp,recs,&rec,key,n(),claim,lot(&rec).as_ref());
                        json!({"px":px,"bid":bid,"winner":i.map(|j|&s.rivals[j])})
                    }
                })
            }),
            // Exercise the production operating settlement on a disposable
            // state. Return deed-level inputs, never a synthetic cash leg.
            "settlements"=>lots::with_parcels(|p| {
                let mut copy=s.clone();
                let mut rows=Vec::new();
                for (i, r) in s.rivals.iter().enumerate() {
                    if r.failedM.is_some() { continue; }
                    let mo=rivalbook::rival_money(&mut copy,p,i);
                    let loans=firmbills::rows_of(&copy,&r.id).into_iter()
                        .map(|x|(&x.bbl,x.balance.0,x.ratePct.0)).collect::<Vec<_>>();
                    rows.push(json!({
                        "id":r.id,"closing":copy.rivals[i].cash,"deeds":mo.by,
                        "service":mo.by_row,"interest":mo.interest,"deposit":mo.on_deposit,
                        "lineRate":firmbills::line_rate_pct(s,r),"loans":loans
                    }));
                }
                json!(rows)
            }),
            "extensions"=>{
                let mut r=s.rivals.iter().find(|r| r.debt.0>0.0 && !r.bbls.is_empty()).ok_or("no borrower")?.clone();
                let owned=r.bbls[0].clone();
                firmops::set_extended(&mut r,&owned,s.month.0+1.0);
                firmops::set_extended(&mut r,"disposed",s.month.0+1.0);
                let before=r.extendedTo.clone();
                rivalbook::prune_extensions(&mut r);
                let active=r.extendedTo.clone();
                r.debt.0=0.0;
                rivalbook::prune_extensions(&mut r);
                json!([owned,before,active,r.extendedTo])
            }
            "fee"=>lots::with_parcels(|p|{
                let mut copy=s.clone();
                let cost=h().costBasis.0;
                // Exercise the legacy syndicate settlement on an inherited
                // deed. Use its own basis and the engine's actual fee terms.
                syndicate::form_syndication(&mut copy,key,cost,cost,0.0,None);
                fund::log_books_deed(&mut copy,"bought",cost,key,false);
                copy.cash.0-=cost;
                syndicate::settle_syndications(&mut copy,p);
                let open=copy.syndications.as_ref().unwrap().get(key).unwrap().clone();
                copy.month.0+=1.0;
                syndicate::settle_syndications(&mut copy,p);
                let closed=copy.syndications.as_ref().unwrap().get(key).unwrap();
                json!({"open":open,"closed":closed,"cash":copy.cash,"books":copy.books})
            }),
            "contractors"=>{
                let mut copy=s.clone();
                contractors::tick_contractors(&mut copy);
                json!({"gc":copy.econ.gcs,"jobs":copy.cityJobs,"dev":copy.developments,
                    "sf":tables::GC_JOB_SF,"months":tables::JOB_MONTHS,"maintenance":tables::MAINT_NET,
                    "overhead":tables::OVERHEAD,"office":tables::get(tables::HARD_COST_PSF,"office")})
            }
            "ownerClose"=>lots::with_parcels(|p| {
                let mut copy=s.clone();
                let loan=s.streetLoans.as_ref().unwrap().get(key).unwrap().clone();
                let seller=loan.holderId.clone();
                let price=n();
                let costs=firmplans::street_sale_cost(price,s);
                let penalty=holderfloor::street_prepay_penalty(&loan,s.month.0,&s.econ);
                let holder=owners::register(s,p).into_iter().find(|h|h.id==seller).expect("unknown holder");
                let mk=land::market_of(&s.econ);
                let lp=value::LandPx::new(&s.econ,mk.as_ref());
                let mut snap=lots::TownSnap::new(s,p);
                let property=lots::resolve_rec(p,s,&mut snap,key).unwrap();
                let tax=holderfloor::holder_sale_tax(s,p,&mut snap,&lp,&holder,&property,key,price).tax;
                streetloans::owner_closes(&mut copy,p,&mut snap,&lp,&seller,Some(loan),key,price);
                json!({"costs":costs,"tax":tax,"penalty":penalty,
                    "cash":copy.holderCash.as_ref().unwrap().get(&seller),
                    "loan":copy.streetLoans.as_ref().unwrap().get(key),
                    "deed":copy.streetDeedHolder.as_ref().and_then(|m|m.get(key))})
            }),
            "ownerService"=>lots::with_parcels(|p| {
                let mut copy=s.clone();
                streetloans::pay_month(&mut copy,p);
                let service=copy.streetLoans.iter().flat_map(|l|l.0.iter()).map(|(k,x)|{
                    let mut row=s.streetLoans.as_ref().unwrap().get(k).unwrap().clone();
                    row.ratePct=x.ratePct;
                    (k,streetloans::street_debt_service(s,&row))
                }).collect::<Vec<_>>();
                json!({"cash":copy.holderCash,"loans":copy.streetLoans,"service":service})
            }),
            "linePayment"|"workout"=>lots::with_parcels(|p| {
                let mut copy=s.clone();
                let mut dv=streetmonth::DeskViews::new(p);
                let mut snap=lots::TownSnap::new(&copy,p);
                if name=="linePayment" {
                    let paid=credit::fund_cash_need(&mut copy,&mut dv,p,&mut snap,n(),true);
                    json!({"paid":paid,"loc":copy.loc,"cash":copy.cash})
                } else {
                    let fundable=playerworkout::coupon_fundable(&mut copy,&mut dv,p,&mut snap,n());
                    playerworkout::tick_workouts(&mut copy,&mut dv,p,&mut snap);
                    json!({"fundable":fundable,"state":serde_json::to_string(&copy).unwrap()})
                }
            }),
            "prices"=>{
                let desks=s.lenders.as_ref().ok_or("no desks")?;
                json!(desks.iter().map(|l|(&l.name,pricing::desk_pricing(s,l))).collect::<Vec<_>>())
            }
            "exposure"=>{
                // tick_lenders recounts player exposure using its private desk_totals.
                let mut copy=s.clone();
                lenders::tick_lenders(&mut copy);
                json!(copy.lenders.as_ref().unwrap().iter().map(|l|(&l.name,l.yours)).collect::<Vec<_>>())
            }
            "extend"=>json!(workout::desk_will_extend(s,key,n(),None)),
            "paper"=>{
                let mut loan=s.holdings.0.iter().find_map(|(_,h)|match &h.loan {engine_rs::state::Nullable::Val(l)=>Some(l.clone()),_=>None}).ok_or("fixture needs a full loan")?;
                loan.product=key.to_string();
                loan.holder=Some(text().to_string());
                json!(privatecredit::is_private_paper(&loan))
            }
            "draw"=>{
                let mut copy=s.clone();
                let u=nation::draw(&mut copy,key);
                json!([u,copy.rng,copy.streams])
            }
            "vehicle"=>{
                let h=h();
                let kind=match sale::vehicle_of(s,h) {
                    Some(sale::Vehicle::Fund)=>"fund",Some(sale::Vehicle::Jv(_))=>"jv",
                    Some(sale::Vehicle::Co(_))=>"co",Some(sale::Vehicle::Syn(_))=>"syndicate",None=>"none"
                };
                let (sponsor,vehicle,partner)=playerexit::route_proceeds(s,Some(h),n());
                json!([kind,sale::purse_is_fund(s,h),sponsor,vehicle,partner])
            }
            "tax"=>{
                let deed:Holding=serde_json::from_value(a[1].clone()).map_err(|e|e.to_string())?;
                let (net,gain,tax,_,_)=sale::sale_tax_quote(&deed,n(),s);
                json!({"net":net,"gain":gain,"tax":tax})
            }
            "value"|"conveyed"=>{
                let mk=land::market_of(&s.econ);
                let lp=value::LandPx::new(&s.econ,mk.as_ref());
                if name=="value" {
                    json!(appraise::holding_value(&lp,&rec(),&s.econ,&holding::HoldView::of(h()),Some(s.month.0)))
                } else { json!(appraise::conveyed_value(s,&lp,&rec(),a[0]==true,None)) }
            }
            "noi"=>json!(value::noi_yr(&rec(),&s.econ,text(),false,None)),
            "after"=>json!(dealview::noi_after_tax_yr(&rec(),&s.econ,text(),a[1].as_f64().unwrap())),
            "roll"=>{
                let r=rec();
                let vessel:Holding=serde_json::from_value(json!({"bbl":key,"boughtM":s.month.0,
                    "costBasis":0,"loan":null,"condition":text(),"tenants":[],"cfHistory":[],"occ":0,"programsDone":{}}))
                    .map_err(|e|e.to_string())?;
                json!(leasingmonth::gen_rent_roll_unsettled(s,&r,&vessel,false).tenants)
            }
            "vac"=>{
                let e=&s.econ;
                let stock=e.stock.get(key).map_or(0.,|x|x.0).max(1.);
                json!((econ::dark_sf_of(e,key)+econ::between_tenants_sf(e.occupied.get(key).map_or(0.,|x|x.0),key,e))/stock)
            }
            "spread"=>json!(pricing::live_spread(s.econ.deskPx.as_ref().and_then(|m|m.get(key)).ok_or("missing desk")?,text(),None)),
            "products"=>json!(quote::products().map(|p|json!({"id":p.id,"lender":p.lender,"floating":p.floating,"bridge":p.bridge,"mezz":p.mezz})).collect::<Vec<_>>()),
            "sectors"=>json!(tables::SECTORS),
            // tools/econaudit-core.mjs: each group of lots added up on one held month, use by use (office, retail,
            // multifamily, industrial; a mixed building counts as an office)
            "groupSums"=>lots::with_parcels(|p| {
                let groups:Vec<Vec<String>>=serde_json::from_value(a[0].clone()).unwrap();
                let mk=land::market_of(&s.econ);
                let lp=value::LandPx::new(&s.econ,mk.as_ref());
                let mut snap=lots::TownSnap::new(s,p);
                json!(groups.iter().map(|g| {
                    let (mut rent,mut occ,mut n)=([0.0;4],[0.0;4],[0.0;4]);
                    let (mut land,mut lots,mut built,mut cap,mut val)=(0.0,0.0,0.0,0.0,0.0);
                    for b in g {
                        let Some(r)=lots::resolve_rec(p,s,&mut snap,b) else {continue};
                        land+=lp.psf(&r); lots+=1.0;
                        if r.class.as_str()=="land" || !(r.bldgArea.0>0.0) {continue}
                        let u=match r.class.as_str() {"office"|"mixed"=>0,"retail"=>1,"multifamily"=>2,"industrial"=>3,_=>continue};
                        let c=holding::initial_condition(&r);
                        rent[u]+=value::market_rent_psf_yr(&r,&s.econ,c,None);
                        occ[u]+=value::occupancy(&r,&s.econ);
                        n[u]+=1.0;
                        built+=if r.yearBuilt.0>0.0 {r.yearBuilt.0} else {2000.0};
                        cap+=value::cap_rate_for(&r,&s.econ,c,None);
                        val+=value::asset_value(&lp,&r,&s.econ,c,None);
                    }
                    json!({"rent":rent,"occ":occ,"n":n,"land":land,"lots":lots,"built":built,"cap":cap,"val":val})
                }).collect::<Vec<_>>())
            }),
            "stock"=>{
                let mut e=s.econ.clone();
                devmonth::add_stock(&mut e,key,n());
                json!([e.stock,e.darkSf])
            }
            _=>READS.iter().find_map(|f|f(name,key,&a,s)).unwrap_or_else(||Err(format!("unknown QA read {name}")))?
        };
        Ok(out.to_string())
    })
}

// tools/econaudit-core.mjs: what the audit records each month. The whole state is 14 MB of text a month, nearly all of
// it households and rent rolls the audit never reads.
#[wasm_bindgen]
pub fn qa_econ_view() -> Result<String,String> {
    with_held(|s| {
        let rolls=(s.econ.streetRolls.take(),s.econ.flatRolls.take());
        let econ=serde_json::to_string(&s.econ);
        (s.econ.streetRolls,s.econ.flatRolls)=rolls;
        let text=|v:serde_json::Result<String>|v.map_err(|e|e.to_string());
        Ok(format!("{{\"month\":{},\"over\":{},\"cuts\":{},\"econ\":{},\"rivals\":{},\"lenders\":{},\"listings\":{}}}",
            s.month.0,!serde_json::to_value(&s.gameOver).map_err(|e|e.to_string())?.is_null(),s.cutOrder.as_ref().map_or(0,|c|c.len()),text(econ)?,
            text(serde_json::to_string(&s.rivals))?,text(serde_json::to_string(&s.lenders))?,text(serde_json::to_string(&s.listings))?))
    })
}
// The audit's shocks: these fields of the economy replaced, and the state held anew.
#[wasm_bindgen]
pub fn qa_econ_edit(fields:&str) -> Result<(),String> {
    let fields:serde_json::Map<String,Value>=serde_json::from_str(fields).map_err(|e|e.to_string())?;
    let g=with_held(|s| {
        let mut g=s.clone();
        let rolls=(g.econ.streetRolls.take(),g.econ.flatRolls.take());
        let mut econ=serde_json::to_value(&g.econ).map_err(|e|e.to_string())?;
        for (k,v) in fields {econ[k]=v;}
        g.econ=serde_json::from_value(econ).map_err(|e|e.to_string())?;
        (g.econ.streetRolls,g.econ.flatRolls)=rolls;
        Ok(g)
    })?;
    hold_state(g);
    Ok(())
}
// Private operations for single-step regression fixtures. Always operate on a
// copy. The JS caller explicitly adopts the result and invalidates held state.
#[wasm_bindgen]
pub fn qa_step(name:&str, key:&str, args:&str) -> Result<String,String> {
    let a:Value=serde_json::from_str(args).map_err(|e| e.to_string())?;
    with_held(|s| {
        let mut g=s.clone();
        let amount=||a[0].as_f64().expect("amount");
        let v=match name {
            "loadSave"=>{engine_rs::creation::load::load_save(&mut g)?; Value::Null},
            "logBooks"=>{if let Some(b)=a[1].as_str(){fund::log_books_deed(&mut g,key,amount(),b,false)}else{fund::log_books(&mut g,key,amount())};Value::Null},
            "tickPortfolio"=>lots::with_parcels(|p|json!(portfolio::tick_portfolio(&mut g,p))),
            "settleEstate"=>{let i=g.rivals.iter().position(|r|r.id==key).ok_or("no estate")?;deadfirm::settle_estate(&mut g,i,&mut Default::default());Value::Null},
            "applyDistribute"=>json!(fund::apply_distribute(&mut g,amount())),
            "purchaseEquity"=>{let f=g.fund.as_mut().and_then(|x|x.val_mut()).ok_or("no fund")?; if amount()>f.cash.0{return Err("fixture requires funded equity".into())} fund::move_fund_cash(f,-amount(),"purchase");Value::Null},
            "moveDeposit"=>json!(playernotes::move_deposit_of(&mut g,a[1]==true,amount())),
            "updateReputation"=>json!(reputation::update_reputation(&mut g,&[])),
            "settleFund"=>json!(fund::settle_fund(&mut g)),
            "tickLenders"=>json!(lenders::tick_lenders(&mut g)),
            "tickReceivership"=>json!(lenders::tick_receivership(&mut g)),
            "tickFund"=>json!(fund::tick_fund(&mut g)),
            "vehiclePay"=>json!(signing::vehicle_pay(&mut g,amount(),key)),
            "openWorkout"=>json!(playerloans::open_workout(&mut g,key,serde_json::from_value(a[1].clone()).map_err(|e| e.to_string())?,amount(),a[2]==true)),
            "windDownFund"|"tickFacility"=>lots::with_parcels(|p|{
                let mut dv=streetmonth::DeskViews::new(p);
                let mut snap=lots::TownSnap::new(&g,p);
                if name=="tickFacility" {json!(facility::tick_facility(&mut g,&mut dv,p,&mut snap))}
                else {json!(winddown::wind_down_fund(&mut g,&mut dv,p,&mut snap))}
            }),
            _=>STEPS.iter().find_map(|f|f(name,key,&a,&mut g)).unwrap_or_else(||Err(format!("unknown fixture step {name}")))?
        };
        serde_json::to_string(&(g,v)).map_err(|e|e.to_string())
    })
}
