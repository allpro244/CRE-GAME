// WHO SIGNED AND WHO LEFT (src/state/leaseNews.ts): the corner cards are read off two states of one game. A lease your
// team signed, one you signed, one a counter won, a tenant gone at term, a bankrupt one and an apartment that empties are
// each told once. The engine's reads are handed in.
//
//   node test/lease-news.mjs          # ~1 s
import assert from "node:assert/strict";
import { build } from "esbuild";

const stubs = {
  "@/iface/gen/value": `export const resolveRec = (p, s, b) => p[b] ?? null; export const heldOccupancy = () => 0.62; export const useRentableSf = (r) => r.resSf ?? 0;`,
};
const code = (await build({ stdin: { contents: `export * from "@/state/leaseNews";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true, write: false, format: "esm", platform: "node",
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /^@\// }, (a) => (stubs[a.path] ? { path: a.path, namespace: "stub" } : b.resolve("./src/" + a.path.slice(2), { resolveDir: process.cwd(), kind: a.kind })));
    b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "js" }));
  } }] })).outputFiles[0].text;
const M = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const parcels = { a: { bbl: "a", address: "1 Main St" }, f: { bbl: "f", address: "9 Bank St", unitsRes: 4, resSf: 4000 } };
const tenant = (name, x = {}) => ({ name, sf: 1000, rentPsf: 40, startM: 0, endM: 60, ...x });
const game = (month, tenants, x = {}) => ({ month, econ: {}, lois: [], news: [], holdings: { a: { bbl: "a", boughtM: 0, tenants, ...x.a }, ...(x.f ? { f: { bbl: "f", boughtM: 0, tenants: [], resRentPsf: 50, ...x.f } } : {}) }, ...x.g });
const letter = (x = {}) => ({ id: 7, bbl: "a", name: "Finch Books", kind: "new", sf: 2000, rentPsf: 50, termM: 60, freeM: 2, tiPsf: 10, ...x });
const read = (a, b, cards) => M.leaseNews(a, b, parcels, cards);
const facts = (r) => Object.fromEntries(r.facts);

// a quiet month says nothing
assert.deepEqual(read(game(3, [tenant("Ash")]), game(4, [tenant("Ash")])), { signed: [], left: [] });

// one you sign, in the same month, on its own terms; and the letter still on the desk is no lease
const asked = game(3, [tenant("Ash")], { g: { lois: [letter()] } });
const mine = read(asked, game(3, [tenant("Ash"), tenant("Finch Books", { sf: 2000, rentPsf: 50, startM: 3, endM: 65, freeUntilM: 5 })])).signed;
assert.equal(mine.length, 1);
assert.deepEqual([mine[0].head, mine[0].place, mine[0].rentYr], ["Lease signed", "1 Main St", 100_000]);
assert.deepEqual(facts(mine[0]), { Size: "2,000 sf", Rent: "$50.00/sf", Term: "5 yr", "Free rent": "2 mo", TI: "$10/sf" });
assert.equal(read(asked, asked).signed.length, 0);
// one you turn down leaves the desk and is no lease either
assert.equal(read(asked, game(3, [tenant("Ash")])).signed.length, 0);

// a renewal won by a counter: the terms agreed, and only the new term, though the old lease still runs
const renew = letter({ name: "Ash", kind: "renewal", sf: 1000, rentPsf: 42 });
const won = read(game(50, [tenant("Ash")], { g: { lois: [renew] } }), game(51, [tenant("Ash", { endM: 121, renewal: { fromM: 60, rentPsf: 45, sf: 1000, freeM: 1, bumpPct: 2 } })],
  { g: { leaseReplies: [{ m: 51, bbl: "a", name: "Ash", outcome: "took", askedRentPsf: 45, askedTiPsf: 0, askedFreeM: 1 }] } })).signed;
assert.equal(won[0].head, "Renewed");
assert.deepEqual(facts(won[0]), { Size: "1,000 sf", Rent: "$45.00/sf", Term: "5 yr", "Free rent": "1 mo", TI: "None" });

// one firm with two suites in a building: the second renewal is told as well as the first
const two = (x) => [tenant("Ash", { endM: 121, renewal: { fromM: 60, rentPsf: 45, sf: 1000, freeM: 1, bumpPct: 2 } }), tenant("Ash", { startM: 9, endM: 61, ...x })];
const second = read(game(52, two({}), { g: { lois: [letter({ name: "Ash", kind: "renewal", tenantIdx: 1 })] } }), game(52, two({ endM: 109, renewal: { fromM: 61, rentPsf: 41, sf: 1000, freeM: 0, bumpPct: 2 } }))).signed;
assert.deepEqual([facts(second[0]).Rent, facts(second[0]).Term], ["$41.00/sf", "4 yr"]);

// your team's lease carries its terms on the news; the letter it answered does not tell it twice
const team = { q: 4, kind: "deal", text: "", bbl: "a", lease: { name: "Finch Books", address: "1 Main St", sf: 2000, rentPsf: 48, termM: 62, freeM: 0, tiPsf: 0, kind: "new" } };
const auto = read(asked, game(4, [tenant("Ash"), tenant("Finch Books", { startM: 4 })], { g: { news: [team] } })).signed;
assert.equal(auto.length, 1); assert.equal(facts(auto[0]).Rent, "$48.00/sf");

// who left, with the reason and the rent; once, and not beside a card that stops the clock for it
const out = (x = {}) => ({ m: 4, kind: "tenant-out", party: "Ash", sf: 1000, amount: 40, outcome: "went dark (credit C) with 36 months left · deposit kept $28K", ...x });
const gone = read(game(3, [tenant("Ash")]), game(4, [], { g: { propertyLog: { a: [out()] } } })).left;
assert.deepEqual([gone[0].head, gone[0].rentYr, gone[0].why, facts(gone[0]).Building], ["Tenant left", 40_000, "Bankrupt with 36 mo left. You keep the $28K deposit.", "62% leased"]);
assert.equal(read(game(4, [], { g: { propertyLog: { a: [out()] } } }), game(5, [], { g: { propertyLog: { a: [out()] } } })).left.length, 0);
const dark = game(4, [], { g: { propertyLog: { a: [out()] }, alerts: [{ q: 4, bbl: "a", title: "Ash went dark at 1 Main St" }] } });
assert.equal(read(game(3, [tenant("Ash")]), dark).left.length, 0);
assert.equal(read(game(3, [tenant("Ash")]), dark, false).left.length, 1, "told in the corner where its card is muted");
assert.equal(M.whyLeft("lease expired, no renewal"), "Lease ended");
assert.equal(M.whyLeft("did not renew: you declined the renewal"), "You declined the renewal");

// apartments: one of four matters to a first building, and not to a firm that collects two hundred times its rent
const flats = (occ, big) => game(3 + (occ < 1 ? 1 : 0), [tenant("Ash", { sf: big ? 100_000 : 1000 })], { f: { occ } });
const flat = read(flats(1), flats(0.75)).left;
assert.deepEqual([flat[0].name, flat[0].rentYr, facts(flat[0]).Now], ["1 of 4 apartments", 50_000, "3 of 4 leased"]);
assert.equal(read(flats(1, true), flats(0.75, true)).left.length, 0);

// the card's head counts leases, an apartment one each
assert.equal(M.headOf(mine, true), "Lease signed"); assert.equal(M.headOf([...mine, ...won], true), "2 leases signed");
assert.equal(M.headOf([{ ...flat[0], n: 3 }], false), "3 tenants left"); assert.match(M.rentWords(gone, false), /^−\u2060\$40K\/yr$/);
console.log("lease-news: ok");
