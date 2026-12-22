//! The designs, one file each.
use crate::Design;

mod arches;
mod banded;
mod bank;
mod battery;
mod blades;
mod bowed;
mod bronze;
mod brown;
mod concourse;
mod copper;
mod daylight;
mod deco;
mod eastend;
mod fitzroy;
mod flats;
mod flex;
mod frames;
mod georgian;
mod glassbank;
mod gothic;
mod granite;
mod greenglass;
mod hilton;
mod hudson;
mod infill;
mod kips;
mod ladies;
mod laureate;
mod liner;
mod lofts;
mod ludlow;
mod mainst;
mod manor;
mod mansard;
mod market;
mod meat;
mod palazzo;
mod pinstripe;
mod precast;
mod prewar;
mod ripple;
mod rods;
mod saw;
mod shades;
mod spiral;
mod stairs;
mod steelskin;
mod steps;
mod stone;
mod store;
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
mod tenement;
mod townhouse;
mod white;
mod whiteloft;

pub static DESIGNS: &[Design] = &[
    Design { key: "arches", mats: include_str!("../../mats/arches.txt"), build: arches::build },
    Design { key: "banded", mats: include_str!("../../mats/banded.txt"), build: banded::build },
    Design { key: "bank", mats: include_str!("../../mats/bank.txt"), build: bank::build },
    Design { key: "battery", mats: include_str!("../../mats/battery.txt"), build: battery::build },
    Design { key: "blades", mats: include_str!("../../mats/blades.txt"), build: blades::build },
    Design { key: "bowed", mats: include_str!("../../mats/bowed.txt"), build: bowed::build },
    Design { key: "bronze", mats: include_str!("../../mats/bronze.txt"), build: bronze::build },
    Design { key: "brown", mats: include_str!("../../mats/brown.txt"), build: brown::build },
    Design { key: "concourse", mats: include_str!("../../mats/concourse.txt"), build: concourse::build },
    Design { key: "copper", mats: include_str!("../../mats/copper.txt"), build: copper::build },
    Design { key: "daylight", mats: include_str!("../../mats/daylight.txt"), build: daylight::build },
    Design { key: "deco", mats: include_str!("../../mats/deco.txt"), build: deco::build },
    Design { key: "eastend", mats: include_str!("../../mats/eastend.txt"), build: eastend::build },
    Design { key: "fitzroy", mats: include_str!("../../mats/fitzroy.txt"), build: fitzroy::build },
    Design { key: "flats", mats: include_str!("../../mats/flats.txt"), build: flats::build },
    Design { key: "flex", mats: include_str!("../../mats/flex.txt"), build: flex::build },
    Design { key: "frames", mats: include_str!("../../mats/frames.txt"), build: frames::build },
    Design { key: "georgian", mats: include_str!("../../mats/georgian.txt"), build: georgian::build },
    Design { key: "glassbank", mats: include_str!("../../mats/glassbank.txt"), build: glassbank::build },
    Design { key: "gothic", mats: include_str!("../../mats/gothic.txt"), build: gothic::build },
    Design { key: "granite", mats: include_str!("../../mats/granite.txt"), build: granite::build },
    Design { key: "greenglass", mats: include_str!("../../mats/greenglass.txt"), build: greenglass::build },
    Design { key: "hilton", mats: include_str!("../../mats/hilton.txt"), build: hilton::build },
    Design { key: "hudson", mats: include_str!("../../mats/hudson.txt"), build: hudson::build },
    Design { key: "infill", mats: include_str!("../../mats/infill.txt"), build: infill::build },
    Design { key: "kips", mats: include_str!("../../mats/kips.txt"), build: kips::build },
    Design { key: "ladies", mats: include_str!("../../mats/ladies.txt"), build: ladies::build },
    Design { key: "laureate", mats: include_str!("../../mats/laureate.txt"), build: laureate::build },
    Design { key: "liner", mats: include_str!("../../mats/liner.txt"), build: liner::build },
    Design { key: "lofts", mats: include_str!("../../mats/lofts.txt"), build: lofts::build },
    Design { key: "ludlow", mats: include_str!("../../mats/ludlow.txt"), build: ludlow::build },
    Design { key: "mainst", mats: include_str!("../../mats/mainst.txt"), build: mainst::build },
    Design { key: "manor", mats: include_str!("../../mats/manor.txt"), build: manor::build },
    Design { key: "mansard", mats: include_str!("../../mats/mansard.txt"), build: mansard::build },
    Design { key: "market", mats: include_str!("../../mats/market.txt"), build: market::build },
    Design { key: "meat", mats: include_str!("../../mats/meat.txt"), build: meat::build },
    Design { key: "palazzo", mats: include_str!("../../mats/palazzo.txt"), build: palazzo::build },
    Design { key: "pinstripe", mats: include_str!("../../mats/pinstripe.txt"), build: pinstripe::build },
    Design { key: "precast", mats: include_str!("../../mats/precast.txt"), build: precast::build },
    Design { key: "prewar", mats: include_str!("../../mats/prewar.txt"), build: prewar::build },
    Design { key: "ripple", mats: include_str!("../../mats/ripple.txt"), build: ripple::build },
    Design { key: "rods", mats: include_str!("../../mats/rods.txt"), build: rods::build },
    Design { key: "saw", mats: include_str!("../../mats/saw.txt"), build: saw::build },
    Design { key: "shades", mats: include_str!("../../mats/shades.txt"), build: shades::build },
    Design { key: "spiral", mats: include_str!("../../mats/spiral.txt"), build: spiral::build },
    Design { key: "stairs", mats: include_str!("../../mats/stairs.txt"), build: stairs::build },
    Design { key: "steelskin", mats: include_str!("../../mats/steelskin.txt"), build: steelskin::build },
    Design { key: "steps", mats: include_str!("../../mats/steps.txt"), build: steps::build },
    Design { key: "stone", mats: include_str!("../../mats/stone.txt"), build: stone::build },
    Design { key: "store", mats: include_str!("../../mats/store.txt"), build: store::build },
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
    Design { key: "tenement", mats: include_str!("../../mats/tenement.txt"), build: tenement::build },
    Design { key: "townhouse", mats: include_str!("../../mats/townhouse.txt"), build: townhouse::build },
    Design { key: "white", mats: include_str!("../../mats/white.txt"), build: white::build },
    Design { key: "whiteloft", mats: include_str!("../../mats/whiteloft.txt"), build: whiteloft::build },
];
