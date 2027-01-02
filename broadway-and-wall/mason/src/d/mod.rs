//! The designs, one file each.
use crate::{Design, Plain};

mod unit;
mod profiles;
mod radius;
mod champagne;
mod graphite;
mod porcelain;
mod stonegrid;
mod loggia;
mod pleats;
mod arched;
mod arches;
mod banded;
mod bank;
mod banker;
mod basket;
mod battery;
mod blades;
mod blueglass;
mod bluetile;
mod bottle;
mod bowed;
mod bronze;
mod bronzeglass;
mod brown;
mod canal;
mod castiron;
mod chelsea;
mod clearglass;
mod clocktower;
mod concourse;
mod copper;
mod corinth;
mod cornice;
mod daylight;
mod deco;
mod deepgrid;
mod dome;
mod eastend;
mod fintower;
mod fitzroy;
mod flats;
mod flex;
mod ford;
mod frames;
mod franklin;
mod garment;
mod georgian;
mod glassbank;
mod gothic;
mod granite;
mod greenglass;
mod greyglass;
mod hilton;
mod hudson;
mod infill;
mod kips;
mod ladies;
mod lantern;
mod laureate;
mod liner;
mod lofts;
mod ludlow;
mod mainst;
mod manor;
mod mansard;
mod marbleslab;
mod market;
mod meat;
mod octagon;
mod palazzo;
mod parkglass;
mod pediment;
mod pinstripe;
mod precast;
mod prewar;
mod puck;
mod pyramid;
mod ribbon;
mod ripple;
mod rods;
mod rosehill;
mod rounded;
mod saw;
mod shades;
mod speckle;
mod spiral;
mod squares;
mod stairs;
mod steelskin;
mod steeple;
mod steps;
mod stone;
mod store;
mod stripeglass;
mod sunpyre;
mod sweep;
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
mod t_sunburst;
mod t_woven;
mod tankhouse;
mod telephone;
mod tenement;
mod townhouse;
mod tudor;
mod wallst;
mod white;
mod whiteframe;
mod whiteloft;

pub static DESIGNS: &[Design] = &[
    Design { key: "castiron", mats: include_str!("../../mats/castiron.txt"), build: castiron::build, step: Plain { shape: 2, street: 2, least: 1, edge: (0, "Front", "Front") } },
    Design { key: "puck", mats: include_str!("../../mats/puck.txt"), build: puck::build, step: Plain { shape: 1, street: 2, least: 2, edge: (0, "Wall", "Stone") } },
    Design { key: "chelsea", mats: include_str!("../../mats/chelsea.txt"), build: chelsea::build, step: Plain { shape: 3, street: 2, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "tudor", mats: include_str!("../../mats/tudor.txt"), build: tudor::build, step: Plain { shape: 1, street: 2, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "garment", mats: include_str!("../../mats/garment.txt"), build: garment::build, step: Plain { shape: 2, street: 2, least: 1, edge: (2, "Wall", "Stone") } },
    Design { key: "ribbon", mats: include_str!("../../mats/ribbon.txt"), build: ribbon::build, step: Plain { shape: 3, street: 2, least: 1, edge: (1, "Wall", "Edge") } },
    Design { key: "pyramid", mats: include_str!("../../mats/pyramid.txt"), build: pyramid::build, step: Plain { shape: 1, street: 2, least: 6, edge: (3, "Wall", "Stone") } },
    Design { key: "rosehill", mats: include_str!("../../mats/rosehill.txt"), build: rosehill::build, step: Plain { shape: 2, street: 2, least: 1, edge: (1, "Wall", "Bronze") } },
    Design { key: "corinth", mats: include_str!("../../mats/corinth.txt"), build: corinth::build, step: Plain { shape: 1, street: 2, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "ford", mats: include_str!("../../mats/ford.txt"), build: ford::build, step: Plain { shape: 1, street: 2, least: 1, edge: (2, "Wall", "Cap") } },
    Design { key: "basket", mats: include_str!("../../mats/basket.txt"), build: basket::build, step: Plain { shape: 1, street: 2, least: 1, edge: (0, "Wall", "Cap") } },
    Design { key: "squares", mats: include_str!("../../mats/squares.txt"), build: squares::build, step: Plain { shape: 1, street: 2, least: 1, edge: (0, "Wall", "Wall") } },
    Design { key: "arched", mats: include_str!("../../mats/arched.txt"), build: arched::build, step: Plain { shape: 2, street: 2, least: 1, edge: (1, "Wall", "Cap") } },
    Design { key: "franklin", mats: include_str!("../../mats/franklin.txt"), build: franklin::build, step: Plain { shape: 2, street: 2, least: 1, edge: (2, "Wall", "Stone") } },
    Design { key: "canal", mats: include_str!("../../mats/canal.txt"), build: canal::build, step: Plain { shape: 1, street: 2, least: 1, edge: (4, "Wall8", "Stone") } },
    Design { key: "speckle", mats: include_str!("../../mats/speckle.txt"), build: speckle::build, step: Plain { shape: 2, street: 2, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "rounded", mats: include_str!("../../mats/rounded.txt"), build: rounded::build, step: Plain { shape: 2, street: 2, least: 1, edge: (0, "Wall", "Stone") } },
    Design { key: "deepgrid", mats: include_str!("../../mats/deepgrid.txt"), build: deepgrid::build, step: Plain { shape: 2, street: 2, least: 1, edge: (0, "Wall", "Stone") } },
    Design { key: "banker", mats: include_str!("../../mats/banker.txt"), build: banker::build, step: Plain { shape: 1, street: 2, least: 6, edge: (3, "Wall", "Stone") } },
    Design { key: "lantern", mats: include_str!("../../mats/lantern.txt"), build: lantern::build, step: Plain { shape: 1, street: 2, least: 4, edge: (1, "Wall", "Stone") } },
    Design { key: "wallst", mats: include_str!("../../mats/wallst.txt"), build: wallst::build, step: Plain { shape: 1, street: 2, least: 6, edge: (1, "Wall", "Stone") } },
    Design { key: "steeple", mats: include_str!("../../mats/steeple.txt"), build: steeple::build, step: Plain { shape: 1, street: 2, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "tankhouse", mats: include_str!("../../mats/tankhouse.txt"), build: tankhouse::build, step: Plain { shape: 1, street: 2, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "bluetile", mats: include_str!("../../mats/bluetile.txt"), build: bluetile::build, step: Plain { shape: 4, street: 2, least: 1, edge: (0, "Tile3", "Metal") } },
    Design { key: "sunpyre", mats: include_str!("../../mats/sunpyre.txt"), build: sunpyre::build, step: Plain { shape: 2, street: 2, least: 1, edge: (0, "Wall", "Cap") } },
    Design { key: "telephone", mats: include_str!("../../mats/telephone.txt"), build: telephone::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "W4", "Cap") } },
    Design { key: "clocktower", mats: include_str!("../../mats/clocktower.txt"), build: clocktower::build, step: Plain { shape: 1, street: 1, least: 1, edge: (7, "Wall", "Stone") } },
    Design { key: "dome", mats: include_str!("../../mats/dome.txt"), build: dome::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Wall", "Stone") } },
    Design { key: "sweep", mats: include_str!("../../mats/sweep.txt"), build: sweep::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Cap") } },
    Design { key: "pediment", mats: include_str!("../../mats/pediment.txt"), build: pediment::build, step: Plain { shape: 1, street: 2, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "cornice", mats: include_str!("../../mats/cornice.txt"), build: cornice::build, step: Plain { shape: 1, street: 2, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "octagon", mats: include_str!("../../mats/octagon.txt"), build: octagon::build, step: Plain { shape: 1, street: 2, least: 1, edge: (1, "Wall", "Cap") } },
    Design { key: "parkglass", mats: include_str!("../../mats/parkglass.txt"), build: parkglass::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "clearglass", mats: include_str!("../../mats/clearglass.txt"), build: clearglass::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "whiteframe", mats: include_str!("../../mats/whiteframe.txt"), build: whiteframe::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "bottle", mats: include_str!("../../mats/bottle.txt"), build: bottle::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Panel", "Cap") } },
    Design { key: "greyglass", mats: include_str!("../../mats/greyglass.txt"), build: greyglass::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "marbleslab", mats: include_str!("../../mats/marbleslab.txt"), build: marbleslab::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Stone", "Metal") } },
    Design { key: "fintower", mats: include_str!("../../mats/fintower.txt"), build: fintower::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "bronzeglass", mats: include_str!("../../mats/bronzeglass.txt"), build: bronzeglass::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "blueglass", mats: include_str!("../../mats/blueglass.txt"), build: blueglass::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "stripeglass", mats: include_str!("../../mats/stripeglass.txt"), build: stripeglass::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "arches", mats: include_str!("../../mats/arches.txt"), build: arches::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Stone", "Trim") } },
    Design { key: "banded", mats: include_str!("../../mats/banded.txt"), build: banded::build, step: Plain { shape: 1, street: 1, least: 1, edge: (6, "Wall", "Cap") } },
    Design { key: "bank", mats: include_str!("../../mats/bank.txt"), build: bank::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "battery", mats: include_str!("../../mats/battery.txt"), build: battery::build, step: Plain { shape: 1, street: 1, least: 2, edge: (3, "Wall", "Stone") } },
    Design { key: "blades", mats: include_str!("../../mats/blades.txt"), build: blades::build, step: Plain { shape: 1, street: 2, least: 1, edge: (0, "Edge", "Edge") } },
    Design { key: "bowed", mats: include_str!("../../mats/bowed.txt"), build: bowed::build, step: Plain { shape: 1, street: 2, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "bronze", mats: include_str!("../../mats/bronze.txt"), build: bronze::build, step: Plain { shape: 3, street: 2, least: 4, edge: (3, "Bronze", "Stone") } },
    Design { key: "brown", mats: include_str!("../../mats/brown.txt"), build: brown::build, step: Plain { shape: 3, street: 2, least: 1, edge: (1, "Lintel", "Lintel") } },
    Design { key: "concourse", mats: include_str!("../../mats/concourse.txt"), build: concourse::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "copper", mats: include_str!("../../mats/copper.txt"), build: copper::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Wall", "Edge") } },
    Design { key: "daylight", mats: include_str!("../../mats/daylight.txt"), build: daylight::build, step: Plain { shape: 1, street: 1, least: 1, edge: (2, "Wall", "Cap") } },
    Design { key: "deco", mats: include_str!("../../mats/deco.txt"), build: deco::build, step: Plain { shape: 3, street: 2, least: 1, edge: (0, "Stone", "Trim") } },
    Design { key: "eastend", mats: include_str!("../../mats/eastend.txt"), build: eastend::build, step: Plain { shape: 1, street: 1, least: 1, edge: (4, "Wall", "Stone") } },
    Design { key: "fitzroy", mats: include_str!("../../mats/fitzroy.txt"), build: fitzroy::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Glaze", "Copper") } },
    Design { key: "flats", mats: include_str!("../../mats/flats.txt"), build: flats::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Trim") } },
    Design { key: "flex", mats: include_str!("../../mats/flex.txt"), build: flex::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "frames", mats: include_str!("../../mats/frames.txt"), build: frames::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Frame", "Ledge") } },
    Design { key: "georgian", mats: include_str!("../../mats/georgian.txt"), build: georgian::build, step: Plain { shape: 1, street: 1, least: 1, edge: (2, "Wall", "Stone") } },
    Design { key: "glassbank", mats: include_str!("../../mats/glassbank.txt"), build: glassbank::build, step: Plain { shape: 2, street: 1, least: 1, edge: (0, "Slab", "Slab") } },
    Design { key: "gothic", mats: include_str!("../../mats/gothic.txt"), build: gothic::build, step: Plain { shape: 1, street: 2, least: 4, edge: (4, "Panel", "Trim") } },
    Design { key: "granite", mats: include_str!("../../mats/granite.txt"), build: granite::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Wall", "Cap") } },
    Design { key: "greenglass", mats: include_str!("../../mats/greenglass.txt"), build: greenglass::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Marble", "Metal") } },
    Design { key: "hilton", mats: include_str!("../../mats/hilton.txt"), build: hilton::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Wall", "Cap") } },
    Design { key: "hudson", mats: include_str!("../../mats/hudson.txt"), build: hudson::build, step: Plain { shape: 1, street: 1, least: 1, edge: (3, "Wall", "Stone") } },
    Design { key: "infill", mats: include_str!("../../mats/infill.txt"), build: infill::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Wall", "Zinc") } },
    Design { key: "kips", mats: include_str!("../../mats/kips.txt"), build: kips::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Wall", "Cap") } },
    Design { key: "ladies", mats: include_str!("../../mats/ladies.txt"), build: ladies::build, step: Plain { shape: 1, street: 2, least: 1, edge: (1, "Trim", "Cope") } },
    Design { key: "laureate", mats: include_str!("../../mats/laureate.txt"), build: laureate::build, step: Plain { shape: 1, street: 1, least: 1, edge: (3, "Wall", "Trim") } },
    Design { key: "liner", mats: include_str!("../../mats/liner.txt"), build: liner::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Edge") } },
    Design { key: "lofts", mats: include_str!("../../mats/lofts.txt"), build: lofts::build, step: Plain { shape: 1, street: 1, least: 1, edge: (2, "Wall", "Trim") } },
    Design { key: "ludlow", mats: include_str!("../../mats/ludlow.txt"), build: ludlow::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "mainst", mats: include_str!("../../mats/mainst.txt"), build: mainst::build, step: Plain { shape: 2, street: 2, least: 1, edge: (2, "BrickA", "Cornice") } },
    Design { key: "manor", mats: include_str!("../../mats/manor.txt"), build: manor::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Trim") } },
    Design { key: "mansard", mats: include_str!("../../mats/mansard.txt"), build: mansard::build, step: Plain { shape: 1, street: 1, least: 1, edge: (4, "Wall", "Trim") } },
    Design { key: "market", mats: include_str!("../../mats/market.txt"), build: market::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Cap") } },
    Design { key: "meat", mats: include_str!("../../mats/meat.txt"), build: meat::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Cap") } },
    Design { key: "palazzo", mats: include_str!("../../mats/palazzo.txt"), build: palazzo::build, step: Plain { shape: 1, street: 1, least: 2, edge: (3, "Wall", "Stone") } },
    Design { key: "pinstripe", mats: include_str!("../../mats/pinstripe.txt"), build: pinstripe::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Wall", "Cap") } },
    Design { key: "precast", mats: include_str!("../../mats/precast.txt"), build: precast::build, step: Plain { shape: 2, street: 2, least: 1, edge: (0, "Cast", "Cast") } },
    Design { key: "prewar", mats: include_str!("../../mats/prewar.txt"), build: prewar::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "ripple", mats: include_str!("../../mats/ripple.txt"), build: ripple::build, step: Plain { shape: 1, street: 2, least: 6, edge: (0, "Edge", "Rim") } },
    Design { key: "rods", mats: include_str!("../../mats/rods.txt"), build: rods::build, step: Plain { shape: 1, street: 2, least: 3, edge: (2, "Stone", "Steel") } },
    Design { key: "saw", mats: include_str!("../../mats/saw.txt"), build: saw::build, step: Plain { shape: 1, street: 2, least: 1, edge: (1, "Wall", "Trim") } },
    Design { key: "shades", mats: include_str!("../../mats/shades.txt"), build: shades::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Brick", "Trim") } },
    Design { key: "spiral", mats: include_str!("../../mats/spiral.txt"), build: spiral::build, step: Plain { shape: 3, street: 2, least: 6, edge: (1, "Edge", "Edge") } },
    Design { key: "stairs", mats: include_str!("../../mats/stairs.txt"), build: stairs::build, step: Plain { shape: 3, street: 2, least: 1, edge: (0, "Stone", "Trim") } },
    Design { key: "steelskin", mats: include_str!("../../mats/steelskin.txt"), build: steelskin::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Wall", "Trim") } },
    Design { key: "steps", mats: include_str!("../../mats/steps.txt"), build: steps::build, step: Plain { shape: 2, street: 1, least: 1, edge: (1, "Wall", "Trim") } },
    Design { key: "stone", mats: include_str!("../../mats/stone.txt"), build: stone::build, step: Plain { shape: 3, street: 2, least: 2, edge: (5, "Wall", "Trim") } },
    Design { key: "store", mats: include_str!("../../mats/store.txt"), build: store::build, step: Plain { shape: 1, street: 1, least: 2, edge: (2, "Wall", "Stone") } },
    Design { key: "t_sunburst", mats: include_str!("../../mats/t_sunburst.txt"), build: t_sunburst::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_bronze", mats: include_str!("../../mats/t_bronze.txt"), build: t_bronze::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_feather", mats: include_str!("../../mats/t_feather.txt"), build: t_feather::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_gilt", mats: include_str!("../../mats/t_gilt.txt"), build: t_gilt::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_granite", mats: include_str!("../../mats/t_granite.txt"), build: t_granite::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_houses", mats: include_str!("../../mats/t_houses.txt"), build: t_houses::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_lattice", mats: include_str!("../../mats/t_lattice.txt"), build: t_lattice::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_petals", mats: include_str!("../../mats/t_petals.txt"), build: t_petals::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_shards", mats: include_str!("../../mats/t_shards.txt"), build: t_shards::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_spire", mats: include_str!("../../mats/t_spire.txt"), build: t_spire::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_split", mats: include_str!("../../mats/t_split.txt"), build: t_split::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "t_woven", mats: include_str!("../../mats/t_woven.txt"), build: t_woven::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "", "") } },
    Design { key: "tenement", mats: include_str!("../../mats/tenement.txt"), build: tenement::build, step: Plain { shape: 1, street: 1, least: 1, edge: (1, "Wall", "Stone") } },
    Design { key: "townhouse", mats: include_str!("../../mats/townhouse.txt"), build: townhouse::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Brick", "Metal") } },
    Design { key: "white", mats: include_str!("../../mats/white.txt"), build: white::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Wall", "Cap") } },
    Design { key: "whiteloft", mats: include_str!("../../mats/whiteloft.txt"), build: whiteloft::build, step: Plain { shape: 1, street: 1, least: 2, edge: (3, "Wall", "Stone") } },
    Design { key: "radius", mats: include_str!("../../mats/radius.txt"), build: radius::build, step: Plain { shape: 3, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "champagne", mats: include_str!("../../mats/champagne.txt"), build: champagne::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "graphite", mats: include_str!("../../mats/graphite.txt"), build: graphite::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "porcelain", mats: include_str!("../../mats/porcelain.txt"), build: porcelain::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "stonegrid", mats: include_str!("../../mats/stonegrid.txt"), build: stonegrid::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "loggia", mats: include_str!("../../mats/loggia.txt"), build: loggia::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
    Design { key: "pleats", mats: include_str!("../../mats/pleats.txt"), build: pleats::build, step: Plain { shape: 1, street: 1, least: 1, edge: (0, "Edge", "Metal") } },
];
