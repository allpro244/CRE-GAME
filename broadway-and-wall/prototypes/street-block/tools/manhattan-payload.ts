import {makeCity,setManhattanPlat} from "@/citygen/index.mjs";
import {cityPayload} from "@/godot/cityPayload";
import {readFileSync,writeFileSync} from "node:fs";
setManhattanPlat(JSON.parse(readFileSync("src/citygen/data/manhattan-plat.json","utf8")));
const p=cityPayload(makeCity("manhattan",18591,{size:"59th",density:"metropolis"}));
console.log(p.source,p.parcels.length,p.buildings.length,p.landmarks?.length);
writeFileSync('/tmp/manny.json',JSON.stringify(p))
