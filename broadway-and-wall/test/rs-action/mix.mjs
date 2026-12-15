// THE PLAYER'S ACTIONS IN RUST, a building's uses as the screens name them (engine-rs actions/mix.rs: mix.ts):
// this module's entries in test/rs-action.mjs's ACTIONS. All reads, on the player's deeds, a few listings and a
// sample of the town, with buildings delivered mixed on the sample: offices or flats over a shop floor (one storey of
// retail, and more than one), two and three uses, a single use.
import { bbls, E, parcels, pick, rand, rec, someBbls } from "./common.mjs";

const SAMPLE = bbls.filter((_, i) => i % 89 === 3);
const MIXES = [{ retail: 0.2, office: 0.8 }, { retail: 0.08, office: 0.92 }, { retail: 0.12, multifamily: 0.88 }, { retail: 0.4, multifamily: 0.6 },
  { retail: 0.15, industrial: 0.25, office: 0.6 }, { retail: 0.1, office: 0.5, multifamily: 0.4 }, { industrial: 0.7, retail: 0.3 }, { multifamily: 1 }, { office: 0.9, retail: 0.1 }];
function prepMixes(x) {
  for (const b of SAMPLE) if (rand() < 0.5 && parcels[b].class !== "land") {
    const mix = pick(MIXES);
    x.built[b] = { class: Object.keys(mix).at(-1), mix, bldgArea: 2e4 + 3e5 * rand(), floors: pick([1, 2, 3, 6, 9, 14, 40]), yearBuilt: 2026 };
  }
}
const lots = (s) => [...new Set([...someBbls(s), ...SAMPLE])].map((b) => [b]);
const DISTRICTS = [...new Set(bbls.map((b) => parcels[b].district))];
const q = (ts, extra = {}) => ({ read: true, noWhy: true, ts, cases: lots, prep: prepMixes, ...extra });
export default {
  mixOf: q((s, [b]) => E.mixOf(rec(s, b))),
  overShops: q((s, [b]) => E.overShops(rec(s, b)), { tag: (r) => String(r) }),
  mixName: q((s, [b]) => E.mixName(rec(s, b)), { tag: (r) => (/over ground-floor/.test(r) ? "over shops" : / · /.test(r) ? "split" : r ? "one use" : "none") }),
  readsMixed: q((s, [b]) => E.readsMixed(rec(s, b)), { tag: (r) => String(r) }),
  mixLabel: q((s, [b]) => E.mixLabel(rec(s, b)), { tag: (r) => (/ · /.test(r) ? "split" : r ? "one use" : "none") }),
  districtLabelOf: q((s, [k]) => E.districtLabelOf(parcels, k), { cases: () => [...DISTRICTS, "no-such-district", ""].map((k) => [k]), prep: undefined, tag: (r, [k]) => (r === k ? "the key" : "a name") }),
};
