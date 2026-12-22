//! The designs, one file each.
use crate::Design;

mod fold;
mod liner;
mod mainst;
mod precast;
mod saw;
mod sheds;
mod steps;
mod vaults;

pub static DESIGNS: &[Design] = &[
    Design { key: "fold", mats: include_str!("../../mats/fold.txt"), build: fold::build },
    Design { key: "liner", mats: include_str!("../../mats/liner.txt"), build: liner::build },
    Design { key: "mainst", mats: include_str!("../../mats/mainst.txt"), build: mainst::build },
    Design { key: "precast", mats: include_str!("../../mats/precast.txt"), build: precast::build },
    Design { key: "saw", mats: include_str!("../../mats/saw.txt"), build: saw::build },
    Design { key: "sheds", mats: include_str!("../../mats/sheds.txt"), build: sheds::build },
    Design { key: "steps", mats: include_str!("../../mats/steps.txt"), build: steps::build },
    Design { key: "vaults", mats: include_str!("../../mats/vaults.txt"), build: vaults::build },
];
