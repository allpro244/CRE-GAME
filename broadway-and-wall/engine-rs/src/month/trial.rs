//! The switches of the town-market study (FINDINGS_TOWN_MARKET.md): each trial change runs only where BW_TRIAL names it,
//! so one build plays the same seed with and without it. With none named the game is main's, byte for byte.
//! To pick a trial up, drop its switch and keep its rule.
pub fn on(name: &str) -> bool {
    static NAMED: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();
    NAMED.get_or_init(|| std::env::var("BW_TRIAL").map(|v| v.split(',').map(String::from).collect()).unwrap_or_default()).iter().any(|x| x == name)
}
