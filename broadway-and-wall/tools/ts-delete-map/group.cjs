const L=require("fs").readFileSync(process.argv[2],"utf8").trim().split("\n").map(l=>l.split("\t"));
L.push(["tools/conserve-rs.mjs","spawns conserve"]);
const G=(f,why)=>{const b=f.split("/").pop().replace(/\.mjs$/,"");
 if(/^test\/(entry|\.entry-ops|mkengine|fresh|run)\.mjs$/.test(f))return "E";
 if(/^(conserve|conserve-bot|baseline|conserve-rs)$/.test(b))return "B";
 if(f.startsWith("test/rs-action/")||f.startsWith("tools/native-bench/")||/^rs-|^native-|parity|^natswans$|^engine-gd-test$|^worker-determinism$|^helpers-determinism$|^perf-identical$|^math-args$|^land-fast$/.test(b))return "A";
 if(/source/.test(why))return "D";
 if(/^(extleak|city-accept|invariants|vehicles)$/.test(b))return "C";
 return "G";};
const by={};for(const[f,w]of L){(by[G(f,w)]??=[]).push(f)}
for(const[g,v]of Object.entries(by).sort()){console.log("##",g,v.length);if(g!=="G")console.log(v.sort().map(f=>f.replace(/\.mjs$/,"")).join(", "))}
require("fs").writeFileSync(process.argv[2]+".groups.json",JSON.stringify(by));
const d={};for(const f of by.G){const k=f.split("/").length>2?f.split("/").slice(0,2).join("/"):f.split("/")[0];d[k]=(d[k]||0)+1}console.log(d);
