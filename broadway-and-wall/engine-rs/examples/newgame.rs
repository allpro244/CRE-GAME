// The opening of a game, natively, timed: newgame parcels.json [size] [out] [economy seed]. STEPS=1 times each step.
// Prints a hash of the opening state, so two builds (or two thread counts) can be held against each other.
use std::time::Instant;
fn fnv(t: &str) -> u64 { t.bytes().fold(0xcbf29ce484222325, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3)) }
fn state(out: String) -> String { assert!(!out.starts_with("error"), "{out}"); out.split_once('\u{1}').unwrap().0.to_string() }
const STEPS: [&str; 13] = ["migrateHolderIds", "registerMix", "cityLoanScale", "playerSpace", "syncStreetRolls", "growOpeningHouseholds", "restampOpeningHistory",
    "seedOpeningPipeline", "noteFirmLive0", "markOpeningBooks", "ensureTeams", "openingFirmReviews", "refreshListingsOpening"];
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let size = a.get(2).map(String::as_str).unwrap_or("giant");
    let seed = a.get(4).map(String::as_str).unwrap_or("777");
    let text = std::fs::read_to_string(&a[1]).unwrap();
    let t = Instant::now();
    let r = engine_rs::parcels_load(&text);
    println!("parcels_load {} ms {}", t.elapsed().as_millis(), r.chars().take(80).collect::<String>());
    let lots = serde_json::from_str::<serde_json::Value>(&text).unwrap().as_object().unwrap().len();
    let t = Instant::now();
    let made = engine_rs::creation_json("newGame", &format!("[{seed},5000000,{{}},{{\"citySize\":\"{size}\",\"cityLots\":{lots}}},true]"), "null");
    println!("newGame {} ms", t.elapsed().as_millis());
    let mut st: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
    if std::env::var("STEPS").is_ok() {
        for n in STEPS {
            let t = Instant::now();
            st = state(engine_rs::creation_json(n, "[]", &st));
            println!("  {n} {} ms", t.elapsed().as_millis());
        }
    } else {
        let t = Instant::now();
        st = state(engine_rs::creation_json("firstListings", "[]", &st));
        println!("firstListings {} ms", t.elapsed().as_millis());
    }
    println!("opening state {} bytes, hash {:016x}", st.len(), fnv(&st));
    if let Some(p) = a.get(3).filter(|p| *p != "-") { std::fs::write(p, &st).unwrap(); }
}
