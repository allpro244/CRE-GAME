// QA readers and steps for the measuring tools (tools/shocks, proof, town-mix). Linked only into the QA build (test/qa.rs).
// Each read sums over the whole town in one call: a tool samples hundreds of buildings a month.
use super::*;
use engine_rs::{creation::composition as C, land::value as V, month::tables as T, state::{types::*, JsMap, JsNum}};

fn num(v:&Value)->f64 {v.as_f64().expect("number")}
fn list(v:&Value)->Vec<String> {serde_json::from_value(v.clone()).expect("lots")}
const CLASSES:[&str;4]=["office","retail","industrial","multifamily"];
/// The class's place in the land kernel's tables.
fn slot(k:&str)->usize {["office","retail","multifamily","industrial"].iter().position(|c|*c==k).expect("a built class")}
fn built(r:&ParcelRecord)->bool {r.class.as_str()!="land"&&r.bldgArea.0>0.0}

/// The street's value of each class's sample on economy `e`, whose cap read may be another month's.
fn sample_value(s:&GameState,p:&JsMap<ParcelRecord>,e:&Econ,sample:&Value)->Value {
    let mk=land::market_of(e);
    let lp=value::LandPx::new(e,mk.as_ref());
    let mut snap=lots::TownSnap::new(s,p);
    Value::Object(CLASSES.iter().map(|k|{
        let mut sum=0.0;
        for b in list(&sample[*k]) {
            let Some(r)=lots::resolve_rec(p,s,&mut snap,&b).filter(built) else {continue};
            let h=s.holdings.get(&b);
            let cond=h.map_or_else(||holding::initial_condition(&r),|h|h.condition.as_str());
            let v=value::asset_value(&lp,&r,e,cond,h.and_then(|h|h.condIdx).map(|x|x.0));
            if !v.is_nan() {sum+=v;}
        }
        (k.to_string(),json!(sum))
    }).collect())
}
/// Every lease a firm of the town holds or looks from: the street's rolls, your buildings, then firms between premises.
fn each_tenant(s:&GameState,mut f:impl FnMut(&Tenant,bool)) {
    for (_,r) in s.econ.streetRolls.iter().flat_map(|m|m.0.iter()) {for t in r.t.iter() {f(t,true);}}
    for (_,h) in s.holdings.0.iter() {for t in h.tenants.iter() {f(t,true);}}
    for k in s.econ.seekers.iter().flatten().filter(|k|k.from.is_none()) {if let Some(t)=&k.t {f(t,false);}}
}

/// Values named by kind of owner (firms, then holders).
fn parties(v:&[f64])->Value {Value::Object(v.iter().enumerate().map(|(i,x)|(C::party_name(i).to_string(),json!(x))).collect())}
fn rows(t:&[&[f64]],keys:&[&str])->Value {
    // a band with no top is null: JSON has no infinity
    json!(t.iter().map(|r|Value::Object(keys.iter().zip(r.iter()).map(|(k,x)|(k.to_string(),json!(x))).collect())).collect::<Vec<_>>())
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // [the sample's value by class, the same at the cap read handed over (or null), the panel's land (or null)]
        "shock.values"=>lots::with_parcels(|p|{
            let at=&a[1];
            let held=(!at.is_null()).then(||{
                let mut e=s.econ.clone();
                e.capRate=serde_json::from_value(at["capRate"].clone()).expect("capRate");
                e.capFit=serde_json::from_value(at["capFit"].clone()).expect("capFit");
                e.locRisk=serde_json::from_value(at["locRisk"].clone()).expect("locRisk");
                sample_value(s,p,&e,&a[0])
            });
            let lots=(!a[2].is_null()).then(||{
                let mk=land::market_of(&s.econ);
                let lp=value::LandPx::new(&s.econ,mk.as_ref());
                let mut snap=lots::TownSnap::new(s,p);
                list(&a[2]).iter().filter_map(|b|lots::resolve_rec(p,s,&mut snap,b)).filter(|r|r.lotArea.0>0.0)
                    .map(|r|lp.value(&r)).filter(|v|!v.is_nan()).sum::<f64>()
            });
            json!([sample_value(s,p,&s.econ,&a[0]),held,lots])
        }),
        // each class's standing buildings, with the rentable feet in them
        "shock.standing"=>lots::with_parcels(|p|{
            let mut out:Vec<(Vec<&str>,f64)>=vec![(Vec::new(),0.0);4];
            for (b,_) in p.0.iter() {
                let Some(r)=lots::resolve_rec_only(p,s,b).filter(built) else {continue};
                let Some(i)=CLASSES.iter().position(|k|*k==r.class.as_str()) else {continue};
                out[i].0.push(b);
                out[i].1+=lots::rentable_sf(&r);
            }
            Value::Object(CLASSES.iter().zip(out).map(|(k,(bbls,sf))|(k.to_string(),json!({"bbls":bbls,"sf":sf}))).collect())
        }),
        // each vacant lot of nobody's, with the building of the class that fills its legal envelope
        "shock.sites"=>lots::with_parcels(|p|{
            let cov=V::MAX_COVERAGE[slot(key)];
            let mut snap=lots::TownSnap::new(s,p);
            json!(p.0.iter().filter_map(|(b,_)|{
                if s.holdings.get(b).is_some()||s.developments.get(b).is_some() {return None;}
                let r=lots::resolve_rec(p,s,&mut snap,b).filter(|r|r.class.as_str()=="land"&&!(r.bldgArea.0>0.0))?;
                let floors=engine_rs::actions::dev::max_floors_for(&r,cov,Some(key)).floor().max(1.0);
                let gross=(r.lotArea.0*cov*floors).round();
                Some(json!({"bbl":b,"demand":r.demandScore,"floors":floors,"cov":cov,"gross":gross,"sf":supply::rentable_from_spec(gross,floors),
                    "job":s.cityJobs.iter().flatten().any(|j|j.bbl==*b),"civic":deskcalls::is_civic_land(s,b)}))
            }).collect::<Vec<_>>())
        }),
        "shock.rentable"=>json!(supply::rentable_from_spec(num(&a[0]),num(&a[1]))),
        // the named firms on the commercial floors, in the order met: heads, feet held and leases
        "shock.firms"=>{
            let mut at:std::collections::HashMap<u64,usize>=Default::default();
            let mut rows:Vec<(f64,String,&str,f64,f64,f64)>=Vec::new();
            each_tenant(s,|t,housed|{
                let k=t.r#use.map_or("office",|u|u.as_str());
                let Some(fid)=t.fid.filter(|_|k!="multifamily") else {return};
                if !housed&&at.contains_key(&fid.0.to_bits()) {return;}
                let i=*at.entry(fid.0.to_bits()).or_insert_with(||{rows.push((fid.0,t.name.clone(),k,0.0,0.0,0.0));rows.len()-1});
                let row=&mut rows[i];
                row.3+=tenantmkt::tenant_heads(t);
                row.5+=1.0;
                if housed {row.4+=t.sf.0;}
            });
            json!(rows.iter().map(|r|json!({"fid":r.0,"name":r.1,"use":r.2,"heads":r.3,"sf":r.4,"leases":r.5})).collect::<Vec<_>>())
        },
        "shock.heads"=>{
            let mut heads=0.0;
            each_tenant(s,|t,_|if t.fid.is_some_and(|f|f.0==num(&a[0])) {heads+=tenantmkt::tenant_heads(t);});
            json!(heads)
        },
        // the most the street's desks lend on a building worth `value` earning `noi`, under the borrower's own ceiling
        "shock.streetLoan"=>json!(dealview::street_refi_proceeds(s,num(&a[0]),num(&a[1]),num(&a[2]),None,None).principal),
        "shock.opex"=>{
            let m=land::market_of(&s.econ).expect("a market");
            json!({"fixed":V::opex_fixed_idx(&m),"ctrl":CLASSES.iter().map(|k|(k.to_string(),json!(V::opex_ctrl_idx(slot(k),&m)))).collect::<serde_json::Map<_,_>>()})
        },
        // the town's pay over the nation's, each in its own prices
        "proof.realPay"=>json!(households::real_pay_rel(&households::X::of(s))),
        "shock.tables"=>json!({"INDUSTRY_IDS":tables::INDUSTRY_IDS,"RETAIL":tables::IND_RETAIL}),

        // ---- who owns the town (creation/composition.rs): the design's tables
        "mix.tables"=>json!({
            "FIRM_KINDS":T::FIRM_KINDS,"HOLDER_KINDS":T::HOLDER_KINDS,"FIRM_CEILING_MAX":T::FIRM_CEILING_MAX,"SYNDICATOR_SHARE":T::SYNDICATOR_SHARE,
            "CBP_TIERS":rows(T::CBP_TIERS_ALL,&["popM","areas","apt","nonres","storage","other","nes"]),
            "CBECS_4B":rows(T::CBECS_4B_ROWS,&["maxSf","reit","corp","indiv"]),
            "KSV9":T::KSV9_ROWS.iter().map(|r|json!({"maxV":r[0],"oodl":r[1],"oodn":r[2],"repe":r[6],"inst":r[7],"foreign":r[8]})).collect::<Vec<_>>(),
            "NP":T::COMP_NP,"OCC_SOME":{"corp":T::OCC_SOME_CORP,"indiv":T::OCC_SOME_INDIV},"CLASS_OCC":T::CLASS_OCC.iter().copied().collect::<std::collections::BTreeMap<_,_>>(),
            "REIT_SPLIT":T::REIT_SPLIT.iter().copied().collect::<std::collections::BTreeMap<_,_>>(),"CORE_OF_INST":T::CORE_OF_INST,"CPI_2012_PER_2024":T::CPI_2012_PER_2024,
            "CAPITAL":T::CAPITAL_LTV.iter().map(|(k,l)|(*k,json!({"ltv":l,"hold":T::get(T::CAPITAL_HOLD,k)}))).collect::<std::collections::BTreeMap<_,_>>()
        }),
        // the built deeds as the opening's deal values them, or (`live`) as the town reads them now
        "mix.deeds"=>lots::with_parcels(|p|{
            let live=a[0]==json!(true);
            let mk=land::market_of(&s.econ);
            let lp=value::LandPx::new(&s.econ,mk.as_ref());
            let mut snap=lots::TownSnap::new(s,p);
            json!(p.0.iter().filter_map(|(b,raw)|{
                let r=if live {lots::resolve_rec(p,s,&mut snap,b)?} else {raw.clone()};
                if !built(&r)||!CLASSES.contains(&r.class.as_str()) {return None;}
                let v=value::asset_value(&lp,&r,&s.econ,holding::initial_condition(&r),None);
                (v>0.0).then(||json!({"id":b,"k":r.class.as_str(),"sf":r.bldgArea,"v":v}))
            }).collect::<Vec<_>>())
        }),
        // the dollar level, the opening's builders, the holders on the register, and each live firm's kind of money
        "mix.town"=>lots::with_parcels(|p|{
            // the register's mix is kept from the first listings on; before them it is read off the opening
            let mix=s.registerMix.clone().unwrap_or_else(|| engine_rs::creation::first::register_mix(s,p));
            let tiers=["major","middle","small"].map(|t|mix.get(t).map_or(Vec::new(),|r|r.iter().map(|x|x.0).collect()));
            json!({
                "dollar":brokercalls::dollar_level(&s.econ),"builders":C::opening_builders(&s.econ),"most":engine_rs::month::playerquote::firm_most(s),
                "holders":owners::build_register(p,s.seed.0,&tiers).len()+s.retiredHolders.as_ref().map_or(0,|r|r.len()),
                "money":s.rivals.iter().map(|r|(r.id.clone(),json!(mind::source_of(r)))).collect::<serde_json::Map<_,_>>()
            })
        }),
        // the engine's own target, seats and deal for these deeds: (deeds, population, dollar level, firms, kinds not dealt)
        "mix.target"=>{
            let deeds:Vec<_>=a[0].as_array().expect("deeds").iter().map(|d|{
                let k=d["k"].as_str().unwrap();
                (d["id"].as_str().unwrap().to_string(),*CLASSES.iter().find(|c|**c==k).expect("a built class"),num(&d["sf"]),num(&d["v"]))
            }).collect();
            let (pop,drop)=(num(&a[1]),list(&a[4]));
            let without=|k:&str|drop.iter().any(|d|d==k);
            let t=C::town_target(deeds,pop,num(&a[2]),!without("value_add_fund"));
            let n=C::cbp_firms(pop,num(&a[3]),a[5].as_f64().unwrap_or(T::FIRM_CEILING_MAX));
            let seats=C::apportion(n,&(0..C::NF).map(|k|if without(T::FIRM_KINDS[k]) {0.0} else {t.deeds[k]}).collect::<Vec<_>>());
            let value:std::collections::HashMap<&str,f64>=t.rows.iter().map(|r|(r.id.as_str(),r.v)).collect();
            let mut dealt=[0.0;C::NP];
            for (b,p) in C::deal_deeds(&t.rows,&seats) {dealt[p]+=value[b.as_str()];}
            json!({"value":parties(&t.value),"n":n,"seats":parties(&seats),"dealt":parties(&dealt)})
        }
        _=>return None
    }))
}

/// Months from the loss to a replaced building's completion: "almost four years" (Comerio & Blecher 2010, Earthquake Spectra 26(4)).
const REPLACE_M:f64=46.0;
/// A building lost to fire or storm is an insured loss: it comes down, the claim funds the same building on the owner's
/// deed, and the loan stays on it. The game has no such event; this is one made of the engine's own steps. Gives the claim.
fn casualty(s:&mut GameState,r:&ParcelRecord,k:&str)->f64 {
    let floors=if r.floors.0>1.0 {r.floors.0} else {1.0};
    let u=["office","retail","multifamily","industrial"].iter().position(|c|*c==k).expect("a built use");
    let paid=(r.bldgArea.0*V::use_cost_psf(u,floors,r.bldgArea.0/floors,r.bldgArea.0)*s.econ.costIdx.0).round();
    let sf=lots::rentable_sf(r);
    let b=tables::get(tables::BUILD_MONTHS,k).unwrap();
    let build=((b[0]+b[1])/2.0).round();
    let start=s.month.0+(REPLACE_M-build).max(0.0);
    s.built.set(&r.bbl,serde_json::from_value(json!({"class":"land","bldgArea":0,"floors":0,"yearBuilt":0})).unwrap());
    citygrowth::retire_stock(&mut s.econ,r);
    s.demolished=Some(JsNum(s.demolished.map_or(0.0,|v|v.0)+1.0));
    let mut job=json!({"bbl":r.bbl,"use":k,"sf":r.bldgArea,"floors":floors,"startM":start,"deliverM":start+build,
        "cost":paid,"spent":paid,"equityLeft":0,"debt":0,"commitment":0});
    if let Some(m)=&r.mix {job["mix"]=json!(m);}
    s.cityJobs.get_or_insert_with(Vec::new).push(serde_json::from_value(job).unwrap());
    let mut feet=JsMap::new();
    match &r.mix {Some(m)=>for (u,w) in m.0.iter() {feet.set(u,JsNum(sf*w.0));},None=>{feet.set(k,JsNum(sf));}}
    supply::queue_supply_project(s,&r.bbl,SupplySource::City,Some(start),start+build,feet);
    paid
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // buildings of the class lost, in the order given, until the class's stock is down by `target` feet (a building's
        // shops under its flats are the shops' stock, not the flats')
        "shock.lose"=>lots::with_parcels(|p|{
            let (mut n,mut lost,mut paid)=(0,0.0,0.0);
            for b in list(&a[0]) {
                if lost>=num(&a[1]) {break;}
                if g.holdings.get(&b).is_some()||g.cityJobs.iter().flatten().any(|j|j.bbl==b) {continue;}
                let Some(r)=lots::resolve_rec_only(p,g,&b).filter(|r|built(r)&&r.class.as_str()==key) else {continue};
                let stock=|g:&GameState|g.econ.stock.get(key).map_or(0.0,|v|v.0);
                let was=stock(g);
                paid+=casualty(g,&r,key);
                n+=1;lost+=was-stock(g);
            }
            json!({"n":n,"lost":lost,"paid":paid})
        }),
        _=>return None
    }))
}
