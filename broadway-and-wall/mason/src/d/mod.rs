//! The designs, one file each.
use crate::Design;

mod arches;
mod blades;
mod bronze;
mod brown;
mod copper;
mod deco;
mod flats;
mod fold;
mod frames;
mod gothic;
mod ladies;
mod liner;
mod lofts;
mod mainst;
mod manor;
mod mansard;
mod precast;
mod ripple;
mod rods;
mod saw;
mod shades;
mod sheds;
mod spiral;
mod stairs;
mod steps;
mod stone;
mod t_bronze;
mod t_feather;
mod t_gilt;
mod t_granite;
mod t_houses;
mod t_lattice;
mod t_petals;
mod t_shards;
mod t_spire;
mod t_split;
mod t_woven;
mod vaults;

pub static DESIGNS: &[Design] = &[
    Design { key: "arches", mats: include_str!("../../mats/arches.txt"), build: arches::build },
    Design { key: "blades", mats: include_str!("../../mats/blades.txt"), build: blades::build },
    Design { key: "bronze", mats: include_str!("../../mats/bronze.txt"), build: bronze::build },
    Design { key: "brown", mats: include_str!("../../mats/brown.txt"), build: brown::build },
    Design { key: "copper", mats: include_str!("../../mats/copper.txt"), build: copper::build },
    Design { key: "deco", mats: include_str!("../../mats/deco.txt"), build: deco::build },
    Design { key: "flats", mats: include_str!("../../mats/flats.txt"), build: flats::build },
    Design { key: "fold", mats: include_str!("../../mats/fold.txt"), build: fold::build },
    Design { key: "frames", mats: include_str!("../../mats/frames.txt"), build: frames::build },
    Design { key: "gothic", mats: include_str!("../../mats/gothic.txt"), build: gothic::build },
    Design { key: "ladies", mats: include_str!("../../mats/ladies.txt"), build: ladies::build },
    Design { key: "liner", mats: include_str!("../../mats/liner.txt"), build: liner::build },
    Design { key: "lofts", mats: include_str!("../../mats/lofts.txt"), build: lofts::build },
    Design { key: "mainst", mats: include_str!("../../mats/mainst.txt"), build: mainst::build },
    Design { key: "manor", mats: include_str!("../../mats/manor.txt"), build: manor::build },
    Design { key: "mansard", mats: include_str!("../../mats/mansard.txt"), build: mansard::build },
    Design { key: "precast", mats: include_str!("../../mats/precast.txt"), build: precast::build },
    Design { key: "ripple", mats: include_str!("../../mats/ripple.txt"), build: ripple::build },
    Design { key: "rods", mats: include_str!("../../mats/rods.txt"), build: rods::build },
    Design { key: "saw", mats: include_str!("../../mats/saw.txt"), build: saw::build },
    Design { key: "shades", mats: include_str!("../../mats/shades.txt"), build: shades::build },
    Design { key: "sheds", mats: include_str!("../../mats/sheds.txt"), build: sheds::build },
    Design { key: "spiral", mats: include_str!("../../mats/spiral.txt"), build: spiral::build },
    Design { key: "stairs", mats: include_str!("../../mats/stairs.txt"), build: stairs::build },
    Design { key: "steps", mats: include_str!("../../mats/steps.txt"), build: steps::build },
    Design { key: "stone", mats: include_str!("../../mats/stone.txt"), build: stone::build },
    Design { key: "t_bronze", mats: include_str!("../../mats/t_bronze.txt"), build: t_bronze::build },
    Design { key: "t_feather", mats: include_str!("../../mats/t_feather.txt"), build: t_feather::build },
    Design { key: "t_gilt", mats: include_str!("../../mats/t_gilt.txt"), build: t_gilt::build },
    Design { key: "t_granite", mats: include_str!("../../mats/t_granite.txt"), build: t_granite::build },
    Design { key: "t_houses", mats: include_str!("../../mats/t_houses.txt"), build: t_houses::build },
    Design { key: "t_lattice", mats: include_str!("../../mats/t_lattice.txt"), build: t_lattice::build },
    Design { key: "t_petals", mats: include_str!("../../mats/t_petals.txt"), build: t_petals::build },
    Design { key: "t_shards", mats: include_str!("../../mats/t_shards.txt"), build: t_shards::build },
    Design { key: "t_spire", mats: include_str!("../../mats/t_spire.txt"), build: t_spire::build },
    Design { key: "t_split", mats: include_str!("../../mats/t_split.txt"), build: t_split::build },
    Design { key: "t_woven", mats: include_str!("../../mats/t_woven.txt"), build: t_woven::build },
    Design { key: "vaults", mats: include_str!("../../mats/vaults.txt"), build: vaults::build },
];
