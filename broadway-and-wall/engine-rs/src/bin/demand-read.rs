//! demand-read <town dir> <years> <every> <out.jsonl>: a town (parcels.json, adjacency.json, m000.json) played on, and
//! every block's demand and what pushes it written down each `every` years (ECONOMY.md, what moves a block's demand).
//! RING=1 adds what towers on every block round a middling one do for it.
#[cfg(not(feature = "typed-state"))]
fn main() {}
#[cfg(feature = "typed-state")]
fn main() {
    use engine_rs::month::{demand, lots, with_held};
    use engine_rs::state::JsNum;
    use std::io::Write;
    let a: Vec<String> = std::env::args().skip(1).collect();
    let (dir, years, every, out) = (&a[0], a[1].parse::<usize>().unwrap(), a[2].parse::<usize>().unwrap(), &a[3]);
    let read = |p: String| std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{p}: {e}"));
    assert!(!engine_rs::parcels_load(&read(format!("{dir}/parcels.json"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&read(format!("{dir}/adjacency.json"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&read(format!("{dir}/m000.json"))), "");
    let mut file = std::fs::File::create(out).unwrap();
    let g = |m: Option<&JsNum>| m.map_or(0.0, |v| v.0);
    for y in 0..=years {
        if y > 0 { for _ in 0..12 {
            let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
            assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]);
            with_held(|s| { s.gameOver = engine_rs::state::Nullable::Null; Ok(()) }).unwrap();
        } }
        if y % every != 0 { continue; }
        with_held(|s| { let s = &*s; lots::with_parcels(|p| {
            let m = demand::demand_model(p);
            let (parts, centre) = demand::push_table(s, p);
            for (i, b) in m.blocks.iter().enumerate() {
                let live = |l: &String| p.get(l).map_or(0.0, |r| lots::live_demand(s, r.demandScore.0, &r.block));
                let ls: Vec<f64> = b.bbls.iter().map(live).collect();
                let sf: f64 = b.bbls.iter().map(|l| s.built.get(l).map_or_else(|| p.get(l).unwrap().bldgArea.0, |x| x.bldgArea.0)).sum();
                writeln!(file, "{}", serde_json::json!({ "y": y, "id": b.id, "x": b.cx, "yy": b.cy, "land": b.land_area, "base": b.base_d, "anchor": g(s.blockA.as_ref().and_then(|x| x.get(&b.id))),
                    "e": g(s.blockE.as_ref().and_then(|x| x.get(&b.id))), "d": g(s.blockD.get(&b.id)), "live": ls.iter().sum::<f64>() / ls.len() as f64, "far": sf / b.land_area.max(1.0), "p": parts[i].to_vec(), "centre": centre })).unwrap();
            }
        }); Ok(()) }).unwrap();
        if y > 0 && std::env::var("RING").is_ok() { with_held(|s| { ring(s, y, &mut file); Ok(()) }).unwrap(); }
    }
}

/// Towers on every block that touches a middling block (within 160 m), ten years on, with the rest of the town held still: what the block reads.
#[cfg(feature = "typed-state")]
fn ring(s: &engine_rs::state::types::GameState, y: usize, file: &mut std::fs::File) {
    use engine_rs::month::{demand, lots};
    use engine_rs::state::types::*;
    use engine_rs::state::JsNum;
    use std::io::Write;
    lots::with_parcels(|p| {
        let m = demand::demand_model(p);
        let live = |s: &GameState, i: usize| { let v: Vec<f64> = m.blocks[i].bbls.iter().filter_map(|l| p.get(l)).map(|r| lots::live_demand(s, r.demandScore.0, &r.block)).collect(); v.iter().sum::<f64>() / v.len() as f64 };
        let mut ix: Vec<(f64, usize)> = (0..m.blocks.len()).map(|i| (live(s, i), i)).collect();
        ix.sort_by(|a, b| a.0.total_cmp(&b.0));
        let ten = |mut g: GameState| { for _ in 0..120 { g.month = JsNum(g.month.0 + 1.0); demand::tick_demand(&mut g, p); } g };
        let still = ten(s.clone());
        for q in [0.5, 0.6, 0.7, 0.8] {
            let i = ix[(q * ix.len() as f64) as usize].1;
            let b = &m.blocks[i];
            let mut g = s.clone();
            let mut n = 0;
            for o in &m.blocks {
                let (dx, dy) = (o.cx - b.cx, o.cy - b.cy);
                let d = (dx * dx + dy * dy).sqrt();
                if d > 160.0 || o.id == b.id { continue; }
                n += 1;
                for l in &o.bbls {
                    let r = p.get(l).unwrap();
                    g.holdings.remove(l);
                    if let Some(x) = g.econ.streetRolls.as_mut() { x.remove(l); }
                    if let Some(x) = g.econ.flatRolls.as_mut() { x.remove(l); }
                    let mix = serde_json::from_value(serde_json::json!({ "office": 0.95, "retail": 0.05 })).unwrap();
                    g.built.set(l, BuiltOverride { mix: Some(mix), bldgArea: JsNum(20.0 * r.lotArea.0), floors: JsNum(40.0), yearBuilt: JsNum(2000.0 + g.month.0 / 12.0 - 5.0), ..serde_json::from_value(serde_json::json!({ "class": "office", "bldgArea": 1, "floors": 1, "yearBuilt": 2000 })).unwrap() });
                }
            }
            let g = ten(g);
            let far = |s: &GameState| { let (mut a, mut l) = (0.0, 0.0); for &(o, w) in &b.neighbours { for x in &m.blocks[o].bbls { let r = p.get(x).unwrap(); a += w * s.built.get(x).map_or(r.bldgArea.0, |b| b.bldgArea.0); l += w * r.lotArea.0; } } a / l };
            writeln!(file, "{}", serde_json::json!({ "ring": y, "q": q, "n": n, "now": live(s, i), "still": live(&still, i), "ringed": live(&g, i), "farBefore": far(&still), "farAfter": far(&g), "top5": ix[(ix.len() as f64 * 0.95) as usize].0 })).unwrap();
        }
    });
}
