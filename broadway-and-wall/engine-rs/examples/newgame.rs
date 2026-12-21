// The opening of a game, natively, timed: newgame parcels.json [size] [out]
use std::time::Instant;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let size = a.get(2).map(String::as_str).unwrap_or("giant");
    let text = std::fs::read_to_string(&a[1]).unwrap();
    let t = Instant::now();
    let r = engine_rs::parcels_load(&text);
    println!("parcels_load {} ms {}", t.elapsed().as_millis(), r.chars().take(80).collect::<String>());
    let lots = serde_json::from_str::<serde_json::Value>(&text).unwrap().as_object().unwrap().len();
    let t = Instant::now();
    let made = engine_rs::creation_json("newGame", &format!("[777,5000000,{{}},{{\"citySize\":\"{size}\",\"cityLots\":{lots}}},true]"), "null");
    println!("newGame {} ms", t.elapsed().as_millis());
    let state: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
    let t = Instant::now();
    let out = engine_rs::creation_json("firstListings", "[]", &state);
    println!("firstListings {} ms, {} bytes", t.elapsed().as_millis(), out.len());
    assert!(!out.starts_with("error"), "{out}");
    if let Some(p) = a.get(3) { std::fs::write(p, &out).unwrap(); }
}
