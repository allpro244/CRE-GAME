// Isolate the bridge from the Rust read cache. No local scoring formula.
import { strict as assert } from "node:assert";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const bundle = await build({
  stdin: { contents: 'export {finishItems} from "@/godot/finishes"; export {deskItem} from "@/godot/dynItems";', resolveDir: process.cwd() },
  alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
  plugins: [{ name: "score-fixture", setup(b) {
    b.onResolve({ filter: /^@\/iface\/gen\/value$/ }, () => ({ path: "score", namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
      contents: "export function buildingScore(rec,h,game){return game.score}"
    }));
  } }],
  platform: "node", bundle: true, format: "esm", write: false,
});
const { finishItems, deskItem } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const rec = { A: { bbl: "A", bldgArea: 10000, buildSpec: 0.5 } };
const h = { parts: { lobby: 0.41, facade: 0.77 }, program: { id: "lobby", grade: 0.95, untilM: 15 } };
const game = { month: 12, holdings: { A: h }, score: { grade: "Trophy", score: 0 } };
const read = () => finishItems(game, rec)[0];
assert.equal(read().grade, undefined);
assert.equal(read().lobby, 0.5);
assert.equal(read().scaffold, false);
game.score = { grade: "B", score: 58 };
const initial = read();
assert.equal(initial.grade, "B");
h.program.id = "systems";
assert.deepEqual(read(), initial);
h.program.id = "facade";
assert.equal(read().scaffold, true);
delete h.program;
game.gradesOf = { A: { bones: 0.5, lobby: 0.95, facade: 0.5, roof: 0.5, mech: 0.5 } };
h.parts.lobby = 0.98;
assert.deepEqual(read(), { ...initial, lobby: 0.95, lobbyCondition: 1 });
const p = { bbl: "A", use: "office", floors: 8, cov: 0.7, design: { facade: "brick", trim: 0 }, grades: game.gradesOf.A };
const draft = deskItem(p, new Map(), 42, 12);
assert.deepEqual(draft.finish, { lobby: 0.95, facade: 0.5 });
assert.deepEqual(draft.design, p.design);
delete game.gradesOf;
game.specOf = { A: 0.6 };
assert.equal(read().facade, 0.6);
game.built = { A: { bldgArea: 0 } };
assert.deepEqual(finishItems(game, rec), []);
// a conversion works inside a building that stands: it wears a scaffold until it is done, on a firm's cleared lot too
game.cityJobs = [{ bbl: "A", shell: null }];
assert.equal(read().scaffold, true);
game.cityJobs = [{ bbl: "A" }];
assert.deepEqual(finishItems(game, rec), []);
delete game.cityJobs;
delete game.built;
game.developments = { A: { bbl: "A", shell: null } };
assert.equal(read().scaffold, true);
delete game.developments.A.shell;
assert.deepEqual(finishItems(game, rec), []);
console.log("PASS pending reads, live grades, program scope, completed work, preview, demolition and conversions");
