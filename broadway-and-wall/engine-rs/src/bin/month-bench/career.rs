//! Reproducible long careers and replay of any window. The diagnostic clocks, text and
//! fingerprints stay outside the month timer. See tools/late-months.mjs.
use super::play::{clock, fnv, ms, ok, read, town};
use engine_rs::month::{self, runner};
use serde_json::json;
use std::time::Instant;

fn rss_kib() -> Option<u64> {
    std::fs::read_to_string("/proc/self/status")
        .ok()?
        .lines()
        .find_map(|l| l.strip_prefix("VmRSS:"))?
        .split_whitespace()
        .next()?
        .parse()
        .ok()
}

// Linux reports user and system time for the process (all workers) in clock ticks.
// Reading this outside the timer measures utilization including time spent spinning.
fn cpu_ticks() -> Option<u64> {
    let line = std::fs::read_to_string("/proc/self/stat").ok()?;
    let mut fields = line.rsplit_once(')')?.1.split_whitespace().skip(11);
    Some(fields.next()?.parse::<u64>().ok()? + fields.next()?.parse::<u64>().ok()?)
}

pub fn run(a: &[String]) {
    let dir = &a[0];
    let hz = std::process::Command::new("getconf")
        .arg("CLK_TCK")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok()?.trim().parse::<f64>().ok());
    let first: usize = a[1].parse().unwrap();
    let last: usize = a[2].parse().unwrap();
    let save = a.iter().position(|s| s == "--save").map(|i| {
        a[i + 1]
            .split(',')
            .map(|s| s.parse::<usize>().unwrap())
            .collect::<Vec<_>>()
    });
    let steps = a.iter().any(|s| s == "--steps");
    town(dir);
    month::hold_json(&read(&format!("{dir}/m{first:03}.json"))).unwrap();
    let rule = ok(
        engine_rs::iface_call("stopRuleData", "[null]", true),
        "stopRuleData",
    );
    let args = format!("[{}]", rule.split('\u{1}').nth(1).unwrap());
    for m in first + 1..=last {
        if steps {
            runner::profile_start(clock);
        }
        let cpu = cpu_ticks();
        let t = Instant::now();
        let r = month::month_run_held(r#"{"prologue":true}"#, 0).unwrap();
        let run = ms(t);
        let cpu_ms = cpu
            .zip(cpu_ticks())
            .zip(hz)
            .map(|((a, b), hz)| (b - a) as f64 * 1000.0 / hz);
        assert!(r.starts_with("{\"at\":null"), "{r}");
        let mut parts = std::collections::BTreeMap::<_, f64>::new();
        if steps {
            for (name, v) in runner::profile_take() {
                *parts.entry(name).or_default() += v[0];
            }
        }
        let t = Instant::now();
        ok(engine_rs::iface_call("stopAt", &args, true), "stopAt");
        let stop = ms(t);
        let over = month::with_held(|s| {
            assert_eq!(s.month.0, m as f64, "month did not advance");
            let over = s.gameOver.val().is_some();
            if over {
                // Observer only, as in docs/agents/checks.md. Report every restart.
                s.gameOver = engine_rs::state::Nullable::Null;
                s.cash.0 = 6e6;
            }
            Ok(over)
        })
        .unwrap();
        let mut row = json!({"month":m, "run":run, "stop":stop, "restart":over,
            "cpuMs":cpu_ms, "rssKiB":rss_kib(), "steps":parts});
        if save.as_ref().is_some_and(|months| months.contains(&m)) {
            let out = month::held_json().unwrap();
            std::fs::write(format!("{dir}/m{m:03}.json"), &out).unwrap();
            row["fp"] = json!(fnv(&out));
        }
        if save.is_none() {
            let t = Instant::now();
            month::lend("sample").unwrap();
            row["copy"] = json!(ms(t));
            let t = Instant::now();
            let text = month::passed_with_cuts("sample").unwrap();
            row["serialize"] = json!(ms(t));
            let out = text.split_once('\u{1}').unwrap().1;
            row["bytes"] = json!(out.len());
            row["wireFp"] = json!(fnv(out));
            let t = Instant::now();
            month::take_passed("sample").unwrap();
            row["take"] = json!(ms(t));
            row["fp"] = json!(fnv(&month::held_json().unwrap()));
        }
        println!("{row}");
    }
}
