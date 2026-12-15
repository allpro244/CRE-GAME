// THE PLAYER'S ACTIONS IN RUST, products.ts's reads for the Build desk (engine-rs actions/products.rs): this
// module's entries in test/rs-action.mjs's ACTIONS.
import { E, rand, rec, someBbls } from "./common.mjs";

const PRODUCTS = () => E.PRODUCT_KEYS.map((k) => E.PRODUCT_TYPES[k]);
/**
 * The lots a product is laid out on: the state's own (the player's, the listings', a bare lot, an office), each
 * pad's outparcel bounds either side of its 0.8 and 1.25 margins, a sweep from a corner lot to a hundred acres, and
 * no lot at all; each at the desk's dial (unset, the scheme's 0.62, a random one, none, and past the site plan).
 */
const AC = 43_560;
function lots(s) {
  const own = someBbls(s).map((b) => rec(s, b)?.lotArea).filter((x) => x !== undefined);
  const edges = [0.5 * AC * 0.8, 2 * AC * 1.25].flatMap((x) => [x - 1, x, x + 1]);
  const sweep = [2500, 9000, 20_000, 45_000, 80_000, 150_000, 400_000, 1.2e6, 4.4e6, 1e5 + 1e6 * rand()];
  return [...own, ...edges, ...sweep, 0, -5];
}
const dials = () => [undefined, 0.62, rand(), 0, 1.5, -0.2];

export default {
  layoutProduct: {
    read: true, noWhy: true,
    ts: (s, [p, lot, cov]) => E.layoutProduct(p, lot, cov),
    cases: (s) => PRODUCTS().flatMap((p) => lots(s).flatMap((lot) => dials().map((c) => [p, lot, c]))),
    tag: (r) => (r ? "laid out" : "null"),
  },
};
