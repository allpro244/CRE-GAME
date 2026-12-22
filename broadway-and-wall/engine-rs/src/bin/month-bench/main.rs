//! month-bench: the month, timed and fingerprinted (play.rs). It needs the typed state: `--features typed-state`.
#[cfg(feature = "typed-state")]
mod play;
fn main() {
    #[cfg(feature = "typed-state")]
    play::main();
    #[cfg(not(feature = "typed-state"))]
    eprintln!("month-bench needs --features typed-state");
}
