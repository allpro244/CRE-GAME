//! A MONTH IS THE SAME ON EVERY PC (AGENTS.md), so its maths is too. Rust hands `exp`, `ln`, `powf`, `sin` and the like to
//! the maths library of the system it runs on, and Windows, Linux and the browser round some answers differently. The
//! game's own are in src/fmath.rs (`pow` also in src/month/pows.rs): this fails on any other in the engine's sources.
//! (`sqrt`, `abs`, `floor` and `mul_add` are exact by definition and are left alone.)

use std::path::Path;

const SYSTEM: [&str; 30] = ["exp", "exp2", "exp_m1", "ln", "ln_1p", "log", "log2", "log10", "powf", "powi", "sin", "cos", "tan", "sin_cos", "asin", "acos",
    "atan", "atan2", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "cbrt", "hypot", "gamma", "ln_gamma", "erf", "erfc"];

/// The system's maths called on a line of code: `x.exp()`, `f64::exp(x)` or `f64::exp` handed on by name.
fn called(line: &str) -> Option<&'static str> {
    let code = line.split("//").next().unwrap();
    let ends = |rest: &str| !rest.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_');
    SYSTEM.into_iter().find(|name| {
        let method = code.match_indices(&format!(".{name}")).any(|(i, m)| { let rest = &code[i + m.len()..]; ends(rest) && rest.trim_start().starts_with('(') });
        method || ["f64::", "f32::"].iter().any(|t| code.match_indices(&format!("{t}{name}")).any(|(i, m)| ends(&code[i + m.len()..])))
    })
}
fn read(dir: &Path, bad: &mut Vec<String>, lines: &mut usize) {
    for e in std::fs::read_dir(dir).unwrap() {
        let path = e.unwrap().path();
        if path.is_dir() { read(&path, bad, lines); continue; }
        if path.extension().is_none_or(|x| x != "rs") { continue; }
        let text = std::fs::read_to_string(&path).unwrap();
        // (a file's own tests come last, and play no month)
        let game = text.split("#[cfg(test)]\nmod ").next().unwrap();
        for (n, line) in game.lines().enumerate() {
            *lines += 1;
            if let Some(name) = called(line) { bad.push(format!("{}:{}: {name}: {}", path.display(), n + 1, line.trim())); }
        }
    }
}

#[test]
fn the_engine_does_its_own_maths() {
    for (line, want) in [("let x = (a * b).exp();", Some("exp")), ("v.iter().map(f64::ln)", Some("ln")), ("f64::powf(a, b)", Some("powf")), ("x.log10()", Some("log10")),
        ("let y = fmath::exp(x); // not x.exp()", None), ("s.log.push(x)", None), ("w.expiresM.0", None), ("x.sqrt()", None)] {
        assert_eq!(called(line), want, "{line}");
    }
    let (mut bad, mut lines) = (Vec::new(), 0);
    read(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut bad, &mut lines);
    assert!(lines > 20_000, "only {lines} lines read");
    assert!(bad.is_empty(), "the system's own maths rounds differently from one PC to another. Use fmath (src/fmath.rs):\n{}", bad.join("\n"));
}
