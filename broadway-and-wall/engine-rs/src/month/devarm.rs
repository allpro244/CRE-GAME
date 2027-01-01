//! A FIRM THAT HAS GROWN OPENS A DEVELOPMENT ARM. Pension accounts, open-end core funds, investors from abroad, syndicators
//! and private operators never built, however rich they were: a town's five largest firms had one job under way between them,
//! and put a billion dollars into hundreds of small buildings. In life they build once they are large. The National Pension
//! Service of Korea put $1.5 billion with Hines into buildings to build and keep
//! (https://irei.com/news/nps-hines-form-1-5b-jv-global-build-core-development-strategy/), CalSTRS $300 million with a San
//! Francisco builder of apartments (https://realassets.ipe.com/news/calstrs-commits-300m-to-new-us-multifamily-development-jv-with-strada/10033486.article),
//! an open-end core fund may hold a quarter of its gross assets in buildings not yet let (NFI-ODCE wants 75% in stabilised ones:
//! https://user.ncreif.org/data-products/funds/), and apartment owners that had only ever bought open development companies:
//! Waterton after 27 years and 200 buildings
//! (https://multifamilydive.com/news/value-add-investor-expands-into-ground-up-multifamily-development/620564).
//! What opens one is money enough to keep a development manager busy: one runs three jobs at once (room.rs PROJECTS_PER_PM),
//! so a firm hires its first when it could pay its share of three jobs of the size builders here are starting.
use crate::state::types::*;
use super::{firmend, maturities::Town, mind, room};

/// The share of its gross assets an open-end core fund may have in buildings not yet let: what NFI-ODCE leaves it.
pub const CORE_UNFINISHED: f64 = 0.25;

/// How a kind of firm that does not start out building builds, once it does: a syndicator sells what it finishes, as it sells
/// what it buys, and the rest keep it. None: a kind that never opens an arm, or that builds from the day it is founded.
fn builds_to(c: CapitalSource) -> Option<BuildMode> {
    match c {
        CapitalSource::PensionSma | CapitalSource::CoreOpenEnd | CapitalSource::CrossBorder | CapitalSource::PrivateOperator | CapitalSource::ReitNontraded => Some(BuildMode::ToHold),
        CapitalSource::Syndicator => Some(BuildMode::ToSell),
        _ => None,
    }
}
/// Whether a firm of this kind builds only through an arm it opened: it has no crews of its own, and its money asks of a
/// building not yet up what it asks of those who build for a living (firmplans.rs build_margin).
pub fn by_an_arm(c: CapitalSource) -> bool { builds_to(c).is_some() }

/// The firm's mind with a development arm in it: it builds, and buys lots and worn buildings to build on.
fn with_arm(m: &FirmMind, build: BuildMode) -> FirmMind {
    let mut m = m.clone();
    m.build = build;
    m.r#box.land = BoxLand::ToBuild;
    if !m.r#box.plans.contains(&PlanKind::Redevelop) { m.r#box.plans.push(PlanKind::Redevelop); }
    m
}

/// Each January a firm with no arm asks whether it could keep a manager busy, and opens one where it could.
pub fn consider(s: &mut GameState, i: usize, town: &Town) {
    let r = &s.rivals[i];
    if !room::played(s) || s.month.0 % 12.0 != 0.0 || room::buys_no_more(s, r) || r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { return; }
    let m = mind::mind_of(s, r);
    if m.build != BuildMode::None { return; }
    let Some(build) = builds_to(m.capital) else { return };
    let mut as_builder = r.clone();
    as_builder.mind = Some(with_arm(&m, build));
    drop(m);
    if !room::jobs_it_could_pay_for(s, &as_builder, town).is_some_and(|n| n >= room::PROJECTS_PER_PM) { return; }
    firmend::milestone(s, &mut as_builder, "Opened a development arm".to_string());
    super::firmops::log_firm(s, &as_builder.id.clone(), FirmMove::Open, format!("{} opened a development arm", as_builder.name), None, None);
    s.rivals[i].mind = as_builder.mind;
    s.rivals[i].career = as_builder.career;
}
