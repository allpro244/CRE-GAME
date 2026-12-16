// THE PLAYER'S ACTIONS IN RUST, the setup screen's opening street (rivals.ts competitorOpeningTable; engine-rs
// actions/opening.rs): read only, and on no state — every size the table names, sizes it does not (read off the
// nearest), each field and rivals' money, named and not.
import { E } from "./common.mjs";

const SIZES = ["hamlet", "town", "city", "metro", "giant", "village", "", "megacity"];
const FIELDS = [undefined, "standard", "prefunds"];
const CAPITAL = [undefined, "vlow", "low", "medium", "high", "vhigh"];

export default {
  competitorOpeningTable: {
    read: true, noWhy: true,
    ts: (_s, a) => E.competitorOpeningTable(...a),
    cases: () => SIZES.flatMap((z) => FIELDS.flatMap((f) => CAPITAL.map((c) => [z, f, c]))),
  },
};
