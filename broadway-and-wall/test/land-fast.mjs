// THE LAND MARKET'S UNROLLED COMPARE IS IN USE (value.ts landMarketSame).
//
//   pnpm engine && node test/land-fast.mjs
//
// landMarketSame must list LAND_SCALARS, LAND_DICTS and LAND_CLASSES at the
// positions landMarketRead fills. If it does not, the load-time proof turns it
// off and every land read compares the market the slow way: the same prices,
// ~2% of a late month slower, and nothing else notices. It was off from the
// commit that added `tenderExp` to the scalars until 2026-12-12.
const E = await import(new URL("./.engine.mjs", import.meta.url).href);
if (!E.landFastOn()) {
  console.log("land-fast: FAIL — value.ts landMarketSame no longer matches the LAND_SCALARS / LAND_DICTS lists; fix its positions");
  process.exit(1);
}
console.log("land-fast: ok — the unrolled land market compare is in use");
