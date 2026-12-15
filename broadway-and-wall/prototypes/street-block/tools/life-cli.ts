// The game's life for Godot, written to a file (for pictures without the game):
// a real campaign on the test town, run a number of months, then what the page
// sends Godot about it -- dyn items (job sites), signs (tenant names) and the market.
// Built and run by tools/life.sh. Args: seed streets(classic|natural) size dev months out.json
import { cutTown } from "@/state/townWorker";
import { advanceMonth } from "@/engine/sim";
import { dynItems } from "@/godot/dynItems";
import { signItems, saleItems, marketItem } from "@/godot/lifeItems";
import { writeFileSync } from "node:fs";
const [seed = "12345", streets = "natural", size = "city", dev = "village", months = "24", out = "life.json"] = process.argv.slice(2);
const { built, game } = cutTown({ island: "somewhere", seed: Number(seed), size, dev, streets: streets === "natural" ? "natural" : undefined, deal: { runSeed: 7, money: 5_000_000, setup: {} } });
const parcels = built.parcels as never;
const bbls = Object.keys(built.parcels as object);
let g = game!;
const t0 = Date.now();
for (let m = 0; m < Number(months); m++) g = advanceMonth(g, parcels, bbls, (built.adjacency ?? null) as never);
const life = { month: g.month, dyn: dynItems(g), signs: signItems(g), sale: saleItems(g), market: marketItem(g) };
writeFileSync(out, JSON.stringify(life));
console.log(`month ${g.month} in ${Date.now() - t0} ms: ${life.dyn.length} dyn (${life.dyn.filter((d) => d.cons).length} sites), ${life.signs.length} signed buildings, ${life.sale.length} for sale`);
