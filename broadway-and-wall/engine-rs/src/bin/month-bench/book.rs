//! A repeatable leveraged portfolio for the January stress test.
//! This is deliberately a stress fixture, with outside capital for purchases.
//! No test funds are supplied during the measured year.
use super::play::{read, town};
use engine_rs::actions::purchase::{execute_purchase, Opts};
use engine_rs::month::{self, credit, heldviews, lots};
use engine_rs::state::types::{AssetClass, GameState};
use std::{fs, path::Path};

fn held<T>(f: impl FnOnce(&mut GameState) -> T) -> T {
    month::with_held(|s| Ok(f(s))).unwrap()
}

pub fn book(a: &[String]) {
    let dir = &a[0];
    let src = Path::new(dir);
    let start: usize = a[1].parse().unwrap();
    let out = Path::new(&a[2]);
    let target = 96;
    fs::create_dir(out).expect("choose a new output directory");
    for name in ["parcels.json", "adjacency.json"] {
        fs::copy(src.join(name), out.join(name)).unwrap();
    }
    town(dir);
    month::hold_json(&read(&format!("{dir}/m{start:03}.json"))).unwrap();
    held(|s| {
        assert_eq!(s.month.0, start as f64);
        s.autoLeaseNew = Some(true);
    });
    let mut injected = 0.0;
    let mut bought = 0;
    for step in 1..=12 {
        let desired = (target * step + 11) / 12;
        held(|s| {
            lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let choices: Vec<_> = s
                    .listings
                    .iter()
                    .filter(|l| {
                        l.halfBuilt.is_none()
                            && l.ask.0 > 0.0
                            && s.holdings.get(&l.bbl).is_none()
                            && lots::resolve_rec(p, s, &mut snap, &l.bbl)
                                .is_some_and(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0)
                    })
                    .map(|l| (l.bbl.clone(), l.ask.0))
                    .collect();

                for (bbl, ask) in &choices {
                    if bought >= desired {
                        break;
                    }
                    // Outside capital is the only financing shortcut. Each closing
                    // still uses the game's quotes, lender limits and actual deed.
                    let add = (10e6 + ask * 1.25 - s.cash.0).max(0.0).ceil();
                    s.cash.0 += add;
                    injected += add;
                    for product in ["harbor", "savings", "cash"] {
                        heldviews::new_hold();
                        let result = execute_purchase(
                            s,
                            p,
                            bbl,
                            *ask,
                            product,
                            false,
                            0.6,
                            &Opts::default(),
                        );
                        heldviews::new_hold();
                        if result.is_ok() {
                            bought += 1;
                            break;
                        }
                    }
                }
            })
        });
        let r = month::month_run_held(r#"{"prologue":true}"#, 0).unwrap();
        assert!(r.starts_with("{\"at\":null"), "{r}");
        held(|s| {
            assert_eq!(s.month.0, (start + step) as f64);
            assert!(s.gameOver.val().is_none(), "game over at {}", s.month.0);
        });
    }
    let candidates: Vec<_> = held(|s| {
        s.holdings
            .0
            .iter()
            .filter(|(_, h)| h.sale.is_none())
            .take(5)
            .map(|(_, h)| (h.bbl.clone(), credit::cost_paid(h).round()))
            .collect()
    });
    assert_eq!(candidates.len(), 5);
    for (bbl, ask) in candidates {
        let r = engine_rs::iface_act("listForSale", &format!(r#"[{bbl:?},{ask},"marketed"]"#));
        let head = r.split('\u{1}').next().unwrap();
        assert!(
            !head.starts_with("error") && !head.contains("\"err\""),
            "{head}"
        );
    }
    assert_eq!(bought, target, "too few listings for the stress case");
    let name = out.join(format!("m{:03}.json", start + 12));
    fs::write(&name, month::held_json().unwrap()).unwrap();
    eprintln!(
        "Saved {} with {bought} purchases, {injected} outside capital",
        name.display()
    );
}
