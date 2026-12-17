// The TypeScript engine's users outside src/engine (TS_RETIRE_PLAN.md). Run from broadway-and-wall/: node tools/ts-engine-uses.mjs
import fs from 'fs';import path from 'path';
const files=[];(function w(d){for(const f of fs.readdirSync(d)){const p=path.join(d,f);const s=fs.statSync(p);if(s.isDirectory()){if(!/engine-rs|node_modules/.test(p))w(p)}else if(/\.(ts|tsx)$/.test(f))files.push(p)}})('src');
const rows=[];const re=/import\s+(type\s+)?\{([^}]*)\}\s+from\s+['"]([^'"]*engine\/[^'"]+)['"]/g;
for(const f of files){if(f.startsWith('src/engine/'))continue;const t=fs.readFileSync(f,'utf8');let m;while((m=re.exec(t))){if(m[1])continue;const names=m[2].split(',').map(s=>s.trim()).filter(s=>s&&!s.startsWith('type '));for(const n of names)rows.push([f,path.basename(m[3]),n.split(' as ')[0]])}}
const grp=f=>f.startsWith('src/ui/panels/')?'ui/panels':f.startsWith('src/ui/next/')?'ui/next (shelved)':f.startsWith('src/ui/')?'ui (other)':f.split('/').slice(0,2).join('/');
const by={};for(const[f,m,n]of rows){const g=grp(f);by[g]??={files:new Set(),syms:new Set(),calls:0};by[g].files.add(f);by[g].syms.add(m+':'+n);by[g].calls++}
for(const[g,v]of Object.entries(by).sort((a,b)=>b[1].calls-a[1].calls))console.log(g,v.files.size,v.syms.size,v.calls);
const all=new Set(rows.map(r=>r[1]+':'+r[2]));const mods=new Set(rows.map(r=>r[1]));console.log('TOTAL',new Set(rows.map(r=>r[0])).size,'files',all.size,'symbols',mods.size,'modules',rows.length,'imports');
const mc={};for(const r of rows)mc[r[1]]=(mc[r[1]]||0)+1;console.log(Object.entries(mc).sort((a,b)=>b[1]-a[1]).slice(0,15).map(x=>x.join(' ')).join(', '));
